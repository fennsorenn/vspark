/**
 * The backend mesh's whitelist (principle 9): this server's tabs hold exactly
 * the rights each collection declares — no blanket grant — and tombstones keep
 * the ancestry that subtree grants are checked against, across a restart.
 *
 * A loopback peer attached to the backend mesh stands in for a tab
 * (`${serverPeerId}#tab`) or a remote collab peer.
 */
import {
  MODELS,
  MODELS_VERSION,
  SCENE_TREE_TYPES,
} from '@vspark/shared/models';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  createLoopbackPair,
  createMeshPeer,
  type Collection,
  type MeshPeer,
} from '@fennsorenn/mesh';
import { makeClientParticipantId } from '@vspark/shared/sync';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';

type Dto = Record<string, unknown> & { id: string };

/** Attach a peer to the backend mesh over loopback. Like a real tab, it
 *  places documents by the shared models and subscribes to the projects it
 *  may read: the server's grants to its tabs are rooted at the server's home,
 *  and a scene reaches that home through its project. */
function attach(peerId: string): {
  peer: MeshPeer;
  flush: () => Promise<void>;
} {
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(server.id, peerId);
  server.addTransport(lb.a);
  const peer = createMeshPeer({
    models: MODELS,
    modelsVersion: MODELS_VERSION,
    identity: { peerId },
    transports: [lb.b],
    ackTimeoutMs: 200,
  });
  // Holding the projects, which hang off the server's home, places what is
  // below them in the server's tree: the server decides their writes.
  peer.collection('project');
  void peer.subscribe({ types: ['project'] });
  return { peer, flush: lb.flush };
}

/** Who serves `sub` once things have settled: nobody, when no grant covers
 *  it (the subscription waits for one). */
async function servedBy(
  peer: MeshPeer,
  sub: ReturnType<typeof everything>,
  flush: () => Promise<void>
): Promise<string[]> {
  let handle: { sources(): string[] } | undefined;
  void peer.subscribe(sub).then((h) => (handle = h));
  for (let i = 0; i < 4; i++) await flush();
  return handle?.sources() ?? [];
}

/** Every document of `rtype` the server lets the subscriber read. */
const everything = (rtype: string) => ({ types: [rtype] });

describe('tab rights are what each collection declares', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  afterEach(() => resetBackendMesh());

  it('a tab can subscribe to the collections it is granted', async () => {
    const server = getMeshPeer()!;
    const { peer } = attach(makeClientParticipantId(server.id, 'tab1'));
    for (const rtype of [
      'scene_node',
      'behavior',
      'compose_layer',
      'animation_clip',
      'runtime_override',
    ]) {
      peer.collection(rtype, {
        channels: channelsOf(rtype),
      });
      await expect(peer.subscribe(everything(rtype))).resolves.toBeDefined();
    }
  });

  it('a tab cannot subscribe to server-to-server collections', async () => {
    const server = getMeshPeer()!;
    const { peer, flush } = attach(makeClientParticipantId(server.id, 'tab1'));
    peer.collection('node_stream', { channels: ['preview'] });
    expect(await servedBy(peer, everything('node_stream'), flush)).toEqual([]);
  });

  it('a remote peer gets nothing without a grant', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    await request(app)
      .post(`/api/projects/${proj.id}/scenes`)
      .send({ name: 'S', populate: false });
    const { peer, flush } = attach('someone-else');
    const nodes = peer.collection('scene_node');
    expect(await servedBy(peer, everything('scene_node'), flush)).toEqual([]);
    expect(nodes.all()).toEqual([]);
  });

  it('a tab cannot write a collection it may only read', async () => {
    const server = getMeshPeer()!;
    const { peer } = attach(makeClientParticipantId(server.id, 'tab1'));
    const clips = peer.collection<Dto>('animation_clip', {});
    await peer.subscribe(everything('animation_clip'));
    const res = await clips.create({ id: 'clip-x', name: 'forged' }).ack;
    expect(res.status).toBe('rejected');
    const row = getDb()
      .prepare('SELECT 1 FROM animation_clips WHERE id = ?')
      .get('clip-x');
    expect(row).toBeUndefined();
  });

  it('a tab can write the collections it authors', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'S' })
    ).body.data;
    const server = getMeshPeer()!;
    const { peer, flush } = attach(makeClientParticipantId(server.id, 'tab1'));
    const nodes = peer.collection<Dto>('scene_node');
    await peer.subscribe(everything('scene_node'));
    await flush();
    const res = await nodes.set(scene.id, 'name', 'Renamed by tab').ack;
    expect(res.status).toBe('acked');
  });
});

