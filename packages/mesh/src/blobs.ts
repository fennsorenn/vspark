/**
 * Blobs: a content-addressed byte store on the mesh links (mesh-sole-channel
 * W5; plan: dev-notes/plans/mesh-blobs.md).
 *
 * A document refers to bytes with a {@link BlobRef} value anywhere in it:
 * `{ $blob: <sha256 hex>, mime, size }`. Whoever holds the bytes keeps them in
 * a {@link BlobStore}; a peer that received a reference fetches them by hash.
 *
 * Access is derived at egress (decided by the user, 2026-12-07): when this peer
 * sends a peer a message whose projected content references a blob, that peer
 * may fetch it. For a document on a retained channel the right lasts while the
 * peer can still read that document; for an unretained message (a `control`
 * command, say) it lasts {@link UNRETAINED_ACCESS_MS}.
 *
 * A peer fetches from the peers that sent it a reference (most recent first),
 * then from its own server. A peer asked for a blob it does not hold fetches it
 * from its own sources first and serves it from its cache (pull-through), so
 * bytes only ever pass the two endpoints' servers, as subscriptions do.
 *
 * Wire: `blob_get` / `blob_err` are ordinary JSON messages; the bytes travel
 * as binary frames (`[u32 header length][JSON header][payload]`), chunked under
 * the 64 KB WebRTC message limit. A blob is checked against its hash before it
 * is cached or handed out.
 */
import type { BlobErrMsg, BlobGetMsg, MeshMessage } from './wire.js';
import { encode } from './wire.js';

/** A reference to bytes, as it appears inside a document. */
export interface BlobRef {
  /** sha256 of the bytes, lowercase hex. */
  $blob: string;
  mime: string;
  size: number;
}

/** How long a peer may fetch a blob it was sent in an unretained message. */
export const UNRETAINED_ACCESS_MS = 10 * 60 * 1000;
/** Default lifetime of a blob put without a `ttlMs`, and of a fetched copy. */
export const DEFAULT_BLOB_TTL_MS = 10 * 60 * 1000;
/** Largest blob the mesh moves. */
export const MAX_BLOB_BYTES = 64 * 1024 * 1024;
/** Payload bytes per frame: the frame (plus its small header) stays well under
 *  the 64 KB SCTP message limit of a WebRTC data channel. */
export const BLOB_CHUNK_BYTES = 32 * 1024;
/** A fetch fails over to the next source when nothing arrived for this long. */
export const BLOB_IDLE_TIMEOUT_MS = 15_000;

const HASH_RE = /^[0-9a-f]{64}$/;

export function isBlobRef(v: unknown): v is BlobRef {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.$blob === 'string' &&
    HASH_RE.test(r.$blob) &&
    typeof r.mime === 'string' &&
    typeof r.size === 'number'
  );
}

