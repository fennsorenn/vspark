/** A scene is a mesh type of its own (mesh 0.4, decision 33): where that shows
 *  at the edges that still speak of rows, and never turns into a node. */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { parentOf } from '@fennsorenn/mesh';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { isSceneId, sceneOrNode } from '../src/mesh/stored.js';
import { overrideCollection } from '../src/mesh/runtime.js';
import { runtimeOverrideManager } from '../src/runtime_overrides/manager.js';
import {
  addShare,
  listObjectGrantees,
  removeShare,
} from '../src/multiplayer/shares.js';
import { listAllGrants } from '../src/sync/grants.js';

let app: Express;
let sceneId: string;
let nodeId: string;

beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
  const project = (await request(app).post('/api/projects').send({ name: 'P' }))
    .body.data.id as string;
  sceneId = (
    await request(app)
      .post(`/api/projects/${project}/scenes`)
      .send({ name: 'S', populate: false })
  ).body.data.id as string;
  nodeId = (
    await request(app)
      .post(`/api/scenes/${sceneId}/nodes`)
      .send({ name: 'N', kind: 'group' })
  ).body.data.id as string;
});

describe('scene and scene_node', () => {
  it('are two collections over one table; a scene document has no kind', () => {
    expect(getMeshCollection('scene')!.get(sceneId)).not.toHaveProperty('kind');
    expect(getMeshCollection('scene_node')!.get(sceneId)).toBeUndefined();
    expect(getMeshCollection('scene')!.get(nodeId)).toBeUndefined();
    expect(parentOf(getMeshCollection('scene_node')!.get(nodeId)!)).toEqual({
      rtype: 'scene',
      id: sceneId,
    });
    expect([sceneId, nodeId, 'gone'].map(isSceneId)).toEqual([
      true,
      false,
      false,
    ]);
    expect(sceneOrNode(sceneId).rtype).toBe('scene');
  });

  it('REST refuses to turn one into the other', async () => {
    const put = (id: string, kind: string) =>
      request(app).put(`/api/scene-nodes/${id}`).send({ kind });
    await put(nodeId, 'scene').expect(400);
    await put(sceneId, 'group').expect(400);
    await put(nodeId, 'light').expect(200);
    await put(sceneId, 'scene').expect(200);
    await request(app)
      .post(`/api/scenes/${sceneId}/nodes`)
      .send({ name: 'Nested', kind: 'scene' })
      .expect(400);
    expect(getMeshCollection('scene_node')!.get(nodeId)).toMatchObject({
      kind: 'light',
    });
  });

  it('so does the check on a mesh write', async () => {
    const out = await getMeshCollection('scene_node')!.set(
      nodeId,
      'kind',
      'scene'
    ).ack;
    expect(out.status).toBe('rejected');
    expect(getMeshCollection('scene_node')!.get(nodeId)?.kind).toBe('group');
  });

  it('a behavior and an override can hang off a scene', async () => {
    const id = (
      await request(app)
        .post(`/api/scene-nodes/${sceneId}/behaviors`)
        .send({ kind: 'breathing' })
    ).body.data.id as string;
    expect(parentOf(getMeshCollection('behavior')!.get(id)!)).toEqual({
      rtype: 'scene',
      id: sceneId,
    });
    runtimeOverrideManager.set('scene_node', sceneId, 'opacity', 0.5);
    const key = `scene_node:${sceneId}:opacity`;
    expect(parentOf(overrideCollection()!.get(key)!)).toEqual({
      rtype: 'scene',
      id: sceneId,
    });
  });
});

describe('a share', () => {
  it('is rooted at the scene or the node, and can be ended after a delete', async () => {
    addShare('scene', sceneId, 'peer');
    addShare('object', nodeId, 'peer');
    const roots = () => listAllGrants().map((g) => [g.root.rtype, g.root.id]);
    expect(roots()).toEqual(
      expect.arrayContaining([
        ['scene', sceneId],
        ['scene_node', nodeId],
      ])
    );
    await request(app).delete(`/api/scenes/${sceneId}`).expect(200);
    expect(listObjectGrantees(sceneId)).toEqual(['peer']);
    removeShare(sceneId, 'peer');
    removeShare(nodeId, 'peer');
    expect(roots()).toEqual([]);
  });
});
