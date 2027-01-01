/**
 * mesh.emotionProfiles.test.ts — the `emotion_profile` document type: stored in
 * the `emotion_profiles` table (migration 051), normalised on every write, and
 * back after a restart.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { EMOTION_CHANNELS } from '@vspark/shared/emotionDetection';
import { makeTestApp } from './helpers/testApp.js';
import { getDb } from '../src/db/index.js';
import {
  getMeshCollection,
  initBackendMesh,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { guardEmotionProfile } from '../src/behaviors/emotion_detection/stored.js';
import { putDoc } from './helpers/mesh.js';

let logSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => logSpy.mockRestore());

const frame = (v: number) => new Array(EMOTION_CHANNELS.length).fill(v);

describe('emotion_profile documents', () => {
  let projectId: string;
  beforeEach(async () => {
    const { app } = await makeTestApp({ mesh: true });
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
  });

  const row = (id: string) =>
    getDb().prepare('SELECT * FROM emotion_profiles WHERE id = ?').get(id) as
      | { project_id: string; name: string; source: string; captures: string }
      | undefined;

  it('persists a profile and loads it again after a restart', () => {
    const col = getMeshCollection('emotion_profile')!;
    putDoc(col, {
      id: 'p1',
      projectId,
      name: 'Webcam',
      source: 'mediapipe_tracker',
      captures: [{ emotion: null, talking: false, frames: [frame(0.25)] }],
    });
    expect(row('p1')).toMatchObject({
      project_id: projectId,
      name: 'Webcam',
      source: 'mediapipe_tracker',
    });
    resetBackendMesh();
    initBackendMesh();
    const back = getMeshCollection('emotion_profile')!.get('p1')!;
    expect(back.name).toBe('Webcam');
    expect(back.captures).toEqual([
      { emotion: null, talking: false, frames: [frame(0.25)] },
    ]);
  });

  it('stores captures in their normal form, whoever wrote them', () => {
    const col = getMeshCollection('emotion_profile')!;
    putDoc(col, {
      id: 'p2',
      projectId,
      name: 'x',
      source: '',
      captures: [
        { emotion: 'happy', talking: false, frames: [frame(0.12345), [1, 2]] },
        { emotion: 'happy', talking: false, frames: [frame(0.9)] },
        { emotion: 'sad', talking: true, frames: [] },
      ],
    });
    expect(col.get('p2')!.captures).toEqual([
      { emotion: 'happy', talking: false, frames: [frame(0.123)] },
    ]);
    expect(JSON.parse(row('p2')!.captures)).toEqual([
      { emotion: 'happy', talking: false, frames: [frame(0.123)] },
    ]);
  });

  it('removes the row with the document, and reads a corrupt row as empty', () => {
    const col = getMeshCollection('emotion_profile')!;
    putDoc(col, {
      id: 'p3',
      projectId,
      name: '',
      source: '',
      captures: [],
    });
    getDb()
      .prepare(
        "UPDATE emotion_profiles SET captures = 'not json' WHERE id = 'p3'"
      )
      .run();
    resetBackendMesh();
    initBackendMesh();
    expect(getMeshCollection('emotion_profile')!.get('p3')!.captures).toEqual(
      []
    );
    getMeshCollection('emotion_profile')!.remove('p3');
    expect(row('p3')).toBeUndefined();
  });

  it('guard: returns a normal document as it is and refuses one without a project', () => {
    const ok = { id: 'p', projectId, name: 'n', source: 's', captures: [] };
    expect(guardEmotionProfile(ok)).toBe(ok);
    expect(() => guardEmotionProfile({ id: 'p', captures: [] })).toThrow();
    expect(() => guardEmotionProfile({ projectId, captures: [] })).toThrow();
  });
});