/** Every blob reference inside `value`, by hash. */
export function collectBlobRefs(
  value: unknown,
  out: Map<string, BlobRef> = new Map(),
  depth = 0
): Map<string, BlobRef> {
  if (depth > 32 || !value || typeof value !== 'object') return out;
  if (isBlobRef(value)) {
    out.set(value.$blob, value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectBlobRefs(v, out, depth + 1);
    return out;
  }
  for (const v of Object.values(value)) collectBlobRefs(v, out, depth + 1);
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    bytes as Uint8Array<ArrayBuffer>
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// --- frames ------------------------------------------------------------------------

export interface BlobChunkHeader {
  t: 'blob_chunk';
  /** The request this answers. */
  rid: string;
  /** Chunk index, 0-based; `n` chunks in all. */
  i: number;
  n: number;
  size: number;
  mime: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** `[u32 BE header length][header JSON][payload]`. */
export function encodeFrame(header: object, payload: Uint8Array): Uint8Array {
  const h = enc.encode(JSON.stringify(header));
  const out = new Uint8Array(4 + h.length + payload.length);
  new DataView(out.buffer).setUint32(0, h.length);
  out.set(h, 4);
  out.set(payload, 4 + h.length);
  return out;
}

export function decodeFrame(
  frame: Uint8Array
): { header: Record<string, unknown>; payload: Uint8Array } | null {
  if (frame.length < 4) return null;
  const len = new DataView(
    frame.buffer,
    frame.byteOffset,
    frame.byteLength
  ).getUint32(0);
  if (4 + len > frame.length) return null;
  try {
    const header = JSON.parse(dec.decode(frame.subarray(4, 4 + len)));
    if (!header || typeof header !== 'object') return null;
    return { header, payload: frame.subarray(4 + len) };
  } catch {
    return null;
  }
}

// --- store -------------------------------------------------------------------------

export interface StoredBlob {
  bytes: Uint8Array;
  mime: string;
}

/** Where a peer keeps the bytes it holds. */
export interface BlobStore {
  get(hash: string): StoredBlob | undefined;
  put(hash: string, blob: StoredBlob, ttlMs: number): void;
}

/** In-memory store: entries expire after their TTL; past `maxBytes` the
 *  least recently used go first. */
export class MemoryBlobStore implements BlobStore {
  private readonly entries = new Map<
    string,
    StoredBlob & { expiresAt: number }
  >();
  private bytes = 0;

  constructor(
    private readonly maxBytes = 256 * 1024 * 1024,
    private readonly now: () => number = () => Date.now()
  ) {}

  get(hash: string): StoredBlob | undefined {
    this.sweep();
    const e = this.entries.get(hash);
    if (!e) return undefined;
    // Map order is recency.
    this.entries.delete(hash);
    this.entries.set(hash, e);
    return e;
  }

  put(hash: string, blob: StoredBlob, ttlMs: number): void {
    const expiresAt = this.now() + ttlMs;
    const had = this.entries.get(hash);
    if (had) {
      this.entries.delete(hash);
      this.entries.set(hash, {
        ...had,
        expiresAt: Math.max(had.expiresAt, expiresAt),
      });
      return;
    }
    this.entries.set(hash, { ...blob, expiresAt });
    this.bytes += blob.bytes.length;
    this.sweep();
    for (const [h, e] of this.entries) {
      if (this.bytes <= this.maxBytes || h === hash) break;
      this.drop(h, e);
    }
  }

  /** Bytes held (tests / status). */
  size(): number {
    return this.bytes;
  }

  private sweep(): void {
    const now = this.now();
    for (const [h, e] of this.entries) if (e.expiresAt <= now) this.drop(h, e);
  }

  private drop(hash: string, e: StoredBlob): void {
    this.entries.delete(hash);
    this.bytes -= e.bytes.length;
  }
}

// --- service -----------------------------------------------------------------------

/** What the blob service needs from its peer. */
export interface BlobHost {
  readonly id: string;
  /** This peer's server when it is a participant (a tab). */
  upstream(): string | undefined;
  linked(peer: string): boolean;
  /** Send a JSON message (through the peer's egress). */
  send(peer: string, msg: MeshMessage): void;
  /** Send a binary frame; false when the link has no binary lane. */
  sendBinary(peer: string, frame: Uint8Array): boolean;
  /** May `peer` currently see this document (read any of it, or decide
   *  writes to it)? */
  canRead(peer: string, rtype: string, id: string): boolean;
  /** Is this channel retained (a document's state, not a one-shot)? */
  retained(channel: string): boolean;
  now(): number;
  uuid(): string;
}

interface Access {
  /** Retained: the document whose reference grants it (re-checked on use). */
  doc?: { rtype: string; id: string };
  /** Unretained: when the right lapses. */
  expiresAt?: number;
}

interface Fetch {
  hash: string;
  from: string;
  chunks: Uint8Array[];
  got: number;
  n: number;
  size: number;
  mime: string;
  timer: ReturnType<typeof setTimeout>;
  done: (r: StoredBlob | Error) => void;
}

export class BlobError extends Error {
  constructor(
    readonly reason:
      | BlobErrMsg['reason']
      | 'unreachable'
      | 'timeout'
      | 'corrupt',
    message?: string
  ) {
    super(message ?? `blob ${reason}`);
  }
}

/** The public face: `peer.blobs`. */
export interface MeshBlobs {
  /** Keep bytes on this peer and get the reference to put in a document. */
  put(
    bytes: Uint8Array,
    mime: string,
    opts?: { ttlMs?: number }
  ): Promise<BlobRef>;
  /** `put` for a caller that already hashed the bytes (synchronously, e.g.
   *  with node:crypto). Peers that fetch them still check the hash. */
  putHashed(
    hash: string,
    bytes: Uint8Array,
    mime: string,
    opts?: { ttlMs?: number }
  ): BlobRef;
  /** The bytes of a reference: from this peer, else fetched over the mesh. */
  fetch(ref: BlobRef | string): Promise<StoredBlob>;
  /** The bytes, if this peer already holds them. */
  get(hash: string): StoredBlob | undefined;
}

export class BlobService implements MeshBlobs {
  /** peer → hash → the documents / deadlines that let it fetch. */
  private readonly access = new Map<string, Map<string, Access[]>>();
  /** hash → peers that sent us a reference to it, most recent last. */
  private readonly sources = new Map<string, string[]>();
  private readonly fetches = new Map<string, Fetch>();
  private readonly inflight = new Map<string, Promise<StoredBlob>>();
  /** Scans of outgoing messages, per message object (a fan-out sends one
   *  object to many peers). */
  private readonly scanned = new WeakMap<object, Map<string, BlobRef>>();

  constructor(
    private readonly host: BlobHost,
    private readonly store: BlobStore
  ) {}

  // --- public API ---

  async put(
    bytes: Uint8Array,
    mime: string,
    opts: { ttlMs?: number } = {}
  ): Promise<BlobRef> {
    if (bytes.length > MAX_BLOB_BYTES) throw new BlobError('too_large');
    const hash = await sha256Hex(bytes);
    this.store.put(hash, { bytes, mime }, opts.ttlMs ?? DEFAULT_BLOB_TTL_MS);
    return { $blob: hash, mime, size: bytes.length };
  }

  putHashed(
    hash: string,
    bytes: Uint8Array,
    mime: string,
    opts: { ttlMs?: number } = {}
  ): BlobRef {
    if (!HASH_RE.test(hash)) throw new Error(`not a sha256 hex: ${hash}`);
    if (bytes.length > MAX_BLOB_BYTES) throw new BlobError('too_large');
    this.store.put(hash, { bytes, mime }, opts.ttlMs ?? DEFAULT_BLOB_TTL_MS);
    return { $blob: hash, mime, size: bytes.length };
  }

  get(hash: string): StoredBlob | undefined {
    return this.store.get(hash);
  }

  fetch(ref: BlobRef | string): Promise<StoredBlob> {
    const hash = typeof ref === 'string' ? ref : ref.$blob;
    const have = this.store.get(hash);
    if (have) return Promise.resolve(have);
    let p = this.inflight.get(hash);
    if (!p) {
      p = this.fetchFromSources(hash).finally(() => this.inflight.delete(hash));
      this.inflight.set(hash, p);
    }
    return p;
  }

  // --- what passes this peer ---

  /** A message is about to go to `peer` (after projection): what it
   *  references, it may fetch. */
  noteEgress(peer: string, msg: MeshMessage): void {
    if (msg.t === 'op') {
      const refs = this.refsOf(msg, msg.data);
      if (!refs.size) return;
      const retained = this.host.retained(msg.ch);
      for (const hash of refs.keys())
        this.allow(
          peer,
          hash,
          retained
            ? { doc: { rtype: msg.rtype, id: msg.id } }
            : { expiresAt: this.host.now() + UNRETAINED_ACCESS_MS }
        );
    } else if (msg.t === 'sub_ok') {
      for (const d of msg.docs) {
        const refs = this.refsOf(d, d.doc);
        for (const hash of refs.keys())
          this.allow(peer, hash, { doc: { rtype: d.rtype, id: d.id } });
      }
    }
  }

  /** A message arrived from `sender`: it can give us what it references. */
  noteIngress(sender: string, msg: MeshMessage): void {
    let value: unknown;
    if (msg.t === 'op') value = msg.data;
    else if (msg.t === 'sub_ok') value = msg.docs;
    else return;
    const refs = this.refsOf(msg, value);
    for (const hash of refs.keys()) {
      const list = (this.sources.get(hash) ?? []).filter((p) => p !== sender);
      list.push(sender);
      this.sources.set(hash, list.slice(-8));
    }
    if (this.sources.size > 4096) {
      const oldest = this.sources.keys().next().value;
      if (oldest !== undefined) this.sources.delete(oldest);
    }
  }

  // --- protocol ---

  handleGet(sender: string, msg: BlobGetMsg): void {
    const fail = (reason: BlobErrMsg['reason']) =>
      this.host.send(sender, { t: 'blob_err', rid: msg.rid, reason });
    if (!HASH_RE.test(msg.hash)) return fail('not_found');
    if (!this.mayFetch(sender, msg.hash)) return fail('denied');
    const have = this.store.get(msg.hash);
    if (have) return this.serve(sender, msg.rid, have);
    // Pull-through: fetch it in our own name, then serve.
    if (!this.sources.get(msg.hash)?.some((p) => p !== sender))
      return fail('not_found');
    this.fetch(msg.hash).then(
      (blob) => this.serve(sender, msg.rid, blob),
      () => fail('not_found')
    );
  }

  handleErr(sender: string, msg: BlobErrMsg): void {
    const f = this.fetches.get(msg.rid);
    if (!f || f.from !== sender) return;
    this.finish(msg.rid, new BlobError(msg.reason));
  }

  handleFrame(sender: string, frame: Uint8Array): void {
    const d = decodeFrame(frame);
    if (!d || d.header.t !== 'blob_chunk') return;
    const h = d.header as unknown as BlobChunkHeader;
    const f = this.fetches.get(h.rid);
    if (!f || f.from !== sender) return;
    if (
      !Number.isInteger(h.i) ||
      !Number.isInteger(h.n) ||
      h.n < 1 ||
      h.i !== f.got ||
      (f.got > 0 && (h.n !== f.n || h.size !== f.size)) ||
      h.size > MAX_BLOB_BYTES
    )
      return this.finish(h.rid, new BlobError('corrupt'));
    if (f.got === 0) {
      f.n = h.n;
      f.size = h.size;
      f.mime = typeof h.mime === 'string' ? h.mime : '';
    }
    f.chunks.push(d.payload.slice());
    f.got++;
    clearTimeout(f.timer);
    if (f.got < f.n) {
      f.timer = this.idleTimer(h.rid);
      return;
    }
    const bytes = new Uint8Array(f.size);
    let off = 0;
    for (const c of f.chunks) {
      if (off + c.length > f.size)
        return this.finish(h.rid, new BlobError('corrupt'));
      bytes.set(c, off);
      off += c.length;
    }
    if (off !== f.size) return this.finish(h.rid, new BlobError('corrupt'));
    this.finish(h.rid, { bytes, mime: f.mime });
  }

  peerGone(peer: string): void {
    for (const [rid, f] of this.fetches)
      if (f.from === peer) this.finish(rid, new BlobError('unreachable'));
  }

  close(): void {
    for (const rid of [...this.fetches.keys()])
      this.finish(rid, new BlobError('unreachable'));
  }

  // --- internals ---

  private refsOf(key: object, value: unknown): Map<string, BlobRef> {
    let refs = this.scanned.get(key);
    if (!refs) {
      // Cheap pre-check on the encoding the transport makes anyway.
      refs =
        'data' in key || 'docs' in key
          ? encode(key as MeshMessage).includes('"$blob"')
            ? collectBlobRefs(value)
            : new Map()
          : collectBlobRefs(value);
      this.scanned.set(key, refs);
    }
    return refs;
  }

  private allow(peer: string, hash: string, a: Access): void {
    let byHash = this.access.get(peer);
    if (!byHash) this.access.set(peer, (byHash = new Map()));
    const now = this.host.now();
    const list = (byHash.get(hash) ?? []).filter(
      (x) =>
        (x.expiresAt === undefined || x.expiresAt > now) &&
        !(a.doc && x.doc?.rtype === a.doc.rtype && x.doc.id === a.doc.id)
    );
    list.push(a);
    byHash.set(hash, list.slice(-16));
  }

  private mayFetch(peer: string, hash: string): boolean {
    const list = this.access.get(peer)?.get(hash);
    if (!list) return false;
    const now = this.host.now();
    return list.some((a) =>
      a.doc
        ? this.host.canRead(peer, a.doc.rtype, a.doc.id)
        : (a.expiresAt ?? 0) > now
    );
  }

  private serve(peer: string, rid: string, blob: StoredBlob): void {
    const n = Math.max(1, Math.ceil(blob.bytes.length / BLOB_CHUNK_BYTES));
    for (let i = 0; i < n; i++) {
      const header: BlobChunkHeader = {
        t: 'blob_chunk',
        rid,
        i,
        n,
        size: blob.bytes.length,
        mime: blob.mime,
      };
      const payload = blob.bytes.subarray(
        i * BLOB_CHUNK_BYTES,
        (i + 1) * BLOB_CHUNK_BYTES
      );
      if (!this.host.sendBinary(peer, encodeFrame(header, payload))) {
        this.host.send(peer, { t: 'blob_err', rid, reason: 'unsupported' });
        return;
      }
    }
  }

  private candidates(hash: string): string[] {
    const out: string[] = [];
    for (const p of [...(this.sources.get(hash) ?? [])].reverse())
      if (!out.includes(p)) out.push(p);
    const up = this.host.upstream();
    if (up && !out.includes(up)) out.push(up);
    return out.filter((p) => p !== this.host.id && this.host.linked(p));
  }

  private async fetchFromSources(hash: string): Promise<StoredBlob> {
    let last: Error = new BlobError(
      'unreachable',
      `no source for blob ${hash}`
    );
    for (const from of this.candidates(hash)) {
      try {
        const blob = await this.fetchFrom(from, hash);
        if ((await sha256Hex(blob.bytes)) !== hash)
          throw new BlobError(
            'corrupt',
            `blob ${hash} from ${from} failed its hash check`
          );
        this.store.put(hash, blob, DEFAULT_BLOB_TTL_MS);
        return blob;
      } catch (e) {
        last = e as Error;
      }
    }
    throw last;
  }

  private fetchFrom(from: string, hash: string): Promise<StoredBlob> {
    return new Promise((resolve, reject) => {
      const rid = this.host.uuid();
      this.fetches.set(rid, {
        hash,
        from,
        chunks: [],
        got: 0,
        n: 0,
        size: 0,
        mime: '',
        timer: this.idleTimer(rid),
        done: (r) => (r instanceof Error ? reject(r) : resolve(r)),
      });
      this.host.send(from, { t: 'blob_get', rid, hash });
    });
  }

  private idleTimer(rid: string): ReturnType<typeof setTimeout> {
    return setTimeout(
      () => this.finish(rid, new BlobError('timeout')),
      BLOB_IDLE_TIMEOUT_MS
    );
  }

  private finish(rid: string, r: StoredBlob | Error): void {
    const f = this.fetches.get(rid);
    if (!f) return;
    this.fetches.delete(rid);
    clearTimeout(f.timer);
    f.done(r);
  }
}
