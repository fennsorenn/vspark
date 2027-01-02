/**
 * nodes.emotionDetection.test.ts — the Emotion Detection behavior end to end:
 * raw ARKit frames in through the tap, calibration captures into the project's
 * profile document, detected emotions out through the blendshape interceptor.
 */
import { parentOf } from '@fennsorenn/mesh';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { Blendshapes } from '@vspark/shared/signal';
import {
  EMOTION_CHANNELS,
  defaultEmotions,
  type EmotionProfileDoc,
} from '@vspark/shared/emotionDetection';
import { makeTestApp } from './helpers/testApp.js';
import { loneNode, pullValue } from './helpers/nodeHarness.js';
import { getDb } from '../src/db/index.js';
import { getMeshCollection, getMeshPeer } from '../src/mesh/index.js';
import { arkitShapesRegistry } from '../src/signal/arkit_shapes_registry.js';
import { blendshapeInterceptorRegistry } from '../src/signal/blendshape_interceptor_registry.js';
import { broadcastBus } from '../src/broadcast/bus.js';
import { statusCollection, statusId } from '../src/mesh/status.js';
import { EmotionDetectionManager } from '../src/behaviors/emotion_detection/manager.js';
import { behaviorKindOf } from '../src/behaviors/emotion_detection/source.js';
import type { EmotionCaptureState } from '../src/signal/nodes/emotion_capture.js';
import { putDoc, seedBehavior } from './helpers/mesh.js';

const bs = (rec: Record<string, number>) => Blendshapes.fromRecord(rec);

const NEUTRAL = { eyeBlinkLeft: 0.08, eyeBlinkRight: 0.08, mouthClose: 0.05 };
const FACES: Record<string, Record<string, number>> = {
  neutral: NEUTRAL,
  happy: {
    ...NEUTRAL,
    mouthSmileLeft: 0.7,
    mouthSmileRight: 0.7,
    cheekSquintLeft: 0.3,
  },
  angry: {
    ...NEUTRAL,
    browDownLeft: 0.6,
    browDownRight: 0.6,
    noseSneerLeft: 0.3,
  },
};

let consoleMocks: ReturnType<typeof vi.spyOn>[] = [];
let manager: EmotionDetectionManager;
let projectId: string;
let now = 1_000_000;

beforeEach(async () => {
  consoleMocks = [
    vi.spyOn(console, 'log').mockImplementation(() => {}),
    vi.spyOn(console, 'warn').mockImplementation(() => {}),
  ];
  const { app } = await makeTestApp({ mesh: true });
  projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
    .body.data.id as string;
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  manager = new EmotionDetectionManager();
});
afterEach(() => {
  manager.close();
  consoleMocks.forEach((m) => m.mockRestore());
  vi.restoreAllMocks();
});

const profiles = () => getMeshCollection('emotion_profile')!;
const profile = (id = 'p1') =>
  profiles().get(id) as unknown as EmotionProfileDoc;
const newProfile = (id = 'p1', source = '') =>
  putDoc(profiles(), { id, projectId, name: 'Face', source, captures: [] });

const sync = (config: Record<string, unknown>, enabled = true) =>
  manager.syncBehaviors([
    {
      id: 'b1',
      nodeId: 'avatar-1',
      kind: 'emotion_detection',
      enabled,
      config,
    },
  ]);
const BASE = {
  emotions: defaultEmotions(),
  profileId: 'p1',
  hold: { attackMs: 0, releaseMs: 0 },
};

/** One raw face frame from the tracker, a little noisy so captures have spread. */
let seed = 1;
const face = (name: string, tracker = 'tracker-1') => {
  const rec: Record<string, number> = {};
  for (const ch of EMOTION_CHANNELS) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    rec[ch] = (FACES[name][ch] ?? 0) + (seed / 4294967296 - 0.5) * 0.02;
  }
  arkitShapesRegistry.publish('avatar-1', tracker, bs(rec));
};

/** Record one capture: request it, then feed frames until it has ended. */
const capture = (
  id: string,
  emotion: string | null,
  opts: { talking?: boolean; frames?: number; tracker?: string } = {}
) => {
  sync({
    ...BASE,
    captureRequest: { id, emotion, talking: opts.talking ?? false, seconds: 1 },
  });
  const n = opts.frames ?? 30;
  for (let i = 0; i < n; i++) {
    face(emotion ?? 'neutral', opts.tracker);
    now += 1000 / 30;
  }
  now += 1100;
  face(emotion ?? 'neutral', opts.tracker);
};

