/**
 * Mounting a shared scene and removing it again (phase 5, mesh-home-tree.md):
 * a mount is a scene of our project whose
 * `components.remoteRef` names the shared scene's root. Mounting writes it,
 * removing it deletes it — ordinary document writes of ours, one undo step
 * each, with no REST call. The shared scene is its author's: removing a mount
 * leaves the cached content alone (our server drops it when no mount is left).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedEditor, seedShare, testPeer } from './helpers/mesh';
import {
  commitNodeCreate,
  commitSceneDelete,
  commitSceneMount,
} from '../src/mesh/writes';
import type { StageObject } from '../src/store/editorTypes';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';
import { parentOf } from '../src/mesh/tree';

type Node = StageObject & Record<string, unknown>;
const scenes = () => typedCollection<Node>(testPeer(), 'scene');
const nodes = () => typedCollection<Node>(testPeer(), 'scene_node');
const layers = () =>
  typedCollection<{ id: string }>(testPeer(), 'compose_layer');
const AUTHOR = 'author-peer';

/** The author's scene S as our server caches it: unchanged, so it names the
 *  author's project. */
function seedCachedScene() {
  const v = () => ({ t: Date.now(), c: 0, n: AUTHOR });
  for (const d of [
    { id: 'S', name: 'Shared' },
    { id: 'cam', name: 'Cam', kind: 'camera', rootSceneNodeId: 'S' },
  ])
    loadDoc(
      d.id === 'S' ? scenes() : nodes(),
      {
        ...d,
        projectId: 'author-project',
        parentId: null,
        components: {},
        properties: {},
      } as never,
      { v: v() }
    );
}

/** Our compose view of the shared scene's camera. */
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

const fetchSpy = vi.fn();

describe('mount documents', () => {
  beforeEach(() => {
    seedEditor({ projectId: 'p1', scenes: [] });
    fetchSpy.mockClear();
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('commitSceneMount writes a scene of ours pointing at the share', () => {
    const share = seedShare({
      home: AUTHOR,
      rootId: 'S',
      offer: { name: 'Stage', kind: 'scene' },
    });
    const id = commitSceneMount(share);
    expect(scenes().get(id)).toMatchObject({
      id,
      name: 'Stage',
      components: {
        remoteRef: { ownerPeerId: AUTHOR, remoteObjectId: 'S', name: 'Stage' },
      },
    });
    expect(parentOf(scenes().get(id))).toEqual({ rtype: 'project', id: 'p1' });
    // One undo step takes it back out.
    expect(testPeer().undo()).toBe(true);
    expect(scenes().get(id)).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('removing a mount is one undo step with its camera views', async () => {
    const share = seedShare({
      home: AUTHOR,
      rootId: 'S',
      offer: { kind: 'scene' },
    });
    seedCachedScene();
    seedEditor({ projectId: 'p1', composeLayers: [VIEW] });
    const mount = commitSceneMount(share);

    expect(await commitSceneDelete(mount)).toBe(true);
    expect(scenes().get(mount)).toBeUndefined();
    expect(layers().get('view1')).toBeUndefined();
    // The test peer is our server: with no mount of the share left it stops
    // subscribing and drops its copy of the author's scene (the author keeps
    // it).
    expect(scenes().get('S')).toBeUndefined();
    expect(nodes().get('cam')).toBeUndefined();

    // Undo recreates the mount (our server subscribes again; the content
    // comes back from the author once reachable) and the views.
    expect(testPeer().undo()).toBe(true);
    expect(scenes().get(mount)).toBeTruthy();
    expect(layers().get('view1')).toMatchObject({ cameraNodeId: 'cam' });

    // Redo removes both again.
    expect(testPeer().redo()).toBe(true);
    expect(scenes().get(mount)).toBeUndefined();
    expect(layers().get('view1')).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps the camera views while another mount in the project shows the scene', async () => {
    const share = seedShare({
      home: AUTHOR,
      rootId: 'S',
      offer: { kind: 'scene' },
    });
    seedCachedScene();
    seedEditor({ projectId: 'p1', composeLayers: [VIEW] });
    const first = commitSceneMount(share);
    const second = commitSceneMount(share);

    expect(await commitSceneDelete(first)).toBe(true);
    expect(scenes().get(first)).toBeUndefined();
    expect(scenes().get(second)).toBeTruthy();
    expect(layers().get('view1')).toBeTruthy();
  });

  it('a node created in a mounted scene goes under the shared root', async () => {
    const share = seedShare({
      home: AUTHOR,
      rootId: 'S',
      offer: { kind: 'scene' },
    });
    seedCachedScene();
    const mount = commitSceneMount(share);
    const create = vi.spyOn(nodes(), 'create');
    // No author is linked here, so the create is refused as offline; what
    // matters is the document it wrote.
    await commitNodeCreate(mount, { name: 'Lamp', kind: 'light' }).catch(
      () => {}
    );
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      name: 'Lamp',
    });
    expect(create.mock.calls[0]?.[1]).toMatchObject({
      parent: { rtype: 'scene', id: 'S' },
    });
  });

  it('a scene of our own is deleted with its content', async () => {
    seedEditor({
      projectId: 'p1',
      scenes: [{ id: 's1', name: 'Own' }],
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
    expect(await commitSceneDelete('s1')).toBe(true);
    expect(scenes().get('s1')).toBeUndefined();
    expect(nodes().get('n1')).toBeUndefined();
    testPeer().undo();
    expect(scenes().get('s1')).toBeTruthy();
    expect(nodes().get('n1')).toBeTruthy();
  });
});
