/**
 * Runtime patches in the writer's tree (phase 6 of
 * dev-notes/plans/mesh-home-tree.md).
 *
 * This server (B) mounts a scene an author (A) shares with it. Runtime state
 * B's own graphs write about the mounted content — a spawned copy of a
 * mounted clip's owner, a data field scoped to a mounted node — hangs off
 * B's home, not the author's tree: B decides and keeps it, B's tabs read it
 * through the grant rooted at B's home, and the author never holds it. The
 * author restarting does not touch it; the target leaving B's replica ends it.
 * Own-home spawns and fields are covered unchanged by spawn.docs.test.ts and
 * mesh.runtimeOverrides.test.ts.
 *
 * Two-peer helpers are copied from mesh.mounts.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createMeshPeer, makeClientParticipantId } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS, typedCollection, RUNTIME } from '@vspark/shared/models';
import type { SpawnDoc } from '@vspark/shared/spawn';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { collabSceneGrant } from '../src/mesh/collab.js';
import {
  dataFieldCollection,
  dataFieldKey,
  dataFieldPatchKey,
} from '../src/mesh/runtime.js';
import { spawnCollection } from '../src/mesh/spawns.js';
import { SpawnManager } from '../src/spawn/manager.js';
import { DataChannelManager } from '../src/data_channels/manager.js';
import { resetClipLifecycle } from '../src/track_clips/lifecycle.js';
import { putDoc } from './helpers/mesh.js';

type Dto = Record<string, unknown> & { id: string };

const SCENE = 'shared-scene';
const AUTHOR = 'AUTHOR';
const AUTHOR_PROJECT = 'author-project';
const CLIP = 'clip-1';

const settle = async (flushes: Array<() => Promise<void>>) => {
  for (let i = 0; i < 10; i++) {
    for (const f of flushes) await f();
    await new Promise((r) => setTimeout(r, 0));
  }
};

/** Attach a peer to the backend mesh. */
function attach(peerId: string) {
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(server.id, peerId);
  server.addTransport(lb.a);
  const peer = createMeshPeer({
    identity: { peerId },
    models: MODELS,
    transports: [lb.b],
    ackTimeoutMs: 500,
  });
  return { peer, lb, flush: () => settle([lb.flush]) };
}

/** The author: its project, the shared scene with one node carrying a clip,
 *  and the collab grant for this server. Called again for a restart (a fresh
 *  peer with the same id and the same authored documents, no runtime ones). */
function startAuthor() {
  const a = attach(AUTHOR);
  for (const r of ['track_clip', 'spawn', 'data_field']) a.peer.collection(r);
  putDoc(typedCollection<Dto>(a.peer, 'project'), {
    id: AUTHOR_PROJECT,
    name: 'Theirs',
    home: AUTHOR,
  });
  const nodes = typedCollection<Dto>(a.peer, 'scene_node');
  putDoc(nodes, {
    id: SCENE,
    projectId: AUTHOR_PROJECT,
    rootSceneNodeId: SCENE,
    parentId: null,
    name: 'Shared',
    kind: 'scene',
    components: {},
    properties: {},
  });
  putDoc(nodes, {
    id: 'inner',
    projectId: AUTHOR_PROJECT,
    rootSceneNodeId: SCENE,
    parentId: null,
    name: 'Inner',
    kind: 'group',
    hidden: true,
    components: {},
    properties: {},
  });
  putDoc(typedCollection<Dto>(a.peer, 'track_clip'), {
    id: CLIP,
    name: 'Fly',
    ownerNodeId: 'inner',
    duration: 60,
  });
  a.peer.grants.grant(collabSceneGrant(getMeshPeer()!.id, SCENE, 'Shared'));
  return a;
}

