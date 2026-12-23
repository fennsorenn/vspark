/**
 * Deleting a collab scene through the mesh (audit P#1; decided design, user
 * 2026-12-22).
 *
 * A tab's scene delete arrives at its server as ONE tx (children first, the
 * root last). The scene_node binding's `beforeTx` hook sees the whole set
 * before any of it is applied or passed on, so for a scene this server
 * MOUNTED it swallows the set (acked, not applied, nothing sent to the
 * author) and ends the collab link; ending it unsubscribes, and the cached
 * scene is dropped: rows and replica documents go, with no tombstones here
 * or at the tab. The author's scene, grant and offer stay, so the scene can
 * be mounted again, with no mount stamp or tombstone purge. A removal
 * that comes from the author ends the link here once it has been applied. A
 * scene this server AUTHORS keeps its links when deleted, so an undo reaches
 * its peers again; its peers may delete inside it but never the scene root.
 * The REST route is a plain mesh removal and takes the same path.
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
import {
  MODELS,
  MODELS_VERSION,
  SCENE_TREE_TYPES,
} from '@vspark/shared/models';
import { makeClientParticipantId } from '@vspark/shared/sync';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  initBackendMesh,
  mirrorIntoMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { collabSceneGrant, syncCollabLinks } from '../src/mesh/collab.js';
import { addShare, listSharesForPeer } from '../src/multiplayer/shares.js';
import { grantsForRequester } from '../src/sync/grants.js';
import {
  mountSharedScene,
  registerCollabScene,
} from '../src/multiplayer/collabScene.js';
import { getDb } from '../src/db/index.js';

type Dto = Record<string, unknown> & { id: string };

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

/** Attach a peer to the backend mesh; `atServer` records what it sends,
 *  `atPeer` what the server sends it. */
