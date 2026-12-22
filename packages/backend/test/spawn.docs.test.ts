/**
 * A spawn is one runtime `spawn` document (dev-notes/modules/spawn.md): it
 * names the copy's source, the clip that runs on it and the copy's overrides,
 * hangs off the source's scene, and is removed at its end, on stop, and when
 * its source or its clip goes. Nothing about a spawn travels over /ws.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { spawnCollection } from '../src/mesh/spawns.js';
import { SpawnManager } from '../src/spawn/manager.js';
import { WSSync } from '../src/ws/index.js';
import { runtimeOverrideManager } from '../src/runtime_overrides/manager.js';
import { overrideCollection, overrideKey } from '../src/mesh/runtime.js';
import { tickMediaEvents } from '../src/track_clips/mediaEvents.js';
import { mediaPlaybackOf } from '../src/media_control/manager.js';
import {
  resetClipLifecycle,
  sweepFinished,
} from '../src/track_clips/lifecycle.js';
import type { SpawnDoc } from '@vspark/shared/spawn';

describe('spawn documents', () => {
  let app: Express;
  let m: SpawnManager;
  let wsSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    wsSpy = vi.spyOn(WSSync.prototype, 'broadcast');
    m = new SpawnManager();
    m.init();
  });
  afterEach(() => {
    m.dispose();
    resetClipLifecycle();
    wsSpy.mockRestore();
    resetBackendMesh();
  });

  const post = async (url: string, body: Record<string, unknown>) =>
    (await request(app).post(url).send(body)).body.data;

  /** A scene with a group at (1, 2, 3) holding a hidden card at (0, 1, 0). */
  async function seedScene(clip: Record<string, unknown> = {}) {
    const proj = await post('/api/projects', { name: 'P' });
    const scene = await post(`/api/projects/${proj.id}/scenes`, {
      name: 'S',
      populate: false,
    });
    const group = await post(`/api/scenes/${scene.id}/nodes`, {
      name: 'G',
      kind: 'group',
      components: { transform: { type: 'transform', x: 1, y: 2, z: 3 } },
    });
    const card = await post(`/api/scenes/${scene.id}/nodes`, {
      name: 'Card',
      kind: 'group',
      parentId: group.id,
      components: { transform: { type: 'transform', y: 1, opacity: 0.5 } },
    });
    getMeshCollection('scene_node')!.set(card.id, 'hidden', true);
    const c = await post(`/api/scene-nodes/${card.id}/track-clips`, {
      name: 'Fly',
      duration: 2,
      ...clip,
    });
    return { proj, scene, group, card, clip: c };
  }

  const docOf = (id: string) => spawnCollection()!.get(id) as SpawnDoc;

  it('a scene-node spawn writes one document in the source’s scene', async () => {
    const { scene, card, clip } = await seedScene();
    const before = Date.now();
    const ref = m.spawn(clip.id)!;

    expect(ref.kind).toBe('scene_node');
    expect(ref.tmpNodeId).toMatch(/^__spawn:/);
    const doc = docOf(ref.tmpNodeId);
    expect(doc).toMatchObject({
      id: ref.tmpNodeId,
      kind: 'scene_node',
      source: card.id,
      clip: clip.id,
      sceneId: scene.id,
      overrides: {
        hidden: false,
        parentId: null,
        boneAttachment: null,
        // The source's world pose, not its local one.
        components: { transform: { x: 1, y: 3, z: 3, sx: 1 } },
      },
    });
    // Only spatial fields: opacity follows the source.
    expect(
      (doc.overrides.components as { transform: Record<string, unknown> })
        .transform.opacity
    ).toBeUndefined();
    expect(doc.startedAt).toBeGreaterThanOrEqual(before);
    expect(doc.endsAt).toBe(doc.startedAt + 2000);
    // Contained in the scene, so a collab scene grant carries it.
    expect(getMeshPeer()!.parentIdOf(doc.id)).toBe(scene.id);
    // Nothing written as a node or a clip, nothing sent over /ws.
    expect(getMeshCollection('scene_node')!.get(doc.id)).toBeUndefined();
    expect(getMeshCollection('track_clip')!.get(doc.id)).toBeUndefined();
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it('a compose-layer spawn hangs off its compose scene', async () => {
    const proj = await post('/api/projects', { name: 'P' });
    const cs = await post(`/api/projects/${proj.id}/compose-scenes`, {
      name: 'Out',
    });
    const layer = await post(`/api/compose-scenes/${cs.id}/layers`, {
      kind: 'text',
      name: 'Caption',
      config: { content: 'x' },
    });
    const clip = await post(`/api/compose-layers/${layer.id}/track-clips`, {
      name: 'Fly',
    });
    const ref = m.spawn(clip.id)!;

    expect(ref.kind).toBe('compose_layer');
    expect(docOf(ref.tmpNodeId)).toMatchObject({
      kind: 'compose_layer',
      source: layer.id,
      sceneId: cs.id,
      overrides: { visible: true },
    });
    expect(getMeshPeer()!.parentIdOf(ref.tmpNodeId)).toBe(cs.id);
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it('an override on the copy hangs off the spawn', async () => {
    const { scene, clip } = await seedScene();
    const ref = m.spawn(clip.id)!;
    runtimeOverrideManager.set('scene_node', ref.tmpNodeId, 'opacity', 0.25);
    const key = overrideKey('scene_node', ref.tmpNodeId, 'opacity');
    expect(overrideCollection()!.get(key)?.value).toBe(0.25);
    expect(getMeshPeer()!.parentIdOf(key)).toBe(ref.tmpNodeId);
    expect(getMeshPeer()!.isDescendant(key, scene.id)).toBe(true);
  });

  it('ends at endsAt, through the clip lifecycle sweep', async () => {
    const { clip } = await seedScene();
    const ref = m.spawn(clip.id)!;
    const doc = docOf(ref.tmpNodeId);
    runtimeOverrideManager.set('scene_node', ref.tmpNodeId, 'opacity', 0.25);

    sweepFinished(doc.startedAt + 1999);
    expect(docOf(ref.tmpNodeId)).toBeDefined();
    sweepFinished(doc.endsAt!);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
    // Its overrides go with it.
    expect(
      overrideCollection()!.get(
        overrideKey('scene_node', ref.tmpNodeId, 'opacity')
      )
    ).toBeUndefined();
  });

  it('a looping clip has no end and runs until stopped', async () => {
    const { clip } = await seedScene({ loop: true });
    const ref = m.spawn(clip.id)!;
    expect(docOf(ref.tmpNodeId).endsAt).toBeNull();
    sweepFinished(Date.now() + 3_600_000);
    expect(docOf(ref.tmpNodeId)).toBeDefined();

    expect(m.stop(ref.tmpNodeId)).toBe(true);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
    expect(m.stop(ref.tmpNodeId)).toBe(false);
  });

  it('deleting the source ends its spawns', async () => {
    const { card, clip } = await seedScene({ loop: true });
    const a = m.spawn(clip.id)!;
    const b = m.spawn(clip.id)!;
    expect(spawnCollection()!.all()).toHaveLength(2);

    const res = await request(app).delete(`/api/scene-nodes/${card.id}`);
    expect(res.status).toBeLessThan(300);
    expect(docOf(a.tmpNodeId)).toBeUndefined();
    expect(docOf(b.tmpNodeId)).toBeUndefined();
  });

  it('deleting the source’s scene ends its spawns', async () => {
    const { scene, clip } = await seedScene({ loop: true });
    const ref = m.spawn(clip.id)!;
    getMeshPeer()!.removeTree(scene.id);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('deleting the spawn’s clip ends its spawns (it can never finish)', async () => {
    const { clip } = await seedScene({ loop: true });
    const ref = m.spawn(clip.id)!;
    const res = await request(app).delete(`/api/track-clips/${clip.id}`);
    expect(res.status).toBeLessThan(300);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('the clip’s event markers aimed at the source fire at the copy', async () => {
    const proj = await post('/api/projects', { name: 'P' });
    const scene = await post(`/api/projects/${proj.id}/scenes`, {
      name: 'S',
      populate: false,
    });
    const video = await post(`/api/scenes/${scene.id}/nodes`, {
      name: 'V',
      kind: 'video',
    });
    const clip = await post(`/api/scene-nodes/${video.id}/track-clips`, {
      name: 'C',
      duration: 10,
    });
    getMeshCollection('track_clip')!.set(clip.id, 'events', {
      e1: {
        id: 'e1',
        t: 0.5,
        action: 'play',
        targetKind: 'scene_node',
        targetId: video.id,
        payload: null,
      },
    });
    const ref = m.spawn(clip.id)!;
    const doc = docOf(ref.tmpNodeId);

    expect(tickMediaEvents(doc.startedAt + 100)).toBe(0);
    expect(tickMediaEvents(doc.startedAt + 800)).toBe(1);
    expect(mediaPlaybackOf(ref.tmpNodeId)).toMatchObject({
      state: 'playing',
      startEpoch: doc.startedAt + 500,
    });
    // The source itself is not played.
    expect(mediaPlaybackOf(video.id)?.state).not.toBe('playing');
  });

  it('a missing or ownerless clip spawns nothing', async () => {
    expect(m.spawn('no-such-clip')).toBeNull();
    expect(spawnCollection()!.all()).toHaveLength(0);
  });
});
