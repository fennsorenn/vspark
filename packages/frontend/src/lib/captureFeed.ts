/**
 * Capture a feed template to a PNG using the SAME renderer the live feed layer
 * uses (compileTemplate + FeedContent from feedTemplate), rasterized in this
 * browser by the shared feed rasteriser (feedRaster.ts, html-to-image).
 *
 * Used by the assistant's render_feed_template tool: the backend asks the
 * connected editor to render a hypothetical template + sample data offscreen and
 * sends the PNG back, so no headless browser is needed server-side.
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { compileTemplate } from './feedTemplate';
import {
  createFeedHost,
  feedElement,
  rasterizeFeedHost,
  scopedFeedCss,
} from './feedRaster';

export interface CaptureFeedOpts {
  template: string;
  css?: string;
  data?: Record<string, unknown>;
  width: number;
  height: number;
  background?: string;
}

/** Render the feed offscreen and return a `data:image/png;base64,…` url. */
export async function captureFeedImage(opts: CaptureFeedOpts): Promise<string> {
  const { template, css = '', data = {}, width, height, background } = opts;
  const scopeId = 'feed-capture';

  // Removed again right after the capture.
  const host = createFeedHost({
    width,
    height,
    scopeId,
    style: {
      background: background ?? 'transparent',
      fontFamily: 'system-ui, sans-serif',
    },
  });
  const root = createRoot(host);

  try {
    const compiled = compileTemplate(template);
    const scopedCss = await scopedFeedCss(css, scopeId);
    flushSync(() => {
      root.render(
        createElement(
          'div',
          { style: { width: '100%', height: '100%' } },
          feedElement({
            compiled,
            template,
            channels: data,
            scopedCss,
            showError: true,
          })
        )
      );
    });

    const canvas = await rasterizeFeedHost(host, {
      width,
      height,
      pixelRatio: 2,
      backgroundColor: background,
    });
    return canvas.toDataURL('image/png');
  } finally {
    queueMicrotask(() => root.unmount());
    host.remove();
  }
}
