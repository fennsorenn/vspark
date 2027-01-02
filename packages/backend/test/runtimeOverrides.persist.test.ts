/**
 * A set-param node's `persist`: the value is saved into the entity's own
 * field (through the mesh, so tabs and the database see it) instead of being
 * held as a runtime override. Without a saved entity (a spawned copy) it
 * stays an override.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection, getMeshPeer } from '../src/mesh/index.js';
import { overrideCollection } from '../src/mesh/runtime.js';
import { runtimeOverrideManager } from '../src/runtime_overrides/manager.js';
import { persistToDocument } from '../src/runtime_overrides/persist.js';
import { getDb } from '../src/db/index.js';

describe('set-param persist', () => {
  let app: Express;
  let projectId: string;
  let lightId: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    runtimeOverrideManager.init(persistToDocument);
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
    const sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/scenes`)
        .send({ name: 'S', populate: false })
    ).body.data.id as string;
    lightId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'Key Light', kind: 'light' })
    ).body.data.id as string;
  });

  const node = () =>
    getMeshCollection('scene_node')!.get(lightId) as {
      hidden?: boolean;
      components: {
        light?: { color?: string; intensity?: number };
        transform?: { x?: number; ry?: number };
      };
    };
  const overrideOf = (id: string, path: string) =>
    overrideCollection()!.get(`scene_node:${id}:${path}`);

  it('saves a light colour into the light, with no override left', () => {
    runtimeOverrideManager.set('scene_node', lightId, 'light.color', '#5e825e');
    expect(overrideOf(lightId, 'light.color')).toBeDefined();

    runtimeOverrideManager.set(
      'scene_node',
      lightId,
      'light.color',
      '#112233',
      { persist: true }
    );
    expect(node().components.light?.color).toBe('#112233');
    // The earlier override would only hide later edits of the saved colour.
    expect(overrideOf(lightId, 'light.color')).toBeUndefined();
  });

  it('reaches the database', async () => {
    runtimeOverrideManager.set('scene_node', lightId, 'light.intensity', 2.5, {
      persist: true,
    });
    await vi.waitFor(() => {
      const row = getDb()
        .prepare('SELECT components FROM scene_nodes WHERE id = ?')
        .get(lightId) as { components: string };
      expect(JSON.parse(row.components).light.intensity).toBe(2.5);
    });
  });

  it('maps transform paths onto the transform fields', () => {
    runtimeOverrideManager.set('scene_node', lightId, 'position.x', 1.5, {
      persist: true,
    });
    runtimeOverrideManager.set('scene_node', lightId, 'rotation.y', 0.25, {
      persist: true,
    });
    expect(node().components.transform?.x).toBe(1.5);
    expect(node().components.transform?.ry).toBe(0.25);
  });

  it('saves `visible` as the opposite `hidden` flag', () => {
    runtimeOverrideManager.set('scene_node', lightId, 'visible', false, {
      persist: true,
    });
    expect(node().hidden).toBe(true);
    runtimeOverrideManager.set('scene_node', lightId, 'visible', true, {
      persist: true,
    });
    expect(node().hidden).toBe(false);
  });

  it('keeps an override for an entity with nothing saved (a spawned copy)', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    runtimeOverrideManager.registerTarget('__spawn:tmp-1', 'scene-x');
    const parent = { rtype: 'scene_node', id: lightId };
    getMeshPeer()!
      .collection('spawn')
      .put(
        { id: '__spawn:tmp-1', kind: 'scene_node', source: lightId } as never,
        {
          v: { t: 1, c: 0, n: 'seed' },
          place: { parent, order: '' },
        }
      );
    runtimeOverrideManager.set('scene_node', '__spawn:tmp-1', 'opacity', 0.5, {
      persist: true,
    });
    expect(overrideOf('__spawn:tmp-1', 'opacity')?.value).toBe(0.5);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('without persist, the saved field is left alone', () => {
    runtimeOverrideManager.set('scene_node', lightId, 'light.color', '#ff0000');
    expect(node().components.light?.color).not.toBe('#ff0000');
    expect(overrideOf(lightId, 'light.color')?.value).toBe('#ff0000');
  });
  it('clamps into the path range, live and saved alike', () => {
    runtimeOverrideManager.set('scene_node', lightId, 'light.intensity', -3);
    expect(overrideOf(lightId, 'light.intensity')?.value).toBe(0);
    runtimeOverrideManager.set('scene_node', lightId, 'light.intensity', -3, {
      persist: true,
    });
    expect(node().components.light?.intensity).toBe(0);
    runtimeOverrideManager.set('scene_node', lightId, 'opacity', 4, {
      persist: true,
    });
    expect((node().components.transform as { opacity?: number }).opacity).toBe(
      1
    );
  });
});