function attach(
  peerId: string,
  atServer: MeshMessage[] = [],
  atPeer: MeshMessage[] = []
) {
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(server.id, peerId);
  server.addTransport(recording(lb.a, atServer));
  const peer = createMeshPeer({
    modelsVersion: MODELS_VERSION,
    identity: { peerId },
    models: MODELS,
    transports: [recording(lb.b, atPeer)],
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

/** A tab reads its server's projects and scene nodes: a grant rooted at the
 *  server's home covers a scene node through its project, so the tab holds
 *  both (as the app's tabs do). */
const subscribeAll = (peer: MeshPeer) => {
  peer.collection('project');
  void peer.subscribe({ types: ['project', 'scene_node'] });
};

describe('deleting a collab scene through the mesh', () => {
  let app: Express;
  let localProject: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
  });

  const snapshot = (docs: Dto[] = sceneDocs()) =>
    ({
      objectId: SCENE,
      rootName: 'Shared',
      nodes: docs,
      behaviors: [],
      cameraEffects: [],
      assets: [],
    }) as never;

  /** What the mount path does with the author's snapshot (manager
   *  handleCollabSnapshot, without the asset transfer). */
  const mount = (docs: Dto[] = sceneDocs()) => {
    mountSharedScene(snapshot(docs), localProject, AUTHOR);
    for (const d of docs) mirrorIntoMesh('scene_node', d.id);
    syncCollabLinks(getMeshPeer()!);
  };

  /** The author as a mesh peer holding the scene, granting us the collab
   *  shape; we mount it, and a tab of ours reads everything. */
  async function mountedFromAuthor() {
    const server = getMeshPeer()!;
    const atAuthor: MeshMessage[] = [];
    const author = attach(AUTHOR, [], atAuthor);
    const authorNodes = author.peer.collection<Dto>('scene_node');
    for (const d of sceneDocs()) authorNodes.create(d);
    author.peer.grants.grant(collabSceneGrant(server.id, SCENE));
    await author.flush();
    mount();
    await author.flush();
    const atServer: MeshMessage[] = [];
    const tab = attach(makeClientParticipantId(server.id, 'tab'), atServer);
    const tabNodes = tab.peer.collection<Dto>('scene_node');
    subscribeAll(tab.peer);
    const flush = async () => {
      for (let i = 0; i < 3; i++) {
        await tab.flush();
        await author.flush();
      }
    };
    await flush();
    expect(tabNodes.get('inner')).toBeTruthy();
    expect(links(SCENE)).toEqual([{ peer_id: AUTHOR, role: 'mounted' }]);
    atAuthor.length = 0;
    atServer.length = 0;
    return {
      server,
      author,
      authorNodes,
      atAuthor,
      tab,
      tabNodes,
      atServer,
      flush,
    };
  }

  const tombstoneRows = () =>
    getDb()
      .prepare("SELECT id FROM mesh_tombstones WHERE rtype = 'scene_node'")
      .all() as { id: string }[];

  it("a tab deleting a mounted scene removes it from this project only; the author's stays", async () => {
    const x = await mountedFromAuthor();
    // What the server's collection shows the moment the first removal lands.
    const linkedAtFirstRemove: number[] = [];
    getMeshCollection('scene_node')!.observe('**', (c) => {
      if (c.op === 'remove') linkedAtFirstRemove.push(links(SCENE).length);
    });

    const acks = Promise.all(x.tab.peer.removeTree(SCENE).map((h) => h.ack));
    await x.flush();
    expect((await acks).map((o) => o.status)).toEqual(['acked', 'acked']);

    expect(kinds(x.atServer)).toEqual(['tx']);
    expect(linkedAtFirstRemove).toEqual([0, 0]);
    expect(links(SCENE)).toEqual([]);
    expect(rowIds(SCENE)).toEqual([]);
    // Dropped, not removed: no tombstones here or at the tab.
    const nodes = getMeshCollection('scene_node')!;
    expect(nodes.get(SCENE)).toBeUndefined();
    expect(nodes.replica.isTombstoned(SCENE)).toBe(false);
    expect(x.tabNodes.get(SCENE)).toBeUndefined();
    expect(x.tabNodes.replica.isTombstoned(SCENE)).toBe(false);
    expect(x.tabNodes.replica.isTombstoned('inner')).toBe(false);
    expect(tombstoneRows()).toEqual([]);
    // Nothing reached the author: its scene is whole.
    expect(kinds(x.atAuthor)).toEqual([]);
    expect(x.authorNodes.get(SCENE)).toBeTruthy();
    expect(x.authorNodes.get('inner')).toBeTruthy();
    // Our subscription to the author went with the link.
    expect(
      x.server.status().subscriptions.filter((s) => s.sub.root?.id === SCENE)
    ).toEqual([]);
  });

  it('REST DELETE of a mounted scene takes the same path', async () => {
    const x = await mountedFromAuthor();
    const del = await request(app).delete(`/api/scenes/${SCENE}`);
    expect(del.status).toBe(200);
    await x.flush();
    expect(rowIds(SCENE)).toEqual([]);
    expect(links(SCENE)).toEqual([]);
    expect(tombstoneRows()).toEqual([]);
    expect(x.tabNodes.get('inner')).toBeUndefined();
    expect(kinds(x.atAuthor)).toEqual([]);
    expect(x.authorNodes.get(SCENE)).toBeTruthy();
  });

  it('removed while the author is offline: the author coming online later does not bring it back', async () => {
    // Mounted, and the subscription still waits for the author.
    mount();
    const del = await request(app).delete(`/api/scenes/${SCENE}`);
    expect(del.status).toBe(200);
    expect(rowIds(SCENE)).toEqual([]);
    expect(links(SCENE)).toEqual([]);
    const server = getMeshPeer()!;
    expect(
      server.status().subscriptions.filter((s) => s.sub.root?.id === SCENE)
    ).toEqual([]);

    // The author connects, holding the scene and still granting it.
    const author = attach(AUTHOR);
    const authorNodes = author.peer.collection<Dto>('scene_node');
    for (const d of sceneDocs()) authorNodes.create(d);
    author.peer.grants.grant(collabSceneGrant(server.id, SCENE));
    const tab = attach(makeClientParticipantId(server.id, 'tab'));
    const tabNodes = tab.peer.collection<Dto>('scene_node');
    subscribeAll(tab.peer);
    for (let i = 0; i < 5; i++) {
      await author.flush();
      await tab.flush();
    }
    expect(getMeshCollection('scene_node')!.get(SCENE)).toBeUndefined();
    expect(getMeshCollection('scene_node')!.get('inner')).toBeUndefined();
    expect(tabNodes.get(SCENE)).toBeUndefined();
    expect(tabNodes.get('inner')).toBeUndefined();
    expect(rowIds(SCENE)).toEqual([]);
  });

  it("mounting again after the local removal brings the author's current scene back", async () => {
    const x = await mountedFromAuthor();
    await Promise.all(x.tab.peer.removeTree(SCENE).map((h) => h.ack));
    await x.flush();
    expect(rowIds(SCENE)).toEqual([]);
    // The author edits meanwhile; we no longer hear it.
    x.authorNodes.update('inner', { name: 'Edited by the author' });
    await x.flush();
    expect(getMeshCollection('scene_node')!.get('inner')).toBeUndefined();

    // The author's snapshot (its current state) mounts like the first time.
    mount(x.authorNodes.all().filter((d) => d.rootSceneNodeId === SCENE));
    await x.flush();
    expect(links(SCENE)).toEqual([{ peer_id: AUTHOR, role: 'mounted' }]);
    expect(rowIds(SCENE).sort()).toEqual(['inner', SCENE].sort());
    expect(getMeshCollection('scene_node')!.get('inner')?.name).toBe(
      'Edited by the author'
    );
    expect(x.tabNodes.get('inner')?.name).toBe('Edited by the author');
    // And live again: the author's next edit reaches us and our tab.
    x.authorNodes.update('inner', { name: 'Live again' });
    await x.flush();
    expect(x.tabNodes.get('inner')?.name).toBe('Live again');
  });

  it("after a restart, mounting again brings the author's current scene back (no mount stamp, no tombstone purge)", async () => {
    const x = await mountedFromAuthor();
    await Promise.all(x.tab.peer.removeTree(SCENE).map((h) => h.ack));
    await x.flush();
    expect(rowIds(SCENE)).toEqual([]);
    expect(tombstoneRows()).toEqual([]);
    // The author edits while we are unmounted, then the links go down.
    x.authorNodes.update('inner', { name: 'Edited while unmounted' });
    await x.flush();
    x.author.lb.disconnect();
    x.tab.lb.disconnect();
    // Restart: the peer re-hydrates from SQLite, as at boot.
    resetBackendMesh();
    initBackendMesh();
    syncCollabLinks(getMeshPeer()!);
    const server = getMeshPeer()!;
    expect(server.collection('scene_node').get('inner')).toBeUndefined();

    // The same author comes back over a new link, and we mount again: the
    // mount path only (no purge of delete records, no mount stamp).
    const lb = createLoopbackPair(server.id, AUTHOR);
    server.addTransport(lb.a);
    x.author.peer.addTransport(lb.b);
    mount(x.authorNodes.all().filter((d) => d.rootSceneNodeId === SCENE));
    const tab = attach(makeClientParticipantId(server.id, 'tab2'));
    const tabNodes = tab.peer.collection<Dto>('scene_node');
    subscribeAll(tab.peer);
    for (let i = 0; i < 5; i++) {
      await lb.flush();
      await tab.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(links(SCENE)).toEqual([{ peer_id: AUTHOR, role: 'mounted' }]);
    expect(rowIds(SCENE).sort()).toEqual(['inner', SCENE].sort());
    expect(getMeshCollection('scene_node')!.get('inner')?.name).toBe(
      'Edited while unmounted'
    );
    expect(tabNodes.get('inner')?.name).toBe('Edited while unmounted');
    expect(tombstoneRows()).toEqual([]);
    // And live: the author's next edit reaches us and our tab.
    x.authorNodes.update('inner', { name: 'Live after restart' });
    for (let i = 0; i < 5; i++) {
      await lb.flush();
      await tab.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(tabNodes.get('inner')?.name).toBe('Live after restart');
  });

  it("a delete record this server holds inside a mounted scene, newer than the author's documents, does not keep them out when mounting again", async () => {
    // What mount stamps were for: a receiver delete stamped after the
    // author's last edit would beat the author's documents. Seeded as rows
    // in mesh_tombstones (as a server kept them before migration 074), so a
    // restart brings them back into memory; the author's snapshot is
    // complete for the scene and answers for those documents.
    const x = await mountedFromAuthor();
    await Promise.all(x.tab.peer.removeTree(SCENE).map((h) => h.ack));
    await x.flush();
    x.author.lb.disconnect();
    x.tab.lb.disconnect();
    const server0 = getMeshPeer()!;
    const later = Date.now() + 60_000;
    const seed = (id: string, ancestors: string[]) =>
      getDb()
        .prepare(
          `INSERT INTO mesh_tombstones (rtype, id, v_t, v_c, v_n, ancestors)
           VALUES ('scene_node', ?, ?, 0, ?, ?)`
        )
        .run(id, later, server0.id, JSON.stringify(ancestors));
    seed(SCENE, [AUTHOR_PROJECT]);
    seed('inner', [SCENE]);
    resetBackendMesh();
    initBackendMesh();
    syncCollabLinks(getMeshPeer()!);
    const server = getMeshPeer()!;
    const nodes = getMeshCollection('scene_node')!;
    expect(nodes.replica.isTombstoned('inner')).toBe(true);
    expect(nodes.replica.isTombstoned(SCENE)).toBe(true);

    // Mount again from a snapshot older than the author's current scene:
    // the rows the mount writes lose to the delete records, so what comes
    // back can only come from the author's mesh snapshot.
    const stale = x.authorNodes
      .all()
      .filter((d) => d.rootSceneNodeId === SCENE)
      .map((d) => ({ ...d }));
    x.authorNodes.update('inner', { name: 'Current at the author' });
    const lb = createLoopbackPair(server.id, AUTHOR);
    server.addTransport(lb.a);
    x.author.peer.addTransport(lb.b);
    mount(stale);
    const tab = attach(makeClientParticipantId(server.id, 'tab3'));
    const tabNodes = tab.peer.collection<Dto>('scene_node');
    subscribeAll(tab.peer);
    for (let i = 0; i < 5; i++) {
      await lb.flush();
      await tab.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(links(SCENE)).toEqual([{ peer_id: AUTHOR, role: 'mounted' }]);
    expect(nodes.replica.isTombstoned('inner')).toBe(false);
    expect(nodes.replica.isTombstoned(SCENE)).toBe(false);
    expect(nodes.get(SCENE)).toBeTruthy();
    expect(nodes.get('inner')?.name).toBe('Current at the author');
    expect(rowIds(SCENE).sort()).toEqual(['inner', SCENE].sort());
    expect(tabNodes.get('inner')?.name).toBe('Current at the author');
    expect(tombstoneRows()).toEqual([]);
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
    author.peer.grants.grant(collabSceneGrant(getMeshPeer()!.id, SCENE));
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
        .subscriptions.filter((s) => s.sub.root?.id === SCENE)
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
      root: { rtype: 'scene_node', id: sceneId },
      types: SCENE_TREE_TYPES,
    });
    await mounter.flush();
    expect(mounted.get(sceneId)).toBeTruthy();
    const grantsTo = () =>
      server.grants
        .list()
        .filter((g) => g.grantee === peerId && g.root.id === sceneId);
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

  it('a peer that mounts our scene may delete inside it but not the scene', async () => {
    const { sceneId, peerId, mounter, mounted } = await authoredAndMounted();
    const child = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'Child', kind: 'group' })
    ).body.data.id as string;
    await mounter.flush();
    expect(mounted.get(child)).toBeTruthy();

    // Single removes, as a peer without tx (or an older one) sends them.
    const inner = mounted.remove(child).ack;
    await mounter.flush();
    expect((await inner).status).toBe('acked');
    expect(rowIds(sceneId)).not.toContain(child);

    const root = mounted.remove(sceneId).ack;
    await mounter.flush();
    expect((await root).status).toBe('rejected');
    expect(rowIds(sceneId)).toContain(sceneId);
    expect(mounted.get(sceneId)).toBeTruthy();
  });

  it("a scene share offers editing the scene but its grant can't delete the scene", async () => {
    const { sceneId, peerId } = await authoredAndMounted();
    addShare('scene', sceneId, peerId, true);
    expect(
      listSharesForPeer(peerId).map((o) => [
        o.objectId,
        o.shareKind,
        o.canWrite,
      ])
    ).toEqual([[sceneId, 'scene', true]]);
    const stored = grantsForRequester(peerId).find(
      (g) => g.root.id === sceneId
    );
    expect(stored?.rights).toEqual({
      read: true,
      update: true,
      create: false,
      delete: false,
    });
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
