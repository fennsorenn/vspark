/**
 * Shared canvas sources: one canvas per source per page, drawn once and shown
 * by every R3F canvas that needs it. A 3D feed shown in the editor viewport and
 * in two camera views is rasterised once, not three times
 * (components/editor/feedCanvasTexture.ts).
 *
 * A source owns a 2D canvas and redraws it in place; it tells its subscribers
 * after each redraw. Each WebGL canvas showing it makes its own THREE texture
 * of that canvas and uploads it on each change. Sources are held by key and
 * counted: the first {@link acquireCanvasSource} for a key creates the source,
 * the last release disposes it.
 *
 * Tick-driven sources (the feed rasteriser) redraw from the page's frame loop
 * through {@link tickCanvasSource}, which skips them while the page is off air
 * (video/offAir.ts → frameBudget's frame cap). A change made while off air
 * stays pending and is drawn on the first tick back on air.
 *
 * The interface is meant for other kinds of sources too — the user plans a
 * compose-scene display (a compose scene shown on a plane in 3D) as one; a
 * source that draws on its own needs no `tick`.
 */
import { frameCapped } from '../components/frameBudget';

export interface CanvasSource {
  /** The canvas the source draws into; the same element for its lifetime. */
  readonly canvas: HTMLCanvasElement;
  /** Call `onChange` after each redraw of {@link canvas}. Returns a function
   *  that stops the calls. */
  subscribe(onChange: () => void): () => void;
  /** A frame of the page's loop (`now` in performance.now() ms). Sources that
   *  draw on frames start a redraw here; others leave it out. */
  tick?(now: number): void;
  /** Free the canvas and whatever draws it. Called by the registry when the
   *  last holder releases the source. */
  dispose(): void;
}

interface Held {
  source: CanvasSource;
  count: number;
}

const held = new Map<string, Held>();

/**
 * Hold the source for `key`, creating it with `create` if nobody holds it yet.
 * The key names the content: holders with the same key get the same canvas, so
 * it has to include everything that makes the content differ (for a 3D feed:
 * the node, its size, and whether editor-only demo data is shown). Call
 * `release` once when done; the last release disposes the source.
 */
export function acquireCanvasSource<S extends CanvasSource>(
  key: string,
  create: () => S
): { source: S; release: () => void } {
  let entry = held.get(key);
  if (!entry) {
    entry = { source: create(), count: 0 };
    held.set(key, entry);
  }
  entry.count++;
  const mine = entry;
  let released = false;
  return {
    source: mine.source as S,
    release: () => {
      if (released) return;
      released = true;
      mine.count--;
      if (mine.count > 0) return;
      if (held.get(key) === mine) held.delete(key);
      mine.source.dispose();
    },
  };
}

/** Tick `source` from a frame loop, unless the page is off air. */
export function tickCanvasSource(source: CanvasSource, now: number): void {
  if (frameCapped()) return;
  source.tick?.(now);
}
