/**
 * A set this server decides is committed whole (mesh phase 3, "the home
 * decides"): its rows are written inside one SQLite savepoint
 * (`MeshPeerConfig.commitSet`), so a tap that fails on a later write rolls the
 * earlier writes' rows back too, and the side effects of the set
 * (`ensurePeerProject` in beforeSave, the asset follow-ups queued through
 * `afterCommit`) leave nothing behind when it is refused.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  createLoopbackPair,
  createMeshPeer,
  type MeshPeer,
  type WriteOutcome,
} from '@vspark/mesh';
import { MODELS, MODELS_VERSION } from '@vspark/shared/models';
import { makeClientParticipantId } from '@vspark/shared/sync';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  mirrorIntoMesh,
  purgeMeshTombstones,
  resetBackendMesh,
} from '../src/mesh/index.js';
import {
  initMeshAssets,
  setAnimationClipCollection,
  setAssetTransfer,
  type AssetTransfer,
} from '../src/mesh/assets.js';
import { collabSceneGrant, syncCollabLinks } from '../src/mesh/collab.js';
import { mountSharedScene } from '../src/multiplayer/collabScene.js';
import { getDb } from '../src/db/index.js';

type Dto = Record<string, unknown> & { id: string };

const row = (table: string, id: string) =>
  getDb().prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;

const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

const node = (over: Partial<Dto> & { id: string }): Dto => ({
  parentId: null,
  name: over.id,
  kind: 'group',
  components: {},
  properties: {},
  ...over,
});

function attachTab(): { peer: MeshPeer; flush: () => Promise<void> } {
  const server = getMeshPeer()!;
  const id = makeClientParticipantId(server.id, 'tab');
  const lb = createLoopbackPair(server.id, id);
  server.addTransport(lb.a);
  const peer = createMeshPeer({
    modelsVersion: MODELS_VERSION,
    identity: { peerId: id },
    models: MODELS,
    transports: [lb.b],
    ackTimeoutMs: 500,
  });
  const flush = async () => {
    for (let i = 0; i < 12; i++) {
      await lb.flush();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  return { peer, flush };
}

describe('a set this server decides is committed whole', () => {
  let app: Express;
  let projectId: string;
  let sceneId: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
    sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/scenes`)
        .send({ name: 'S', populate: false })
    ).body.data.id as string;
  });

  afterEach(() => resetBackendMesh());

  it('a tab batch whose second write fails to save leaves no row of the first', async () => {
    const t = attachTab();
    for (const r of ['project', 'scene_node']) {
      t.peer.collection(r);
      void t.peer.subscribe({ types: [r] });
    }
    await t.flush();
    const nodes = t.peer.collection<Dto>('scene_node');

    const handles = t.peer.batch(() => [
      nodes.create(node({ id: 'n-ok', projectId, rootSceneNodeId: sceneId })),
      // Passes every check, but its row can't be saved (scene_nodes.name is
      // NOT NULL), so the persistence tap throws.
      nodes.create(
        node({
          id: 'n-bad',
          projectId,
          rootSceneNodeId: sceneId,
          name: null,
        })
      ),
    ]);
    const all = Promise.all(handles.map((h) => h.ack));
    await t.flush();
    const outcomes = await all;

    expect(outcomes.map((o) => o.status)).toEqual(['rejected', 'rejected']);
    // Both refused for the tap's failure: the set is decided whole.
    for (const o of outcomes)
      expect((o as { reason?: string }).reason).toMatch(/NOT NULL/);
    // The first write's row was saved inside the set's savepoint and rolled
    // back with it.
    expect(row('scene_nodes', 'n-ok')).toBeUndefined();
    expect(row('scene_nodes', 'n-bad')).toBeUndefined();
    expect(getMeshCollection('scene_node')!.get('n-ok')).toBeUndefined();
    expect(nodes.get('n-ok')).toBeUndefined();
    t.peer.close();
  });

  it('the same batch without the failing write is saved whole', async () => {
    const t = attachTab();
    for (const r of ['project', 'scene_node']) {
      t.peer.collection(r);
      void t.peer.subscribe({ types: [r] });
    }
    await t.flush();
    const nodes = t.peer.collection<Dto>('scene_node');
    const handles = t.peer.batch(() => [
      nodes.create(node({ id: 'n-1', projectId, rootSceneNodeId: sceneId })),
      nodes.create(
        node({
          id: 'n-2',
          projectId,
          rootSceneNodeId: sceneId,
          parentId: 'n-1',
        })
      ),
    ]);
    const all = Promise.all(handles.map((h) => h.ack));
    await t.flush();
    expect((await all).map((o) => o.status)).not.toContain('rejected');
    expect(row('scene_nodes', 'n-1')).toBeDefined();
    expect(row('scene_nodes', 'n-2')).toBeDefined();
    t.peer.close();
  });
});

/**
 * A scene this server mounted from a peer: its documents name the author's
 * project, which this server holds a peer-owned row for (beforeSave →
 * ensurePeerProject, owner = the peer of the collab link), and a foreign file
 * path queues the asset follow-up (afterCommit). Neither happens for a set
 * that is refused.
 */
