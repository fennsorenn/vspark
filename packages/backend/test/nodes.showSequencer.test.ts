/**
 * `show_sequencer`: releases queued items one at a time, waits for claiming
 * extensions to be ready, and applies the overrun policy when one is still busy
 * at the end of the show. A fake queue answers `next` with the next item; fake
 * timers drive the show / gap / timeout clock; the clip's duration comes from
 * a mocked `track_clip` collection and pause / resume are spied.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkEvent } from '@vspark/shared/signal';
import { buildGraph } from './helpers/nodeHarness.js';

vi.mock('../src/track_clips/playbackDoc.js', async (orig) => ({
  ...(await orig<object>()),
  pauseClip: vi.fn(),
  resumeClip: vi.fn(),
}));
vi.mock('../src/mesh/index.js', async (orig) => ({
  ...(await orig<object>()),
  getMeshCollection: (name: string) =>
    name === 'track_clip'
      ? { get: (id: string) => (id === 'clip' ? { duration: 5 } : undefined) }
      : undefined,
}));

const { pauseClip, resumeClip } =
  await import('../src/track_clips/playbackDoc.js');

type Payload = { instance: number; item?: unknown };

/** A sequencer fed by an array queue; `claimants` claim every item. */
function rig(cfg: Record<string, unknown>, claimants = 0) {
  const { graph } = buildGraph([{ id: 'seq', kind: 'show_sequencer' }], [], {
    seq: {
      clipId: 'clip',
      holdAt: 4,
      gap: 1,
      readyTimeout: 20,
      overrun: 'outlive',
      ...cfg,
    },
  });
  const queue: unknown[] = [];
  const log: string[] = [];
  let last: Payload | undefined;
  const send = (port: string, payload: unknown) =>
    graph.deliverExternal('seq', port, mkEvent(payload));
  const fire = graph.fire.bind(graph);
  vi.spyOn(graph, 'fire').mockImplementation((from, port, value) => {
    fire(from, port, value);
    if (from !== 'seq') return;
    const p = (value as { payload?: unknown })?.payload;
    log.push(port === 'show' ? `show:${String(p)}` : port);
    if (port === 'next' && queue.length) send('item', queue.shift());
    if (port === 'prepare') {
      last = p as Payload;
      for (let i = 0; i < claimants; i++)
        send('claim', { instance: last.instance });
    }
  });
  return {
    graph,
    log,
    enqueue: async (item: unknown) => {
      queue.push(item);
      send('kick', item);
      await Promise.resolve(); // kick is deferred to a microtask
    },
    ready: () => send('ready', { instance: last!.instance }),
    done: (instance = last!.instance) => send('done', { instance }),
    instance: () => last?.instance,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(pauseClip).mockClear();
  vi.mocked(resumeClip).mockClear();
});
afterEach(() => vi.useRealTimers());

describe('show_sequencer', () => {
  it('shows items one at a time: clip duration, then the gap', async () => {
    const s = rig({});
    await s.enqueue('a');
    await s.enqueue('b');
    expect(s.log).toEqual(['next', 'prepare', 'show:a', 'started']);
    vi.advanceTimersByTime(4999);
    expect(s.log).not.toContain('finished');
    vi.advanceTimersByTime(1);
    expect(s.log.at(-1)).toBe('finished');
    vi.advanceTimersByTime(999);
    expect(s.log).not.toContain('show:b');
    vi.advanceTimersByTime(1);
    expect(s.log).toContain('show:b');
    vi.advanceTimersByTime(6000);
    // Queue empty: a `next` that gets nothing leaves it idle.
    expect(s.log.slice(-2)).toEqual(['finished', 'next']);
    await s.enqueue('c');
    expect(s.log.at(-2)).toBe('show:c');
  });

  it('waits for every claimant to be ready', async () => {
    const s = rig({}, 2);
    await s.enqueue('a');
    expect(s.log).toEqual(['next', 'prepare']);
    s.ready();
    expect(s.log).not.toContain('show:a');
    s.ready();
    expect(s.log).toContain('show:a');
  });

  it('shows after readyTimeout when a claimant never gets ready', async () => {
    const s = rig({ readyTimeout: 3 }, 1);
    await s.enqueue('a');
    vi.advanceTimersByTime(2999);
    expect(s.log).not.toContain('show:a');
    vi.advanceTimersByTime(1);
    expect(s.log).toContain('show:a');
  });

  it('ignores answers for another instance', async () => {
    const s = rig({}, 1);
    await s.enqueue('a');
    s.done(99);
    s.ready();
    expect(s.log).toContain('show:a');
  });

  it('outlive: ends on time and does not stop the claimant', async () => {
    const s = rig({ overrun: 'outlive' }, 1);
    await s.enqueue('a');
    s.ready();
    vi.advanceTimersByTime(5000);
    expect(s.log.at(-1)).toBe('finished');
    expect(s.log).not.toContain('stop');
    expect(pauseClip).not.toHaveBeenCalled();
  });

  it('cut: tells a busy claimant to stop', async () => {
    const s = rig({ overrun: 'cut' }, 1);
    await s.enqueue('a');
    s.ready();
    vi.advanceTimersByTime(5000);
    expect(s.log.slice(-2)).toEqual(['stop', 'finished']);
  });

  it('cut: no stop when the claimant finished in time', async () => {
    const s = rig({ overrun: 'cut' }, 1);
    await s.enqueue('a');
    s.ready();
    s.done();
    vi.advanceTimersByTime(5000);
    expect(s.log).not.toContain('stop');
  });

  it('extend: pauses the clip at holdAt until done, then plays the rest', async () => {
    const s = rig({ overrun: 'extend' }, 1);
    await s.enqueue('a');
    s.ready();
    vi.advanceTimersByTime(4000);
    expect(pauseClip).toHaveBeenCalledWith('clip');
    vi.advanceTimersByTime(30_000);
    expect(s.log).not.toContain('finished');
    s.done();
    expect(resumeClip).toHaveBeenCalledWith('clip');
    vi.advanceTimersByTime(999);
    expect(s.log).not.toContain('finished');
    vi.advanceTimersByTime(1);
    expect(s.log.at(-1)).toBe('finished');
  });

  it('extend: no pause when the claimant is done before holdAt', async () => {
    const s = rig({ overrun: 'extend' }, 1);
    await s.enqueue('a');
    s.ready();
    vi.advanceTimersByTime(2000);
    s.done();
    vi.advanceTimersByTime(3000);
    expect(pauseClip).not.toHaveBeenCalled();
    expect(s.log.at(-1)).toBe('finished');
  });

  it('instances count up per item', async () => {
    const s = rig({ gap: 0 });
    await s.enqueue('a');
    const first = s.instance();
    await s.enqueue('b');
    vi.advanceTimersByTime(5000);
    vi.advanceTimersByTime(1);
    expect(s.instance()).toBe(first! + 1);
  });

  it('dispose clears pending timers', async () => {
    const s = rig({});
    await s.enqueue('a');
    s.graph.dispose();
    vi.advanceTimersByTime(10_000);
    expect(s.log).not.toContain('finished');
  });
});
