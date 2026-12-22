/**
 * Rasterising a feed template (the htm template engine in feedTemplate) to a
 * canvas, shared by the 3D feed node (`Viewport.FeedCanvasNode`, a live
 * CanvasTexture) and the assistant's one-shot capture (`captureFeed.ts`).
 *
 * The template renders into a hidden DOM host and is rasterised in this browser
 * via html-to-image's SVG <foreignObject> path — the browser's own CSS engine,
 * so border-image / full CSS render faithfully (unlike html2canvas, which
 * `TextCanvasNode` still uses).
 */
import { createElement, Fragment, type ReactElement } from 'react';
import { toCanvas } from 'html-to-image';
import {
  FeedContent,
  FeedErrorBoundary,
  type CompiledTemplate,
} from './feedTemplate';
import { inlineCssAssetUrls } from './cssInline';

/**
 * A host element for a feed render, appended to `document.body`. It sits IN
 * the viewport, hidden behind the app with z-index:-1: html-to-image clips by
 * bounding rect, so an off-screen `left:-99999px` host rasterises blank. The
 * caller removes it.
 */
export function createFeedHost(opts: {
  width: number;
  height: number;
  scopeId: string;
  style?: Partial<Record<string, string>>;
}): HTMLDivElement {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    zIndex: '-1',
    width: `${opts.width}px`,
    height: `${opts.height}px`,
    overflow: 'hidden',
    boxSizing: 'border-box',
    ...opts.style,
  });
  host.setAttribute('data-feed-scope', opts.scopeId);
  document.body.appendChild(host);
  return host;
}

/** The template's CSS with url() assets inlined (the foreignObject cannot fetch
 *  them, and html-to-image does not inline border-image-source), scoped to the
 *  host by its `data-feed-scope`. Empty for empty CSS. */
export async function scopedFeedCss(
  css: string,
  scopeId: string
): Promise<string> {
  const inlined = css ? await inlineCssAssetUrls(css) : '';
  return inlined
    ? `@scope ([data-feed-scope="${scopeId}"]) {\n${inlined}\n}`
    : '';
}

/** The element tree for a feed render: the scoped CSS plus the template. A
 *  template that fails to compile renders nothing, or a short error line with
 *  `showError`. */
export function feedElement(opts: {
  compiled: CompiledTemplate;
  template: string;
  channels: Record<string, unknown>;
  scopedCss: string;
  showError?: boolean;
}): ReactElement {
  const { compiled, template, channels, scopedCss, showError } = opts;
  return createElement(
    Fragment,
    null,
    scopedCss ? createElement('style', null, scopedCss) : null,
    compiled.render
      ? createElement(FeedErrorBoundary, {
          key: template,
          children: createElement(FeedContent, {
            render: compiled.render,
            channels,
          }),
        })
      : showError
        ? createElement(
            'div',
            { style: { color: '#f55', font: '12px monospace', padding: 8 } },
            `template error: ${compiled.error ?? 'unknown'}`
          )
        : null
  );
}

/** Resolves once every <img> in `host` has loaded or failed (emotes), after
 *  asking for them with crossorigin=anonymous (DOMPurify strips the attribute).
 *  The attribute is only written where it differs, so a host watched with
 *  {@link watchFeedHost} does not see a change of its own making. */
export async function waitForFeedImages(host: HTMLElement): Promise<void> {
  const imgs = Array.from(host.querySelectorAll('img'));
  for (const img of imgs)
    if (img.crossOrigin !== 'anonymous') img.crossOrigin = 'anonymous';
  await Promise.all(
    imgs.map((img) =>
      img.complete && img.naturalWidth > 0
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          })
    )
  );
}

/** Rasterise a rendered feed host to a new canvas (after its images load). */
export async function rasterizeFeedHost(
  host: HTMLElement,
  opts: {
    width: number;
    height: number;
    pixelRatio: number;
    backgroundColor?: string;
    /** Skip embedding web fonts (system fonts render natively). */
    skipFonts?: boolean;
  }
): Promise<HTMLCanvasElement> {
  await waitForFeedImages(host);
  return toCanvas(host, {
    width: opts.width,
    height: opts.height,
    pixelRatio: opts.pixelRatio,
    backgroundColor: opts.backgroundColor,
    cacheBust: true,
    skipFonts: opts.skipFonts,
  });
}

/** Calls `onChange` whenever the host's DOM changes — markup, text or
 *  attributes anywhere below it. The time helpers (`Countdown`, `Progress`)
 *  and `State` holds change the DOM on their own, without new inputs. Returns
 *  a function that stops watching. */
export function watchFeedHost(
  host: HTMLElement,
  onChange: () => void
): () => void {
  const observer = new MutationObserver(() => onChange());
  observer.observe(host, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  return () => observer.disconnect();
}

/** A re-capture driven by a frame loop: `markDirty()` when the source changed,
 *  `tick(now)` on each rendered frame. A capture starts on a tick when the
 *  source is dirty, none is running, `minIntervalMs` has passed since the
 *  previous one started, and the time since the previous one finished is at
 *  least as long as that capture took. The work of a capture (html-to-image's
 *  clone, style reads, SVG decode, drawImage) runs in async continuations the
 *  frame budget does not time, so this keeps a slow capture from running back
 *  to back: captures take at most about half of the wall time. A change during
 *  a capture is picked up by a later one. */
export interface Recapture {
  markDirty(): void;
  tick(now: number): void;
  dispose(): void;
}

export function createRecapture(opts: {
  minIntervalMs: number;
  capture: () => Promise<void>;
  /** Clock for a capture's end; the same time base as `tick`'s `now`. */
  now?: () => number;
}): Recapture {
  const clock = opts.now ?? (() => performance.now());
  let dirty = false;
  let running = false;
  let disposed = false;
  let lastStart = -Infinity;
  /** Earliest start after the previous capture's end. */
  let notBefore = -Infinity;
  return {
    markDirty() {
      dirty = true;
    },
    tick(now) {
      if (disposed || !dirty || running) return;
      if (now - lastStart < opts.minIntervalMs || now < notBefore) return;
      dirty = false;
      running = true;
      lastStart = now;
      opts
        .capture()
        .catch((e: unknown) => console.warn('feed capture failed', e))
        .finally(() => {
          const end = clock();
          notBefore = end + Math.max(0, end - lastStart);
          running = false;
        });
    },
    dispose() {
      disposed = true;
    },
  };
}
