/**
 * Picture colours on the backend: the colours of a picture (a song's cover,
 * a picture a plugin's source names) as colour sets read them, so colour sets
 * can be resolved here too (user decision 2026-12-22: the backend resolves
 * colours itself, decoding pictures with sharp).
 *
 * sharp is a native addon, staged into releases like the global keyboard hook
 * (scripts/stageSharp.mjs) and loaded with a guarded import: when it can't be
 * loaded, pictures have no colours (a set then uses its fallback) and the
 * reason is logged once. The colours come from the same shared
 * `pictureColors()` the browser uses, over the same 48×48 sample.
 */
import { pictureColors, type PictureColor } from '@vspark/shared/looks';

/** The picture is scaled to this square before its colours are counted
 *  (the browser's sample size, packages/frontend/src/lib/imageColors.ts). */
export const PICTURE_SAMPLE = 48;
/** Larger downloads are not read. */
const MAX_BYTES = 16 * 1024 * 1024;
/** Pictures larger than this many pixels are not decoded. */
const MAX_PIXELS = 50_000_000;
const FETCH_TIMEOUT_MS = 10_000;
const CACHE_MAX = 64;

/** sharp's function (its module's default export). */
type SharpModule = (typeof import('sharp'))['default'];
let sharpLoad: Promise<SharpModule | null> | null = null;

const loadSharpModule = async (): Promise<SharpModule> => {
  // Loaded as CommonJS (the bundle) or ESM (tsx): the function is the
  // module itself or its default export.
  const m: unknown = await import('sharp');
  const f = typeof m === 'function' ? m : (m as { default?: unknown }).default;
  if (typeof f !== 'function') throw new Error('sharp has no entry');
  return f as unknown as SharpModule;
};

/** sharp, or null when it can't be loaded (reported once). */
export function loadSharp(
  load: () => Promise<SharpModule> = loadSharpModule
): Promise<SharpModule | null> {
  sharpLoad ??= load().catch((e: unknown) => {
    console.warn(
      `[pictures] sharp could not be loaded; pictures give no colours: ${
        e instanceof Error ? e.message : String(e)
      }`
    );
    return null;
  });
  return sharpLoad;
}

/** For tests: forget the loaded module and the cache. */
export function resetPictureColours(): void {
  sharpLoad = null;
  cache.clear();
  known.clear();
}

/** The colours of a picture's bytes (any format sharp reads: JPEG, PNG,
 *  WebP, AVIF, GIF, SVG, …); null when it can't be read or shows nothing. */
export async function pictureColoursOfBytes(
  bytes: Uint8Array
): Promise<PictureColor[] | null> {
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    const px = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
      .resize(PICTURE_SAMPLE, PICTURE_SAMPLE, { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer();
    const c = pictureColors(px);
    return c.length ? c : null;
  } catch {
    return null;
  }
}

/** The bytes at `src`: an http(s) address or a `data:` URL. Null for
 *  anything else, a failed or too large download. */
export async function readPicture(src: string): Promise<Uint8Array | null> {
  if (src.startsWith('data:')) {
    const comma = src.indexOf(',');
    if (comma < 0) return null;
    const meta = src.slice(5, comma);
    const body = src.slice(comma + 1);
    const bytes = meta.endsWith(';base64')
      ? Buffer.from(body, 'base64')
      : Buffer.from(decodeURIComponent(body), 'utf8');
    return bytes.length <= MAX_BYTES ? bytes : null;
  }
  if (!/^https?:\/\//i.test(src)) return null;
  try {
    const res = await fetch(src, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_BYTES) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length <= MAX_BYTES ? buf : null;
  } catch {
    return null;
  }
}

const cache = new Map<string, Promise<PictureColor[] | null>>();
const known = new Map<string, PictureColor[] | null>();

/** The colours of the picture at `src` when already worked out; undefined
 *  while unknown (call `pictureColoursOf` to work them out). */
export function knownPictureColours(
  src: string
): PictureColor[] | null | undefined {
  return known.get(src);
}

/** The colours of the picture at `src` (cached by address, the latest
 *  CACHE_MAX); null when it can't be read or shows nothing. */
export function pictureColoursOf(src: string): Promise<PictureColor[] | null> {
  const hit = cache.get(src);
  if (hit) return hit;
  const p = readPicture(src)
    .then((b) => (b ? pictureColoursOfBytes(b) : null))
    .then((c) => {
      known.set(src, c);
      if (known.size > CACHE_MAX) known.delete(known.keys().next().value!);
      return c;
    });
  cache.set(src, p);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return p;
}
