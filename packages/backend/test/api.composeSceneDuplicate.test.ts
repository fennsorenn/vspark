/**
 * Duplicating a compose scene: a new top-level scene in the same project with
 * copies of all its layers and what they own, every internal reference
 * pointing into the copy (an alert's queue graph → its caption and clip), and
 * the original untouched.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getDb } from '../src/db/index.js';
import { resetBackendMesh } from '../src/mesh/index.js';

type Row = Record<string, unknown>;
const layersOf = (sceneId: string) =>
  getDb()
    .prepare('SELECT * FROM compose_layers WHERE root_compose_scene_id = ?')
    .all(sceneId) as Row[];
const graphsOf = (ownerIds: string[]) =>
  (getDb().prepare('SELECT * FROM logic').all() as Row[]).filter((g) =>
    ownerIds.includes(g.owner_id as string)
  );

describe('POST /compose-scenes/:id/duplicate', () => {
  let app: Express;
  let projectId: string;
  let sceneId: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id;
    sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/compose-scenes`)
        .send({ name: 'Overlay', width: 1280, height: 720 })
    ).body.data.id;
    // An alert: a group with a caption, a fade clip and a queue graph that
    // addresses both by id.
    const alert = (
      await request(app).get('/api/presets/builtin/builtin:composite-alert')
    ).body.data;
    const placed = await request(app)
      .post('/api/presets/instantiate')
      .send({
        payload: alert.payload ?? alert,
        projectId,
        rootComposeSceneId: sceneId,
        parentId: null,
      });
    expect(placed.status).toBe(200);
  });
  afterEach(() => resetBackendMesh());

  it('copies the scene with its layers, rewired to the copy', async () => {
    const res = await request(app)
      .post(`/api/compose-scenes/${sceneId}/duplicate`)
      .send({ name: 'Overlay (copy)' });
    expect(res.status).toBe(200);
    const copyId = res.body.data.rootId as string;

    const copy = getDb()
      .prepare('SELECT * FROM compose_layers WHERE id = ?')
      .get(copyId) as Row;
    expect(copy).toMatchObject({
      kind: 'compose_scene',
      name: 'Overlay (copy)',
      project_id: projectId,
      root_compose_scene_id: null,
      parent_id: null,
      width: 1280,
      height: 720,
    });

    const orig = layersOf(sceneId);
    const dup = layersOf(copyId);
    expect(dup.map((l) => l.name).sort()).toEqual(
      orig.map((l) => l.name).sort()
    );
    const dupIds = new Set(dup.map((l) => l.id as string));
    // Parents stay inside the copy; top-level layers have none.
    for (const l of dup)
      if (l.parent_id) expect(dupIds.has(l.parent_id as string)).toBe(true);

    // The queue graph now addresses the copy's caption, never the original's.
    const origIds = new Set(orig.map((l) => l.id as string));
    const [graph] = graphsOf([...dupIds]);
    expect(graph).toBeDefined();
    const text = graph!.descriptor as string;
    const caption = dup.find((l) => l.kind === 'text')!.id as string;
    expect(text).toContain(caption);
    for (const id of origIds) expect(text).not.toContain(id);

    // The original is untouched.
    expect(layersOf(sceneId)).toHaveLength(orig.length);
    expect(graphsOf([...origIds])).toHaveLength(1);
  });

  it('refuses something that is not a compose scene', async () => {
    const layer = layersOf(sceneId)[0]!;
    const res = await request(app)
      .post(`/api/compose-scenes/${layer.id as string}/duplicate`)
      .send({});
    expect(res.status).toBe(404);
  });
});