describe('tombstones keep their ancestry across a restart', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  afterEach(() => resetBackendMesh());

  it('persists ancestors and still serves the tombstone to a subtree grant', async () => {
    expect(await deleteThenRestartAndSubscribe(app, false)).toBe('deleted');
  });

  // Without ancestry the tombstone can't be placed under the grant's root.
  // Since phase 4 that does not decide the outcome here: the subscription is
  // served by the node's home, whose snapshot is complete for its home and
  // carries no tombstones there, so the subscriber drops the node it lacks.
  it("a row without ancestry (written before migration 042): the home's complete snapshot drops the node all the same", async () => {
    expect(await deleteThenRestartAndSubscribe(app, true)).toBe('deleted');
  });
});

async function deleteThenRestartAndSubscribe(
  app: Express,
  dropAncestry: boolean
): Promise<'deleted' | 'kept'> {
  {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'S' })
    ).body.data;
    const node = (
      await request(app)
        .post(`/api/scenes/${scene.id}/nodes`)
        .send({ name: 'Doomed', kind: 'group' })
    ).body.data;
    expect(node?.id).toBeTruthy();
    await request(app).delete(`/api/scene-nodes/${node.id}`).expect(200);

    const row = getDb()
      .prepare(
        "SELECT ancestors FROM mesh_tombstones WHERE rtype = 'scene_node' AND id = ?"
      )
      .get(node.id) as { ancestors: string | null } | undefined;
    expect(row?.ancestors && JSON.parse(row.ancestors)).toContain(scene.id);
    if (dropAncestry)
      getDb()
        .prepare('UPDATE mesh_tombstones SET ancestors = NULL WHERE id = ?')
        .run(node.id);

    // Restart the mesh: tombstones re-hydrate from SQLite.
    resetBackendMesh();
    initBackendMesh();
    const server = getMeshPeer()!;
    server.grants.grant({
      grantee: 'collab-peer',
      root: { rtype: 'scene_node', id: scene.id },
      types: SCENE_TREE_TYPES,
      rights: { read: true },
    });

    // The collab peer still holds the node from before the delete.
    const { peer } = attach('collab-peer');
    const nodes: Collection<Dto> = peer.collection<Dto>('scene_node', {
      parent: (d) =>
        typeof d.parentId === 'string'
          ? { rtype: 'scene_node', id: d.parentId as string }
          : typeof d.rootSceneNodeId === 'string' && d.rootSceneNodeId !== d.id
            ? { rtype: 'scene_node', id: d.rootSceneNodeId as string }
            : null,
    });
    nodes.put(
      {
        id: node.id,
        name: 'Doomed',
        rootSceneNodeId: scene.id,
        parentId: null,
      },
      { v: { t: 1, c: 0, n: server.id } }
    );
    await peer.subscribe({
      root: { rtype: 'scene_node', id: scene.id },
      types: ['scene_node'],
    });
    return nodes.get(node.id) === undefined ? 'deleted' : 'kept';
  }
}

function channelsOf(rtype: string): string[] | undefined {
  if (rtype === 'runtime_override' || rtype === 'data_field')
    return ['runtime'];
  return undefined;
}

