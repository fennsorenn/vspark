import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import {
  mediaControlManager,
  mediaPlaybackOf,
} from '../src/media_control/manager.js';
import {
  crossings,
  tickMediaEvents,
  stopMediaEvents,
  type ClipMarker,
} from '../src/track_clips/mediaEvents.js';
import {
  anchorDecision,
  evaluateAutoplay,
  mediaSpecOf,
  stopAutoplayAnchor,
} from '../src/media_control/autoplay.js';
import { putDoc } from './helpers/mesh.js';

/**
 * Shared media playback: media commands, clip event lanes and the autoplay
 * anchor all write the entity's `media_playback` document, which every player
 * follows (workstream D, dev-notes/plans/setup-session-fixes.md).
 */

const marker = (t: number, action = 'play'): ClipMarker => ({
  t,
  action: action as ClipMarker['action'],
  targetKind: 'scene_node',
  targetId: 'V',
});

describe('crossings', () => {
  it('fires each marker once within a non-looping clip', () => {
    const ms = [marker(0), marker(2), marker(5)];
    expect(
      crossings(ms, -Number.EPSILON, 2, 4, false).map((c) => c.rawT)
    ).toEqual([0, 2]);
    // Past the end only what is inside the duration.
    expect(crossings(ms, 2, 99, 4, false)).toEqual([]);
  });

  it('fires a marker on every pass of a loop, at its raw time', () => {
    expect(
      crossings([marker(1)], 0.5, 9.5, 4, true).map((c) => c.rawT)
    ).toEqual([1, 5, 9]);
  });
});

describe('anchorDecision', () => {
  const s = (shown: boolean, autoplay = true, source = 'a') => ({
    shown,
    autoplay,
    source,
  });
  it('starts on first sight only when nothing was persisted', () => {
    expect(anchorDecision(undefined, s(true), undefined)).toBe('start');
    expect(
      anchorDecision(undefined, s(true), { state: 'playing' } as never)
    ).toBeNull();
    expect(anchorDecision(undefined, s(false), undefined)).toBeNull();
  });
  it('restarts when shown again or the source changes; stops when autoplay goes off', () => {
    expect(anchorDecision(s(false), s(true), undefined)).toBe('start');
    expect(
      anchorDecision(s(true, true, 'a'), s(true, true, 'b'), undefined)
    ).toBe('start');
    expect(anchorDecision(s(true), s(true), undefined)).toBeNull();
    expect(
      anchorDecision(s(true), s(true, false), {
        state: 'playing',
        origin: 'autoplay',
      } as never)
    ).toBe('stop');
    expect(
      anchorDecision(s(true), s(true, false), {
        state: 'playing',
        origin: 'command',
      } as never)
    ).toBeNull();
  });
  it('knows which entities are media and their defaults', () => {
    expect(
      mediaSpecOf('compose_layer', { kind: 'video', config: {} })
    ).toMatchObject({
      autoplay: true,
      followsVisibility: true,
    });
    expect(
      mediaSpecOf('compose_layer', { kind: 'audio', config: {} })
    ).toMatchObject({
      autoplay: false,
      followsVisibility: false,
    });
    expect(
      mediaSpecOf('compose_layer', { kind: 'image', config: {} })
    ).toBeNull();
  });
});

describe('media_playback collection', () => {
  let app: Express;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });
  afterEach(() => {
    stopMediaEvents();
    stopAutoplayAnchor();
  });

  async function seedNode(kind: string) {
    const projectId = (
      await request(app).post('/api/projects').send({ name: 'P' })
    ).body.data.id as string;
    const sceneId = (
      await request(app)
        .post(`/api/projects/${projectId}/scenes`)
        .send({ name: 'S', populate: false })
    ).body.data.id as string;
    const nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'N', kind })
    ).body.data.id as string;
    return { nodeId };
  }

  it('a media command updates the entity’s playback and is persisted', async () => {
    const { nodeId } = await seedNode('video');
    mediaControlManager.dispatch(
      'scene_node',
      nodeId,
      { action: 'play' },
      1000
    );
    mediaControlManager.dispatch(
      'scene_node',
      nodeId,
      { action: 'pause' },
      3500
    );
    expect(mediaPlaybackOf(nodeId)).toMatchObject({
      state: 'paused',
      pausedAtT: 2.5,
    });
    await new Promise((r) => setTimeout(r, 20));
    const row = getDb()
      .prepare('SELECT * FROM media_playback WHERE target_id = ?')
      .get(nodeId) as Record<string, unknown> | undefined;
    expect(row).toMatchObject({ state: 'paused', paused_at_t: 2.5 });
  });

  it('a clip event lane starts a video at the moment its marker was crossed', async () => {
    const { nodeId } = await seedNode('video');
    const clipId = (
      await request(app)
        .post(`/api/scene-nodes/${nodeId}/track-clips`)
        .send({ name: 'C', duration: 10 })
    ).body.data.id as string;
    getMeshCollection('track_clip')!.set(clipId, 'events', {
      e1: { id: 'e1', ...marker(0.5), targetId: nodeId, payload: null },
    });
    const now = Date.now();
    putDoc(getMeshCollection('clip_playback')!, {
      id: `pb:${clipId}`,
      clipId,
      state: 'playing',
      startEpoch: now - 800,
      pausedAtT: null,
      speed: 1,
      loop: false,
    });
    expect(tickMediaEvents(now)).toBe(1);
    expect(mediaPlaybackOf(nodeId)).toMatchObject({
      state: 'playing',
      startEpoch: now - 800 + 500,
    });
    // Already fired: the next tick fires nothing.
    expect(tickMediaEvents(now + 50)).toBe(0);
  });

  it('autoplay starts a shown video, and restarts it when shown again', async () => {
    const { nodeId } = await seedNode('video');
    evaluateAutoplay(1000);
    expect(mediaPlaybackOf(nodeId)).toMatchObject({
      state: 'playing',
      startEpoch: 1000,
      origin: 'autoplay',
    });
    const nodes = getMeshCollection('scene_node')!;
    nodes.set(nodeId, 'hidden', true);
    evaluateAutoplay(2000);
    expect(mediaPlaybackOf(nodeId)?.startEpoch).toBe(1000);
    nodes.set(nodeId, 'hidden', false);
    evaluateAutoplay(3000);
    expect(mediaPlaybackOf(nodeId)?.startEpoch).toBe(3000);
  });

  it('autoplay leaves a persisted document alone at boot', async () => {
    const { nodeId } = await seedNode('video');
    mediaControlManager.dispatch('scene_node', nodeId, { action: 'stop' }, 500);
    evaluateAutoplay(1000);
    expect(mediaPlaybackOf(nodeId)?.state).toBe('stopped');
  });
});
