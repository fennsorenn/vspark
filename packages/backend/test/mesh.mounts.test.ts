/**
 * Shares and mounts on the backend (phase 5 of
 * dev-notes/plans/mesh-home-tree.md, "Cache roots and mounts are documents").
 *
 * Receiving side: the author's grant is an offer, kept by this server's mesh
 * as a share document (saved in mesh_docs). A mount document — a
 * scene of one of our projects with components.remoteRef,
 * written by POST /connections/collab/mount — makes the mesh subscribe to
 * the shared scene; its content is cached in the replica and persisted in
 * mesh_docs (not as rows), so it survives a restart while the author is
 * offline. Deleting the mount is an ordinary delete of our document: with no
 * mount left the cache goes and the share stays listed. Withdrawing the
 * grant removes the share and the cache; the mount stays.
 *
 * Author side: a scene we share keeps its grant when deleted (an undo
 * reaches the peer again); its peers may delete inside it but never the
 * scene root.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  createMeshPeer,
  makeClientParticipantId,
  type MeshPeer,
  type ShareDoc,
  shareIdFor,
} from '@fennsorenn/mesh';
import {
  createLoopbackPair,
  type MeshMessage,
  type MeshTransport,
} from '@fennsorenn/mesh/integration';
import {
  MODELS,
  SCENE_TREE_TYPES,
  typedCollection,
} from '@vspark/shared/models';
import { soundCueId } from '@vspark/shared';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import {
  collabLinks,
  collabSceneGrant,
  shareCollabScene,
} from '../src/mesh/collab.js';
import { addShare } from '../src/multiplayer/shares.js';
import { grantsForRequester } from '../src/mesh/grants.js';
import {
  contentRootOf,
  mountProjectsOfShare,
  shareOfDoc,
} from '../src/mesh/mounts.js';
import { getDb } from '../src/db/index.js';
import { hearCues, putDoc, removeTree, sceneOf } from './helpers/mesh.js';

type Dto = Record<string, unknown> & { id: string };

const SCENE = 'shared-scene';
const AUTHOR = 'AUTHOR';
const AUTHOR_PROJECT = 'author-project';
const SHARE = shareIdFor(AUTHOR, SCENE);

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

/** Attach a peer to the backend mesh; `atPeer` records what the server
 *  sends it. */