describe('side effects of a mounted scene write wait for the set', () => {
  const SCENE = 'mounted-scene';
  const AUTHOR_PROJECT = 'author-project';
  const AUTHOR = 'author-server';
  const FOREIGN_PATH = '/uploads/author/avatar.vrm';
  let projectId: string;
  let fetched: string[];

  beforeEach(async () => {
    const { app } = await makeTestApp({ mesh: true });
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
    getDb()
      .prepare(
        `INSERT INTO collab_scenes (scene_id, peer_id, role, project_id)
         VALUES (?, ?, 'mounted', ?)`
      )
      .run(SCENE, AUTHOR, projectId);
    fetched = [];
    const transfer: AssetTransfer = {
      metaForPath: async (peerId, path) => {
        fetched.push(`${peerId} ${path}`);
        return null;
      },
      ensure: async () => '',
      broadcast: () => {},
    };
    setAssetTransfer(transfer);
    initMeshAssets(getMeshPeer()!, getMeshCollection('scene_node')!);
    setAnimationClipCollection(getMeshCollection('animation_clip')!);
  });

  afterEach(() => {
    setAssetTransfer(null as unknown as AssetTransfer);
    resetBackendMesh();
  });

  /** The mounted scene root and an avatar in it, as its author wrote them,
   *  plus whatever else the set holds; written on this server as one set
   *  (nothing of it is in a tree this server knows a home for, so this
   *  server decides it; with the author's grant held, the author decides —
   *  see the next describe). */
  function writeMounted(extra: Dto[] = []): Promise<WriteOutcome[]> {
    const nodes = getMeshCollection('scene_node')!;
    const handles = getMeshPeer()!.batch(() => [
      nodes.create(
        node({
          id: SCENE,
          kind: 'scene',
          projectId: AUTHOR_PROJECT,
          rootSceneNodeId: SCENE,
        })
      ),
      nodes.create(
        node({
          id: 'avatar',
          kind: 'vrm_avatar',
          projectId: AUTHOR_PROJECT,
          rootSceneNodeId: SCENE,
          filePath: FOREIGN_PATH,
        })
      ),
      ...extra.map((d) => nodes.create(d)),
    ]);
    return Promise.all(handles.map((h) => h.ack));
  }

  it('holds the author project for the collab peer and queues the follow-up', async () => {
    const outcomes = await writeMounted();
    await settle();
    expect(outcomes.map((o) => o.status)).not.toContain('rejected');
    // The owner is the peer the scene was mounted from, not the write's
    // origin (here this server itself).
    expect(row('projects', AUTHOR_PROJECT)?.owner_peer_id).toBe(AUTHOR);
    expect(row('scene_nodes', 'avatar')).toBeDefined();
    expect(fetched).toEqual([`${AUTHOR} ${FOREIGN_PATH}`]);
  });

  it('a refused set holds no project row and queues no follow-up', async () => {
    const outcomes = await writeMounted([
      // Its row can't be saved (scene_nodes.name is NOT NULL).
      node({
        id: 'broken',
        projectId: AUTHOR_PROJECT,
        rootSceneNodeId: SCENE,
        name: null,
      }),
    ]);
    await settle();
    expect(outcomes.map((o) => o.status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
    ]);
    for (const o of outcomes)
      expect((o as { reason?: string }).reason).toMatch(/NOT NULL/);
    expect(row('projects', AUTHOR_PROJECT)).toBeUndefined();
    expect(row('scene_nodes', SCENE)).toBeUndefined();
    expect(row('scene_nodes', 'avatar')).toBeUndefined();
    expect(fetched).toEqual([]);
  });

  it("a node keeps the path it holds when the author's next path arrives", async () => {
    await writeMounted();
    await settle();
    fetched.length = 0;
    const nodes = getMeshCollection('scene_node')!;
    const other = '/uploads/author/other.vrm';
    const out = await nodes.update('avatar', { filePath: other }).ack;
    await settle();
    expect(out.status).not.toBe('rejected');
    // The path this server holds stays until the follow-up re-points it.
    expect(nodes.get('avatar')?.filePath).toBe(FOREIGN_PATH);
    expect(row('scene_nodes', 'avatar')?.file_path).toBe(FOREIGN_PATH);
    expect(fetched).toEqual([`${AUTHOR} ${other}`]);
  });

  /** An animation clip imported from the mounted avatar, as its author
   *  wrote it. */
  const clip = (over: Partial<Dto> = {}): Dto => ({
    id: 'clip',
    name: 'wave',
    sourceNodeId: 'avatar',
    sourceFilePath: '/uploads/author/wave.fbx',
    clipIndex: 0,
    label: 'wave',
    startTime: 0,
    endTime: 1,
    duration: 1,
    fps: 30,
    ...over,
  });

  it("a clip of the mounted avatar keeps its path and queues the follow-up for the author's", async () => {
    await writeMounted();
    await settle();
    fetched.length = 0;
    const clips = getMeshCollection('animation_clip')!;
    expect((await clips.create(clip()).ack).status).not.toBe('rejected');
    await settle();
    // A new clip takes the author's path; the follow-up is queued with the
    // scene root read from the store.
    expect(row('animation_clips', 'clip')?.source_file_path).toBe(
      '/uploads/author/wave.fbx'
    );
    expect(fetched).toEqual([`${AUTHOR} /uploads/author/wave.fbx`]);

    fetched.length = 0;
    const next = '/uploads/author/wave2.fbx';
    await clips.update('clip', { sourceFilePath: next }).ack;
    await settle();
    expect(clips.get('clip')?.sourceFilePath).toBe('/uploads/author/wave.fbx');
    expect(row('animation_clips', 'clip')?.source_file_path).toBe(
      '/uploads/author/wave.fbx'
    );
    expect(fetched).toEqual([`${AUTHOR} ${next}`]);
  });

  it('a refused set queues no clip follow-up', async () => {
    await writeMounted();
    await settle();
    fetched.length = 0;
    const clips = getMeshCollection('animation_clip')!;
    const nodes = getMeshCollection('scene_node')!;
    const handles = getMeshPeer()!.batch(() => [
      clips.create(clip()),
      // Its row can't be saved (scene_nodes.name is NOT NULL).
      nodes.create(
        node({
          id: 'broken',
          projectId: AUTHOR_PROJECT,
          rootSceneNodeId: SCENE,
          name: null,
        })
      ),
    ]);
    const outcomes = await Promise.all(handles.map((h) => h.ack));
    await settle();
    expect(outcomes.map((o) => o.status)).toEqual(['rejected', 'rejected']);
    expect(row('animation_clips', 'clip')).toBeUndefined();
    expect(fetched).toEqual([]);
  });
});

