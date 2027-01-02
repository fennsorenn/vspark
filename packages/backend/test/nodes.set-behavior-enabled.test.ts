import { parentOf } from '@fennsorenn/mesh';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { loneNode } from './helpers/nodeHarness.js';
import { getMeshCollection } from '../src/mesh/index.js';

/**
 * set_behavior_enabled writes the behavior's saved `enabled` flag (the same
 * field as the editor's checkbox and PUT /api/behaviors/:id).
 */
describe('set_behavior_enabled', () => {
  let app: Express;
  let behaviorId: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    const projectId = (
      await request(app).post('/api/projects').send({ name: 'P' })
    ).body.data.id as string;
    await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: false });
    const sceneId = (
      await request(app).get(`/api/projects/${projectId}/scenes`)
    ).body.data.scenes[0].id as string;
    const nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'Avatar', kind: 'group' })
    ).body.data.id as string;
    behaviorId = (
      await request(app)
        .post(`/api/scene-nodes/${nodeId}/behaviors`)
        .send({ kind: 'breathing' })
    ).body.data.id as string;
  });

  const enabled = () =>
    (getMeshCollection('behavior')!.get(behaviorId) as { enabled: boolean })
      .enabled;
  const fire = (config: Record<string, unknown>) =>
    loneNode('set_behavior_enabled', config).deliver('fire', undefined);

  it('toggles by default', () => {
    expect(enabled()).toBe(true);
    fire({ behaviorId });
    expect(enabled()).toBe(false);
    fire({ behaviorId, mode: 'toggle' });
    expect(enabled()).toBe(true);
  });

  it('turns on and off', () => {
    fire({ behaviorId, mode: 'off' });
    expect(enabled()).toBe(false);
    fire({ behaviorId, mode: 'off' });
    expect(enabled()).toBe(false);
    fire({ behaviorId, mode: 'on' });
    expect(enabled()).toBe(true);
  });

  it('an unknown mode toggles', () => {
    fire({ behaviorId, mode: 'sideways' });
    expect(enabled()).toBe(false);
  });

  it('is read back by the behaviors API', async () => {
    fire({ behaviorId, mode: 'off' });
    const list = (
      await request(app).get(
        `/api/scene-nodes/${
          parentOf(getMeshCollection('behavior')!.get(behaviorId)!)!.id
        }/behaviors`
      )
    ).body.data as Array<{ id: string; enabled: boolean | number }>;
    // The list route returns the flag as 0 / 1.
    const row = list.find((b) => b.id === behaviorId);
    expect(row).toBeDefined();
    expect(Boolean(row!.enabled)).toBe(false);
  });

  it('does nothing without a behavior, or for an unknown one', () => {
    fire({});
    fire({ behaviorId: 'nope' });
    expect(enabled()).toBe(true);
  });
});
