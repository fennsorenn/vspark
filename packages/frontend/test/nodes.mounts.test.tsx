/**
 * Scenes of the open project include its mounts (phase 5): a mount is a
 * `kind: 'scene'` document of ours whose `components.remoteRef` names a shared
 * scene's root. The scene list shows the mount (its id is the scene id); the
 * shared scene's nodes are cached unchanged — they keep their author's project
 * and hang off the remote root — and count as the project's through the mount.
 */
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { shareIdFor } from '@fennsorenn/mesh';
import { seedEditor, testPeer } from './helpers/mesh';
import {
  sceneContentRoot,
  scenesForContentRoot,
  sceneNodesNow,
  scenesNow,
  useSceneContentRoot,
  useSceneNodes,
  useScenes,
} from '../src/mesh/nodes';
import { useProjectStore } from '../src/store/projectStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);
const AUTHOR = 'author-peer';
let t = 0;
const put = (d: Record<string, unknown>) =>
  loadDoc(
    typedCollection<{ id: string }>(testPeer(), 'scene_node'),
    {
      parentId: null,
      components: {},
      properties: {},
      ...d,
    } as { id: string },
    { v: { t: ++t, c: 0, n: 'seed' } }
  );

const mount = (id: string, projectId: string, name = 'Mounted') =>
  put({
    id,
    kind: 'scene',
    rootSceneNodeId: id,
    projectId,
    name,
    components: {
      remoteRef: { ownerPeerId: AUTHOR, remoteObjectId: 'S', name },
    },
  });

/** The author's scene S, cached unchanged. */
function seedCached() {
  put({
    id: 'S',
    kind: 'scene',
    rootSceneNodeId: 'S',
    projectId: 'author-project',
    name: 'Author name',
    properties: { broadcastTickHz: 30 },
  });
  put({
    id: 'lamp',
    kind: 'light',
    rootSceneNodeId: 'S',
    projectId: 'author-project',
    name: 'Lamp',
  });
}

describe('scenes with mounts', () => {
  it('lists a mount with its content root, and its content as the project’s', () => {
    seedEditor({
      projectId: 'p1',
      scenes: [{ id: 'own', name: 'Own' }],
      nodes: [{ id: 'n1', rootSceneNodeId: 'own', name: 'N', kind: 'group' }],
    });
    seedCached();
    mount('M', 'p1');

    const { result } = renderHook(
      () => ({ scenes: useScenes(), nodes: useSceneNodes() }),
      { wrapper }
    );
    const byId = Object.fromEntries(
      result.current.scenes.map((s) => [s.id, s])
    );
    expect(Object.keys(byId).sort()).toEqual(['M', 'own']);
    expect(byId.own).toMatchObject({ contentRootId: 'own' });
    expect(byId.own.mount).toBeUndefined();
    expect(byId.M).toMatchObject({
      name: 'Mounted',
      contentRootId: 'S',
      mount: { home: AUTHOR, shareId: shareIdFor(AUTHOR, 'S') },
      // The shared scene's settings, once it is here.
      runtimeSettings: { broadcastTickHz: 30 },
    });
    expect(result.current.nodes.map((n) => n.id).sort()).toEqual([
      'lamp',
      'n1',
    ]);
    expect(
      scenesNow()
        .map((s) => s.id)
        .sort()
    ).toEqual(['M', 'own']);
    expect(
      sceneNodesNow()
        .map((n) => n.id)
        .sort()
    ).toEqual(['lamp', 'n1']);
  });

  it('a mount whose content has not arrived is listed with its own settings', () => {
    seedEditor({ projectId: 'p1', scenes: [] });
    mount('M', 'p1');
    const { result } = renderHook(() => useScenes(), { wrapper });
    expect(result.current).toEqual([
      expect.objectContaining({
        id: 'M',
        contentRootId: 'S',
        runtimeSettings: {},
      }),
    ]);
  });

  it('resolves a scene id to its content root and back', () => {
    seedEditor({ projectId: 'p1', scenes: [{ id: 'own', name: 'Own' }] });
    seedCached();
    mount('M', 'p1');
    expect(sceneContentRoot('M')).toBe('S');
    expect(sceneContentRoot('own')).toBe('own');
    // A content root (or an unknown id) resolves to itself.
    expect(sceneContentRoot('S')).toBe('S');
    expect(sceneContentRoot('nope')).toBe('nope');
    expect(sceneContentRoot(null)).toBeNull();
    expect(scenesForContentRoot('S')).toEqual(['M']);
    expect(scenesForContentRoot('own')).toEqual(['own']);

    const { result } = renderHook(() => useSceneContentRoot('M'), {
      wrapper,
    });
    expect(result.current).toBe('S');
  });

  it('two mounts of one share in two projects each show the content', () => {
    seedEditor({ projectId: 'p1', scenes: [] });
    seedCached();
    mount('M1', 'p1', 'In one');
    mount('M2', 'p2', 'In two');

    const { result } = renderHook(
      () => ({ scenes: useScenes(), nodes: useSceneNodes() }),
      { wrapper }
    );
    expect(result.current.scenes.map((s) => s.id)).toEqual(['M1']);
    expect(result.current.nodes.map((n) => n.id)).toEqual(['lamp']);
    expect(scenesForContentRoot('S')).toEqual(['M1']);

    act(() => useProjectStore.setState({ projectId: 'p2' }));
    expect(result.current.scenes.map((s) => s.id)).toEqual(['M2']);
    expect(result.current.nodes.map((n) => n.id)).toEqual(['lamp']);
    expect(scenesForContentRoot('S')).toEqual(['M2']);

    // A project without a mount doesn't see the author's content.
    act(() => useProjectStore.setState({ projectId: 'p3' }));
    expect(result.current.scenes).toEqual([]);
    expect(result.current.nodes).toEqual([]);
  });
});
