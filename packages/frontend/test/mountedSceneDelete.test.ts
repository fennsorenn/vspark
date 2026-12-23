/**
 * Deleting a scene this server mounted from its author (audit P#1, decided
 * 2026-12-22): it is removed from this project only — the server swallows
 * the removal, unlinks the scene and drops its cache — so its undo is not a
 * document undo: it
 * mounts the scene again from the author and then puts back our camera
 * views of it, or says why it can't: the author is offline, no longer
 * offers it, or the re-mount does not arrive.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testPeer, seedEditor } from './helpers/mesh';
import {
  commitSceneDelete,
  mountedSceneLink,
  REMOUNT_TIMEOUT_MS,
} from '../src/mesh/writes';
import { useConnectionsStore } from '../src/store/connectionsStore';
import { useToastStore } from '../src/store/toastStore';
import type { StageObject } from '../src/store/editorStore';

const mountCollabScene = vi.fn(() => Promise.resolve({}));
const getCollabScenes = vi.fn(() => Promise.resolve([]));
vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  mountCollabScene: (...a: unknown[]) =>
    (mountCollabScene as (...a: unknown[]) => Promise<unknown>)(...a),
  getCollabScenes: () => getCollabScenes(),
}));

type Node = StageObject & Record<string, unknown>;
const nodes = () => testPeer().collection<Node>('scene_node');
const AUTHOR = 'author-peer';

const seedScene = () =>
  seedEditor({
    projectId: 'p1',
    scenes: [{ id: 's1', name: 'Shared', kind: 'scene' }],
    nodes: [
      {
        id: 'n1',
        rootSceneNodeId: 's1',
        parentId: null,
        name: 'Inner',
        kind: 'group',
        components: {},
      },
    ],
  });

const mountedHere = (connected: boolean, offered = true) =>
  useConnectionsStore.setState({
    collabScenes: { s1: { peerId: AUTHOR, role: 'mounted', projectId: 'p1' } },
    connectedIds: connected ? [AUTHOR] : [],
    nameById: { [AUTHOR]: 'Alex' },
    offers: offered
      ? { [AUTHOR]: [{ objectId: 's1', shareKind: 'scene', name: 'Shared' }] }
      : {},
  });

/** Our own compose view of the mounted scene's camera `cam`. */
const VIEW = {
  id: 'view1',
  projectId: 'p1',
  kind: 'camera_view',
  name: 'Cam view',
  cameraNodeId: 'cam',
  parentId: null,
  rootComposeSceneId: 'cs1',
  x: 0,
  y: 0,
  width: 320,
  height: 180,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  config: {},
  visible: true,
};
const layers = () => testPeer().collection<{ id: string }>('compose_layer');
const seedCamera = () =>
  seedEditor({
    projectId: 'p1',
    nodes: [
      {
        id: 'cam',
        rootSceneNodeId: 's1',
        parentId: null,
        name: 'Cam',
        kind: 'camera',
        components: {},
      },
    ],
  });

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('deleting a mounted collab scene', () => {
  beforeEach(() => {
    mountCollabScene.mockClear();
    getCollabScenes.mockClear();
    useToastStore.setState({ toasts: [] } as never);
    useConnectionsStore.setState({ collabScenes: {}, connectedIds: [] });
  });

  it('removes it here; undo mounts it again from its author', async () => {
    seedScene();
    mountedHere(true);
    expect(mountedSceneLink('s1')).toEqual({
      peerId: AUTHOR,
      role: 'mounted',
      projectId: 'p1',
    });

    expect(await commitSceneDelete('s1')).toBe(true);
    expect(nodes().get('s1')).toBeUndefined();
    expect(nodes().get('n1')).toBeUndefined();
    expect(getCollabScenes).toHaveBeenCalled();

    // The undo is the re-mount, not a re-create of our old copy.
    expect(testPeer().undo()).toBe(true);
    await flush();
    expect(mountCollabScene).toHaveBeenCalledWith(AUTHOR, 's1', 'p1');
    expect(nodes().get('s1')).toBeUndefined();
  });

  it('undo while the author is offline says so and changes nothing', async () => {
    seedScene();
    mountedHere(false);
    await commitSceneDelete('s1');

    expect(testPeer().undo()).toBe(true);
    await flush();
    expect(mountCollabScene).not.toHaveBeenCalled();
    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].kind).toBe('error');
    expect(toasts[0].message).toContain('Alex');
    expect(nodes().get('s1')).toBeUndefined();
  });

  it('undo when the author no longer offers it says so and does not ask', async () => {
    seedScene();
    mountedHere(true, false);
    await commitSceneDelete('s1');

    expect(testPeer().undo()).toBe(true);
    await flush();
    expect(mountCollabScene).not.toHaveBeenCalled();
    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].kind).toBe('error');
    expect(toasts[0].message).toContain('no longer shares');
  });

  it('undo whose re-mount never arrives says so', async () => {
    vi.useFakeTimers();
    try {
      seedScene();
      mountedHere(true);
      await commitSceneDelete('s1');
      testPeer().undo();
      await vi.advanceTimersByTimeAsync(0);
      expect(mountCollabScene).toHaveBeenCalled();
      expect(useToastStore.getState().toasts).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(REMOUNT_TIMEOUT_MS);
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].message).toContain("Couldn't add");
    } finally {
      vi.useRealTimers();
    }
  });

  it('undo puts back our camera views of the scene once it is mounted again', async () => {
    seedScene();
    seedCamera();
    seedEditor({ projectId: 'p1', composeLayers: [VIEW] });
    mountedHere(true);
    await commitSceneDelete('s1');
    // Our server removes the views with the dropped scene.
    layers().remove('view1', { undo: false });
    expect(layers().get('view1')).toBeUndefined();

    // The author's snapshot arrives once the mount is asked for. (With a
    // server, the cache drop clears the tab's tombstones of the scene; this
    // standalone test peer is its own home and keeps them, so a newer stamp
    // stands in here.)
    expect(nodes().replica.isTombstoned('cam')).toBe(true);
    mountCollabScene.mockImplementationOnce(() => {
      setTimeout(() => {
        const v = { t: Date.now() + 60_000, c: 0, n: AUTHOR };
        for (const d of [
          { id: 's1', name: 'Shared', kind: 'scene', parentId: null },
          { id: 'cam', name: 'Cam', kind: 'camera', parentId: null },
        ])
          nodes().put(
            {
              ...d,
              projectId: 'p1',
              rootSceneNodeId: 's1',
              components: {},
              properties: {},
            } as never,
            { v }
          );
      }, 0);
      return Promise.resolve({});
    });
    testPeer().undo();
    for (let i = 0; i < 5; i++) await flush();
    expect(nodes().get('cam')).toBeTruthy();
    expect(layers().get('view1')).toMatchObject({ cameraNodeId: 'cam' });
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('redo removes it again once it is back', async () => {
    seedScene();
    mountedHere(true);
    await commitSceneDelete('s1');
    testPeer().undo();
    await flush();
    // The re-mount brought the scene back (the server's job; seeded here).
    seedScene();
    expect(testPeer().redo()).toBe(true);
    expect(nodes().get('s1')).toBeUndefined();
  });

  it('a scene we did not mount is deleted as a document action', async () => {
    seedScene();
    await commitSceneDelete('s1');
    expect(nodes().get('s1')).toBeUndefined();
    testPeer().undo();
    expect(nodes().get('s1')).toBeTruthy();
    expect(mountCollabScene).not.toHaveBeenCalled();
  });
});
