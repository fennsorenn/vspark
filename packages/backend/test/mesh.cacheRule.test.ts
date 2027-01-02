/**
 * Caches follow their subscriptions, on the backend (phases 4 and 5 of
 * dev-notes/plans/mesh-home-tree.md).
 *
 * A scene this server mounts is a cache of its author's home, held in the
 * mesh replica and mesh_cache (never a scene_nodes row here). A removal there leaves no lasting
 * delete record: the author's snapshot answers for the scene whenever the
 * subscription renews. Removing the last mount drops the cache. What this
 * server is the home of keeps its delete records (with their ancestry), as
 * before.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  createMeshPeer,
  makeClientParticipantId,
  type MeshPeer,
} from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS, typedCollection } from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { collabSceneGrant } from '../src/mesh/collab.js';
import { createSceneMount } from '../src/mesh/mounts.js';
import { getDb } from '../src/db/index.js';
import { oldShareTables } from './helpers/oldShareTables.js';
import m074 from '../src/db/migrations/074_cache_tombstones.js';
import { putDoc, removeTree, sceneOf } from './helpers/mesh.js';

type Dto = Record<string, unknown> & { id: string };

const SCENE = 'shared-scene';
const AUTHOR = 'AUTHOR';
const AUTHOR_PROJECT = 'author-project';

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

/** The scene's documents in this server's replica. */
const cachedIds = (sceneId: string) =>
  getMeshPeer()!
    .tree.subtree(sceneId)
    .filter((r) => r.rtype.startsWith('scene'))
    .map((r) => r.id)
    .sort();

const tombstoneRows = () =>
  getDb()
    .prepare('SELECT id, ancestors FROM mesh_tombstones ORDER BY id')
    .all() as { id: string; ancestors: string | null }[];

const subscribeAll = (peer: MeshPeer) => {
  for (const r of ['share', 'project', 'scene', 'scene_node']) {
    peer.collection(r);
    void peer.subscribe({ types: [r] });
  }
};

describe('a mounted scene is a cache in the replica', () => {
  let app: Express;
  let localProject: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
  });

  /** The author holds the scene and grants us the collab shape; we mount it
   *  (a mount document), and a tab of ours reads everything. */
  async function mounted() {
    const server = getMeshPeer()!;
    const author = attach(AUTHOR);
    // The author's project hangs off the author's home, as on a server.
    putDoc(typedCollection<Dto>(author.peer, 'project'), {
      id: AUTHOR_PROJECT,
      name: 'Theirs',
      home: AUTHOR,
    });
    const authorNodes = typedCollection<Dto>(author.peer, 'scene_node');
    for (const d of sceneDocs())
      putDoc(
        typedCollection<Dto>(
          author.peer,
          d.id === SCENE ? 'scene' : 'scene_node'
        ),
        d
      );
    author.peer.grants.grant(collabSceneGrant(server.id, SCENE, 'Shared'));
    await author.flush();
    const mountId = await createSceneMount(server, AUTHOR, SCENE, localProject);
    const tab = attach(makeClientParticipantId(server.id, 'tab'));
    const tabNodes = typedCollection<Dto>(tab.peer, 'scene_node');
    subscribeAll(tab.peer);
    const flush = async () => {
      for (let i = 0; i < 3; i++) {
        await author.flush();
        await tab.flush();
      }
    };
    await flush();
    expect(cachedIds(SCENE)).toEqual(['inner', 'leaf', SCENE].sort());
    expect(rowIds(SCENE)).toEqual([]);
    expect(tabNodes.get('leaf')).toBeTruthy();
    return { server, author, authorNodes, tab, tabNodes, flush, mountId };
  }

  it("the author's delete inside the scene leaves no delete record", async () => {
    const x = await mounted();
    removeTree(x.author.peer, 'inner');
    await x.flush();
    expect(cachedIds(SCENE)).toEqual([SCENE]);
    expect(getMeshCollection('scene_node')!.get('leaf')).toBeUndefined();
    expect(x.tabNodes.get('leaf')).toBeUndefined();
    expect(tombstoneRows()).toEqual([]);
  });

  it("the author's delete while we are offline is gone after the reconnect", async () => {
    const x = await mounted();
    x.author.lb.disconnect();
    removeTree(x.author.peer, 'inner');
    x.author.peer
      .collection('scene')
      .update(SCENE, { name: 'Renamed offline' });
    await x.flush();
    // Still held while the author is away: the cache stays across a link drop.
    expect(cachedIds(SCENE)).toEqual(['inner', 'leaf', SCENE].sort());

    x.author.lb.connect();
    await x.flush();
    // The author's snapshot is complete for its home: what it lacks goes.
    expect(cachedIds(SCENE)).toEqual([SCENE]);
    const nodes = getMeshCollection('scene_node')!;
    expect(nodes.get('inner')).toBeUndefined();
    expect(nodes.get('leaf')).toBeUndefined();
    expect(nodes.replica.isTombstoned('inner')).toBe(false);
    expect(sceneOf(getMeshPeer()!, SCENE)?.name).toBe('Renamed offline');
    expect(x.tabNodes.get('inner')).toBeUndefined();
    expect(x.tabNodes.get('leaf')).toBeUndefined();
    expect(sceneOf(x.tab.peer, SCENE)?.name).toBe('Renamed offline');
    expect(tombstoneRows()).toEqual([]);
  });

  it('a restart puts cached documents back where they sat, also from rows of before mesh 0.4', async () => {
    const x = await mounted();
    const meta = () =>
      getDb()
        .prepare(
          "SELECT id, meta FROM mesh_cache WHERE id IN ('inner', 'leaf')"
        )
        .all() as { id: string; meta: string }[];
    for (const r of meta()) expect(JSON.parse(r.meta).place).toBeTruthy();
    // Mesh 0.3 saved no place: then the fields say it.
    const leaf = JSON.parse(meta().find((r) => r.id === 'leaf')!.meta);
    delete leaf.place;
    getDb()
      .prepare(
        "UPDATE mesh_cache SET meta = ?, doc = json_set(doc, '$.parentId', 'inner') WHERE id = 'leaf'"
      )
      .run(JSON.stringify(leaf));
    x.author.peer.close();
    x.tab.peer.close();
    resetBackendMesh();
    initBackendMesh();
    const again = getMeshPeer()!;
    expect(cachedIds(SCENE)).toEqual(['inner', 'leaf', SCENE].sort());
    expect(again.tree.parentOf('inner')?.id).toBe(SCENE);
    expect(again.tree.parentOf('leaf')?.id).toBe('inner');
    expect(getMeshCollection('scene_node')!.get('leaf')).not.toHaveProperty(
      'parentId'
    );
  });

  it('deleting the mount drops the cache, here and at our tabs', async () => {
    const x = await mounted();
    await request(app).delete(`/api/scene-nodes/${x.mountId}`).expect(200);
    await x.flush();
    expect(cachedIds(SCENE)).toEqual([]);
    expect(sceneOf(getMeshPeer()!, SCENE)).toBeUndefined();
    expect(sceneOf(x.tab.peer, SCENE)).toBeUndefined();
    expect(x.tabNodes.get('leaf')).toBeUndefined();
    // Only the mount, our own document, keeps a delete record; the cached
    // scene leaves none.
    expect(tombstoneRows().map((r) => r.id)).toEqual([x.mountId]);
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
    oldShareTables();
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
