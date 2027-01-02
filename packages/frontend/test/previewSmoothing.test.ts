/**
 * Another tab's gesture glides instead of snapping (previewSmoother). Its
 * previews reach this peer as overlays on the lossy channel; the observer
 * started by `startPreviewSmoothing` tweens what this tab shows (`liveNodes`)
 * toward them. A second peer stands in for the other tab.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMeshPeer } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS, typedCollection } from '@vspark/shared/models';
import { testPeer } from './helpers/mesh';

import { useLiveViewStore } from '../src/store/liveViewStore';
import { loadDoc } from './helpers/mesh';

const node = {
  id: 'n1',
  rootSceneNodeId: 's1',
  projectId: 'p1',
  parentId: null,
  name: 'N',
  kind: 'group',
  components: {
    transform: { type: 'transform', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
  },
};

async function twoTabs() {
  const here = testPeer();
  const lb = createLoopbackPair(here.id, 'other');
  here.addTransport(lb.a);
  const other = createMeshPeer({
    identity: { peerId: 'other' },
    models: MODELS,
    transports: [lb.b],
  });
  const theirs = typedCollection<Record<string, unknown>>(other, 'scene_node');
  // The node hangs off its scene s1 (rootSceneNodeId); the grant is rooted
  // there. The other peer holds s1 too: its share of s1 places the scene
  // there, which is how it knows this peer decides the node.
  here.grants.grant({
    grantee: 'other',
    root: { rtype: 'scene_node', id: 's1' },
    types: ['scene_node'],
    rights: { read: true, update: true },
  });
  loadDoc(
    here.collection('scene_node'),
    {
      id: 's1',
      rootSceneNodeId: 's1',
      projectId: 'p1',
      parentId: null,
      name: 'S',
      kind: 'scene',
      components: {},
    },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
  loadDoc(here.collection('scene_node'), node, {
    v: { t: 1, c: 0, n: 'seed' },
  });
  await lb.flush();
  await other.subscribe({ types: ['scene_node'] });
  await lb.flush();
  const { startPreviewSmoothing } = await import('../src/previewSmoother');
  const stop = startPreviewSmoothing(here);
  return { theirs, flush: lb.flush, stop, close: () => other.close() };
}

describe('preview smoothing', () => {
  beforeEach(() => {
    // Tween state is module-level: a fresh module per test.
    vi.resetModules();
    vi.stubGlobal('requestAnimationFrame', () => 1); // tweens stay in flight
    useLiveViewStore.setState({ liveNodes: {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('tweens a node another tab is dragging', async () => {
    const t = await twoTabs();
    t.theirs.set('n1', 'components.transform.x', 8, { channel: 'preview' });
    await t.flush();
    const { hasNodeTween } = await import('../src/previewSmoother');
    expect(hasNodeTween('n1')).toBe(true);
    t.stop();
    t.close();
  });

  it('a rotation preview tweens all three axes together', async () => {
    const t = await twoTabs();
    t.theirs.set('n1', 'components.transform.ry', 1.2, { channel: 'preview' });
    await t.flush();
    const { hasNodeTween } = await import('../src/previewSmoother');
    expect(hasNodeTween('n1')).toBe(true);
    t.stop();
    t.close();
  });

  it("this tab's own previews are not tweened", async () => {
    const t = await twoTabs();
    testPeer()
      .collection('scene_node')
      .set('n1', 'components.transform.z', 3, { channel: 'preview' });
    const { hasNodeTween } = await import('../src/previewSmoother');
    expect(hasNodeTween('n1')).toBe(false);
    t.stop();
    t.close();
  });

  it('tweens a node that has no transform committed yet', async () => {
    const t = await twoTabs();
    const { components: _c, ...bare } = node;
    loadDoc(
      testPeer().collection('scene_node'),
      { ...bare, id: 'n2' },
      { v: { t: 2, c: 0, n: 'seed' } }
    );
    await t.flush();
    t.theirs.set('n2', 'components.transform.x', 3, { channel: 'preview' });
    await t.flush();
    const { hasNodeTween } = await import('../src/previewSmoother');
    expect(hasNodeTween('n2')).toBe(true);
    t.stop();
    t.close();
  });

  it("this tab's committed transform clears what it showed for the gesture", async () => {
    const t = await twoTabs();
    // The smoother's own store instance (modules are reset per test).
    const { useLiveViewStore: store } =
      await import('../src/store/liveViewStore');
    store.getState().setLiveNode('n1', { x: 5 });
    testPeer().collection('scene_node').set('n1', 'components.transform.x', 5);
    await t.flush();
    expect(store.getState().liveNodes.n1).toBeUndefined();
    t.stop();
    t.close();
  });
});
