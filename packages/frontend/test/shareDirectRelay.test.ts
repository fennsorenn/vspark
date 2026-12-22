/**
 * A tab served a shared object over its direct edge drops what our server
 * relays for the same object. Our server relays an owner's streams and asset
 * manifest to every tab once a tab without a direct edge (e.g. an output page)
 * subscribes over it; the direct-edge tab already has both.
 */
import { describe, expect, it, vi } from 'vitest';
import { seedEditor } from './helpers/mesh';

vi.mock('../src/mesh/clientMesh', () => ({
  clientMesh: {
    isConnected: () => true,
    sendEnvelope: () => true,
  },
}));

import {
  isServedDirect,
  onDirectEdgeGone,
  relayDuplicatesDirect,
  subscribeDirect,
} from '../src/sync/shareDirect';
import { applySnapshot } from '../src/sync/sharedProjection';

describe('relayed share traffic on a direct-edge tab', () => {
  it('drops relayed frames for the directly served object and its nodes', () => {
    seedEditor({
      nodes: [
        {
          id: 'ro',
          kind: 'remote_object',
          rootSceneNodeId: 's1',
          parentId: null,
          components: {
            remoteRef: { ownerPeerId: 'owner', remoteObjectId: 'obj' },
          },
        },
      ],
    });
    // Nothing served directly yet: relayed frames apply.
    expect(relayDuplicatesDirect('owner', 'obj')).toBe(false);

    expect(subscribeDirect('owner', 'obj')).toBe(true);
    applySnapshot('owner', {
      objectId: 'obj',
      rootName: 'Obj',
      nodes: [
        { id: 'obj', kind: 'group', parentId: null, components: {} },
        { id: 'av', kind: 'avatar', parentId: 'obj', components: {} },
      ],
      behaviors: [],
      cameraEffects: [],
    });

    expect(isServedDirect('owner', 'obj')).toBe(true);
    // The root and a nested avatar (pose frames carry the avatar's node id).
    expect(relayDuplicatesDirect('owner', 'obj')).toBe(true);
    expect(relayDuplicatesDirect('owner', 'av')).toBe(true);
    // Another owner, or an object this tab gets over the relay, still applies.
    expect(relayDuplicatesDirect('other', 'av')).toBe(false);
    expect(relayDuplicatesDirect('owner', 'relayed-only')).toBe(false);

    // The edge drops → the relay is this tab's path again.
    onDirectEdgeGone('owner');
    expect(isServedDirect('owner', 'obj')).toBe(false);
    expect(relayDuplicatesDirect('owner', 'av')).toBe(false);
  });
});