function attach(peerId: string, atPeer: MeshMessage[] = []) {
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(server.id, peerId);
  server.addTransport(lb.a);
  const peer = createMeshPeer({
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

/** Subscriptions this server sent the author. */
const subs = (log: MeshMessage[]) => log.filter((m) => m.t === 'sub');

const rowIds = (sceneId: string) =>
  (
    getDb()
      .prepare('SELECT id FROM scene_nodes WHERE root_scene_node_id = ?')
      .all(sceneId) as { id: string }[]
  ).map((r) => r.id);

/** A tab reads its server's shares, projects and scene nodes. */
const subscribeAll = (peer: MeshPeer) => {
  for (const r of ['share', 'project', 'scene', 'scene_node']) {
    peer.collection(r);
    void peer.subscribe({ types: [r] });
  }
};

describe('a scene shared with this server', () => {
  let app: Express;
  let localProject: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
  });

  const storedShares = () =>
    getDb()
      .prepare(
        `SELECT id, data ->> '$.home' AS home, data ->> '$.link' AS link
         FROM mesh_docs WHERE rtype = 'share' AND removed_at IS NULL`
      )
      .all();
  const shares = () => getMeshPeer()!.collection('share') as Collection<Dto>;
  const nodes = () => getMeshCollection('scene_node')!;

  const mount = async (projectId = localProject): Promise<string> => {
    const res = await request(app)
      .post('/api/connections/collab/mount')
      .send({ ownerPeerId: AUTHOR, sceneId: SCENE, projectId })
      .expect(200);
    return res.body.data.mountId as string;
  };

  /** The author holds the scene and grants us the collab shape (an offer);
   *  a tab of ours reads everything. Nothing is mounted yet. */
  async function offered() {
    const server = getMeshPeer()!;
    const atAuthor: MeshMessage[] = [];
    const author = attach(AUTHOR, atAuthor);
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
    const grantId = author.peer.grants.grant(
      collabSceneGrant(server.id, SCENE, 'Shared')
    );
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
    return {
      server,
      author,
      authorNodes,
      grantId,
      tab,
      tabNodes,
      flush,
      atAuthor,
    };
  }

  it('the grant makes a share document, persisted and read by our tabs; nothing is subscribed', async () => {
    const x = await offered();
    const share = shares().get(SHARE) as ShareDoc | undefined;
    expect(share).toMatchObject({
      home: AUTHOR,
      holder: x.server.id,
      root: { rtype: 'scene', id: SCENE },
      offer: { name: 'Shared', kind: 'scene' },
      link: 'up',
    });
    expect(storedShares()).toEqual([{ id: SHARE, home: AUTHOR, link: 'up' }]);
    expect(x.tab.peer.collection('share').get(SHARE)).toBeTruthy();
    expect(subs(x.atAuthor)).toEqual([]);
    expect(nodes().get('inner')).toBeUndefined();
  });

  it('a mount subscribes: the content is cached in the replica, not as rows, and listed by GET', async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    expect(subs(x.atAuthor)).toHaveLength(1);
    expect(nodes().get('inner')).toBeTruthy();
    expect(x.tabNodes.get('inner')).toBeTruthy();
    expect(rowIds(SCENE)).toEqual([]);
    expect(rowIds(mountId)).toEqual([mountId]);
    expect(contentRootOf(x.server, mountId)).toBe(SCENE);
    expect(shareOfDoc(x.server, 'scene_node', 'inner')?.id).toBe(SHARE);
    expect(x.server.decider.of('scene_node', 'inner')).toBe(AUTHOR);
    expect(x.server.decider.isSelf('scene', mountId)).toBe(true);
    // The mount is named after the offer.
    expect(sceneOf(getMeshPeer()!, mountId)?.name).toBe('Shared');
    for (const id of [SCENE, mountId]) {
      const res = await request(app).get(`/api/scenes/${id}/nodes`);
      expect((res.body.data as { id: string }[]).map((n) => n.id)).toEqual([
        'inner',
      ]);
    }
  });

  it('a mount made before the share subscribes once the grant arrives', async () => {
    const server = getMeshPeer()!;
    const atAuthor: MeshMessage[] = [];
    const author = attach(AUTHOR, atAuthor);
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
    await author.flush();
    const mountId = await mount();
    await author.flush();
    // Named after the scene id until the offer is here.
    expect(sceneOf(getMeshPeer()!, mountId)?.name).toBe(SCENE);
    expect(nodes().get('inner')).toBeUndefined();
    author.peer.grants.grant(collabSceneGrant(server.id, SCENE, 'Shared'));
    await author.flush();
    await author.flush();
    expect(nodes().get('inner')).toBeTruthy();
  });

  it('REST DELETE of the mount leaves the author untouched, drops the cache, keeps the share; mounting again brings it back', async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    await request(app).delete(`/api/scene-nodes/${mountId}`).expect(200);
    await x.flush();
    expect(sceneOf(getMeshPeer()!, mountId)).toBeUndefined();
    expect(nodes().get('inner')).toBeUndefined();
    expect(x.tabNodes.get('inner')).toBeUndefined();
    expect(shares().get(SHARE)).toBeTruthy();
    expect(sceneOf(x.author.peer, SCENE)).toBeTruthy();
    expect(x.authorNodes.get('inner')).toBeTruthy();

    x.authorNodes.update('inner', { name: 'Edited by the author' });
    await x.flush();
    await mount();
    await x.flush();
    expect(nodes().get('inner')?.name).toBe('Edited by the author');
    expect(x.tabNodes.get('inner')?.name).toBe('Edited by the author');
  });

  it("a tab's delete of the mount is undone: the mount and its content come back", async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    const acks = removeTree(x.tab.peer, mountId).ack;
    await x.flush();
    expect((await acks).status).toBe('acked');
    expect(nodes().get('inner')).toBeUndefined();
    expect(x.authorNodes.get('inner')).toBeTruthy();

    expect(x.tab.peer.undo()).toBe(true);
    await x.flush();
    expect(rowIds(mountId)).toEqual([mountId]);
    expect(nodes().get('inner')).toBeTruthy();
    expect(x.tabNodes.get('inner')).toBeTruthy();
  });

  it('writes inside the mounted scene reach the author; deleting its root is refused', async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    // A node created through the mount lands in the author's scene.
    const created = request(app)
      .post(`/api/scenes/${mountId}/nodes`)
      .send({ name: 'Lamp', kind: 'light' })
      .then((r) => r);
    await x.flush();
    const res = await created;
    expect(res.status).toBe(201);
    const lamp = res.body.data.id as string;
    expect(x.author.peer.tree.ancestors(lamp).map((a) => a.id)).toEqual([
      SCENE,
      AUTHOR_PROJECT,
      AUTHOR,
    ]);

    const del = request(app)
      .delete('/api/scene-nodes/inner')
      .then((r) => r);
    await x.flush();
    expect((await del).status).toBe(200);
    expect(x.authorNodes.get('inner')).toBeUndefined();

    const root = request(app)
      .delete(`/api/scene-nodes/${SCENE}`)
      .then((r) => r);
    await x.flush();
    expect((await root).status).toBe(403);
    expect(sceneOf(x.author.peer, SCENE)).toBeTruthy();
    expect(x.authorNodes.get(lamp)).toBeTruthy();
    expect(sceneOf(getMeshPeer()!, SCENE)).toBeTruthy();
  });

  it('the author deleting the scene: the mount stays, the content goes', async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    removeTree(x.author.peer, SCENE);
    await x.flush();
    expect(sceneOf(getMeshPeer()!, SCENE)).toBeUndefined();
    expect(nodes().get('inner')).toBeUndefined();
    expect(sceneOf(getMeshPeer()!, mountId)).toBeTruthy();
    expect(rowIds(mountId)).toEqual([mountId]);
  });

  it('the author withdrawing the grant removes the share and the cache; the mount stays', async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    x.author.peer.grants.revoke(x.grantId);
    await x.flush();
    expect(shares().get(SHARE)).toBeUndefined();
    expect(storedShares()).toEqual([]);
    expect(nodes().get('inner')).toBeUndefined();
    expect(x.tabNodes.get('inner')).toBeUndefined();
    expect(x.tab.peer.collection('share').get(SHARE)).toBeUndefined();
    expect(sceneOf(getMeshPeer()!, mountId)).toBeTruthy();
    expect(x.authorNodes.get('inner')).toBeTruthy();
  });

  const cachedIds = () =>
    (
      getDb()
        .prepare(
          'SELECT id, share AS share_id FROM mesh_docs WHERE share IS NOT NULL ORDER BY id'
        )
        .all() as { id: string; share_id: string }[]
    ).map((r) => `${r.share_id}/${r.id}`);

  it('the cache persists and comes back after a restart with the author offline', async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    x.authorNodes.update('inner', { name: 'Edited' });
    await x.flush();
    expect(cachedIds()).toEqual([`${SHARE}/inner`, `${SHARE}/${SCENE}`]);

    // Restart: same database, a fresh mesh peer; the author is not linked.
    resetBackendMesh();
    const server = initBackendMesh();
    expect(sceneOf(getMeshPeer()!, mountId)).toBeTruthy();
    expect(nodes().get('inner')?.name).toBe('Edited');
    expect(sceneOf(getMeshPeer()!, SCENE)).toBeTruthy();
    expect(shareOfDoc(server, 'scene_node', 'inner')?.id).toBe(SHARE);
    expect(server.decider.of('scene_node', 'inner')).toBe(AUTHOR);
    expect(rowIds(SCENE)).toEqual([]);
    const res = await request(app).get(`/api/scenes/${mountId}/nodes`);
    expect((res.body.data as { id: string }[]).map((n) => n.id)).toEqual([
      'inner',
    ]);
    // A tab of ours reads it.
    const tab = attach(makeClientParticipantId(server.id, 'tab2'));
    subscribeAll(tab.peer);
    await tab.flush();
    expect(
      typedCollection<Dto>(tab.peer, 'scene_node').get('inner')?.name
    ).toBe('Edited');

    // The author, edited meanwhile, comes back: its snapshot brings the
    // cache (and what is stored) in line.
    x.authorNodes.update('inner', { name: 'Later' });
    const lb = createLoopbackPair(server.id, AUTHOR);
    server.addTransport(lb.a);
    x.author.peer.addTransport(lb.b);
    for (let i = 0; i < 10; i++) {
      await lb.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(nodes().get('inner')?.name).toBe('Later');
    const row = getDb()
      .prepare("SELECT data AS doc FROM mesh_docs WHERE id = 'inner'")
      .get() as { doc: string };
    expect(JSON.parse(row.doc).name).toBe('Later');
  });

  it('field stamps survive the restart', async () => {
    const x = await offered();
    await mount();
    await x.flush();
    const col = nodes();
    const paths = col.replica.pathStampsOf('inner');
    x.authorNodes.update('inner', { name: 'Newer' });
    await x.flush();
    const after = col.replica.pathStampsOf('inner');
    expect(after?.name).toBeTruthy();
    expect(paths?.name).toBeUndefined();
    resetBackendMesh();
    initBackendMesh();
    expect(nodes().replica.pathStampsOf('inner')).toEqual(after);
  });

  it('the cache is dropped from the database when the last mount goes', async () => {
    const x = await offered();
    const a = await mount();
    const other = (
      await request(app).post('/api/projects').send({ name: 'Other' })
    ).body.data.id as string;
    const b = await mount(other);
    await x.flush();
    expect(cachedIds()).toHaveLength(2);
    await request(app).delete(`/api/scene-nodes/${a}`).expect(200);
    await x.flush();
    expect(cachedIds()).toHaveLength(2);
    await request(app).delete(`/api/scene-nodes/${b}`).expect(200);
    await x.flush();
    expect(cachedIds()).toEqual([]);
  });

  it('the cache is dropped from the database when the share is withdrawn', async () => {
    const x = await offered();
    await mount();
    await x.flush();
    expect(cachedIds()).toHaveLength(2);
    x.author.peer.grants.revoke(x.grantId);
    await x.flush();
    expect(cachedIds()).toEqual([]);
  });

  it('dropping the cache keeps our camera views of its cameras; the author removing the camera removes them', async () => {
    const x = await offered();
    putDoc(x.authorNodes, {
      id: 'cam',
      projectId: AUTHOR_PROJECT,
      rootSceneNodeId: SCENE,
      parentId: null,
      name: 'Cam',
      kind: 'camera',
      components: {},
      properties: {},
    });
    const mountId = await mount();
    await x.flush();
    expect(nodes().get('cam')).toBeTruthy();
    const compose = (
      await request(app)
        .post(`/api/projects/${localProject}/compose-scenes`)
        .send({ name: 'Out' })
    ).body.data.id as string;
    const layer = (
      await request(app)
        .post(`/api/compose-scenes/${compose}/layers`)
        .send({ name: 'View', kind: 'camera_view', cameraNodeId: 'cam' })
    ).body.data.id as string;
    const layers = () => getMeshCollection('compose_layer')!;
    expect(layers().get(layer)).toBeTruthy();

    // The cache goes (last mount deleted): the view stays.
    await request(app).delete(`/api/scene-nodes/${mountId}`).expect(200);
    await x.flush();
    expect(nodes().get('cam')).toBeUndefined();
    expect(layers().get(layer)).toBeTruthy();

    // Mounted again, the author removes the camera: the view goes with it.
    await mount();
    await x.flush();
    expect(nodes().get('cam')).toBeTruthy();
    x.authorNodes.remove('cam');
    await x.flush();
    expect(nodes().get('cam')).toBeUndefined();
    expect(layers().get(layer)).toBeUndefined();
  });

  it("a mounted scene's settings are written to the shared root, which the editor shows", async () => {
    const x = await offered();
    const mountId = await mount();
    await x.flush();
    const put = request(app)
      .put(`/api/scenes/${mountId}`)
      .send({ runtimeSettings: { broadcastTickHz: 30 } })
      .then((r) => r);
    await x.flush();
    expect((await put).status).toBe(200);
    expect(sceneOf(x.author.peer, SCENE)?.properties).toMatchObject({
      broadcastTickHz: 30,
    });
    expect(sceneOf(getMeshPeer()!, mountId)?.properties).toEqual({});
  });

  it('two mounts in two projects: one subscription, and sound cues play in both', async () => {
    const x = await offered();
    const other = (
      await request(app).post('/api/projects').send({ name: 'Other' })
    ).body.data.id as string;
    await mount();
    await mount(other);
    await x.flush();
    expect(subs(x.atAuthor)).toHaveLength(1);
    expect(mountProjectsOfShare(x.server, SHARE).sort()).toEqual(
      [localProject, other].sort()
    );

    // The author lets us hear the scene's sounds, and plays one there.
    x.author.peer.grants.grant({
      grantee: x.server.id,
      root: { rtype: 'scene', id: SCENE },
      types: ['sound_cue'],
      rights: { read: true },
    });
    const box = x.author.peer.mailboxes.create('sound_cue', {
      id: soundCueId(SCENE),
      parent: { rtype: 'scene', id: SCENE },
      timeoutMs: 5000,
    });
    await x.flush();
    const here = hearCues(x.server, localProject);
    const there = hearCues(x.server, other);
    box.send({ projectId: AUTHOR_PROJECT, cueId: 'c1' });
    await x.flush();
    expect(here).toMatchObject([{ projectId: localProject, cueId: 'c1' }]);
    expect(there).toMatchObject([{ projectId: other, cueId: 'c1' }]);
  });
});

