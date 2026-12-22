/**
 * Deleting a collab scene through the mesh (audit P#1, decided option 3).
 *
 * A tab's scene delete arrives at its server as ONE tx (children first, the
 * root last). The scene_node binding's `beforeTx` hook sees the whole set
 * before any of it is applied or passed on, so for a scene this server
 * MOUNTED it ends the collab link first. A removal that comes from the
 * author ends the link here once it has been applied. A scene this server
 * AUTHORS keeps its links when deleted, so an undo reaches its peers again.
 * The REST route is a plain mesh removal now and takes the same path.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  createLoopbackPair,
  createMeshPeer,
  type MeshMessage,
  type MeshPeer,
  type MeshTransport,
} from '@vspark/mesh';
import { MODELS } from '@vspark/shared/models';
import { makeClientParticipantId } from '@vspark/shared/sync';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  mirrorIntoMesh,
} from '../src/mesh/index.js';
import { syncCollabLinks } from '../src/mesh/collab.js';
import {
  mountSharedScene,
  registerCollabScene,
} from '../src/multiplayer/collabScene.js';
import { getDb } from '../src/db/index.js';

type Dto = Record<string, unknown> & { id: string };

const RUCD = { read: true, update: true, create: true, delete: true };
const SCENE = 'shared-scene';
const AUTHOR = 'AUTHOR';
const AUTHOR_PROJECT = 'author-project';

function recording(t: MeshTransport, log: MeshMessage[]): MeshTransport {
  return {
    start: (h) =>
      t.start({
        ...h,
        message: (peer, msg) => {
          log.push(msg);
          h.message(peer, msg);
        },
      }),
    stop: () => t.stop(),
  };
}

const kinds = (log: MeshMessage[]) =>
  log.filter((m) => m.t === 'op' || m.t === 'tx').map((m) => m.t);

/** Attach a peer to the backend mesh; `atServer` records what it sends. */
function attach(peerId: string, atServer: MeshMessage[] = []) {
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(server.id, peerId);
  server.addTransport(recording(lb.a, atServer));
  const peer = createMeshPeer({
    identity: { peerId },
    models: MODELS,
    transports: [lb.b],
    ackTimeoutMs: 500,
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await lb.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  return { peer, flush, lb };
}

const sceneDocs = (): Dto[] => [
  {
    id: SCENE,
    projectId: AUTHOR_PROJECT,
    rootSceneNodeId: SCENE,
    parentId: null,
    name: 'Shared',
    kind: 'scene',
    components: {},
    properties: {},
  },
  {
    id: 'inner',
    projectId: AUTHOR_PROJECT,
    rootSceneNodeId: SCENE,
    parentId: null,
    name: 'Inner',
    kind: 'group',
    components: {},
    properties: {},
  },
];

const links = (sceneId: string) =>
  getDb()
    .prepare('SELECT peer_id, role FROM collab_scenes WHERE scene_id = ?')
    .all(sceneId) as { peer_id: string; role: string }[];

const rowIds = (sceneId: string) =>
  (
    getDb()
      .prepare('SELECT id FROM scene_nodes WHERE root_scene_node_id = ?')
      .all(sceneId) as { id: string }[]
  ).map((r) => r.id);

const subscribeAll = (peer: MeshPeer) =>
  void peer.subscribe({
    entityRtype: 'scene_node',
    entityId: '*',
    includeDescendants: false,
    pathPrefix: '',
  });

describe('deleting a collab scene through the mesh', () => {
  let app: Express;
  let localProject: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
  });

  it('a tab deleting a mounted scene: one tx, the link ends before anything is removed', async () => {
    mountSharedScene(
      {
        objectId: SCENE,
        rootName: 'Shared',
        nodes: sceneDocs(),
        behaviors: [],
        cameraEffects: [],
        assets: [],
      } as never,
      localProject,
      AUTHOR
    );
    for (const d of sceneDocs()) mirrorIntoMesh('scene_node', d.id);
    expect(links(SCENE)).toEqual([{ peer_id: AUTHOR, role: 'mounted' }]);

    const server = getMeshPeer()!;
    const atServer: MeshMessage[] = [];
    const tab = attach(makeClientParticipantId(server.id, 'tab'), atServer);
    const tabNodes = tab.peer.collection<Dto>('scene_node');
    subscribeAll(tab.peer);
    await tab.flush();
    expect(tabNodes.get('inner')).toBeTruthy();

    // What the server's collection shows the moment the first removal lands.
    const linkedAtFirstRemove: number[] = [];
    getMeshCollection('scene_node')!.observe('**', (c) => {
      if (c.op === 'remove') linkedAtFirstRemove.push(links(SCENE).length);
    });
    atServer.length = 0;
    const acks = Promise.all(tab.peer.removeTree(SCENE).map((h) => h.ack));
    await tab.flush();
    expect((await acks).map((o) => o.status)).toEqual(['acked', 'acked']);

    expect(kinds(atServer)).toEqual(['tx']);
    expect(linkedAtFirstRemove).toEqual([0, 0]);
    expect(links(SCENE)).toEqual([]);
    expect(server.mountStampFor(SCENE)).toBeUndefined();
    expect(rowIds(SCENE)).toEqual([]);
  });

  it('the author deleting the scene: it goes here too, and the mounted link is dropped', async () => {
    mountSharedScene(
      {
        objectId: SCENE,
        rootName: 'Shared',
        nodes: sceneDocs(),
        behaviors: [],
        cameraEffects: [],
        assets: [],
      } as never,
      localProject,
      AUTHOR
    );
    const atServer: MeshMessage[] = [];
    const author = attach(AUTHOR, atServer);
    const authorNodes = author.peer.collection<Dto>('scene_node');
    for (const d of sceneDocs()) authorNodes.create(d);
    author.peer.grants.grant({
      grantee: getMeshPeer()!.id,
      entityRtype: '*',
      entityId: SCENE,
      includeDescendants: true,
      pathPrefix: '',
      rights: RUCD,
    });
    await author.flush();
    syncCollabLinks(getMeshPeer()!); // the mounted side subscribes
    await author.flush();
    expect(getMeshCollection('scene_node')!.get('inner')).toBeTruthy();

    atServer.length = 0;
    author.peer.removeTree(SCENE);
    await author.flush();

    expect(kinds(atServer)).toEqual(['tx']);
    expect(getMeshCollection('scene_node')!.get(SCENE)).toBeUndefined();
    expect(rowIds(SCENE)).toEqual([]);
    expect(links(SCENE)).toEqual([]);
    // Our subscription to the author went with the link.
    expect(
      getMeshPeer()!
        .status()
        .subscriptions.filter((s) => s.sub.entityId === SCENE)
    ).toEqual([]);
  });

  /** A scene this server authors, mounted by MOUNTER (subscribed). */
  async function authoredAndMounted() {
    const sceneId = (
      await request(app)
        .post(`/api/projects/${localProject}/scenes`)
        .send({ name: 'Ours', populate: false })
    ).body.data.id as string;
    const peerId = 'MOUNTER';
    registerCollabScene(sceneId, peerId, 'author', localProject);
    const server = getMeshPeer()!;
    const mounter = attach(peerId);
    syncCollabLinks(server); // grants the mounting peer the scene
    await mounter.flush();
    const mounted = mounter.peer.collection<Dto>('scene_node');
    void mounter.peer.subscribe({
      entityRtype: '*',
      entityId: sceneId,
      includeDescendants: true,
      pathPrefix: '',
    });
    await mounter.flush();
    expect(mounted.get(sceneId)).toBeTruthy();
    const grantsTo = () =>
      server.grants
        .list()
        .filter((g) => g.grantee === peerId && g.entityId === sceneId);
    return { sceneId, peerId, server, mounter, mounted, grantsTo };
  }

  it('REST DELETE of a scene we author reaches the peer that mounts it; the link stays', async () => {
    const { sceneId, peerId, mounter, mounted, grantsTo } =
      await authoredAndMounted();

    const del = await request(app).delete(`/api/scenes/${sceneId}`);
    expect(del.status).toBe(200);
    await mounter.flush();

    expect(mounted.get(sceneId)).toBeUndefined();
    expect(links(sceneId)).toEqual([{ peer_id: peerId, role: 'author' }]);
    expect(grantsTo()).toHaveLength(1);
  });

  it("undo of a tab's delete of a scene we author brings it back at the mounting peer", async () => {
    const { sceneId, peerId, server, mounter, mounted, grantsTo } =
      await authoredAndMounted();
    const tab = attach(makeClientParticipantId(server.id, 'tab'));
    const tabNodes = tab.peer.collection<Dto>('scene_node');
    subscribeAll(tab.peer);
    await tab.flush();
    expect(tabNodes.get(sceneId)).toBeTruthy();
    const flush = async () => {
      for (let i = 0; i < 3; i++) {
        await tab.flush();
        await mounter.flush();
      }
    };

    const acks = Promise.all(tab.peer.removeTree(sceneId).map((h) => h.ack));
    await flush();
    expect((await acks).every((o) => o.status === 'acked')).toBe(true);
    expect(mounted.get(sceneId)).toBeUndefined();

    expect(tab.peer.undo()).toBe(true);
    await flush();
    expect(rowIds(sceneId)).toContain(sceneId);
    expect(mounted.get(sceneId)).toBeTruthy();
    expect(links(sceneId)).toEqual([{ peer_id: peerId, role: 'author' }]);
    expect(grantsTo()).toHaveLength(1);
  });
});
