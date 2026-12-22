/**
 * A spawned copy carries its source's projectId. The spawn manager built the
 * tmp records with its own row mapper: the scene-node copy had no projectId at
 * all, and the compose-layer copy had `projectId: ''` — both outside every
 * project to a reader that keeps to the open project.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { resetBackendMesh } from '../src/mesh/index.js';
import { SpawnManager } from '../src/spawn/manager.js';
import type { WSSync } from '../src/ws/index.js';

function fakeWs() {
  const sent: Array<{ kind: string; payload: Record<string, unknown> }> = [];
  const ws = {
    broadcast: (kind: string, payload: Record<string, unknown>) =>
      sent.push({ kind, payload }),
  } as unknown as WSSync;
  return { ws, sent };
}

describe('spawned copies keep their projectId', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });
  afterEach(() => resetBackendMesh());

  it('a scene-node copy', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'S' })
    ).body.data;
    const node = (
      await request(app)
        .post(`/api/scenes/${scene.id}/nodes`)
        .send({ name: 'Card', kind: 'group' })
    ).body.data;
    const clip = (
      await request(app)
        .post(`/api/scene-nodes/${node.id}/track-clips`)
        .send({ name: 'Fly' })
    ).body.data;

    const { ws, sent } = fakeWs();
    const m = new SpawnManager();
    m.init(ws);
    const ref = m.spawn(clip.id);

    expect(ref?.kind).toBe('scene_node');
    const added = sent.find((s) => s.kind === 'node_added');
    expect(added?.payload.id).toBe(ref?.tmpNodeId);
    expect(added?.payload.projectId).toBe(proj.id);
  });

  it('a compose-layer copy', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const cs = (
      await request(app)
        .post(`/api/projects/${proj.id}/compose-scenes`)
        .send({ name: 'Out' })
    ).body.data;
    const layer = (
      await request(app)
        .post(`/api/compose-scenes/${cs.id}/layers`)
        .send({ kind: 'text', name: 'Caption', config: { content: 'x' } })
    ).body.data;
    const clip = (
      await request(app)
        .post(`/api/compose-layers/${layer.id}/track-clips`)
        .send({ name: 'Fly' })
    ).body.data;

    const { ws, sent } = fakeWs();
    const m = new SpawnManager();
    m.init(ws);
    const ref = m.spawn(clip.id);

    expect(ref?.kind).toBe('compose_layer');
    const added = sent.find((s) => s.kind === 'compose_layer_added');
    expect(added?.payload.id).toBe(ref?.tmpNodeId);
    expect(added?.payload.projectId).toBe(proj.id);
  });
});
