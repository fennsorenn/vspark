/**
 * The backend's mesh blob store: blobs on disk, so large ones (project
 * exports and imports) never sit in memory whole (streaming blobs, user
 * decision 2026-12-13; dev-notes/plans/project-export-import.md Part 1).
 *
 * It is a cache, like the in-memory store it replaces: entries expire after
 * their TTL and the least recently used go first past the byte cap. Small
 * blobs (generated audio, mostly) stay in memory to spare the disk. The folder
 * is emptied on start — nothing in it outlives the process by design.
 *
 * A writer is refused (`too_large`) when the blob is bigger than the cap or
 * than the disk's free space minus a reserve.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  rmSync,
  statfsSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import {
  open,
  readFile,
  rename,
  unlink,
  type FileHandle,
} from 'node:fs/promises';
import { join } from 'node:path';
import { BlobError, type Hasher } from '@fennsorenn/mesh';
import {
  LruStore,
  type BlobStore,
  type BlobWriter,
} from '@fennsorenn/mesh/integration';

/** Blobs up to this size are kept in memory instead of on disk. */
const INLINE_BYTES = 1024 * 1024;
/** Free disk space a writer leaves untouched. */
const DISK_RESERVE_BYTES = 512 * 1024 * 1024;
/** Default cap of the cache (configurable: VSPARK_BLOB_CACHE_BYTES). */
export const DEFAULT_BLOB_CACHE_BYTES = 16 * 1024 * 1024 * 1024;

interface Entry {
  size: number;
  mime: string;
  /** Inline bytes; absent when the blob is a file named by its hash. */
  bytes?: Uint8Array;
}

export class DiskBlobStore extends LruStore<Entry> implements BlobStore {
  constructor(
    private readonly dir: string,
    maxBytes = DEFAULT_BLOB_CACHE_BYTES,
    now: () => number = () => Date.now(),
    /** Free bytes on the disk (tests override it). */
    private readonly freeBytes: () => number = () => {
      const s = statfsSync(dir);
      return Number(s.bavail) * Number(s.bsize);
    }
  ) {
    super(maxBytes, now);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
  }

  async read(
    hash: string,
    offset: number,
    length: number
  ): Promise<Uint8Array> {
    const e = this.use(hash);
    if (!e) throw new BlobError('not_found');
    if (e.bytes) return e.bytes.subarray(offset, offset + length);
    const len = Math.max(0, Math.min(length, e.size - offset));
    const out = new Uint8Array(len);
    if (!len) return out;
    let fh: FileHandle | undefined;
    try {
      fh = await open(this.path(hash), 'r');
      let got = 0;
      while (got < len) {
        const { bytesRead } = await fh.read(out, got, len - got, offset + got);
        if (!bytesRead) break;
        got += bytesRead;
      }
      if (got < len) throw new BlobError('not_found');
      return out;
    } catch (err) {
      if (err instanceof BlobError) throw err;
      throw new BlobError('not_found', (err as Error).message);
    } finally {
      await fh?.close();
    }
  }

  put(hash: string, bytes: Uint8Array, mime: string, ttlMs: number): void {
    if (this.extend(hash, ttlMs)) return;
    if (bytes.length <= INLINE_BYTES) {
      this.add(hash, { size: bytes.length, mime, bytes }, ttlMs);
      return;
    }
    writeFileSync(this.path(hash), bytes);
    this.add(hash, { size: bytes.length, mime }, ttlMs);
  }

  writer(size: number, mime: string): BlobWriter {
    if (size > INLINE_BYTES && size > this.freeBytes() - DISK_RESERVE_BYTES)
      throw new BlobError('too_large', 'not enough free disk space');
    this.reserve(size);
    const tmp = join(this.dir, `.tmp-${randomUUID()}`);
    let fh: Promise<FileHandle> | undefined;
    let open_ = true;
    let written = 0;
    const handle = () => (fh ??= open(tmp, 'w'));
    const done = () => {
      if (open_) this.release(size);
      open_ = false;
    };
    return {
      write: async (chunk) => {
        if (!open_) throw new BlobError('unreachable', 'writer closed');
        if (written + chunk.length > size) throw new BlobError('corrupt');
        const h = await handle();
        let off = 0;
        while (off < chunk.length) {
          const { bytesWritten } = await h.write(
            chunk,
            off,
            chunk.length - off
          );
          off += bytesWritten;
        }
        written += chunk.length;
      },
      commit: async (hash, ttlMs) => {
        await (await handle()).close();
        done();
        if (this.extend(hash, ttlMs)) {
          await unlink(tmp).catch(() => {});
        } else if (size <= INLINE_BYTES) {
          const bytes = new Uint8Array(await readFile(tmp));
          await unlink(tmp).catch(() => {});
          this.add(hash, { size, mime, bytes }, ttlMs);
        } else {
          await rename(tmp, this.path(hash));
          this.add(hash, { size, mime }, ttlMs);
        }
      },
      abort: () => {
        if (!open_) return;
        done();
        void (fh ?? Promise.resolve(undefined))
          .then((h) => h?.close())
          .catch(() => {})
          .then(() => unlink(tmp))
          .catch(() => {});
      },
    };
  }

  protected override dropped(hash: string, e: Entry): void {
    if (e.bytes) return;
    try {
      unlinkSync(this.path(hash));
    } catch {
      // Open elsewhere (Windows) or already gone; the folder is emptied on
      // the next start.
    }
  }

  /** Files currently in the folder (tests). */
  files(): string[] {
    return readdirSync(this.dir);
  }

  private path(hash: string): string {
    return join(this.dir, hash);
  }
}

/** node:crypto's SHA-256 behind the mesh's incremental hasher interface. */
export function nodeSha256(): Hasher {
  const h = createHash('sha256');
  return {
    update: (b) => void h.update(b),
    digestHex: () => h.digest('hex'),
  };
}

/** Remove the per-process cache folders under `base` whose process is no
 *  longer running (a crash or kill leaves its folder behind). */
export function removeStaleBlobDirs(base: string): void {
  let names: string[];
  try {
    names = readdirSync(base);
  } catch {
    return;
  }
  for (const name of names) {
    const pid = Number(name);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
    if (processAlive(pid)) continue;
    rmSync(join(base, name), { recursive: true, force: true });
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: it exists but belongs to someone else.
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
