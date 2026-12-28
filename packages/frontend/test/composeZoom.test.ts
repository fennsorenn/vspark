/**
 * Compose canvas zoom and pan maths (COMP-4/5): the − / + ladder, smooth
 * Alt+wheel zoom, zooming around a point, and the pan clamp.
 */
import { describe, expect, it } from 'vitest';
import {
  ZOOM_MAX,
  ZOOM_MIN,
  clampPan,
  clampZoom,
  fitScale,
  nextZoomStep,
  wheelZoom,
  zoomAround,
  zoomPercent,
} from '../src/components/editor/composeZoom';

describe('compose zoom maths', () => {
  it('fits the stage into the container (letterbox)', () => {
    expect(fitScale(960, 1000, 1920, 1080)).toBe(0.5);
    expect(fitScale(2000, 540, 1920, 1080)).toBe(0.5);
    expect(fitScale(0, 100, 1920, 1080)).toBe(1);
  });

  it('steps along the ladder, from a fit scale to the neighbouring step', () => {
    expect(nextZoomStep(0.5, 1)).toBe(0.67);
    expect(nextZoomStep(0.5, -1)).toBe(0.33);
    // Fit at 40 %: + goes to 50 %, − to 33 %.
    expect(nextZoomStep(0.4, 1)).toBe(0.5);
    expect(nextZoomStep(0.4, -1)).toBe(0.33);
    // Clamped at both ends.
    expect(nextZoomStep(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(nextZoomStep(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
  });

  it('wheel zooms smoothly: up zooms in, down zooms out, clamped', () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1);
    expect(wheelZoom(1, 100)).toBeLessThan(1);
    expect(wheelZoom(1, 100)).toBeCloseTo(Math.exp(-0.2));
    // Lines (Firefox) count as 16 px each.
    expect(wheelZoom(1, 3, 1)).toBeCloseTo(wheelZoom(1, 48));
    expect(wheelZoom(1.9, -10000)).toBe(ZOOM_MAX);
    expect(wheelZoom(0.2, 10000)).toBe(ZOOM_MIN);
  });

  it('never zooms the wrong way from a fit scale above 200 %', () => {
    // A 640×360 scene in a large panel fits at 300 %.
    const fit = 3;
    expect(nextZoomStep(fit, 1)).toBe(fit);
    expect(nextZoomStep(fit, -1)).toBe(ZOOM_MAX);
    expect(clampZoom(fit, fit)).toBe(fit);
    // Alt+wheel moves a little from the fit scale, not to 200 %.
    expect(wheelZoom(fit, -100, 0, fit)).toBe(fit);
    expect(wheelZoom(fit, 10, 0, fit)).toBeLessThan(fit);
    expect(wheelZoom(fit, 10, 0, fit)).toBeGreaterThan(2.9);
    // Without a fit scale the ladder's range still applies.
    expect(clampZoom(3)).toBe(ZOOM_MAX);
  });

  it('never jumps to 10 % from a fit scale below it', () => {
    // A 4K scene in a narrow panel fits at 5 %.
    const fit = 0.05;
    expect(nextZoomStep(fit, -1)).toBe(fit);
    expect(nextZoomStep(fit, 1)).toBe(ZOOM_MIN);
    expect(clampZoom(fit, fit)).toBe(fit);
    expect(wheelZoom(fit, 100, 0, fit)).toBe(fit);
    expect(wheelZoom(fit, -10, 0, fit)).toBeGreaterThan(fit);
    expect(wheelZoom(fit, -10, 0, fit)).toBeLessThan(0.06);
  });

  it('keeps the point under the pointer in place while zooming', () => {
    const pan = { x: 10, y: -20 };
    const at = { x: 100, y: 50 };
    const s = 0.5;
    const next = 1;
    const p = zoomAround(pan, s, next, at);
    // The canonical offset from the stage centre under `at` is unchanged.
    expect((at.x - p.x) / next).toBeCloseTo((at.x - pan.x) / s);
    expect((at.y - p.y) / next).toBeCloseTo((at.y - pan.y) / s);
    // Around the canvas centre, the pan just scales.
    expect(zoomAround(pan, 0.5, 1, { x: 0, y: 0 })).toEqual({ x: 20, y: -40 });
  });

  it('keeps some of the stage inside the canvas when panning', () => {
    // 1920×1080 at 50 % = 960×540 in an 800×600 canvas: x up to 400+480-32.
    expect(clampPan({ x: 5000, y: -5000 }, 0.5, 1920, 1080, 800, 600)).toEqual({
      x: 848,
      y: -538,
    });
    expect(clampPan({ x: 12, y: 7 }, 0.5, 1920, 1080, 800, 600)).toEqual({
      x: 12,
      y: 7,
    });
  });

  it('labels the real stage scale', () => {
    expect(zoomPercent(0.4166)).toBe(42);
    expect(zoomPercent(1)).toBe(100);
  });
});