describe('removing a node through the mesh', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  afterEach(() => resetBackendMesh());

  it('leaves no live document for its behaviors (no ghosts)', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'S' })
    ).body.data;
    const node = (
      await request(app)
        .post(`/api/scenes/${scene.id}/nodes`)
        .send({ name: 'Avatar', kind: 'group' })
    ).body.data;
    const beh = (
      await request(app)
        .post(`/api/scene-nodes/${node.id}/behaviors`)
        .send({ kind: 'breathing' })
    ).body.data;
    expect(beh?.id).toBeTruthy();

    const server = getMeshPeer()!;
    const { peer, flush } = attach(makeClientParticipantId(server.id, 'tab1'));
    const nodes = peer.collection<Dto>('scene_node');
    const behaviors = peer.collection<Dto>('behavior', {
      parent: (d) =>
        typeof d.nodeId === 'string'
          ? { rtype: 'scene_node', id: d.nodeId }
          : null,
    });
    await peer.subscribe(everything('scene_node'));
    await peer.subscribe(everything('behavior'));
    expect(behaviors.get(beh.id)).toBeDefined();

    // The tab deletes the node (what SceneGraph's delete does).
    expect((await nodes.remove(node.id).ack).status).toBe('acked');
    await flush();

    const rowGone = !getDb()
      .prepare('SELECT 1 FROM behaviors WHERE id = ?')
      .get(beh.id);
    expect(rowGone).toBe(true);
    // The DOCUMENT must be gone too — on the server and on the tab.
    expect(getMeshCollection('behavior')!.get(beh.id)).toBeUndefined();
    expect(behaviors.get(beh.id)).toBeUndefined();
  });
});

describe('compose layer guard', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  afterEach(() => resetBackendMesh());

  it("refuses a tab's feed template that does not compile, accepts one that does", async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const cs = (
      await request(app)
        .post(`/api/projects/${proj.id}/compose-scenes`)
        .send({ name: 'Out' })
    ).body.data;
    const layer = (
      await request(app)
        .post(`/api/compose-scenes/${cs.id}/layers`)
        .send({ kind: 'feed', name: 'Chat', config: { template: '<div />' } })
    ).body.data;
    expect(layer?.id).toBeTruthy();

    const server = getMeshPeer()!;
    const { peer } = attach(makeClientParticipantId(server.id, 'tab1'));
    const layers = peer.collection<Dto>('compose_layer', {});
    await peer.subscribe(everything('compose_layer'));

    const bad = await layers.set(layer.id, 'config.template', '<div>${(</div>')
      .ack;
    expect(bad.status).toBe('rejected');
    expect(
      (getMeshCollection('compose_layer')!.get(layer.id) as Dto).config
    ).toMatchObject({ template: '<div />' });

    const good = await layers.set(layer.id, 'config.template', '<p>hi</p>').ack;
    expect(good.status).toBe('acked');
  });
});

describe('server status documents', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  afterEach(() => resetBackendMesh());

  it('reach a tab that subscribes later, and go when their behavior does', async () => {
    const { publishTracking, publishStatus } =
      await import('../src/mesh/status.js');
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'S' })
    ).body.data;
    const node = (
      await request(app)
        .post(`/api/scenes/${scene.id}/nodes`)
        .send({ name: 'Avatar', kind: 'group' })
    ).body.data;
    const beh = (
      await request(app)
        .post(`/api/scene-nodes/${node.id}/behaviors`)
        .send({ kind: 'breathing' })
    ).body.data;

    // Published before any tab exists.
    publishTracking({ behaviorId: beh.id, connected: true });
    publishTracking({ behaviorId: beh.id, tracking: true });
    publishStatus('output_window', 'main', { state: 'ready' });

    const server = getMeshPeer()!;
    const { peer, flush } = attach(makeClientParticipantId(server.id, 'tab1'));
    const status = peer.collection<Dto>('server_status', {
      channels: ['runtime'],
    });
    // A status about a behavior hangs off it: the tab places it under the
    // server's home through the behavior, its node and the scene, as a real
    // tab (which opens all of them) does.
    peer.collection<Dto>('scene_node');
    peer.collection<Dto>('behavior');
    await peer.subscribe(everything('scene_node'));
    await peer.subscribe(everything('behavior'));
    await peer.subscribe(everything('server_status'));
    expect(status.get(`tracking:${beh.id}`)).toMatchObject({
      connected: true,
      tracking: true,
    });
    expect(status.get('output_window:main')).toMatchObject({ state: 'ready' });

    await request(app).delete(`/api/behaviors/${beh.id}`).expect(200);
    await flush();
    expect(status.get(`tracking:${beh.id}`)).toBeUndefined();
  });
});
