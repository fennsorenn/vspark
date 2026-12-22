/**
 * Deleting a scene this server mounted from its author (audit P#1, decided
 * 2026-12-22): it is removed from this project only — the server turns the
 * removal into a local eviction — so its undo is not a document undo: it
 * mounts the scene again from the author, or says why it can't while the
 * author is offline.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testPeer, seedEditor } from './helpers/mesh';
import { commitSceneDelete, mountedSceneLink } from '../src/mesh/writes';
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

const mountedHere = (connected: boolean) =>
  useConnectionsStore.setState({
    collabScenes: { s1: { peerId: AUTHOR, role: 'mounted', projectId: 'p1' } },
    connectedIds: connected ? [AUTHOR] : [],
    nameById: { [AUTHOR]: 'Alex' },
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
