/**
 * Server checks on a tab's tx see the set's earlier ops.
 *
 * A tx is checked whole before any of it is applied, so a guard that looked up
 * another document in SQLite (the node a behavior belongs to, the scene a node
 * sits in) would not find one created earlier in the same set — and refuse the
 * whole set. Undoing a subtree delete re-creates the node and its behaviors in
 * one tx, so it was refused every time. Guards read the store view
 * (ValidateContext.store), which includes the set's earlier ops.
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
import { MODELS } from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshPeer } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import { putDoc, removeTree } from './helpers/mesh.js';

function attachTab() {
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

const subscribe = (peer: MeshPeer, rtype: string) =>
  void peer.subscribe({ types: [rtype] });

const row = (table: string, id: string) =>
  getDb().prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id);

describe('guards on a tab tx', () => {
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

  async function tab() {
    const t = attachTab();
    // Projects too: a scene reaches the server's home, where the tab grants
    // are rooted, through its project.
    for (const r of [
      'project',
      'scene',
      'scene_node',
      'behavior',
      'logic',
      'camera_effect',
    ]) {
      t.peer.collection(r); // open before subscribing, so the snapshot lands
      subscribe(t.peer, r);
    }
    await t.flush();
    return t;
  }

  it('undo of a node delete brings the node and its behavior back', async () => {
    const nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'Doomed', kind: 'group' })
    ).body.data.id as string;
    const behaviorId = (
      await request(app)
        .post(`/api/scene-nodes/${nodeId}/behaviors`)
        .send({ kind: 'breathing' })
    ).body.data.id as string;
    const t = await tab();

    const removed = removeTree(t.peer, nodeId).ack;
    await t.flush();
    await removed;
    expect(row('scene_nodes', nodeId)).toBeUndefined();
    expect(row('behaviors', behaviorId)).toBeUndefined();

    expect(t.peer.undo()).toBe(true);
    await t.flush();
    expect(row('scene_nodes', nodeId)).toBeDefined();
    expect(row('behaviors', behaviorId)).toBeDefined();
  });

  it('a node and a behavior on it, created in one batch, are accepted', async () => {
    const t = await tab();
    const nodes = t.peer.collection('scene_node');
    const behaviors = t.peer.collection('behavior');
    const outcomes = await (async () => {
      const handles = t.peer.batch(() => [
        putDoc(nodes, {
          id: 'n-new',
          projectId,
          rootSceneNodeId: sceneId,
          parentId: null,
          name: 'New',
          kind: 'group',
          components: {},
          properties: {},
        } as never),
        putDoc(behaviors, {
          id: 'b-new',
          nodeId: 'n-new',
          kind: 'breathing',
          enabled: true,
          config: {},
        } as never),
      ]);
      const all = Promise.all(handles.map((h) => h.ack));
      await t.flush();
      return all;
    })();
    expect(outcomes.map((o) => o.status)).not.toContain('rejected');
    expect(row('scene_nodes', 'n-new')).toBeDefined();
    expect(row('behaviors', 'b-new')).toBeDefined();
  });

  it('a behavior on a node removed earlier in the same set is refused', async () => {
    const nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'Gone', kind: 'group' })
    ).body.data.id as string;
    const t = await tab();
    const nodes = t.peer.collection('scene_node');
    const behaviors = t.peer.collection('behavior');
    const handles = t.peer.batch(() => [
      nodes.remove(nodeId),
      putDoc(behaviors, {
        id: 'b-orphan',
        nodeId,
        kind: 'breathing',
        enabled: true,
        config: {},
      } as never),
    ]);
    const all = Promise.all(handles.map((h) => h.ack));
    await t.flush();
    const outcomes = await all;
    expect(outcomes.every((o) => o.status === 'rejected')).toBe(true);
    expect(row('scene_nodes', nodeId)).toBeDefined();
    expect(row('behaviors', 'b-orphan')).toBeUndefined();
  });
});
