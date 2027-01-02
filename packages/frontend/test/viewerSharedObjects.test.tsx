/**
 * Output pages show placed shared objects (remote_object) like the editor:
 * the viewer seeds who is connected, subscribes the placed container to its
 * owner's streams and projects the shared subtree from the replica while our
 * server holds the object's share (the container is a mount of it).
 */
import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MeshProvider } from '@fennsorenn/mesh-react';
import {
  dropShare,
  seedEditor,
  seedShare,
  testHandles,
  testPeer,
} from './helpers/mesh';
import { useProjectedNodesStore } from '../src/store/projectedNodesStore';
import { ViewerPage } from '../src/pages/ViewerPage';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const peerSubscribe = vi.fn(async () => ({ peerId: 'owner', objectId: 'obj' }));
vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  getConnectionStatus: async () => ({
    enabled: true,
    status: 'ready',
    peerId: 'me',
  }),
  getConnectionPeers: async () => [
    { peerId: 'owner', connected: true, displayName: 'Owner' },
  ],
  peerSubscribe: (...args: unknown[]) =>
    (peerSubscribe as (...a: unknown[]) => Promise<unknown>)(...args),
}));
vi.mock('../src/mesh/peer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/mesh/peer')>()),
  getMeshHandles: () => testHandles(),
  initMeshPeer: async () => testHandles(),
}));
vi.mock('../src/hooks/useWsSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/hooks/useWsSync')>()),
  useWsSync: () => {},
}));
// The 3D canvas can't render in jsdom; this spec is about the documents.
vi.mock('../src/components/editor/CameraCanvas', () => ({
  CameraCanvas: () => null,
}));

const OBJ = {
  id: 'obj',
  kind: 'group',
  name: 'Obj',
  parentId: null,
  rootSceneNodeId: 'owner-scene',
  projectId: 'owner-project',
  components: {},
};

function seedPlaced() {
  seedEditor({
    scenes: [{ id: 's1', name: 'S' }],
    nodes: [
      {
        id: 'cam',
        kind: 'camera',
        rootSceneNodeId: 's1',
        parentId: null,
        components: {},
      },
      {
        id: 'ro',
        kind: 'remote_object',
        rootSceneNodeId: 's1',
        parentId: null,
        name: 'Shared',
        components: {
          remoteRef: { ownerPeerId: 'owner', remoteObjectId: 'obj' },
        },
      },
    ],
  });
}

function renderViewer() {
  render(
    <MeshProvider peer={testPeer()}>
      <MemoryRouter initialEntries={['/viewer/proj-test/cam']}>
        <Routes>
          <Route path="/viewer/:projectId/:nodeId" element={<ViewerPage />} />
        </Routes>
      </MemoryRouter>
    </MeshProvider>
  );
}

const projected = () =>
  useProjectedNodesStore.getState().projectedNodes.some((n) => n.id === 'obj');

describe('ViewerPage — placed shared objects', () => {
  // One case: the projection module starts once per module instance and
  // watches the peer it started on.
  it('subscribes to the owner and projects the subtree while the share is held', async () => {
    seedPlaced();
    renderViewer();

    // Owner already connected at page load → the container subscribes.
    await waitFor(() =>
      expect(peerSubscribe).toHaveBeenCalledWith('owner', 'obj', true)
    );

    // The owner's object is in the replica, but our server holds no share of
    // it: nothing is projected.
    const col = typedCollection<{ id: string }>(testPeer(), 'scene_node');
    loadDoc(col, OBJ, { v: { t: 1000, c: 0, n: 'owner' } });
    await new Promise((r) => setTimeout(r, 20));
    expect(projected()).toBe(false);

    // The share arrives → projected; withdrawn → the projection ends.
    seedShare({ home: 'owner', rootId: 'obj', offer: { kind: 'object' } });
    await waitFor(() => expect(projected()).toBe(true));
    dropShare('owner', 'obj');
    await waitFor(() => expect(projected()).toBe(false));
  });
});