/**
 * The real collab shape: the author is a mesh peer that granted this server
 * the scene, so a write to it is the author's to decide. This server passes a
 * tab's write on and applies it optimistically: its validate runs with
 * `decides` false, the row is saved by the persistence tap outside any
 * savepoint, and the asset follow-up is queued once it has applied (not
 * once the author acks). A refusal comes back as the author's restatement,
 * which removes the row again; the author's project row stays (dev-notes/
 * modules/multiplayer.md, "The author's project row").
 */
describe('a tab write to a scene mounted from its author', () => {
  const SCENE = 'shared-scene';
  const AUTHOR = 'AUTHOR';
  const AUTHOR_PROJECT = 'author-project';
  const FOREIGN_PATH = '/uploads/author/avatar.vrm';
  let fetched: string[];
  let mountedProject: string;

  const sceneRoot = (): Dto =>
    node({
      id: SCENE,
      kind: 'scene',
      name: 'Shared',
      projectId: AUTHOR_PROJECT,
      rootSceneNodeId: SCENE,
    });

  beforeEach(async () => {
    const { app } = await makeTestApp({ mesh: true });
    mountedProject = (
      await request(app).post('/api/projects').send({ name: 'Mine' })
    ).body.data.id as string;
    fetched = [];
    setAssetTransfer({
      metaForPath: async (peerId, path) => {
        fetched.push(`${peerId} ${path}`);
        return null;
      },
      ensure: async () => '',
      broadcast: () => {},
    });
    initMeshAssets(getMeshPeer()!, getMeshCollection('scene_node')!);
  });

  afterEach(() => {
    setAssetTransfer(null as unknown as AssetTransfer);
    resetBackendMesh();
  });

  async function mounted() {
    const server = getMeshPeer()!;
    const lbA = createLoopbackPair(server.id, AUTHOR);
    server.addTransport(lbA.a);
    const author = createMeshPeer({
      modelsVersion: MODELS_VERSION,
      identity: { peerId: AUTHOR },
      models: MODELS,
      transports: [lbA.b],
      ackTimeoutMs: 500,
    });
    const authorNodes = author.collection<Dto>('scene_node', {
      validate: (d: unknown, ctx: { decides: boolean }) => {
        if (ctx.decides && (d as Dto).name === 'refused')
          throw new Error('refused by the author');
        return d as Dto;
      },
    } as never);
    authorNodes.create(sceneRoot());
    author.grants.grant(collabSceneGrant(server.id, SCENE));
    const t = attachTab();
    const flush = async () => {
      for (let i = 0; i < 4; i++) {
        await lbA.flush();
        await t.flush();
      }
    };
    await flush();
    mountSharedScene(
      {
        objectId: SCENE,
        rootName: 'Shared',
        nodes: [sceneRoot()],
        behaviors: [],
        cameraEffects: [],
        assets: [],
      } as never,
      mountedProject,
      AUTHOR
    );
    purgeMeshTombstones('scene_node', [SCENE]);
    mirrorIntoMesh('scene_node', SCENE);
    syncCollabLinks(server);
    for (const r of ['project', 'scene_node']) {
      t.peer.collection(r);
      void t.peer.subscribe({ types: [r] });
    }
    await flush();
    const tabNodes = t.peer.collection<Dto>('scene_node');
    expect(tabNodes.get(SCENE)).toBeTruthy();
    return { server, author, authorNodes, t, tabNodes, flush };
  }

  it('is decided by the author; this server saves it as it applies and queues the follow-up', async () => {
    const x = await mounted();
    expect(x.server.deciderFor(getMeshCollection('scene_node')!, SCENE)).toBe(
      AUTHOR
    );
    const h = x.tabNodes.create(
      node({
        id: 'avatar',
        kind: 'vrm_avatar',
        projectId: AUTHOR_PROJECT,
        rootSceneNodeId: SCENE,
        filePath: FOREIGN_PATH,
      })
    );
    await x.flush();
    expect((await h.ack).status).toBe('acked');
    expect(x.authorNodes.get('avatar')).toBeTruthy();
    expect(row('scene_nodes', 'avatar')).toBeDefined();
    expect(row('projects', AUTHOR_PROJECT)?.owner_peer_id).toBe(AUTHOR);
    expect(fetched).toEqual([`${AUTHOR} ${FOREIGN_PATH}`]);
    x.t.peer.close();
    x.author.close();
  });

  it("a write the author refuses: its row goes with the author's restatement, the project row stays", async () => {
    const x = await mounted();
    const h = x.tabNodes.create(
      node({
        id: 'nope',
        name: 'refused',
        projectId: AUTHOR_PROJECT,
        rootSceneNodeId: SCENE,
      })
    );
    await x.flush();
    expect(await h.ack).toMatchObject({
      status: 'rejected',
      reason: 'refused by the author',
    });
    expect(x.authorNodes.get('nope')).toBeUndefined();
    expect(getMeshCollection('scene_node')!.get('nope')).toBeUndefined();
    expect(row('scene_nodes', 'nope')).toBeUndefined();
    expect(x.tabNodes.get('nope')).toBeUndefined();
    expect(row('projects', AUTHOR_PROJECT)?.owner_peer_id).toBe(AUTHOR);
    x.t.peer.close();
    x.author.close();
  });
});
