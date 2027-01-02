/**
 * The mesh keeps the order of layers, themes, looks and behaviors
 * (dev-notes/plans/mesh-0.4-implementation.md, decision 3): a move is saved with
 * the row, the REST lists follow it, and a restart brings it back.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { putDoc } from './helpers/mesh.js';
import {
  getMeshCollection,
  getMeshPeer,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';

let app: Express;
let projectId: string;
let sceneId: string;
const post = async (url: string, body: object) =>
  (await request(app).post(url).send(body)).body.data as { id: string };
const listed = async (url: string) =>
  ((await request(app).get(url)).body.data as { id: string }[]).map(
    (r) => r.id
  );
const inMesh = (rtype: string, parent: string) =>
  getMeshPeer()!
    .tree.children(parent, rtype)
    .map((c) => c.id);
const restart = () => {
  resetBackendMesh();
  initBackendMesh();
};

beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
  projectId = (await post('/api/projects', { name: 'P' })).id;
  sceneId = (
    await post(`/api/projects/${projectId}/compose-scenes`, { name: 'S' })
  ).id;
});

describe('sibling order', () => {
  it('layers: new ones in front, moves saved, kept over a restart', async () => {
    const url = `/api/compose-scenes/${sceneId}/layers`;
    for (const id of ['a', 'b', 'c'])
      await post(url, { id, name: id, kind: 'group' });
    expect(await listed(url)).toEqual(['a', 'b', 'c']);

    getMeshCollection('compose_layer')!.move('c', { before: 'b' });
    expect(await listed(url)).toEqual(['a', 'c', 'b']);
    // Another field, and nothing moves.
    await request(app).put('/api/compose-layers/a').send({ x: 5 });
    expect(await listed(url)).toEqual(['a', 'c', 'b']);

    restart();
    expect(inMesh('compose_layer', sceneId)).toEqual(['a', 'c', 'b']);
    getMeshCollection('compose_layer')!.move('a', { at: 'end' });
    expect(await listed(url)).toEqual(['c', 'b', 'a']);
  });

  it('behaviors: in the order they were added, or moved to', async () => {
    const scene = await post(`/api/projects/${projectId}/scenes`, {
      name: 'W',
    });
    const node = await post(`/api/scenes/${scene.id}/nodes`, {
      name: 'N',
      kind: 'group',
    });
    const url = `/api/scene-nodes/${node.id}/behaviors`;
    for (const id of ['z', 'y', 'x'])
      await post(url, { id, kind: 'breathing' });
    expect(await listed(url)).toEqual(['z', 'y', 'x']);
    getMeshCollection('behavior')!.move('x', { at: 'start' });
    expect(await listed(url)).toEqual(['x', 'z', 'y']);
    restart();
    expect(inMesh('behavior', node.id)).toEqual(['x', 'z', 'y']);
  });

  it('themes and looks, beside the scenes of the project', () => {
    for (const id of ['t1', 't2', 't3'])
      putDoc(getMeshCollection('theme')!, { id, projectId, name: id });
    for (const id of ['l1', 'l2'])
      putDoc(getMeshCollection('look')!, { id, themeId: 't1', name: id });
    getMeshCollection('theme')!.move('t3', { before: 't1' });
    getMeshCollection('look')!.move('l2', { before: 'l1' });
    restart();
    expect(inMesh('theme', projectId)).toEqual(['t3', 't1', 't2']);
    expect(inMesh('look', 't1')).toEqual(['l2', 'l1']);
  });
});
