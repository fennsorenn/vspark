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
  createMeshPeer,
  makeClientParticipantId,
  type MeshPeer,
  type WriteOutcome,
} from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS, SceneNodeModel, typedCollection } from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  resetBackendMesh,
} from '../src/mesh/index.js';
import {
  initMeshAssets,
  setAnimationClipCollection,
  setAssetTransfer,
  type AssetTransfer,
} from '../src/mesh/assets.js';
import { collabSceneGrant } from '../src/mesh/collab.js';
import { createSceneMount } from '../src/mesh/mounts.js';
import { serverModels } from '../src/mesh/stored.js';
import { getDb } from '../src/db/index.js';
import { putDoc } from './helpers/mesh.js';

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
    for (const r of ['project', 'scene', 'scene_node']) {
      t.peer.collection(r);
      void t.peer.subscribe({ types: [r] });
    }
    await t.flush();
    const nodes = typedCollection<Dto>(t.peer, 'scene_node');

    const handles = t.peer.batch(() => [
      putDoc(nodes, node({ id: 'n-ok', projectId, rootSceneNodeId: sceneId })),
      // Passes every check, but its row can't be saved (scene_nodes.name is
      // NOT NULL), so the persistence tap throws.
      putDoc(
        nodes,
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
    for (const r of ['project', 'scene', 'scene_node']) {
      t.peer.collection(r);
      void t.peer.subscribe({ types: [r] });
    }
    await t.flush();
    const nodes = typedCollection<Dto>(t.peer, 'scene_node');
    const handles = t.peer.batch(() => [
      putDoc(nodes, node({ id: 'n-1', projectId, rootSceneNodeId: sceneId })),
      putDoc(
        nodes,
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
 * A scene mounted from its author (phase 5 of dev-notes/plans/mesh-home-tree.md):
 * the author is a mesh peer that granted this server the scene (an offer: our
 * mesh keeps a share document for it), and a mount document of ours makes our
 * mesh subscribe to it. A write to the scene is the author's to decide: this
 * server passes a tab's write on and applies it optimistically, in the replica
 * only (a cache is never a row here, and no project row is held for the
 * author's project). A foreign file path queues the asset follow-up, fetched
 * from the share's home.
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
    setAnimationClipCollection(getMeshCollection('animation_clip')!);
  });

  afterEach(() => {
    setAssetTransfer(null as unknown as AssetTransfer);
    resetBackendMesh();
  });

  async function mounted() {
    const server = getMeshPeer()!;
    const lbA = createLoopbackPair(server.id, AUTHOR);
    server.addTransport(lbA.a);
    /** The author's own check. */
    class AuthorNode extends SceneNodeModel {
      static validate(d: Dto, ctx: { decides: boolean }): Dto {
        if (ctx.decides && d.name === 'refused')
          throw new Error('refused by the author');
        return d;
      }
    }
    const author = createMeshPeer({
      identity: { peerId: AUTHOR },
      models: serverModels(MODELS, [AuthorNode]),
      transports: [lbA.b],
      ackTimeoutMs: 500,
    });
    putDoc(typedCollection<Dto>(author, 'project'), {
      id: AUTHOR_PROJECT,
      name: 'Theirs',
      home: AUTHOR,
    });
    const authorNodes = typedCollection<Dto>(author, 'scene_node');
    putDoc(typedCollection<Dto>(author, 'scene'), sceneRoot());
    author.grants.grant(collabSceneGrant(server.id, SCENE, 'Shared'));
    const t = attachTab();
    const flush = async () => {
      for (let i = 0; i < 4; i++) {
        await lbA.flush();
        await t.flush();
      }
    };
    await flush();
    const mountId = await createSceneMount(
      server,
      AUTHOR,
      SCENE,
      mountedProject
    );
    for (const r of ['share', 'project', 'scene', 'scene_node']) {
      t.peer.collection(r);
      void t.peer.subscribe({ types: [r] });
    }
    await flush();
    const tabNodes = typedCollection<Dto>(t.peer, 'scene_node');
    expect(t.peer.collection('scene').get(SCENE)).toBeTruthy();
    return { server, author, authorNodes, t, tabNodes, flush, mountId };
  }

  it('is decided by the author; this server applies it in its replica only and queues the follow-up', async () => {
    const x = await mounted();
    expect(x.server.decider.of('scene', SCENE)).toBe(AUTHOR);
    // The mount is ours.
    expect(x.server.decider.isSelf('scene', x.mountId)).toBe(true);
    const h = putDoc(
      x.tabNodes,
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
    expect(getMeshCollection('scene_node')!.get('avatar')).toBeTruthy();
    expect(row('scene_nodes', 'avatar')).toBeUndefined();
    expect(row('scene_nodes', SCENE)).toBeUndefined();
    expect(row('projects', AUTHOR_PROJECT)).toBeUndefined();
    expect(fetched).toEqual([`${AUTHOR} ${FOREIGN_PATH}`]);
    x.t.peer.close();
    x.author.close();
  });

  it("a node keeps the path it holds when the author's next path arrives", async () => {
    const x = await mounted();
    putDoc(
      x.authorNodes,
      node({
        id: 'avatar',
        kind: 'vrm_avatar',
        projectId: AUTHOR_PROJECT,
        rootSceneNodeId: SCENE,
        filePath: FOREIGN_PATH,
      })
    );
    await x.flush();
    await settle();
    fetched.length = 0;
    const other = '/uploads/author/other.vrm';
    x.authorNodes.update('avatar', { filePath: other });
    await x.flush();
    await settle();
    // The path this server holds stays until the follow-up re-points it.
    expect(getMeshCollection('scene_node')!.get('avatar')?.filePath).toBe(
      FOREIGN_PATH
    );
    expect(fetched).toEqual([`${AUTHOR} ${other}`]);
    x.t.peer.close();
    x.author.close();
  });

  it("a clip of the mounted avatar keeps its path and queues the follow-up for the author's", async () => {
    const x = await mounted();
    putDoc(
      x.authorNodes,
      node({
        id: 'avatar',
        kind: 'vrm_avatar',
        projectId: AUTHOR_PROJECT,
        rootSceneNodeId: SCENE,
      })
    );
    const authorClips = typedCollection<Dto>(x.author, 'animation_clip');
    const clip = (sourceFilePath: string): Dto => ({
      id: 'clip',
      name: 'wave',
      sourceNodeId: 'avatar',
      sourceFilePath,
      clipIndex: 0,
      label: 'wave',
      startTime: 0,
      endTime: 1,
      duration: 1,
      fps: 30,
    });
    putDoc(authorClips, clip('/uploads/author/wave.fbx'));
    await x.flush();
    await settle();
    const clips = getMeshCollection('animation_clip')!;
    // A new clip takes the author's path; the follow-up is queued with the
    // scene root read from the store. Not a row: the clip is cached.
    expect(clips.get('clip')?.sourceFilePath).toBe('/uploads/author/wave.fbx');
    expect(row('animation_clips', 'clip')).toBeUndefined();
    expect(fetched).toEqual([`${AUTHOR} /uploads/author/wave.fbx`]);

    fetched.length = 0;
    const next = '/uploads/author/wave2.fbx';
    authorClips.update('clip', { sourceFilePath: next });
    await x.flush();
    await settle();
    expect(clips.get('clip')?.sourceFilePath).toBe('/uploads/author/wave.fbx');
    expect(fetched).toEqual([`${AUTHOR} ${next}`]);
    x.t.peer.close();
    x.author.close();
  });

  it("a write the author refuses: it goes again with the author's restatement", async () => {
    const x = await mounted();
    const h = putDoc(
      x.tabNodes,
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
    x.t.peer.close();
    x.author.close();
  });
});
