/**
 * The texture side of the 3D feed node (`Viewport.FeedCanvasNode`).
 *
 * The feed's hidden React host, its rasteriser (lib/feedRaster.ts) and the
 * canvas it draws into are one shared canvas source per feed per page
 * (lib/canvasSources.ts, {@link createFeedCanvasSource}): every R3F canvas
 * showing the feed holds the same source, so a feed in the editor viewport and
 * in two camera views is rasterised once per change. Each holder makes its own
 * CanvasTexture of the shared canvas (one per WebGL context) and flags it for
 * upload when the source redraws.
 *
 * The caller drives captures from its frame loop with
 * `tickCanvasSource(source, now)`, which skips them while the page is off air.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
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
} from '../../lib/feedRaster';
import {
  acquireCanvasSource,
  type CanvasSource,
} from '../../lib/canvasSources';

/** Shortest time between two captures of a 3D feed (ms) — the tick of the
 *  feed time helpers. */
const FEED_RECAPTURE_MS = 250;

/** Canvas pixels per scene unit of the feed plane. */
const FEED_PX_PER_UNIT = 256;

/** What a feed renders: the template, its data and the host's styling. */
export interface FeedContent {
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
}

export interface FeedCanvasSource extends CanvasSource {
  /** Render `content` into the hidden host. A DOM change schedules a capture
   *  on a later tick. The latest call wins. */
  setContent(content: FeedContent): void;
  tick(now: number): void;
}

/**
 * The look's styling and data attributes on the host (the scope root). Only
 * values that differ are written or removed, so pushing equal content leaves
 * the host unchanged and its MutationObserver (watchFeedHost) sees nothing.
 * `written` holds the style values as last written: the browser serialises
 * some (a hex colour reads back as rgb()), so they are compared as given.
 */
function applyHostLook(
  host: HTMLElement,
  written: Map<string, string>,
  content: Pick<
    FeedContent,
    'color' | 'fontSize' | 'padding' | 'style' | 'data'
  >
): void {
  const { color, fontSize, padding, style, data } = content;
  const setStyle = (prop: string, value: string) => {
    if (written.get(prop) === value) return;
    written.set(prop, value);
    host.style.setProperty(prop, value);
  };
  setStyle('color', color ?? '#ffffff');
  setStyle('font-size', `${fontSize ?? 28}px`);
  setStyle('padding', `${padding ?? 16}px`);
  // The look's values as custom properties on the host.
  for (const prop of Array.from(host.style))
    if (prop.startsWith('--') && !(prop in style)) {
      written.delete(prop);
      host.style.removeProperty(prop);
    }
  for (const [k, v] of Object.entries(style)) setStyle(k, String(v));
  for (const a of Array.from(host.attributes))
    if (
      a.name.startsWith('data-') &&
      a.name !== 'data-feed-scope' &&
      !(a.name in data)
    )
      host.removeAttribute(a.name);
  for (const [k, v] of Object.entries(data))
    if (host.getAttribute(k) !== v) host.setAttribute(k, v);
}

/**
 * A feed's hidden host, rasteriser and canvas. The host re-captures whenever
 * its DOM changes — new content, but also the time helpers (Countdown /
 * Progress tick every 250 ms) and State holds, which change it on their own.
 * Captures start on {@link FeedCanvasSource.tick}; the capture work runs
 * outside the frame budget's timing, so createRecapture spaces captures by
 * their measured duration as well as by FEED_RECAPTURE_MS, one at a time.
 */
export function createFeedCanvasSource(opts: {
  width: number;
  height: number;
  scopeId: string;
}): FeedCanvasSource {
  const { scopeId } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = opts.width;
  canvas.height = opts.height;
  const host = createFeedHost({
    width: canvas.width,
    height: canvas.height,
    scopeId,
    style: { lineHeight: '1.2', wordBreak: 'break-word' },
  });
  const root = createRoot(host);
  const listeners = new Set<() => void>();
  let disposed = false;
  /** The host's look style values as last written (applyHostLook). */
  const writtenStyle = new Map<string, string>();
  /** Bumped by each setContent, so an older async draw drops out. */
  let generation = 0;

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
      for (const l of listeners) l();
    },
  });
  const unwatch = watchFeedHost(host, () => recapture.markDirty());

  return {
    canvas,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    tick(now) {
      recapture.tick(now);
    },
    setContent(content) {
      if (disposed) return;
      const gen = ++generation;
      applyHostLook(host, writtenStyle, content);

      // Async because the CSS asset inlining is (cached, so cheap on
      // re-renders).
      void scopedFeedCss(content.css, scopeId).then((scopedCss) => {
        if (disposed || gen !== generation) return;
        // A bad template renders as nothing (FeedContent swallows the throw)
        // and retries on the next update.
        flushSync(() => {
          root.render(
            feedElement({
              compiled: content.compiled,
              template: content.template,
              channels: content.channels,
              scopedCss,
            })
          );
        });
      });
    },
    dispose() {
      disposed = true;
      listeners.clear();
      unwatch();
      recapture.dispose();
      // Defer unmount: React forbids unmounting a root synchronously from
      // within a commit/cleanup phase.
      queueMicrotask(() => root.unmount());
      host.remove();
    },
  };
}

/**
 * The shared feed source for `sourceKey` and this canvas's texture of it. The
 * key names the content (see acquireCanvasSource); the plane size is added to
 * it, so a resize moves to a new source.
 */
export function useFeedCanvasTexture(
  opts: {
    /** Names the feed's content on this page, e.g. node id + editor/output. */
    sourceKey: string;
    /** Plane size in scene units. */
    planeW: number;
    planeH: number;
    scopeId: string;
  } & FeedContent
): {
  texture: THREE.CanvasTexture | null;
  source: FeedCanvasSource | null;
} {
  const { sourceKey, planeW, planeH, scopeId } = opts;
  const width = Math.max(1, Math.round(planeW * FEED_PX_PER_UNIT));
  const height = Math.max(1, Math.round(planeH * FEED_PX_PER_UNIT));
  const key = `feed:${sourceKey}:${scopeId}:${width}x${height}`;
  const [held, setHeld] = useState<{
    source: FeedCanvasSource;
    texture: THREE.CanvasTexture;
  } | null>(null);

  // Hold the shared source and make this canvas's texture of it.
  useEffect(() => {
    const { source, release } = acquireCanvasSource(key, () =>
      createFeedCanvasSource({ width, height, scopeId })
    );
    const texture = new THREE.CanvasTexture(source.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const unsubscribe = source.subscribe(() => {
      texture.needsUpdate = true;
    });
    setHeld({ source, texture });
    return () => {
      unsubscribe();
      texture.dispose();
      release();
    };
  }, [key, width, height, scopeId]);

  // Render the content into the shared host whenever it changes. Every holder
  // pushes its own (equal) content; the host's look is written only where it
  // differs and React leaves the DOM alone when nothing differs, so only a real
  // change schedules a capture.
  const source = held?.source ?? null;
  const {
    compiled,
    template,
    css,
    channels,
    color,
    fontSize,
    padding,
    style,
    data,
  } = opts;
  useEffect(() => {
    source?.setContent({
      compiled,
      template,
      css,
      channels,
      color,
      fontSize,
      padding,
      style,
      data,
    });
  }, [
    source,
    compiled,
    template,
    css,
    channels,
    color,
    fontSize,
    padding,
    style,
    data,
  ]);

  return { texture: held?.texture ?? null, source };
}
