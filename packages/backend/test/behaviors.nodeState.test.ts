/**
 * A behavior's persisted node state (calibration captures) survives a later
 * settings edit (audit 2026-12-22): it used to be written into the behavior
 * row's config by SQL behind the mesh, so the next edit saved the mesh's
 * older copy of the config over it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import { ManualCalibrationManager } from '../src/behaviors/manual_calibration/manager.js';

describe('behavior node state', () => {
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
        .send({ kind: 'manual_calibration' })
    ).body.data.id as string;
  });

  it('a capture survives a later settings edit', () => {
    const mgr = new ManualCalibrationManager() as unknown as {
      _persistNodeState(b: string, n: string, s: unknown): void;
    };
    mgr._persistNodeState(behaviorId, 'head_calib', { captured: [1, 2, 3] });
    // A tab edits an unrelated setting through the mesh.
    getMeshCollection('behavior')!.set(behaviorId, 'config.someSetting', 7, {
      undo: false,
    });
    // And the edit itself landed.
    const row = getDb()
      .prepare('SELECT config FROM behaviors WHERE id = ?')
      .get(behaviorId) as { config: string };
    const cfg = JSON.parse(row.config);
    expect(cfg.someSetting).toBe(7);
    expect(cfg._nodeState?.head_calib).toEqual({ captured: [1, 2, 3] });
    // The mesh's copy holds it too: every peer sees the same document.
    const doc = getMeshCollection('behavior')!.get(behaviorId) as {
      config: { _nodeState?: Record<string, unknown> };
    };
    expect(doc.config._nodeState?.head_calib).toEqual({ captured: [1, 2, 3] });
  });
});
