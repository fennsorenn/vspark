/**
 * Caches follow their subscriptions, on the backend (phase 4 of
 * dev-notes/plans/mesh-home-tree.md).
 *
 * A scene this server mounts is a cache of its author's home, kept in SQLite
 * (a persisted cache). A removal there deletes the row and leaves no lasting
 * delete record: the author's snapshot answers for the scene whenever the
 * subscription renews. Ending the link drops the cache. What this server is
 * the home of keeps its delete records (with their ancestry), as before.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  createLoopbackPair,
  createMeshPeer,
  type MeshPeer,
} from '@vspark/mesh';
import { MODELS, MODELS_VERSION } from '@vspark/shared/models';
import { makeClientParticipantId } from '@vspark/shared/sync';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  mirrorIntoMesh,
} from '../src/mesh/index.js';
import {
  collabSceneGrant,
  syncCollabLinks,
  unlinkCollabScene,
} from '../src/mesh/collab.js';
import { mountSharedScene } from '../src/multiplayer/collabScene.js';
import { getDb } from '../src/db/index.js';
import m074 from '../src/db/migrations/074_cache_tombstones.js';

type Dto = Record<string, unknown> & { id: string };

const SCENE = 'shared-scene';
const AUTHOR = 'AUTHOR';
const AUTHOR_PROJECT = 'author-project';

function attach(peerId: string) {
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(server.id, peerId);
  server.addTransport(lb.a);
  const peer = createMeshPeer({
    modelsVersion: MODELS_VERSION,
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

const node = (id: string, parentId: string | null, name: string): Dto => ({
  id,
  projectId: AUTHOR_PROJECT,
  rootSceneNodeId: SCENE,
  parentId,
  name,
  kind: id === SCENE ? 'scene' : 'group',
  components: {},
  properties: {},
});

const sceneDocs = (): Dto[] => [
  node(SCENE, null, 'Shared'),
  node('inner', null, 'Inner'),
  node('leaf', 'inner', 'Leaf'),
];

const rowIds = (sceneId: string) =>
  (
    getDb()
      .prepare('SELECT id FROM scene_nodes WHERE root_scene_node_id = ?')
      .all(sceneId) as { id: string }[]
  )
    .map((r) => r.id)
    .sort();

const tombstoneRows = () =>
  getDb()
    .prepare('SELECT id, ancestors FROM mesh_tombstones ORDER BY id')
    .all() as { id: string; ancestors: string | null }[];

const subscribeAll = (peer: MeshPeer) => {
  peer.collection('project');
  void peer.subscribe({ types: ['project', 'scene_node'] });
};

describe('a mounted scene is a persisted cache', () => {
  let app: Express;
  let localProject: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
  });

  /** The author holds the scene and grants us the collab shape; we mount it
   *  (the manager's mount path without the asset transfer), and a tab of
   *  ours reads everything. */
  async function mounted() {
    const server = getMeshPeer()!;
    const author = attach(AUTHOR);
    // The author's project hangs off the author's home, as on a server.
    author.peer
      .collection<Dto>('project')
      .create({ id: AUTHOR_PROJECT, name: 'Theirs', home: AUTHOR });
    const authorNodes = author.peer.collection<Dto>('scene_node');
    for (const d of sceneDocs()) authorNodes.create(d);
    author.peer.grants.grant(collabSceneGrant(server.id, SCENE));
    await author.flush();
    const docs = sceneDocs();
    mountSharedScene(
      {
        objectId: SCENE,
        rootName: 'Shared',
        nodes: docs,
        behaviors: [],
        cameraEffects: [],
        assets: [],
      } as never,
      localProject,
      AUTHOR
    );
    for (const d of docs) mirrorIntoMesh('scene_node', d.id);
    syncCollabLinks(server);
    const tab = attach(makeClientParticipantId(server.id, 'tab'));
    const tabNodes = tab.peer.collection<Dto>('scene_node');
    subscribeAll(tab.peer);
    const flush = async () => {
      for (let i = 0; i < 3; i++) {
        await author.flush();
        await tab.flush();
      }
    };
    await flush();
    expect(rowIds(SCENE)).toEqual(['inner', 'leaf', SCENE].sort());
    expect(tabNodes.get('leaf')).toBeTruthy();
    return { server, author, authorNodes, tab, tabNodes, flush };
  }

  it("the author's delete inside the scene deletes our rows and leaves no delete record", async () => {
    const x = await mounted();
    x.author.peer.removeTree('inner');
    await x.flush();
    expect(rowIds(SCENE)).toEqual([SCENE]);
    expect(getMeshCollection('scene_node')!.get('leaf')).toBeUndefined();
    expect(x.tabNodes.get('leaf')).toBeUndefined();
    expect(tombstoneRows()).toEqual([]);
  });

  it("the author's delete while we are offline is gone after the reconnect, rows and all", async () => {
    const x = await mounted();
    x.author.lb.disconnect();
    x.author.peer.removeTree('inner');
    x.authorNodes.update(SCENE, { name: 'Renamed offline' });
    await x.flush();
    // Still held while the author is away: the cache stays across a link drop.
    expect(rowIds(SCENE)).toEqual(['inner', 'leaf', SCENE].sort());

    x.author.lb.connect();
    await x.flush();
    // The author's snapshot is complete for its home: what it lacks goes.
    expect(rowIds(SCENE)).toEqual([SCENE]);
    const nodes = getMeshCollection('scene_node')!;
    expect(nodes.get('inner')).toBeUndefined();
    expect(nodes.get('leaf')).toBeUndefined();
    expect(nodes.replica.isTombstoned('inner')).toBe(false);
    expect(nodes.get(SCENE)?.name).toBe('Renamed offline');
    expect(x.tabNodes.get('inner')).toBeUndefined();
    expect(x.tabNodes.get('leaf')).toBeUndefined();
    expect(x.tabNodes.get(SCENE)?.name).toBe('Renamed offline');
    expect(tombstoneRows()).toEqual([]);
  });

  it('unlinking drops the mounted rows, here and at our tabs', async () => {
    const x = await mounted();
    unlinkCollabScene(x.server, SCENE);
    await x.flush();
    expect(rowIds(SCENE)).toEqual([]);
    expect(getMeshCollection('scene_node')!.get(SCENE)).toBeUndefined();
    expect(x.tabNodes.get(SCENE)).toBeUndefined();
    expect(x.tabNodes.get('leaf')).toBeUndefined();
    expect(tombstoneRows()).toEqual([]);
    // The author's scene is untouched.
    expect(x.authorNodes.get('leaf')).toBeTruthy();
  });

  it('a delete in our own project still saves its delete record, with ancestry', async () => {
    const scene = (
      await request(app)
        .post(`/api/projects/${localProject}/scenes`)
        .send({ name: 'Ours', populate: false })
    ).body.data.id as string;
    const n = (
      await request(app)
        .post(`/api/scenes/${scene}/nodes`)
        .send({ name: 'Doomed', kind: 'group' })
    ).body.data.id as string;
    await request(app).delete(`/api/scene-nodes/${n}`).expect(200);
    const row = tombstoneRows().find((r) => r.id === n);
    expect(row).toBeTruthy();
    expect(JSON.parse(row!.ancestors!)).toContain(scene);
  });
});

describe('migration 074 (cache tombstones)', () => {
  beforeEach(async () => {
    await makeTestApp();
  });

  it("deletes mounted scenes' delete records and keeps the others", () => {
    const db = getDb();
    db.prepare(
      `INSERT INTO collab_scenes (scene_id, peer_id, role, project_id)
       VALUES ('mounted-scene', 'P', 'mounted', 'proj'),
              ('authored-scene', 'Q', 'author', 'proj')`
    ).run();
    const tomb = {
      run: (id: string, ancestors: string | null) =>
        db
          .prepare(
            `INSERT INTO mesh_tombstones (rtype, id, v_t, v_c, v_n, ancestors)
           VALUES ('scene_node', ?, 1, 0, 'n', ?)`
          )
          .run(id, ancestors),
    };
    tomb.run('mounted-scene', null);
    tomb.run('inside-mounted', JSON.stringify(['parent', 'mounted-scene']));
    tomb.run('inside-authored', JSON.stringify(['authored-scene']));
    tomb.run('no-ancestry', null);
    db.exec(m074);
    expect(tombstoneRows().map((r) => r.id)).toEqual([
      'inside-authored',
      'no-ancestry',
    ]);
  });
});
