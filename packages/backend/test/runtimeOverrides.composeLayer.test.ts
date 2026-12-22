/**
 * A runtime override on a compose layer resolves the layer's compose scene from
 * the database (no registerTarget seed) — the path an alert's Set Text takes.
 * The lookup used the `scene_id` column that migration 018 dropped, so every
 * compose-layer override threw "no such column: scene_id" and an alert showed
 * its raw `${displayName}` template.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { resetBackendMesh } from '../src/mesh/index.js';
import { overrideCollection, overrideKey } from '../src/mesh/runtime.js';
import {
  RuntimeOverrideManager,
  runtimeOverrideManager,
} from '../src/runtime_overrides/manager.js';
import { SpawnManager } from '../src/spawn/manager.js';

describe('runtime overrides on compose layers', () => {
  let app: Express;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });
  afterEach(() => resetBackendMesh());

  it('resolve the layer from the database and land', async () => {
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
        .send({ kind: 'text', name: 'Caption', config: { content: '${x}' } })
    ).body.data;

    const m = new RuntimeOverrideManager();
    m.init();
    m.set('compose_layer', layer.id, 'text.content', 'Bob is here');
    m.set('compose_layer', cs.id, 'opacity', 0.5);

    const col = overrideCollection()!;
    expect(
      col.get(overrideKey('compose_layer', layer.id, 'text.content'))?.value
    ).toBe('Bob is here');
    expect(col.get(overrideKey('compose_layer', cs.id, 'opacity'))?.value).toBe(
      0.5
    );
  });

  it('a spawned copy of a compose layer knows its compose scene', async () => {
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
    // The copy is in no table to look up: the override bus is seeded with the
    // spawn's scene, so an override on the copy lands.
    const ref = new SpawnManager().spawn(clip.id)!;
    runtimeOverrideManager.set('compose_layer', ref.tmpNodeId, 'opacity', 0.5);
    expect(
      overrideCollection()!.get(
        overrideKey('compose_layer', ref.tmpNodeId, 'opacity')
      )?.value
    ).toBe(0.5);
  });
});
