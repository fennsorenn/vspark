/**
 * The "page is out of date" notice: shown once the tab's own server refuses
 * the mesh link for a version mismatch (VersionMsg), not for other peers.
 */
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { MeshIncompatible, MeshPeer, MeshStatus } from '@fennsorenn/mesh';
import { watchStaleTab } from '../src/mesh/staleTab';

function fakePeer() {
  let incompatible: MeshIncompatible[] = [];
  const observers = new Set<(s: MeshStatus) => void>();
  const status = (): MeshStatus => ({
    peers: [],
    incompatible,
    pendingAcks: 0,
    subscriptions: [],
    direct: {},
  });
  const peer = {
    status,
    onStatus: (cb: (s: MeshStatus) => void) => {
      observers.add(cb);
      return () => observers.delete(cb);
    },
  } as unknown as MeshPeer;
  const set = (list: MeshIncompatible[]) => {
    incompatible = list;
    for (const cb of observers) cb(status());
  };
  return { peer, set };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('stale tab notice', () => {
  it('appears when the own server refuses the link, with a reload button', async () => {
    const { peer, set } = fakePeer();
    const stop = watchStaleTab(peer, 'srv');
    expect(document.querySelector('.vs-stale-tab-reload')).toBeNull();
    await act(async () => set([{ id: 'srv', reason: 'models' }]));
    expect(document.querySelector('.vs-stale-tab-reload')).not.toBeNull();
    expect(
      document.querySelector('.vs-stale-tab-help')?.getAttribute('href')
    ).toBe('/docs/multiplayer#versions');
    stop();
  });

  it('ignores other peers with another version', async () => {
    const { peer, set } = fakePeer();
    const stop = watchStaleTab(peer, 'srv');
    await act(async () => set([{ id: 'other#tab', reason: 'protocol' }]));
    expect(document.querySelector('.vs-stale-tab-reload')).toBeNull();
    stop();
  });
});
