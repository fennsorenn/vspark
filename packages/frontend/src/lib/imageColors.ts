/**
 * Colours taken from an image (an album cover, an avatar), for looks: the
 * `ImageColors` template helper. Worked out in the browser from a small copy
 * of the image; an image from another site needs to allow it (CORS) — Spotify
 * covers and Twitch avatars do — else there are no colours and the look's CSS
 * falls back to its own.
 *
 * `loadPictureColors` gives a picture's colours for a colour source (the
 * theme's colours from a picture, @vspark/shared/colorSchemes).
 */
import { pictureColors, type PictureColor } from '@vspark/shared/looks';

/** What an image's colours come to. All colours are `#rrggbb`. */
export interface ImageColorSet {
  /** The colour most of the image has. */
  background: string;
  /** A lively colour from the image that stands out on `background`. */
  accent: string;
  /** Readable text on `background` (near white or near black). */
  text: string;
  /** Readable text on `accent`. */
  accentText: string;
  /** Whether `background` is dark. */
  dark: boolean;
}

type Rgb = [number, number, number];

const hex = ([r, g, b]: Rgb) =>
  '#' +
  [r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('');

/** Relative luminance (WCAG). */
function luminance([r, g, b]: Rgb): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [
    number,
    number,
  ];
  return (x + 0.05) / (y + 0.05);
}

function toHsl([r, g, b]: Rgb): Rgb {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === R
      ? (G - B) / d + (G < B ? 6 : 0)
      : max === G
        ? (B - R) / d + 2
        : (R - G) / d + 4;
  return [h / 6, s, l];
}

function fromHsl([h, s, l]: Rgb): Rgb {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [17, 17, 17];
const readableOn = (bg: Rgb): Rgb =>
  contrast(WHITE, bg) >= contrast(INK, bg) ? WHITE : INK;

/** Moves `c`'s lightness away from `bg` until the two contrast by `min`. */
function standOut(c: Rgb, bg: Rgb, min: number): Rgb {
  const [h, s, l0] = toHsl(c);
  const up = luminance(bg) < 0.25;
  let out = c;
  for (
    let l = l0;
    contrast(out, bg) < min && l >= 0 && l <= 1;
    l += up ? 0.04 : -0.04
  )
    out = fromHsl([h, s, l]);
  return out;
}

/** The colours of an image from its RGBA pixels (`ImageData.data`). Null
 *  when there are no visible pixels. */
export function paletteOf(px: ArrayLike<number>): ImageColorSet | null {
  // Group the pixels into coarse colour boxes (3 bits a channel).
  const boxes = new Map<
    number,
    { n: number; r: number; g: number; b: number }
  >();
  let total = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3]! < 128) continue;
    const [r, g, b] = [px[i]!, px[i + 1]!, px[i + 2]!];
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const box = boxes.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    box.n++;
    box.r += r;
    box.g += g;
    box.b += b;
    boxes.set(k, box);
    total++;
  }
  if (!total) return null;
  const list = [...boxes.values()]
    .map((x) => ({
      share: x.n / total,
      rgb: [x.r / x.n, x.g / x.n, x.b / x.n] as Rgb,
    }))
    .sort((a, b) => b.share - a.share);
  const bg = list[0]!.rgb;

  // The accent: the most colourful box of some size, not too dark or light,
  // and not the background's own colour.
  let accent: Rgb | null = null;
  let best = 0;
  for (const { share, rgb } of list) {
    if (share < 0.01) break;
    const [, s, l] = toHsl(rgb);
    const score =
      s * Math.max(0, 1 - Math.abs(l - 0.55) * 1.6) * Math.sqrt(share);
    if (s > 0.25 && score > best && contrast(rgb, bg) > 1.4) {
      best = score;
      accent = rgb;
    }
  }
  if (!accent) {
    // A grey or one-colour image: the background's colour, brighter or darker.
    const [h, s, l] = toHsl(bg);
    accent = fromHsl([h, Math.min(1, s * 1.3), l < 0.5 ? 0.7 : 0.3]);
  }
  accent = standOut(accent, bg, 3);
  return {
    background: hex(bg),
    accent: hex(accent),
    text: hex(readableOn(bg)),
    accentText: hex(readableOn(accent)),
    dark: luminance(bg) < 0.2,
  };
}

/** The image is drawn this small before its colours are counted. */
const SAMPLE = 48;
const CACHE_MAX = 64;
const cache = new Map<string, Promise<ImageColorSet | null>>();
const known = new Map<string, ImageColorSet | null>();

/** The colours already worked out for `src`; undefined while not known yet. */
export function knownImageColors(
  src: string
): ImageColorSet | null | undefined {
  return known.get(src);
}

/** The colours of the image at `src` (cached by address). Null when it can't
 *  be read — not loading, or another site's image without CORS. */
export function loadImageColors(src: string): Promise<ImageColorSet | null> {
  const hit = cache.get(src);
  if (hit) return hit;
  const p = readPixels(src).then(
    (px) => (px ? paletteOf(px) : null),
    () => null
  );
  void p.then((c) => {
    known.set(src, c);
    if (known.size > CACHE_MAX) known.delete(known.keys().next().value!);
  });
  cache.set(src, p);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return p;
}

const pictures = new Map<string, Promise<PictureColor[] | null>>();
const knownPictures = new Map<string, PictureColor[] | null>();

/** A picture's colours as a colour source reads them; undefined while not
 *  known yet. */
export function knownPictureColors(
  src: string
): PictureColor[] | null | undefined {
  return knownPictures.get(src);
}

/** A picture's colours (cached by address); null when it can't be read or
 *  shows nothing. */
export function loadPictureColors(src: string): Promise<PictureColor[] | null> {
  const hit = pictures.get(src);
  if (hit) return hit;
  const p = readPixels(src).then(
    (px) => {
      const c = px ? pictureColors(px) : [];
      return c.length ? c : null;
    },
    () => null
  );
  void p.then((c) => {
    knownPictures.set(src, c);
    if (knownPictures.size > CACHE_MAX)
      knownPictures.delete(knownPictures.keys().next().value!);
  });
  pictures.set(src, p);
  if (pictures.size > CACHE_MAX) pictures.delete(pictures.keys().next().value!);
  return p;
}

function readPixels(src: string): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || typeof document === 'undefined')
      return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE;
        canvas.height = SAMPLE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
        resolve(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data);
      } catch {
        resolve(null); // a tainted canvas: the site doesn't allow it
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** The CSS variables `ImageColors` sets. */
export function imageColorVars(
  c: ImageColorSet | null
): Record<string, string> {
  if (!c) return {};
  return {
    '--img-background': c.background,
    '--img-accent': c.accent,
    '--img-text': c.text,
    '--img-accent-text': c.accentText,
  };
}
