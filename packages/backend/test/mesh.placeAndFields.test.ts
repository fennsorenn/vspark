/**
 * Until V1b a document says where it sits twice: in the mesh, and in fields of
 * its own. This server, its home, keeps the two the same: a write that leaves
 * them apart is refused whole, and a move with the fields that copy it is one
 * set (mesh/index.ts checkPlaces). Rows name the parent in their columns, so
 * those follow.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createMeshPeer,
  makeClientParticipantId,
  type MeshPeer,
} from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS, typedCollection } from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshPeer, resetBackendMesh } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';

type Dto = Record<string, unknown> & { id: string };

let tab: MeshPeer;
let sceneId: string;
let projectId: string;
const nodes = (p: MeshPeer) => typedCollection<Dto>(p, 'scene_node');
const at = (p: MeshPeer, id: string) => p.tree.parentOf(id)?.id;
const row = (id: string) =>
  getDb()
    .prepare('SELECT parent_id AS parentId FROM scene_nodes WHERE id = ?')
    .get(id) as { parentId: string | null } | undefined;
const under = (id: string) => ({ rtype: 'scene_node', id });
const node = (id: string, parentId: string | null): Dto => ({
  id,
  projectId,
  rootSceneNodeId: sceneId,
  parentId,
  name: id,
  kind: 'group',
  components: {},
  properties: {},
});

beforeEach(async () => {
  const { app } = await makeTestApp({ mesh: true });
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
  for (const rtype of ['project', 'scene_node']) {
    tab.collection(rtype);
    void tab.subscribe({ types: [rtype] });
  }
  for (let i = 0; i < 10; i++) {
    await lb.flush();
    await new Promise((r) => setTimeout(r, 0));
  }
  for (const id of ['a', 'b'])
    expect(
      await nodes(tab).create(node(id, null), { parent: under(sceneId) }).ack
    ).toMatchObject({ status: 'acked' });
});
afterEach(() => {
  tab.close();
  resetBackendMesh();
});

describe('where a document sits, and its fields', () => {
  it('a move with the fields that copy it is taken as one, and saved', async () => {
    const out = await tab.batch(() => {
      nodes(tab).move('b', { parent: under('a') });
      return nodes(tab).set('b', 'parentId', 'a');
    }).ack;
    expect(out.status).toBe('acked');
    expect(at(getMeshPeer()!, 'b')).toBe('a');
    expect(nodes(getMeshPeer()!).get('b')?.parentId).toBe('a');
    expect(row('b')).toEqual({ parentId: 'a' });
  });

  it('fields that name another parent are refused, and the tab takes them back', async () => {
    const out = await nodes(tab).set('b', 'parentId', 'a').ack;
    expect(out).toMatchObject({
      status: 'rejected',
      reason: expect.stringContaining('parent-fields'),
    });
    expect(nodes(tab).get('b')?.parentId).toBeNull();
    expect(row('b')).toEqual({ parentId: null });
  });

  it('a move without the fields is refused', async () => {
    const out = await nodes(tab).move('b', { parent: under('a') }).ack;
    expect(out.status).toBe('rejected');
    expect(at(getMeshPeer()!, 'b')).toBe(sceneId);
    expect(at(tab, 'b')).toBe(sceneId);
  });

  it('a new document whose fields name another parent is refused, with no row', async () => {
    const out = await nodes(tab).create(node('c', 'a'), {
      parent: under(sceneId),
    }).ack;
    expect(out.status).toBe('rejected');
    expect(nodes(getMeshPeer()!).get('c')).toBeUndefined();
    expect(row('c')).toBeUndefined();
  });

  it('one bad write takes the whole set with it', async () => {
    const out = await tab.batch(() => {
      nodes(tab).set('a', 'name', 'renamed');
      return nodes(tab).set('b', 'parentId', 'a');
    }).ack;
    expect(out.status).toBe('rejected');
    expect(nodes(getMeshPeer()!).get('a')?.name).toBe('a');
  });
});
