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
  initBackendMesh,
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
  isFinishStop,
  reconcileProjectClips,
  resetClipLifecycle,
  sweepFinished,
} from '../src/track_clips/lifecycle.js';
import { triggerClip } from '../src/track_clips/playbackDoc.js';
import { playbackDocId } from '@vspark/shared/clipPlayback';
import type { SpawnDoc } from '@vspark/shared/spawn';
import { putDoc, removeTree } from './helpers/mesh.js';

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
    expect(getMeshPeer()!.tree.parentOf(doc.id)?.id).toBe(scene.id);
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
    expect(getMeshPeer()!.tree.parentOf(ref.tmpNodeId)?.id).toBe(cs.id);
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it('an override on the copy hangs off the spawn', async () => {
    const { scene, clip } = await seedScene();
    const ref = m.spawn(clip.id)!;
    runtimeOverrideManager.set('scene_node', ref.tmpNodeId, 'opacity', 0.25);
    const key = overrideKey('scene_node', ref.tmpNodeId, 'opacity');
    expect(overrideCollection()!.get(key)?.value).toBe(0.25);
    expect(getMeshPeer()!.tree.parentOf(key)?.id).toBe(ref.tmpNodeId);
    expect(getMeshPeer()!.tree.isDescendant(key, scene.id)).toBe(true);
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

  it('a timeout ends the spawn before the clip does, and is in the document', async () => {
    const { clip } = await seedScene();
    const ref = m.spawn(clip.id, { timeout: 0.5 })!;
    const doc = docOf(ref.tmpNodeId);
    expect(doc.endsAt).toBe(doc.startedAt + 500);
    expect(doc.loop).toBe(false);
    sweepFinished(doc.startedAt + 499);
    expect(docOf(ref.tmpNodeId)).toBeDefined();
    sweepFinished(doc.startedAt + 500);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('a timeout longer than the clip leaves the clip’s end', async () => {
    const { clip } = await seedScene();
    const doc = docOf(m.spawn(clip.id, { timeout: 10 })!.tmpNodeId);
    expect(doc.endsAt).toBe(doc.startedAt + 2000);
  });

  it('a looping clip with a timeout loops until the timeout', async () => {
    const { clip } = await seedScene({ loop: true });
    const ref = m.spawn(clip.id, { timeout: 3 })!;
    const doc = docOf(ref.tmpNodeId);
    expect(doc).toMatchObject({ loop: true, endsAt: doc.startedAt + 3000 });
    sweepFinished(doc.startedAt + 2999);
    expect(docOf(ref.tmpNodeId)).toBeDefined();
    sweepFinished(doc.startedAt + 3000);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('stopping the clip through the route ends its spawns', async () => {
    const { clip } = await seedScene({ loop: true });
    const other = await post(
      `/api/scene-nodes/${(await seedScene()).card.id}/track-clips`,
      { name: 'Other', loop: true }
    );
    const a = m.spawn(clip.id)!;
    const b = m.spawn(clip.id)!;
    const keep = m.spawn(other.id)!;
    // The source's own transport was never started: a stop still ends them.
    const res = await request(app).post(`/api/track-clips/${clip.id}/stop`);
    expect(res.status).toBe(200);
    expect(docOf(a.tmpNodeId)).toBeUndefined();
    expect(docOf(b.tmpNodeId)).toBeUndefined();
    expect(docOf(keep.tmpNodeId)).toBeDefined();
  });

  it('a tab stopping the clip (a clip_playback write) ends its spawns', async () => {
    const { clip } = await seedScene({ loop: true });
    triggerClip(clip.id, true);
    const ref = m.spawn(clip.id)!;
    // What the timeline's stop button writes (frontend mesh/playbackWrites.ts).
    putDoc(
      getMeshCollection('clip_playback')!,
      {
        id: playbackDocId(clip.id),
        clipId: clip.id,
        state: 'stopped',
        startEpoch: null,
        pausedAtT: null,
        speed: 1,
        loop: true,
      },
      { undo: false }
    );
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('pausing the clip leaves its spawns', async () => {
    const { clip } = await seedScene({ loop: true });
    triggerClip(clip.id, true);
    const ref = m.spawn(clip.id)!;
    await request(app).post(`/api/track-clips/${clip.id}/pause`);
    expect(docOf(ref.tmpNodeId)).toBeDefined();
  });

  it('the source clip running to its end leaves its spawns', async () => {
    const { clip } = await seedScene();
    const pbs = getMeshCollection('clip_playback')!;
    const id = playbackDocId(clip.id);
    triggerClip(clip.id);
    // The source's own run started 2.1 s ago (its clip lasts 2 s).
    pbs.set(id, 'startEpoch', Date.now() - 2100, { undo: false });
    const ref = m.spawn(clip.id)!;
    // The sweep stops it as finished …
    expect(sweepFinished()).toContain(clip.id);
    expect(pbs.get(id)?.state).toBe('stopped');
    // … and the spawn, started just now, keeps its own end.
    expect(docOf(ref.tmpNodeId)).toBeDefined();

    // A tab spotting the same finish writes `stopped` too: also no stop.
    const ref2 = m.spawn(clip.id)!;
    triggerClip(clip.id);
    pbs.set(id, 'startEpoch', Date.now() - 2100, { undo: false });
    putDoc(
      pbs,
      { ...pbs.get(id), state: 'stopped', startEpoch: null, pausedAtT: null },
      { undo: false }
    );
    expect(docOf(ref2.tmpNodeId)).toBeDefined();
  });

  /** What a tab's evaluator (or stop button) writes: `stopped`. */
  const tabStop = (clipId: string) => {
    const pbs = getMeshCollection('clip_playback')!;
    const id = playbackDocId(clipId);
    putDoc(
      pbs,
      { ...pbs.get(id), state: 'stopped', startEpoch: null, pausedAtT: null },
      { undo: false }
    );
  };
  /** Start the source's own run 2.1 s ago (its clip lasts 2 s). */
  const ranPastEnd = (clipId: string) => {
    triggerClip(clipId);
    getMeshCollection('clip_playback')!.set(
      playbackDocId(clipId),
      'startEpoch',
      Date.now() - 2100,
      { undo: false }
    );
  };

  it('a second finish write (another tab) after the sweep is no stop', async () => {
    const { clip } = await seedScene();
    ranPastEnd(clip.id);
    const ref = m.spawn(clip.id)!;
    expect(sweepFinished()).toContain(clip.id);
    tabStop(clip.id); // a tab whose replica still showed `playing`
    expect(docOf(ref.tmpNodeId)).toBeDefined();
  });

  it('two tabs writing the same finish leave the spawns', async () => {
    const { clip } = await seedScene();
    ranPastEnd(clip.id);
    const ref = m.spawn(clip.id)!;
    tabStop(clip.id);
    tabStop(clip.id);
    expect(docOf(ref.tmpNodeId)).toBeDefined();
  });

  it('a stop well after the finish still ends the spawns', async () => {
    const { clip } = await seedScene();
    ranPastEnd(clip.id);
    const ref = m.spawn(clip.id)!;
    expect(sweepFinished()).toContain(clip.id);
    const later = Date.now() + 3000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(later);
    try {
      const res = await request(app).post(`/api/track-clips/${clip.id}/stop`);
      expect(res.status).toBe(200);
    } finally {
      now.mockRestore();
    }
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('starting the clip again after a finish makes the next stop a stop', async () => {
    const { clip } = await seedScene({ loop: true });
    ranPastEnd(clip.id); // not looping on the transport: triggerClip(id)
    tabStop(clip.id); // finish
    triggerClip(clip.id, true);
    const ref = m.spawn(clip.id)!;
    tabStop(clip.id);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('the stop watch follows a rebuilt mesh', async () => {
    const { clip } = await seedScene({ loop: true });
    // The watch was tapped on the first mesh; rebuild it under the manager.
    m.spawn(clip.id);
    resetBackendMesh();
    initBackendMesh();
    const ref = m.spawn(clip.id)!;
    expect(ref).not.toBeNull();
    sweepFinished(); // the next sweep re-taps the new collection
    await request(app).post(`/api/track-clips/${clip.id}/stop`);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('tells a finish from a stop', () => {
    const playing = {
      id: 'p',
      clipId: 'c',
      state: 'playing' as const,
      startEpoch: 1000,
      pausedAtT: null,
      speed: 1,
      loop: false,
    };
    expect(isFinishStop(playing, 2, 3000)).toBe(true);
    expect(isFinishStop(playing, 2, 2900)).toBe(true); // within the slack
    expect(isFinishStop(playing, 2, 2000)).toBe(false);
    expect(isFinishStop({ ...playing, loop: true }, 2, 9000)).toBe(false);
    expect(isFinishStop(undefined, 2, 9000)).toBe(false);
    expect(isFinishStop(playing, undefined, 9000)).toBe(false);
  });

  it('switching the project off ends its spawns', async () => {
    const { proj, clip } = await seedScene({ loop: true });
    const ref = m.spawn(clip.id)!;
    reconcileProjectClips(proj.id, false);
    expect(docOf(ref.tmpNodeId)).toBeUndefined();
  });

  it('switching another project off leaves them', async () => {
    const { clip } = await seedScene({ loop: true });
    const other = await post('/api/projects', { name: 'Q' });
    const ref = m.spawn(clip.id)!;
    reconcileProjectClips(other.id, false);
    expect(docOf(ref.tmpNodeId)).toBeDefined();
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
    removeTree(getMeshPeer()!, scene.id);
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
