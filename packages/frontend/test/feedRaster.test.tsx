/**
 * The shared feed rasteriser (lib/feedRaster.ts): the 3D feed node re-captures
 * when its hidden DOM changes — the time helpers tick on their own, without new
 * inputs — at most one capture at a time, and no faster than its interval.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const { toCanvas } = vi.hoisted(() => ({
  toCanvas: vi.fn(async (_node: HTMLElement, _opts?: object) => {
    const c = document.createElement('canvas');
    c.toDataURL = () => 'data:image/png;base64,AAAA';
    return c;
  }),
}));
vi.mock('html-to-image', () => ({ toCanvas }));

import { compileTemplate } from '../src/lib/feedTemplate';
import {
  createFeedHost,
  createRecapture,
  feedElement,
  rasterizeFeedHost,
  watchFeedHost,
} from '../src/lib/feedRaster';
import { captureFeedImage } from '../src/lib/captureFeed';
import { useFeedCanvasTexture } from '../src/components/editor/feedCanvasTexture';
import { tickCanvasSource } from '../src/lib/canvasSources';
import { setFrameCap } from '../src/components/frameBudget';

afterEach(() => {
  vi.useRealTimers();
  setFrameCap(null);
  document.body.innerHTML = '';
  toCanvas.mockClear();
});

describe('createRecapture', () => {
  it('captures on a tick only when dirty, one at a time, at most once per interval', async () => {
    let finish: () => void = () => {};
    const capture = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    let clock = 0;
    const r = createRecapture({
      minIntervalMs: 250,
      capture,
      now: () => clock,
    });

    r.tick(0);
    expect(capture).not.toHaveBeenCalled(); // nothing changed

    r.markDirty();
    r.tick(0);
    expect(capture).toHaveBeenCalledTimes(1);

    r.markDirty(); // a change while the capture runs
    r.tick(300);
    expect(capture).toHaveBeenCalledTimes(1); // still running
    clock = 50; // a quick capture: done after 50 ms
    finish();
    await Promise.resolve();
    await Promise.resolve();

    r.tick(100);
    expect(capture).toHaveBeenCalledTimes(1); // too soon after the last one
    r.tick(250);
    expect(capture).toHaveBeenCalledTimes(2); // the change is picked up
    finish();
    await Promise.resolve();
    await Promise.resolve();

    r.markDirty();
    r.dispose();
    r.tick(10_000);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it('waits after a slow capture at least as long as it took', async () => {
    let finish: () => void = () => {};
    const capture = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    let clock = 0;
    const r = createRecapture({
      minIntervalMs: 250,
      capture,
      now: () => clock,
    });

    r.markDirty();
    r.tick(0);
    r.markDirty(); // e.g. a Countdown tick during the capture
    clock = 400; // the capture took 400 ms
    finish();
    await Promise.resolve();
    await Promise.resolve();

    r.tick(400);
    r.tick(700);
    expect(capture).toHaveBeenCalledTimes(1); // not straight after a slow one
    r.tick(800);
    expect(capture).toHaveBeenCalledTimes(2); // 400 ms after it finished
  });
});

describe('watchFeedHost', () => {
  it('sees a Countdown tick in the hidden host without new inputs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const host = createFeedHost({ width: 200, height: 100, scopeId: 't' });
    const root = createRoot(host);
    const template = '<${Countdown} state=${timer} className="cd" />';
    const timer = { running: true, endsAt: 110, now: 100 };
    act(() => {
      flushSync(() => {
        root.render(
          feedElement({
            compiled: compileTemplate(template),
            template,
            channels: { timer },
            scopedCss: '',
          })
        );
      });
    });
    expect(host.querySelector('.cd')?.textContent).toBe('0:10');

    const onChange = vi.fn();
    const unwatch = watchFeedHost(host, onChange);
    act(() => {
      vi.setSystemTime(101_500);
      vi.advanceTimersByTime(250);
    });
    await Promise.resolve(); // MutationObserver callbacks are microtasks
    expect(host.querySelector('.cd')?.textContent).toBe('0:09');
    expect(onChange).toHaveBeenCalled();

    unwatch();
    act(() => root.unmount());
  });
});

describe('rasterizeFeedHost', () => {
  it('asks for images with crossorigin once, so a watched host does not see its own change', async () => {
    const host = createFeedHost({ width: 10, height: 10, scopeId: 'r' });
    const img = document.createElement('img');
    // jsdom never loads images; mark this one loaded.
    Object.defineProperty(img, 'complete', { value: true });
    Object.defineProperty(img, 'naturalWidth', { value: 1 });
    host.appendChild(img);

    await rasterizeFeedHost(host, { width: 10, height: 10, pixelRatio: 1 });
    expect(img.crossOrigin).toBe('anonymous');

    const onChange = vi.fn();
    const unwatch = watchFeedHost(host, onChange);
    await rasterizeFeedHost(host, { width: 10, height: 10, pixelRatio: 1 });
    await Promise.resolve();
    expect(onChange).not.toHaveBeenCalled();
    unwatch();
    expect(toCanvas).toHaveBeenCalledWith(
      host,
      expect.objectContaining({ width: 10, height: 10, cacheBust: true })
    );
  });
});

describe('captureFeedImage', () => {
  it('renders the template through the shared rasteriser and removes its host', async () => {
    let captured = '';
    toCanvas.mockImplementationOnce(async (node: HTMLElement) => {
      captured = node.textContent ?? '';
      const c = document.createElement('canvas');
      c.toDataURL = () => 'data:image/png;base64,BBBB';
      return c;
    });
    const url = await captureFeedImage({
      template: '<b>${msg}</b>',
      data: { msg: 'hello' },
      width: 40,
      height: 20,
    });
    expect(url).toBe('data:image/png;base64,BBBB');
    expect(captured).toBe('hello');
    expect(toCanvas).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ pixelRatio: 2, width: 40, height: 20 })
    );
    expect(document.querySelector('[data-feed-scope]')).toBeNull();
  });
});

describe('useFeedCanvasTexture', () => {
  it('renders the feed into the new host after a resize', async () => {
    const template = '<b className="msg">${msg}</b>';
    const base = {
      sourceKey: 'n1:editor',
      scopeId: 'sz',
      compiled: compileTemplate(template),
      template,
      css: '',
      channels: { msg: 'hello' },
      style: {},
      data: {},
    };
    const { result, rerender, unmount } = renderHook(
      (p: { planeW: number; planeH: number }) =>
        useFeedCanvasTexture({ ...base, ...p }),
      { initialProps: { planeW: 1, planeH: 1 } }
    );
    const host = () =>
      document.querySelector<HTMLElement>('[data-feed-scope="sz"]');
    await waitFor(() =>
      expect(host()?.querySelector('.msg')?.textContent).toBe('hello')
    );
    const first = result.current.texture;

    rerender({ planeW: 2, planeH: 1 });
    await waitFor(() => expect(host()?.style.width).toBe('512px'));
    expect(result.current.texture).not.toBe(first);
    expect(document.querySelectorAll('[data-feed-scope="sz"]')).toHaveLength(1);
    // Same inputs, new host: the template is rendered into it again.
    await waitFor(() =>
      expect(host()?.querySelector('.msg')?.textContent).toBe('hello')
    );
    unmount();
  });
});

describe('shared feed capture', () => {
  const template = '<b className="msg">${msg}</b>';
  const content = (msg: string) => ({
    sourceKey: 'n2:output',
    scopeId: 'sh',
    planeW: 1,
    planeH: 1,
    compiled: compileTemplate(template),
    template,
    css: '',
    // A new object per canvas, as each canvas reads the fields itself.
    channels: { msg },
    style: {},
    data: {},
  });
  const hosts = () =>
    document.querySelectorAll<HTMLElement>('[data-feed-scope="sh"]');
  // jsdom has no 2D context; a stub that takes the drawing.
  let ctxSpy: { mockRestore(): void } | null = null;
  beforeEach(() => {
    ctxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({
        clearRect: () => {},
        drawImage: () => {},
      } as unknown as CanvasRenderingContext2D);
  });
  afterEach(() => ctxSpy?.mockRestore());
  const settle = async () => {
    for (let i = 0; i < 5; i++) await act(async () => {});
  };

  it('two canvases share one host and one capture per change, each with its own texture', async () => {
    const a = renderHook(
      (p: { msg: string }) => useFeedCanvasTexture(content(p.msg)),
      {
        initialProps: { msg: 'one' },
      }
    );
    const b = renderHook(
      (p: { msg: string }) => useFeedCanvasTexture(content(p.msg)),
      {
        initialProps: { msg: 'one' },
      }
    );
    await waitFor(() =>
      expect(hosts()[0]?.querySelector('.msg')?.textContent).toBe('one')
    );
    expect(hosts()).toHaveLength(1);
    const srcA = a.result.current.source!;
    expect(b.result.current.source).toBe(srcA);
    const texA = a.result.current.texture!;
    const texB = b.result.current.texture!;
    expect(texA).not.toBe(texB);
    expect(texA.image).toBe(texB.image);
    await settle(); // MutationObserver → dirty

    const vA = texA.version;
    const vB = texB.version;
    // Both canvases tick on the same frame.
    tickCanvasSource(srcA, 10_000);
    tickCanvasSource(b.result.current.source!, 10_000);
    await settle();
    expect(toCanvas).toHaveBeenCalledTimes(1);
    expect(texA.version).toBeGreaterThan(vA);
    expect(texB.version).toBeGreaterThan(vB);

    // A change seen by both canvases is rasterised once.
    a.rerender({ msg: 'two' });
    b.rerender({ msg: 'two' });
    await waitFor(() =>
      expect(hosts()[0]?.querySelector('.msg')?.textContent).toBe('two')
    );
    await settle();
    tickCanvasSource(srcA, 20_000);
    tickCanvasSource(srcA, 20_000);
    await settle();
    expect(toCanvas).toHaveBeenCalledTimes(2);

    a.unmount();
    b.unmount();
  });

  it('a canvas joining with equal content (look attributes included) schedules no capture', async () => {
    const look = () => ({
      ...content('same'),
      color: '#ff0000',
      style: { '--accent': 'red' } as CSSProperties,
      data: { 'data-variant': 'bold' },
    });
    const a = renderHook(() => useFeedCanvasTexture(look()));
    await waitFor(() =>
      expect(hosts()[0]?.querySelector('.msg')?.textContent).toBe('same')
    );
    const host = hosts()[0]!;
    expect(host.getAttribute('data-variant')).toBe('bold');
    expect(host.style.getPropertyValue('--accent')).toBe('red');
    await settle();
    const src = a.result.current.source!;
    tickCanvasSource(src, 10_000);
    await settle();
    expect(toCanvas).toHaveBeenCalledTimes(1);

    const records: MutationRecord[] = [];
    const observer = new MutationObserver((r) => records.push(...r));
    observer.observe(host, {
      attributes: true,
      childList: true,
      subtree: true,
      characterData: true,
    });
    // A second canvas opens and pushes the same content; the first re-renders.
    const b = renderHook(() => useFeedCanvasTexture(look()));
    a.rerender();
    await waitFor(() => expect(b.result.current.source).toBe(src));
    await settle();
    observer.disconnect();
    expect(records).toHaveLength(0);
    tickCanvasSource(src, 20_000);
    await settle();
    expect(toCanvas).toHaveBeenCalledTimes(1);

    a.unmount();
    b.unmount();
  });

  it('keeps the capture while a canvas still shows it and frees it with the last', async () => {
    const a = renderHook(() => useFeedCanvasTexture(content('x')));
    const b = renderHook(() => useFeedCanvasTexture(content('x')));
    await waitFor(() => expect(hosts()).toHaveLength(1));
    const src = a.result.current.source;
    a.unmount();
    expect(hosts()).toHaveLength(1);
    expect(b.result.current.source).toBe(src);
    b.unmount();
    expect(hosts()).toHaveLength(0);

    // A canvas opened later gets a new capture.
    const c = renderHook(() => useFeedCanvasTexture(content('x')));
    await waitFor(() => expect(hosts()).toHaveLength(1));
    expect(c.result.current.source).not.toBe(src);
    c.unmount();
  });

  it('pauses captures while the page is off air and catches up on air', async () => {
    const a = renderHook(() => useFeedCanvasTexture(content('air')));
    await waitFor(() =>
      expect(hosts()[0]?.querySelector('.msg')?.textContent).toBe('air')
    );
    await settle();
    const src = a.result.current.source!;

    setFrameCap(5); // off air, at a reduced frame rate: frames still tick
    tickCanvasSource(src, 10_000);
    tickCanvasSource(src, 20_000);
    await settle();
    expect(toCanvas).not.toHaveBeenCalled();

    setFrameCap(null); // on air: the pending change is drawn
    tickCanvasSource(src, 30_000);
    await settle();
    expect(toCanvas).toHaveBeenCalledTimes(1);
    a.unmount();
  });
});
