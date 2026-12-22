/**
 * The texture side of the 3D feed node (`Viewport.FeedCanvasNode`): a canvas +
 * CanvasTexture, a hidden React host the feed template renders into, and the
 * re-capture that rasterises the host onto the canvas when its DOM changes
 * (lib/feedRaster.ts). The caller drives captures from its frame loop with
 * `recaptureRef.current?.tick(now)`.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import * as THREE from 'three';
import type { CompiledTemplate } from '../../lib/feedTemplate';
import {
  createFeedHost,
  createRecapture,
  feedElement,
  rasterizeFeedHost,
  scopedFeedCss,
  watchFeedHost,
  type Recapture,
} from '../../lib/feedRaster';

/** Shortest time between two captures of a 3D feed (ms) — the tick of the
 *  feed time helpers. */
const FEED_RECAPTURE_MS = 250;

/** Canvas pixels per scene unit of the feed plane. */
const FEED_PX_PER_UNIT = 256;

export function useFeedCanvasTexture(opts: {
  /** Plane size in scene units. */
  planeW: number;
  planeH: number;
  scopeId: string;
  compiled: CompiledTemplate;
  template: string;
  css: string;
  channels: Record<string, unknown>;
  color?: string;
  fontSize?: number;
  padding?: number;
  /** The look's custom properties and data attributes for the host. */
  style: CSSProperties;
  data: Record<string, string>;
}): {
  texture: THREE.CanvasTexture | null;
  recaptureRef: React.MutableRefObject<Recapture | null>;
} {
  const { planeW, planeH, scopeId, compiled, template, css, channels } = opts;
  const recaptureRef = useRef<Recapture | null>(null);
  // The host and its React root, as state so a new pair (after a resize)
  // re-runs the render effect below.
  const [target, setTarget] = useState<{
    host: HTMLDivElement;
    root: Root;
  } | null>(null);
  const [texture, setTexture] = useState<THREE.CanvasTexture | null>(null);

  // Canvas + texture + hidden React host, per size. Re-captures mutate the
  // canvas in place so the CanvasTexture identity stays stable.
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(planeW * FEED_PX_PER_UNIT));
    canvas.height = Math.max(1, Math.round(planeH * FEED_PX_PER_UNIT));
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    setTexture(tex);

    const host = createFeedHost({
      width: canvas.width,
      height: canvas.height,
      scopeId,
      style: { lineHeight: '1.2', wordBreak: 'break-word' },
    });
    const root = createRoot(host);
    setTarget({ host, root });

    // Capture whenever the hidden DOM changes — new inputs, but also the time
    // helpers (Countdown / Progress tick every 250 ms) and State holds, which
    // change it on their own. Captures start from the caller's frame loop, so
    // none starts while the page renders no frames (off-air cap). The capture
    // work itself runs outside the frame budget's timing, so createRecapture
    // spaces captures by their measured duration as well as by
    // FEED_RECAPTURE_MS, one at a time.
    let disposed = false;
    const recapture = createRecapture({
      minIntervalMs: FEED_RECAPTURE_MS,
      capture: async () => {
        // skipFonts: system fonts render natively in foreignObject.
        const rendered = await rasterizeFeedHost(host, {
          width: canvas.width,
          height: canvas.height,
          pixelRatio: 1,
          skipFonts: true,
        });
        if (disposed) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(rendered, 0, 0);
        tex.needsUpdate = true;
      },
    });
    recaptureRef.current = recapture;
    const unwatch = watchFeedHost(host, () => recapture.markDirty());

    return () => {
      disposed = true;
      unwatch();
      recapture.dispose();
      recaptureRef.current = null;
      // Defer unmount: React forbids unmounting a root synchronously from within
      // a commit/cleanup phase.
      queueMicrotask(() => root.unmount());
      host.remove();
      tex.dispose();
    };
  }, [planeW, planeH, scopeId]);

  // Render the template into the hidden host whenever the host, data,
  // template or styling changes; the DOM change schedules a capture. Async
  // because the CSS asset inlining is.
  const { color, fontSize, padding, style, data } = opts;
  useEffect(() => {
    if (!target) return;
    const { host, root } = target;
    let cancelled = false;

    host.style.color = color ?? '#ffffff';
    host.style.fontSize = `${fontSize ?? 28}px`;
    host.style.padding = `${padding ?? 16}px`;
    // The look's values as custom properties on the host (the scope root).
    for (const prop of Array.from(host.style))
      if (prop.startsWith('--') && !(prop in style))
        host.style.removeProperty(prop);
    for (const [k, v] of Object.entries(style))
      host.style.setProperty(k, String(v));
    for (const a of Array.from(host.attributes))
      if (a.name.startsWith('data-') && a.name !== 'data-feed-scope')
        host.removeAttribute(a.name);
    for (const [k, v] of Object.entries(data)) host.setAttribute(k, v);

    const draw = async () => {
      // Inlining is cached, so this is cheap on re-renders.
      const scopedCss = await scopedFeedCss(css, scopeId);
      if (cancelled) return;
      // A bad template renders as nothing (FeedContent swallows the throw) and
      // retries on the next update.
      flushSync(() => {
        root.render(feedElement({ compiled, template, channels, scopedCss }));
      });
    };
    void draw();
    return () => {
      cancelled = true;
    };
  }, [
    target,
    channels,
    compiled,
    template,
    css,
    scopeId,
    color,
    fontSize,
    padding,
    style,
    data,
  ]);

  return { texture, recaptureRef };
}
