/**
 * Output pages show placed shared objects (remote_object) like the editor:
 * the viewer seeds who is connected, subscribes the placed container to its
 * owner and projects the shared subtree from the replica.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MeshProvider } from '@vspark/mesh-react';
import { seedEditor, testHandles, testPeer } from './helpers/mesh';
import { useEditorStore } from '../src/store/editorStore';
import { ViewerPage } from '../src/pages/ViewerPage';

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

describe('ViewerPage — placed shared objects', () => {
  it('subscribes to the owner and projects the shared subtree', async () => {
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
    render(
      <MeshProvider peer={testPeer()}>
        <MemoryRouter initialEntries={['/viewer/proj-test/cam']}>
          <Routes>
            <Route path="/viewer/:projectId/:nodeId" element={<ViewerPage />} />
          </Routes>
        </MemoryRouter>
      </MeshProvider>
    );

    // Owner already connected at page load → the container subscribes.
    await waitFor(() =>
      expect(peerSubscribe).toHaveBeenCalledWith('owner', 'obj', true)
    );

    // The owner's object arrives in the replica → it is projected.
    const col = testPeer().collection<{ id: string }>('scene_node');
    col.put(
      {
        id: 'obj',
        kind: 'group',
        name: 'Obj',
        parentId: null,
        rootSceneNodeId: 'owner-scene',
        projectId: 'owner-project',
        components: {},
      } as { id: string },
      { v: { t: 1000, c: 0, n: 'owner' } }
    );
    await waitFor(() =>
      expect(
        useEditorStore.getState().projectedNodes.some((n) => n.id === 'obj')
      ).toBe(true)
    );
  });
});
