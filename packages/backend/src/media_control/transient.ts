/**
 * Transient audio: bytes the backend holds in memory for a short while so the
 * project's tabs can fetch and play them once — generated audio that is not a
 * collection asset (a plugin's text-to-speech output, via `ctx.media.play`).
 *
 * Served at `GET /api/media/transient/<id>` under the same local-access guard as
 * `/uploads`. The mesh carries only that URL (in a `sound_cue`), never the bytes.
 * Entries expire after `ttlMs` — long enough for every tab to fetch the audio
 * and for a late `stop` to still make sense, short enough not to pile up.
 */
import { randomUUID } from 'node:crypto';

export interface TransientEntry {
  data: Buffer;
  mime: string;
  expiresAt: number;
}

/** Default lifetime: 10 minutes after the last put. */
export const TRANSIENT_TTL_MS = 10 * 60 * 1000;
/** Upper bound for one entry; bigger audio belongs in the collection. */
export const TRANSIENT_MAX_BYTES = 50 * 1024 * 1024;

export class TransientAudioStore {
  private entries = new Map<string, TransientEntry>();

  constructor(private now: () => number = Date.now) {}

  /** Store bytes; returns the id, or throws when too large / not audio. */
  put(data: Buffer, mime: string, ttlMs = TRANSIENT_TTL_MS): string {
    if (!Buffer.isBuffer(data) || data.length === 0)
      throw new Error('transient audio: empty data');
    if (data.length > TRANSIENT_MAX_BYTES)
      throw new Error(
        `transient audio: larger than ${TRANSIENT_MAX_BYTES} bytes`
      );
    if (!/^audio\/[\w.+-]+$/.test(mime))
      throw new Error(`transient audio: not an audio type: ${mime}`);
    this.sweep();
    const id = randomUUID();
    this.entries.set(id, { data, mime, expiresAt: this.now() + ttlMs });
    return id;
  }

  get(id: string): TransientEntry | undefined {
    const e = this.entries.get(id);
    if (!e) return undefined;
    if (e.expiresAt <= this.now()) {
      this.entries.delete(id);
      return undefined;
    }
    return e;
  }

  delete(id: string): void {
    this.entries.delete(id);
  }

  get size(): number {
    return this.entries.size;
  }

  /** Drop expired entries (called on every put). */
  sweep(): void {
    const t = this.now();
    for (const [id, e] of this.entries)
      if (e.expiresAt <= t) this.entries.delete(id);
  }
}

export const transientAudio = new TransientAudioStore();

/** The URL a tab fetches a transient entry from. */
export function transientUrl(id: string): string {
  return `/api/media/transient/${id}`;
}
