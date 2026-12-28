/**
 * Compose canvas zoom and pan maths (COMP-4/5). The stage is drawn at a
 * scale: the fit scale (letterbox scale-to-fit, follows the panel size) or a
 * manual zoom (an absolute scale: 1 = one canonical px per screen px), and
 * shifted by a pan offset in screen px from the canvas centre. Zoom and pan
 * are view state: not stored, and reset to Fit when the compose scene changes
 * (decision 34).
 */

/** Steps the − / + buttons walk (decision 34: a fixed ladder, 10…200 %). */
export const ZOOM_LADDER = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2];
export const ZOOM_MIN = ZOOM_LADDER[0]!;
export const ZOOM_MAX = ZOOM_LADDER[ZOOM_LADDER.length - 1]!;

export interface Pan {
  x: number;
  y: number;
}

export const NO_PAN: Pan = { x: 0, y: 0 };

/** The scale that fits a `canonW` × `canonH` stage into the container. */
export function fitScale(
  containerW: number,
  containerH: number,
  canonW: number,
  canonH: number
): number {
  if (containerW <= 0 || containerH <= 0 || canonW <= 0 || canonH <= 0)
    return 1;
  return Math.min(containerW / canonW, containerH / canonH);
}

/** Clamp a manual zoom to the ladder's range, widened to include the fit
 *  scale when that lies outside it (a small scene in a large panel fits above
 *  200 %, a 4K scene in a narrow panel below 10 %), so zooming never jumps
 *  past the fit scale or moves the wrong way. */
export function clampZoom(s: number, fit?: number): number {
  const lo = fit === undefined ? ZOOM_MIN : Math.min(ZOOM_MIN, fit);
  const hi = fit === undefined ? ZOOM_MAX : Math.max(ZOOM_MAX, fit);
  return Math.min(hi, Math.max(lo, s));
}

/** The next ladder step above (`dir` 1) or below (-1) the scale `s`. From a
 *  scale between two steps (the fit scale, or after wheel zooming) it goes to
 *  the neighbouring step, not two away. Past the end of the ladder (a fit
 *  scale above 200 % or below 10 %) it stays where it is. */
export function nextZoomStep(s: number, dir: 1 | -1): number {
  const eps = 0.005;
  if (dir > 0) {
    const up = ZOOM_LADDER.find((z) => z > s + eps);
    return up ?? Math.max(s, ZOOM_MAX);
  }
  const down = [...ZOOM_LADDER].reverse().find((z) => z < s - eps);
  return down ?? Math.min(s, ZOOM_MIN);
}

/** The scale after one wheel event: smooth, so a trackpad's many small
 *  deltas zoom gently and a mouse notch (about 100 px) zooms about 20 %.
 *  `deltaMode` 1 (lines, Firefox) counts a line as 16 px. `fit` widens the
 *  clamp (see {@link clampZoom}). */
export function wheelZoom(
  s: number,
  deltaY: number,
  deltaMode = 0,
  fit?: number
): number {
  const px =
    deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return clampZoom(s * Math.exp(-px * 0.002), fit);
}

/** The pan that keeps the canvas point under `at` (screen px relative to the
 *  canvas centre) in place while the scale goes from `s` to `next`. With `at`
 *  at the centre (0, 0) the stage scales around the canvas centre. */
export function zoomAround(pan: Pan, s: number, next: number, at: Pan): Pan {
  if (s <= 0) return pan;
  const k = next / s;
  return { x: at.x - (at.x - pan.x) * k, y: at.y - (at.y - pan.y) * k };
}

/** Keep at least `margin` screen px of the stage inside the canvas, so a pan
 *  can't lose the stage off-screen. */
export function clampPan(
  pan: Pan,
  s: number,
  canonW: number,
  canonH: number,
  containerW: number,
  containerH: number,
  margin = 32
): Pan {
  const limX = Math.max(0, containerW / 2 + (canonW * s) / 2 - margin);
  const limY = Math.max(0, containerH / 2 + (canonH * s) / 2 - margin);
  return {
    x: Math.min(limX, Math.max(-limX, pan.x)),
    y: Math.min(limY, Math.max(-limY, pan.y)),
  };
}

/** The zoom label: the real stage scale as a whole percentage. */
export function zoomPercent(s: number): number {
  return Math.round(s * 100);
}