describe('runtime patches in the writer tree', () => {
  let app: Express;
  let localProject: string;
  let spawns: SpawnManager;
  let fields: DataChannelManager;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
    spawns = new SpawnManager();
    spawns.init();
    fields = new DataChannelManager();
    fields.init();
  });
  afterEach(() => {
    spawns.dispose();
    fields.dispose();
    resetClipLifecycle();
    resetBackendMesh();
  });

  const nodes = () => getMeshCollection('scene_node')!;

  const mount = async (projectId = localProject): Promise<string> => {
    const res = await request(app)
      .post('/api/connections/collab/mount')
      .send({ ownerPeerId: AUTHOR, sceneId: SCENE, projectId })
      .expect(200);
    return res.body.data.mountId as string;
  };

  /** The author shares, this server mounts, a tab of ours reads the mounted
   *  content and our runtime documents. */
  async function mounted(beforeMount?: () => void) {
    const server = getMeshPeer()!;
    let author = startAuthor();
    const tab = attach(makeClientParticipantId(server.id, 'tab'));
    for (const r of ['share', 'project', 'scene_node', 'spawn', 'data_field']) {
      tab.peer.collection(r);
      void tab.peer.subscribe({ types: [r] });
    }
    const flush = () => settle([author.lb.flush, tab.lb.flush]);
    await flush();
    beforeMount?.();
    const mountId = await mount();
    await flush();
    expect(getMeshCollection('track_clip')!.get(CLIP)).toBeTruthy();
    return {
      server,
      get author() {
        return author;
      },
      tab,
      mountId,
      flush,
      /** The author restarts: its runtime documents are gone, its authored
       *  ones come back as they were. */
      async restartAuthor() {
        author.lb.disconnect();
        author.peer.close();
        await flush();
        author = startAuthor();
        await flush();
      },
    };
  }

  it("a spawn of a mounted clip hangs off this server's home; the author never holds it", async () => {
    const x = await mounted();
    const ref = spawns.spawn(CLIP)!;
    expect(ref).toBeTruthy();
    await x.flush();
    const doc = spawnCollection()!.get(ref.tmpNodeId) as SpawnDoc;
    expect(doc).toMatchObject({
      source: 'inner',
      sceneId: SCENE,
      clip: CLIP,
      home: x.server.id,
    });
    expect(x.server.tree.parentOf(ref.tmpNodeId)?.id).toBe(x.server.id);
    expect(x.server.decider.isSelf('spawn', ref.tmpNodeId)).toBe(true);
    expect(x.tab.peer.collection('spawn').get(ref.tmpNodeId)).toBeTruthy();
    expect(
      x.author.peer.collection('spawn').get(ref.tmpNodeId)
    ).toBeUndefined();
  });

  it("the spawn survives the author's restart", async () => {
    const x = await mounted();
    const ref = spawns.spawn(CLIP)!;
    await x.flush();
    await x.restartAuthor();
    expect(nodes().get('inner')).toBeTruthy();
    expect(spawnCollection()!.get(ref.tmpNodeId)).toBeTruthy();
    expect(x.tab.peer.collection('spawn').get(ref.tmpNodeId)).toBeTruthy();
    expect(
      x.author.peer.collection('spawn').get(ref.tmpNodeId)
    ).toBeUndefined();
  });

  it('the spawn ends when the author deletes its source', async () => {
    const x = await mounted();
    const ref = spawns.spawn(CLIP)!;
    await x.flush();
    x.author.peer.collection('scene_node').remove('inner');
    await x.flush();
    expect(nodes().get('inner')).toBeUndefined();
    expect(spawnCollection()!.get(ref.tmpNodeId)).toBeUndefined();
    expect(x.tab.peer.collection('spawn').get(ref.tmpNodeId)).toBeUndefined();
  });

  it('the spawn ends when the last mount goes (the cache is dropped)', async () => {
    const x = await mounted();
    const ref = spawns.spawn(CLIP)!;
    await x.flush();
    await request(app).delete(`/api/scene-nodes/${x.mountId}`).expect(200);
    await x.flush();
    expect(nodes().get('inner')).toBeUndefined();
    expect(spawnCollection()!.get(ref.tmpNodeId)).toBeUndefined();
    expect(x.tab.peer.collection('spawn').get(ref.tmpNodeId)).toBeUndefined();
  });

  it("a field scoped to a mounted node is a patch in this server's tree; the author's own field is untouched", async () => {
    const x = await mounted();
    const authorFields = typedCollection<Dto>(x.author.peer, 'data_field');
    const own = dataFieldKey('inner', 'score');
    putDoc(
      authorFields,
      {
        id: own,
        scope: 'inner',
        scopeKind: 'scene_node',
        field: 'score',
        value: 1,
      },
      { channel: RUNTIME }
    );
    await x.flush();
    const col = dataFieldCollection()!;
    expect(col.get(own)?.value).toBe(1);

    // The seed does not mask the author's value.
    fields.seed('inner', { score: null, label: null });
    await x.flush();
    const patch = (f: string) => dataFieldPatchKey(x.server.id, 'inner', f);
    expect(col.get(patch('score'))).toBeUndefined();
    expect(col.get(patch('label'))).toMatchObject({
      value: null,
      seeded: true,
    });

    fields.set('inner', { score: 3 });
    await x.flush();
    expect(col.get(patch('score'))).toMatchObject({
      scope: 'inner',
      scopeKind: 'scene_node',
      home: x.server.id,
      field: 'score',
      value: 3,
    });
    expect(col.get(patch('score'))?.seeded).toBeUndefined();
    expect(x.server.tree.parentOf(patch('score'))?.id).toBe(x.server.id);
    expect(x.server.decider.isSelf('data_field', patch('score'))).toBe(true);
    expect(
      x.tab.peer.collection('data_field').get(patch('score'))
    ).toBeTruthy();
    // The author's field is the author's, on both sides.
    expect(col.get(own)?.value).toBe(1);
    expect(authorFields.get(own)?.value).toBe(1);
    expect(authorFields.get(patch('score'))).toBeUndefined();

    // The author's restart leaves the patch.
    await x.restartAuthor();
    expect(col.get(patch('score'))?.value).toBe(3);

    // Clearing the scope removes only our patches.
    putDoc(
      typedCollection<Dto>(x.author.peer, 'data_field'),
      {
        id: own,
        scope: 'inner',
        scopeKind: 'scene_node',
        field: 'score',
        value: 1,
      },
      { channel: RUNTIME }
    );
    await x.flush();
    fields.clear('inner');
    await x.flush();
    expect(col.get(patch('score'))).toBeUndefined();
    expect(col.get(patch('label'))).toBeUndefined();
    expect(col.get(own)?.value).toBe(1);
    expect(x.author.peer.collection('data_field').get(own)).toBeTruthy();
  });

  it('a patch ends when its node leaves the replica', async () => {
    const x = await mounted();
    fields.set('inner', { score: 3 });
    await x.flush();
    const patch = dataFieldPatchKey(x.server.id, 'inner', 'score');
    expect(dataFieldCollection()!.get(patch)).toBeTruthy();
    await request(app).delete(`/api/scene-nodes/${x.mountId}`).expect(200);
    await x.flush();
    expect(dataFieldCollection()!.get(patch)).toBeUndefined();
    expect(x.tab.peer.collection('data_field').get(patch)).toBeUndefined();
  });

  it('fields scoped to our own nodes keep the plain key and no home', async () => {
    const x = await mounted();
    fields.set(x.mountId, { score: 2 });
    await x.flush();
    const doc = dataFieldCollection()!.get(dataFieldKey(x.mountId, 'score'));
    expect(doc).toMatchObject({ scope: x.mountId, scopeKind: 'scene_node' });
    expect(doc?.home).toBeUndefined();
    expect(x.server.tree.parentOf(doc!.id)?.id).toBe(x.mountId);
  });

  it('a scope looked up before its scene is mounted is a patch once mounted', async () => {
    // set_data binds (and reads its scope's kind) before the mount brings the
    // node into the replica: the miss must not stick.
    const x = await mounted(() => fields.clear('inner'));
    fields.set('inner', { score: 3 });
    await x.flush();
    const col = dataFieldCollection()!;
    expect(
      col.get(dataFieldPatchKey(x.server.id, 'inner', 'score'))?.value
    ).toBe(3);
    expect(col.get(dataFieldKey('inner', 'score'))).toBeUndefined();
  });

  it('a seeded patch updates to a real value on the first set', async () => {
    const x = await mounted();
    fields.seed('inner', { label: null });
    fields.set('inner', { label: 'hi' });
    await x.flush();
    const doc = dataFieldCollection()!.get(
      dataFieldPatchKey(x.server.id, 'inner', 'label')
    );
    expect(doc).toMatchObject({ value: 'hi' });
    expect(doc?.seeded).toBeUndefined();
  });

  it('clearing one field of a mounted scope removes only our patch of it', async () => {
    const x = await mounted();
    const own = dataFieldKey('inner', 'score');
    putDoc(
      typedCollection<Dto>(x.author.peer, 'data_field'),
      {
        id: own,
        scope: 'inner',
        scopeKind: 'scene_node',
        field: 'score',
        value: 1,
      },
      { channel: RUNTIME }
    );
    fields.set('inner', { score: 3, label: 'x' });
    await x.flush();
    const col = dataFieldCollection()!;
    const patch = (f: string) => dataFieldPatchKey(x.server.id, 'inner', f);
    fields.clear('inner', 'score');
    await x.flush();
    expect(col.get(patch('score'))).toBeUndefined();
    expect(col.get(patch('label'))?.value).toBe('x');
    expect(col.get(own)?.value).toBe(1);
    expect(x.author.peer.collection('data_field').get(own)).toBeTruthy();
  });

  it("clearAll removes our fields and patches, not the author's cached ones", async () => {
    const x = await mounted();
    const own = dataFieldKey('inner', 'score');
    putDoc(
      typedCollection<Dto>(x.author.peer, 'data_field'),
      {
        id: own,
        scope: 'inner',
        scopeKind: 'scene_node',
        field: 'score',
        value: 1,
      },
      { channel: RUNTIME }
    );
    fields.set('inner', { score: 3 });
    fields.set('', { title: 'g' });
    await x.flush();
    const col = dataFieldCollection()!;
    fields.clearAll();
    await x.flush();
    expect(
      col.get(dataFieldPatchKey(x.server.id, 'inner', 'score'))
    ).toBeUndefined();
    expect(col.get(dataFieldKey('', 'title'))).toBeUndefined();
    expect(col.get(own)?.value).toBe(1);
    expect(x.author.peer.collection('data_field').get(own)).toBeTruthy();
  });

  it('a patch scoped to a compose layer ends when the layer leaves the replica', async () => {
    // No mounted layer is needed to exercise the removal tap: a patch of ours
    // scoped to a layer id is removed when that layer is removed.
    const server = getMeshPeer()!;
    const cs = (
      await request(app)
        .post(`/api/projects/${localProject}/compose-scenes`)
        .send({ name: 'Out' })
    ).body.data;
    const layer = (
      await request(app)
        .post(`/api/compose-scenes/${cs.id}/layers`)
        .send({ kind: 'text', name: 'Caption', config: { content: 'x' } })
    ).body.data;
    const id = dataFieldPatchKey(server.id, layer.id, 'score');
    putDoc(
      dataFieldCollection()!,
      {
        id,
        scope: layer.id,
        scopeKind: 'compose_layer',
        home: server.id,
        field: 'score',
        value: 3,
      },
      { channel: RUNTIME }
    );
    expect(dataFieldCollection()!.get(id)).toBeTruthy();
    await request(app).delete(`/api/compose-layers/${layer.id}`).expect(200);
    expect(dataFieldCollection()!.get(id)).toBeUndefined();
  });
});
