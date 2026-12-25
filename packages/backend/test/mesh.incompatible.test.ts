/**
 * Contacts whose mesh link was refused for another vspark version: the reason
 * per peer, and an `mp_peer` nudge to tabs whenever the refused set changes.
 */
import { describe, expect, it } from 'vitest';
import type { MeshIncompatible, MeshPeer, MeshStatus } from '@fennsorenn/mesh';
import {
  incompatibleReason,
  watchIncompatiblePeers,
} from '../src/mesh/incompatible.js';

function fakePeer() {
  let incompatible: MeshIncompatible[] = [];
  const obs = new Set<(s: MeshStatus) => void>();
  const status = () =>
    ({
      peers: [],
      incompatible,
      pendingAcks: 0,
      subscriptions: [],
      direct: {},
    }) as MeshStatus;
  const peer = {
    status,
    onStatus: (cb: (s: MeshStatus) => void) => {
      obs.add(cb);
      return () => obs.delete(cb);
    },
  } as unknown as MeshPeer;
  return {
    peer,
    set(list: MeshIncompatible[]) {
      incompatible = list;
      for (const cb of obs) cb(status());
    },
  };
}

describe('incompatible peers', () => {
  it('reports the reason for a refused peer, null otherwise', () => {
    const { peer, set } = fakePeer();
    set([{ id: 'B', reason: 'models' }]);
    expect(incompatibleReason(peer, 'B')).toBe('models');
    expect(incompatibleReason(peer, 'C')).toBeNull();
    expect(incompatibleReason(null, 'B')).toBeNull();
  });

  it('nudges tabs when a peer is refused and again when that ends', () => {
    const { peer, set } = fakePeer();
    const sent: unknown[] = [];
    const stop = watchIncompatiblePeers(peer, (kind, payload) =>
      sent.push([kind, payload])
    );
    set([{ id: 'B', reason: 'protocol' }]);
    set([{ id: 'B', reason: 'protocol' }]); // unchanged: no nudge
    set([]);
    expect(sent).toEqual([
      ['mp_peer', { peerId: 'B' }],
      ['mp_peer', { peerId: 'B' }],
    ]);
    stop();
  });
});
