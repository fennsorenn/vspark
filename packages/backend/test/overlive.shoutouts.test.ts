/** The overlive manager's shoutouts: by name, through the queue, and ended
 *  with the stream (see overlive/shoutoutQueue.ts for the queue's rules). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestApp } from './helpers/testApp.js';
import { OverliveManager } from '../src/overlive/manager.js';

const USERS: Record<
  string,
  { id: string; login: string; displayName: string }
> = {
  cara: { id: '42', login: 'cara', displayName: 'Cara' },
  bob: { id: '7', login: 'bob', displayName: 'Bob' },
};

function managerWithFakeTwitch() {
  const ol = new OverliveManager();
  const adapter = {
    rest: { getUser: vi.fn(async (login: string) => USERS[login] ?? null) },
    sendShoutout: vi.fn(async (_id: string) => {}),
  };
  (ol as unknown as { twitchAdapter: () => unknown }).twitchAdapter = () =>
    adapter;
  const route = (type: string) =>
    (
      ol as unknown as { routeEvent: (p: string, e: unknown) => void }
    ).routeEvent('p1', {
      type,
      sourceInstanceId: 'acc',
      channel: 'me',
    });
  const queued = () =>
    (
      ol as unknown as { shoutouts: { queued: (a: string) => string[] } }
    ).shoutouts.queued('acc');
  return { ol, adapter, route, queued };
}

let ol: OverliveManager | undefined;
beforeEach(() => {
  makeTestApp();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await ol?.close();
  ol = undefined;
  vi.restoreAllMocks();
});

describe('shoutouts by name', () => {
  it('looks the channel up and sends to its id; "@" and case are ignored', async () => {
    const h = managerWithFakeTwitch();
    ol = h.ol;
    await h.ol.shoutoutUser('acc', ' @Cara ', { queue: true });
    expect(h.adapter.rest.getUser).toHaveBeenCalledWith('cara');
    expect(h.adapter.sendShoutout).toHaveBeenCalledWith('42');
  });

  it('an unknown channel sends nothing', async () => {
    const h = managerWithFakeTwitch();
    ol = h.ol;
    await h.ol.shoutoutUser('acc', 'nobody', { queue: true });
    expect(h.adapter.sendShoutout).not.toHaveBeenCalled();
  });

  it('a second shoutout waits, and is dropped when the stream goes offline', async () => {
    const h = managerWithFakeTwitch();
    ol = h.ol;
    await h.ol.shoutoutUser('acc', 'cara', { queue: true });
    await h.ol.shoutoutUser('acc', 'bob', { queue: true });
    expect(h.queued()).toEqual(['Bob']);
    h.route('stream.offline');
    expect(h.queued()).toEqual([]);
    expect(h.adapter.sendShoutout).toHaveBeenCalledTimes(1);
  });

  it('a shoutout Twitch refuses as too soon waits in the queue', async () => {
    const h = managerWithFakeTwitch();
    ol = h.ol;
    h.adapter.sendShoutout.mockRejectedValueOnce(
      new Error('Twitch API error: 429 Too Many Requests (/chat/shoutouts)')
    );
    await h.ol.shoutoutUser('acc', 'cara', { queue: true });
    expect(h.queued()).toEqual(['Cara']);
  });

  it('the node by id goes through the queue too, so it counts for the next one', async () => {
    const h = managerWithFakeTwitch();
    ol = h.ol;
    await h.ol.sendShoutout('acc', '99');
    expect(h.adapter.sendShoutout).toHaveBeenCalledWith('99');
    await h.ol.shoutoutUser('acc', 'cara', { queue: true });
    expect(h.queued()).toEqual(['Cara']);
  });
});
