import { describe, expect, it } from 'vitest';
import {
  SHOUTOUT_GAP_MS,
  SHOUTOUT_SAME_CHANNEL_MS,
  ShoutoutQueue,
  outcomeOfError,
  type SendOutcome,
} from '../src/overlive/shoutoutQueue.js';

/** A queue on a fake clock: `advance` runs the timers that come due. */
function harness(
  answer: (id: string, n: number) => SendOutcome = () => 'sent'
) {
  let now = 1_000_000;
  let timers: { at: number; fn: () => void }[] = [];
  const sent: { id: string; at: number }[] = [];
  const logs: string[] = [];
  let calls = 0;
  const q = new ShoutoutQueue({
    now: () => now,
    setTimer: (fn, ms) => {
      const t = { at: now + ms, fn };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      timers = timers.filter((x) => x !== t);
    },
    log: (m) => logs.push(m),
    send: async (_acc, id) => {
      const outcome = answer(id, calls++);
      if (outcome === 'sent') sent.push({ id, at: now });
      return outcome;
    },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    q,
    sent,
    logs,
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const t = timers[0];
        if (!t || t.at > end) break;
        timers.shift();
        now = t.at;
        t.fn();
        await settle();
      }
      now = end;
    },
    get now() {
      return now;
    },
  };
}
const ch = (id: string) => ({ id, name: id });

describe('shoutout queue', () => {
  it('sends at once when nothing is known against it', async () => {
    const h = harness();
    await h.q.shoutout('acc', ch('a'));
    expect(h.sent.map((s) => s.id)).toEqual(['a']);
  });

  it('a second shoutout waits 2 minutes, then goes out', async () => {
    const h = harness();
    const t0 = h.now;
    await h.q.shoutout('acc', ch('a'));
    await h.q.shoutout('acc', ch('b'));
    expect(h.q.queued('acc')).toEqual(['b']);
    await h.advance(SHOUTOUT_GAP_MS);
    expect(h.sent).toEqual([
      { id: 'a', at: t0 },
      { id: 'b', at: t0 + SHOUTOUT_GAP_MS },
    ]);
  });

  it('the same channel waits an hour, and others pass it meanwhile', async () => {
    const h = harness();
    const t0 = h.now;
    await h.q.shoutout('acc', ch('a'));
    await h.advance(SHOUTOUT_GAP_MS);
    await h.q.shoutout('acc', ch('a'));
    await h.q.shoutout('acc', ch('b'));
    await h.advance(SHOUTOUT_SAME_CHANNEL_MS);
    expect(h.sent).toEqual([
      { id: 'a', at: t0 },
      { id: 'b', at: t0 + SHOUTOUT_GAP_MS },
      { id: 'a', at: t0 + SHOUTOUT_SAME_CHANNEL_MS },
    ]);
  });

  it('queues in order, one every 2 minutes', async () => {
    const h = harness();
    const t0 = h.now;
    for (const id of ['a', 'b', 'c']) await h.q.shoutout('acc', ch(id));
    await h.advance(2 * SHOUTOUT_GAP_MS);
    expect(h.sent.map((s) => [s.id, s.at - t0])).toEqual([
      ['a', 0],
      ['b', SHOUTOUT_GAP_MS],
      ['c', 2 * SHOUTOUT_GAP_MS],
    ]);
  });

  it('the same channel queued twice is sent once', async () => {
    const h = harness();
    await h.q.shoutout('acc', ch('a'));
    await h.q.shoutout('acc', ch('b'));
    await h.q.shoutout('acc', ch('b'));
    expect(h.q.queued('acc')).toEqual(['b']);
    await h.advance(10 * SHOUTOUT_GAP_MS);
    expect(h.sent.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('a refusal vspark did not expect retries every 2 minutes', async () => {
    // A shoutout given by hand in chat: Twitch says too soon twice.
    const h = harness((_id, n) => (n < 2 ? 'too_soon' : 'sent'));
    const t0 = h.now;
    await h.q.shoutout('acc', ch('a'));
    expect(h.sent).toEqual([]);
    await h.advance(2 * SHOUTOUT_GAP_MS);
    expect(h.sent).toEqual([{ id: 'a', at: t0 + 2 * SHOUTOUT_GAP_MS }]);
  });

  it('without the queue, a shoutout that is too soon is skipped', async () => {
    const h = harness(() => 'too_soon');
    await h.q.shoutout('acc', ch('a'), { queue: false });
    expect(h.q.queued('acc')).toEqual([]);
    expect(h.logs.some((l) => l.includes('skipped'))).toBe(true);
  });

  it('any other refusal drops it', async () => {
    const h = harness(() => 'refused');
    await h.q.shoutout('acc', ch('a'));
    expect(h.q.queued('acc')).toEqual([]);
    await h.advance(SHOUTOUT_SAME_CHANNEL_MS);
    expect(h.sent).toEqual([]);
  });

  it('the stream going offline drops what waits', async () => {
    const h = harness();
    await h.q.shoutout('acc', ch('a'));
    await h.q.shoutout('acc', ch('b'));
    h.q.streamOffline('acc');
    expect(h.q.queued('acc')).toEqual([]);
    await h.advance(10 * SHOUTOUT_GAP_MS);
    expect(h.sent.map((s) => s.id)).toEqual(['a']);
  });

  it('a shoutout is dropped after its maximum wait', async () => {
    const h = harness();
    await h.q.shoutout('acc', ch('a'));
    await h.q.shoutout('acc', ch('a'), { maxWaitMs: 5 * 60_000 });
    await h.advance(5 * 60_000 + 1);
    expect(h.q.queued('acc')).toEqual([]);
    expect(h.logs.some((l) => l.includes('waited too long'))).toBe(true);
    await h.advance(SHOUTOUT_SAME_CHANNEL_MS);
    expect(h.sent.map((s) => s.id)).toEqual(['a']);
  });

  it('accounts wait independently', async () => {
    const h = harness();
    await h.q.shoutout('one', ch('a'));
    await h.q.shoutout('two', ch('b'));
    expect(h.sent.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('reads the status out of a Twitch API error', () => {
    expect(
      outcomeOfError(
        new Error('Twitch API error: 429 Too Many Requests (/chat/shoutouts)')
      )
    ).toBe('too_soon');
    expect(
      outcomeOfError(
        new Error('Twitch API error: 400 Bad Request (/chat/shoutouts)')
      )
    ).toBe('refused');
    expect(outcomeOfError('boom')).toBe('refused');
  });
});
