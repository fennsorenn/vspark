/**
 * A document says nothing in its fields about where it sits; the tables and the
 * REST answers still do (TEMP(mesh-0.4, V8), @vspark/shared/models rows.ts). So a
 * move has to reach the rows, those of everything below included.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  createMeshPeer,
  makeClientParticipantId,
  type MeshPeer,
} from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import {
  docOfRow,
  MODELS,
  typedCollection,
  TYPES_WITH_PARENT_COLUMNS,
} from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';

type Dto = Record<string, unknown> & { id: string };

let tab: MeshPeer;
let sceneId: string;
let projectId: string;
let app: Express;
const nodes = (p: MeshPeer) => typedCollection<Dto>(p, 'scene_node');
const at = (p: MeshPeer, id: string) => p.tree.parentOf(id)?.id;
const row = (id: string) =>
  getDb()
    .prepare(
      `SELECT parent_id AS parentId, root_scene_node_id AS root, project_id AS project
       FROM scene_nodes WHERE id = ?`
    )
    .get(id) as
    | { parentId: string | null; root: string; project: string }
    | undefined;
const under = (id: string) => ({ rtype: 'scene_node', id });
const node = (id: string): Dto => ({
  id,
  name: id,
  kind: 'group',
  components: {},
  properties: {},
});

beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
  projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
    .body.data.id;
  sceneId = (
    await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: false })
  ).body.data.id;
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(
    server.id,
    makeClientParticipantId(server.id, 'tab')
  );
  server.addTransport(lb.a);
  tab = createMeshPeer({
    identity: { peerId: makeClientParticipantId(server.id, 'tab') },
    models: MODELS,
    transports: [lb.b],
    ackTimeoutMs: 500,
  });
  for (const rtype of ['project', 'scene', 'scene_node']) {
    tab.collection(rtype);
    void tab.subscribe({ types: [rtype] });
  }
  for (let i = 0; i < 10; i++) {
    await lb.flush();
    await new Promise((r) => setTimeout(r, 0));
  }
  for (const id of ['a', 'b'])
    expect(
      await nodes(tab).create(node(id), {
        parent: { rtype: 'scene', id: sceneId },
      }).ack
    ).toMatchObject({ status: 'acked' });
});
afterEach(() => {
  tab.close();
  resetBackendMesh();
});

const newScene = async (project: string) =>
  (
    await request(app)
      .post(`/api/projects/${project}/scenes`)
      .send({ name: 'S2', populate: true })
  ).body.data.id as string;

describe('documents, and the rows they are kept in', () => {
  it('no document has a field that only says where it sits', async () => {
    const s2 = await newScene(projectId);
    const on = (id: string, what: string, body: object) =>
      request(app).post(`/api/scene-nodes/${id}/${what}`).send(body);
    await on('a', 'behaviors', { kind: 'breathing' }).expect(201);
    await on('a', 'track-clips', { name: 'C' }).expect(201);
    await on('a', 'logic', { name: 'G' }).expect(201);
    await on('a', 'effects', { kind: 'bloom' }).expect(201);
    await request(app)
      .post(`/api/projects/${projectId}/actions`)
      .send({ kind: 'action' });
    let seen = 0;
    for (const rtype of TYPES_WITH_PARENT_COLUMNS)
      for (const d of getMeshCollection(rtype)!.all()) {
        seen++;
        expect(Object.keys(d), rtype).toEqual(Object.keys(docOfRow(rtype, d)));
      }
    expect(seen).toBeGreaterThan(10);
    expect(getMeshCollection('project')!.get(projectId)).not.toHaveProperty(
      'home'
    );
    // The rows, and so the REST answers, name it as ever.
    expect(row(s2)).toEqual({ parentId: null, root: s2, project: projectId });
    const list = await request(app).get(`/api/scenes/${sceneId}/nodes`);
    expect(list.body.data[0]).toMatchObject({
      root_scene_node_id: sceneId,
      project_id: projectId,
      parent_id: null,
    });
  });

  it('a move is saved in the row', async () => {
    const out = await nodes(tab).move('b', { parent: under('a') }).ack;
    expect(out.status).toBe('acked');
    expect(at(getMeshPeer()!, 'b')).toBe('a');
    expect(row('b')).toEqual({
      parentId: 'a',
      root: sceneId,
      project: projectId,
    });
  });

  it('a node that goes to another scene takes the rows below it along', async () => {
    await nodes(tab).create(node('c'), { parent: under('b') }).ack;
    await nodes(tab).move('b', { parent: under('a') }).ack;
    const other = (await request(app).post('/api/projects').send({ name: 'Q' }))
      .body.data.id as string;
    const s2 = await newScene(other);
    const out = await nodes(getMeshPeer()!).move('a', {
      parent: { rtype: 'scene', id: s2 },
    }).ack;
    expect(out.status).toBe('acked');
    expect(row('a')).toEqual({ parentId: null, root: s2, project: other });
    expect(row('b')).toEqual({ parentId: 'a', root: s2, project: other });
    expect(row('c')).toEqual({ parentId: 'b', root: s2, project: other });
  });

  it('a compose layer that goes to another scene, too', async () => {
    const scene = async (name: string) =>
      (
        await request(app)
          .post(`/api/projects/${projectId}/compose-scenes`)
          .send({ name })
      ).body.data.id as string;
    const [one, two] = [await scene('One'), await scene('Two')];
    const layer = async (parentId: string | null) =>
      (
        await request(app)
          .post(`/api/compose-scenes/${one}/layers`)
          .send({ name: 'L', kind: 'group', parentId })
      ).body.data.id as string;
    const top = await layer(null);
    const inner = await layer(top);
    await getMeshCollection('compose_layer')!.move(top, {
      parent: { rtype: 'compose_layer', id: two },
    }).ack;
    const layers = (await request(app).get(`/api/compose-scenes/${two}/layers`))
      .body.data as Dto[];
    expect(
      layers.map((l) => [l.id, l.parentId, l.rootComposeSceneId]).sort()
    ).toEqual(
      [
        [top, null, two],
        [inner, top, two],
      ].sort()
    );
  });

  it('the REST API moves by parentId; null is the top of the scene', async () => {
    const put = (body: object) =>
      request(app).put('/api/scene-nodes/b').send(body).expect(200);
    await put({ parentId: 'a' });
    expect(at(getMeshPeer()!, 'b')).toBe('a');
    await put({ name: 'renamed' });
    expect(at(getMeshPeer()!, 'b')).toBe('a');
    await put({ parentId: null });
    expect(at(getMeshPeer()!, 'b')).toBe(sceneId);
    expect(row('b')).toEqual({
      parentId: null,
      root: sceneId,
      project: projectId,
    });
    expect(nodes(getMeshPeer()!).get('b')).not.toHaveProperty('parentId');
  });
});
