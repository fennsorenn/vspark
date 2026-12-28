/**
 * Remembered places (position, and size for resizable ones) of the floating
 * windows, in this browser's localStorage.
 *
 * **Decided** (user, 2026-12-28, plan D65): a window's place is remembered
 * per browser in localStorage, not per project, the same rule as folds.
 *
 * As built (implementation choices): one entry per window id under
 * `vspark.windows`. A place is written when a drag or resize ends; pulling a
 * window back onto a smaller screen (`clampPlace`) does not overwrite it, so
 * the window returns to where it was on the larger screen.
 */

const KEY = 'vspark.windows';

export interface WindowPlace {
  x: number;
  y: number;
  /** Only for resizable windows. */
  w?: number;
  h?: number;
}

let cache: Record<string, WindowPlace> | null = null;

function isPlace(v: unknown): v is WindowPlace {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  return (
    num(p.x) &&
    num(p.y) &&
    (p.w === undefined || num(p.w)) &&
    (p.h === undefined || num(p.h))
  );
}

function all(): Record<string, WindowPlace> {
  if (cache) return cache;
  const out: Record<string, WindowPlace> = {};
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v))
      for (const [k, p] of Object.entries(v)) if (isPlace(p)) out[k] = p;
  } catch {
    /* unreadable: start fresh */
  }
  return (cache = out);
}

/** The remembered place of window `id`, if any. */
export function windowPlace(id: string): WindowPlace | undefined {
  return all()[id];
}

/** Remember the place of window `id`. */
export function setWindowPlace(id: string, place: WindowPlace): void {
  cache = { ...all(), [id]: place };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* storage unavailable or full: the place just isn't remembered */
  }
}

/**
 * Keep a window of size `w`×`h` inside a `vw`×`vh` viewport: the whole window
 * when it fits, else its top-left corner (and so its title bar) stays on
 * screen. A size larger than the viewport is shrunk to it, but not below
 * `minW`/`minH`.
 */
export function clampPlace(
  place: WindowPlace,
  w: number,
  h: number,
  vw: number,
  vh: number,
  minW = 0,
  minH = 0
): WindowPlace {
  const out: WindowPlace = { ...place };
  if (place.w !== undefined) out.w = Math.max(minW, Math.min(place.w, vw));
  if (place.h !== undefined) out.h = Math.max(minH, Math.min(place.h, vh));
  const ww = out.w ?? w;
  const hh = out.h ?? h;
  out.x = Math.min(Math.max(0, place.x), Math.max(0, vw - ww));
  out.y = Math.min(Math.max(0, place.y), Math.max(0, vh - hh));
  return out;
}

/** Tests: forget the cached places (after clearing localStorage). */
export function resetWindowPlacesForTests(): void {
  cache = null;
}