describe('a scene this server shares', () => {
  let app: Express;
  let localProject: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    localProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
  });

  const links = (sceneId: string) =>
    collabLinks()
      .filter((l) => l.sceneId === sceneId)
      .map(({ peerId, role }) => ({ peerId, role }));

  /** A scene this server authors, mounted by MOUNTER (subscribed). */
  async function authoredAndMounted() {
    const sceneId = (
      await request(app)
        .post(`/api/projects/${localProject}/scenes`)
        .send({ name: 'Ours', populate: false })
    ).body.data.id as string;
    const peerId = 'MOUNTER';
    const server = getMeshPeer()!;
    const mounter = attach(peerId);
    shareCollabScene(server, peerId, sceneId);
    await mounter.flush();
    const mounted = typedCollection<Dto>(mounter.peer, 'scene_node');
    void mounter.peer.subscribe({
      root: { rtype: 'scene', id: sceneId },
      types: SCENE_TREE_TYPES,
    });
    await mounter.flush();
    expect(sceneOf(mounter.peer, sceneId)).toBeTruthy();
    const grantsTo = () =>
      server.grants
        .list()
        .filter((g) => g.grantee === peerId && g.root.id === sceneId);
    return { sceneId, peerId, server, mounter, mounted, grantsTo };
  }

  it('the grant offers the scene by name', async () => {
    const { grantsTo } = await authoredAndMounted();
    expect(grantsTo()[0].offer).toEqual({ name: 'Ours', kind: 'scene' });
  });

  it('REST DELETE of a scene we author reaches the peer that mounts it; the link stays', async () => {
    const { sceneId, peerId, mounter, mounted, grantsTo } =
      await authoredAndMounted();

    const del = await request(app).delete(`/api/scenes/${sceneId}`);
    expect(del.status).toBe(200);
    await mounter.flush();

    expect(sceneOf(mounter.peer, sceneId)).toBeUndefined();
    expect(links(sceneId)).toEqual([{ peerId, role: 'author' }]);
    expect(grantsTo()).toHaveLength(1);
  });

  it('a peer that mounts our scene may delete inside it but not the scene', async () => {
    const { sceneId, mounter, mounted } = await authoredAndMounted();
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
    expect(sceneOf(mounter.peer, sceneId)).toBeTruthy();
  });

  it("a scene share offers editing the scene but its grant can't delete the scene", async () => {
    const { sceneId, peerId } = await authoredAndMounted();
    addShare('scene', sceneId, peerId, true);
    const stored = grantsForRequester(peerId).find((g) =>
      g.id.startsWith('share:')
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
    const tabNodes = typedCollection<Dto>(tab.peer, 'scene_node');
    subscribeAll(tab.peer);
    await tab.flush();
    expect(sceneOf(tab.peer, sceneId)).toBeTruthy();
    const flush = async () => {
      for (let i = 0; i < 3; i++) {
        await tab.flush();
        await mounter.flush();
      }
    };

    const acks = removeTree(tab.peer, sceneId).ack;
    await flush();
    expect((await acks).status).toBe('acked');
    expect(sceneOf(mounter.peer, sceneId)).toBeUndefined();

    expect(tab.peer.undo()).toBe(true);
    await flush();
    expect(rowIds(sceneId)).toContain(sceneId);
    expect(sceneOf(mounter.peer, sceneId)).toBeTruthy();
    expect(links(sceneId)).toEqual([{ peerId, role: 'author' }]);
    expect(grantsTo()).toHaveLength(1);
  });
});