const captureState = () => manager.status('b1')!.capture as EmotionCaptureState;

/** Run one merged frame through the interceptor chain; what the bus got. */
const runFrame = (frame: Record<string, number>) => {
  const emit = vi
    .spyOn(broadcastBus, 'emitMergedBlendshapes')
    .mockImplementation(() => {});
  const handled = blendshapeInterceptorRegistry.start('avatar-1', bs(frame));
  const result = emit.mock.calls[0]?.[1] as Blendshapes | undefined;
  emit.mockRestore();
  return { handled, result };
};

describe('EmotionDetectionManager', () => {
  it('passes the frame through untouched while nothing is calibrated', () => {
    newProfile();
    sync(BASE);
    expect(manager.getGraphDescriptor('b1')?.id).toBe('emotion_detection:b1');
    face('happy');
    const { handled, result } = runFrame({ happy: 0.2, aa: 0.5 });
    expect(handled).toBe(true);
    expect(result!.toRecord()).toEqual({ happy: 0.2, aa: 0.5 });
  });

  it('records captures into the profile and then drives the calibrated emotions', () => {
    newProfile();
    sync(BASE);
    capture('r1', null);
    expect(captureState().last).toMatchObject({ id: 'r1', ok: true });
    expect(captureState().recording).toBeNull();
    capture('r2', 'happy');
    capture('r3', 'angry');
    expect(
      profile()
        .captures.map((c) => String(c.emotion))
        .sort()
    ).toEqual(['angry', 'happy', 'null']);
    expect(profile().captures.every((c) => c.frames.length > 5)).toBe(true);

    // The mapper's heuristic says happy 0.2; the detection replaces it.
    face('happy');
    let out = runFrame({ happy: 0.2, angry: 0.3, sad: 0.4, aa: 0.5 }).result!;
    expect(out.get('happy')).toBeGreaterThan(0.85);
    expect(out.get('angry')).toBeLessThan(0.1);
    // Not calibrated, so not touched; other shapes pass through.
    expect(out.get('sad')).toBe(0.4);
    expect(out.get('aa')).toBe(0.5);

    face('neutral');
    out = runFrame({ happy: 0.2, angry: 0.3 }).result!;
    expect(out.get('happy')).toBeLessThan(0.1);
    expect(out.get('angry')).toBeLessThan(0.1);

    const status = manager.status('b1')!;
    expect(
      (status.report as { emotion: string }[]).map((r) => r.emotion)
    ).toEqual(['happy', 'angry']);
    expect(status.emotions).toEqual(['happy', 'angry']);
    expect(status.strengths).toHaveLength(2);
    expect(status.holding).toBe(false);

    // Published for the editor, once per change.
    seedBehavior(getMeshPeer()!, 'b1', 'avatar-1');
    const before = statusCollection()!.get(statusId('emotion', 'b1'));
    expect(before).toBeUndefined();
    manager.publishStatuses();
    const doc = statusCollection()!.get(statusId('emotion', 'b1'))!;
    expect(parentOf(doc)).toEqual({ rtype: 'behavior', id: 'b1' });
    expect(doc.emotions).toEqual(['happy', 'angry']);
    manager.publishStatuses();
    expect(statusCollection()!.get(statusId('emotion', 'b1'))).toBe(doc);
    sync(BASE, false);
    expect(statusCollection()!.get(statusId('emotion', 'b1'))).toBeUndefined();
    expect(manager.status('b1')).toBeNull();
  });

  it('a new capture of the same state replaces the old one', () => {
    newProfile();
    sync(BASE);
    capture('r1', 'happy');
    capture('r2', 'happy', { talking: true });
    capture('r3', 'happy');
    expect(profile().captures.map((c) => [c.emotion, c.talking])).toEqual([
      ['happy', false],
      ['happy', true],
    ]);
  });

  it('carries a capture request out once', () => {
    newProfile();
    sync(BASE);
    capture('r1', null);
    // The request stays in the settings, as it would after a restart.
    putDoc(profiles(), { ...profile(), captures: [] });
    for (let i = 0; i < 40; i++) {
      face('neutral');
      now += 100;
    }
    expect(profile().captures).toEqual([]);
    expect(captureState().handled).toBe('r1');
  });

  it('ignores a request older than the last one taken up (an undo)', () => {
    newProfile();
    sync(BASE);
    const ask = (id: string, at: number) => {
      sync({
        ...BASE,
        captureRequest: { id, emotion: null, talking: false, seconds: 1, at },
      });
      for (let i = 0; i < 20; i++) {
        face('neutral');
        now += 100;
      }
    };
    ask('r2', 2000);
    expect(captureState().handled).toBe('r2');
    ask('r1', 1000);
    expect(captureState().handled).toBe('r2');
    ask('r3', 3000);
    expect(captureState().handled).toBe('r3');
  });

  it('holds the last emotions when the tracker stops sending, then lets go', () => {
    newProfile();
    sync(BASE);
    capture('r1', null);
    capture('r2', 'happy');
    face('happy');
    expect(runFrame({}).result!.get('happy')).toBeGreaterThan(0.85);
    now += 900; // stale, still within the hold
    expect(runFrame({}).result!.get('happy')).toBeGreaterThan(0.85);
    now += 2000;
    expect(runFrame({}).result!.get('happy')).toBe(0);
    expect(manager.status('b1')!.holding).toBe(true);
  });

  it('reports why a capture failed', () => {
    sync({ ...BASE, profileId: '' });
    capture('r1', null);
    expect(captureState().last).toMatchObject({
      ok: false,
      error: 'no-profile',
    });
    newProfile();
    sync(BASE);
    capture('r2', null, { frames: 2 });
    expect(captureState().last).toMatchObject({
      ok: false,
      error: 'no-frames',
    });
    expect(profile().captures).toEqual([]);
  });

  it('keeps a capture to one tracker and a profile to one kind of tracker', () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components) VALUES ('n', ?, 'n', 'Scene', 'scene', '{}')"
    ).run(projectId);
    for (const [id, kind] of [
      ['t-mp', 'mediapipe_tracker'],
      ['t-ifm', 'ifacialmocap_receiver'],
    ])
      db.prepare(
        "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES (?, 'n', ?, 1, '{}')"
      ).run(id, kind);
    expect(behaviorKindOf('t-mp')).toBe('mediapipe_tracker');
    expect(behaviorKindOf('t-mp')).toBe('mediapipe_tracker');
    expect(behaviorKindOf('nobody')).toBeUndefined();
    expect(behaviorKindOf(undefined)).toBeUndefined();

    newProfile();
    sync(BASE);
    capture('r1', null, { tracker: 't-mp' });
    expect(profile().source).toBe('mediapipe_tracker');
    capture('r2', 'happy', { tracker: 't-ifm' });
    expect(captureState().last).toMatchObject({
      ok: false,
      error: 'other-tracker',
    });

    // Frames of the other tracker are not measured either.
    capture('r3', 'happy', { tracker: 't-mp' });
    face('happy', 't-mp');
    expect(runFrame({}).result!.get('happy')).toBeGreaterThan(0.85);
    face('neutral', 't-ifm');
    expect(runFrame({}).result!.get('happy')).toBeGreaterThan(0.85);
    face('neutral', 't-mp');
    expect(runFrame({}).result!.get('happy')).toBeLessThan(0.1);
  });

  it('unregisters from the tap and the interceptor chain when disabled', () => {
    newProfile();
    sync(BASE);
    sync(BASE, false);
    expect(manager.getStates('b1')).toBeNull();
    expect(runFrame({ happy: 1 }).handled).toBe(false);
    expect(() => face('happy')).not.toThrow();
  });
});

describe('emotion nodes', () => {
  it('instantiate without error', () => {
    for (const kind of [
      'emotion_profile',
      'emotion_detect',
      'emotion_apply',
      'emotion_capture',
    ])
      expect(() => loneNode(kind)).not.toThrow();
  });

  it('emotion_profile reads nothing without an id or for an unknown one', () => {
    expect(pullValue('emotion_profile', 'profile', {})).toBeUndefined();
    expect(
      pullValue('emotion_profile', 'profile', { profileId: 'nope' })
    ).toBeUndefined();
  });

  it('emotion_apply returns nothing without a frame', () => {
    expect(pullValue('emotion_apply', 'blendshapes', {})).toBeUndefined();
  });
});
