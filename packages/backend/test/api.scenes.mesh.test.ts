import { projectIdOf, sceneRootOf } from '../src/mesh/stored.js';
import { parentOf } from '@fennsorenn/mesh';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';

/**
 * A2 (retire the legacy sync envelope): template/bulk scene creation, scene
 * settings PUT, and scene DELETE now write through the mesh store instead of
 * emitting `sync.document` directly. These assert the store is the source of
 * truth for the created/updated/removed rows (mesh replica read-back), which is
 * what fans out to tabs + collab/share subscribers.
 */
describe('scenes API → mesh store write-through', () => {
  let app: Express;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  const newProject = async () => {
    const r = await request(app).post('/api/projects').send({ name: 'P' });
    return r.body.data.id as string;
  };

  it('template creation mirrors every node + layer into the mesh store', async () => {
    const projectId = await newProject();
    const create = await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: true });
    expect(create.status).toBe(201);
    const sceneId = create.body.data.id as string;

    const nodes = getMeshCollection('scene_node')!;
    const layers = getMeshCollection('compose_layer')!;

    // Scene root + camera + key light + fill light all live in the replica.
    const sceneRoot = nodes.get(sceneId) as { kind?: string } | undefined;
    expect(sceneRoot?.kind).toBe('scene');
    const nodeKinds = nodes
      .all()
      .filter((n) => sceneRootOf('scene_node', n.id as string) === sceneId)
      .map((n) => (n as { kind?: string }).kind)
      .sort();
    expect(nodeKinds).toEqual(['camera', 'light', 'light', 'scene']);

    // Default compose scene + camera_view layer are in the replica too.
    const layerKinds = layers
      .all()
      .filter((l) => projectIdOf(l.id as string) === projectId)
      .map((l) => (l as { kind?: string }).kind)
      .sort();
    expect(layerKinds).toEqual(['camera_view', 'compose_scene']);
  });

  it('names the seeded objects from seedNames (U205)', async () => {
    const projectId = await newProject();
    const create = await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({
        name: 'Hauptszene',
        populate: true,
        seedNames: {
          camera: 'Kamera',
          keyLight: 'Hauptlicht',
          fillLight: 'Fülllicht',
          output: 'Hauptszene – Ausgabe',
          cameraView: 'Kameraansicht',
        },
      });
    const sceneId = create.body.data.id as string;
    const nodeNames = getMeshCollection('scene_node')!
      .all()
      .filter(
        (n) => sceneRootOf('scene_node', n.id as string) === sceneId
      )
      .map((n) => (n as { name?: string }).name)
      .sort();
    expect(nodeNames).toEqual(['Fülllicht', 'Hauptlicht', 'Hauptszene', 'Kamera']);
    const layerNames = getMeshCollection('compose_layer')!
      .all()
      .filter((l) => projectIdOf(l.id as string) === projectId)
      .map((l) => (l as { name?: string }).name)
      .sort();
    expect(layerNames).toEqual(['Hauptszene – Ausgabe', 'Kameraansicht']);
  });

  it('scene settings PUT re-syncs the scene node through the store', async () => {
    const projectId = await newProject();
    const create = await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: false });
    const sceneId = create.body.data.id as string;

    const put = await request(app)
      .put(`/api/scenes/${sceneId}`)
      .send({ name: 'Renamed', runtimeSettings: { tickRate: 30 } });
    expect(put.status).toBe(200);

    const doc = getMeshCollection('scene_node')!.get(sceneId) as
      | { name?: string; properties?: { tickRate?: number } }
      | undefined;
    expect(doc?.name).toBe('Renamed');
    expect(doc?.properties?.tickRate).toBe(30);
  });

  it('scene DELETE removes every node from the mesh store (tombstoned)', async () => {
    const projectId = await newProject();
    const create = await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: true });
    const sceneId = create.body.data.id as string;

    const nodes = getMeshCollection('scene_node')!;
    const before = nodes
      .all()
      .filter((n) => sceneRootOf('scene_node', n.id as string) === sceneId);
    expect(before.length).toBeGreaterThan(0);

    const del = await request(app).delete(`/api/scenes/${sceneId}`);
    expect(del.status).toBe(200);

    // Nothing for this scene remains in the replica, and the DB is empty too.
    expect(nodes.get(sceneId)).toBeUndefined();
    const after = nodes
      .all()
      .filter((n) => sceneRootOf('scene_node', n.id as string) === sceneId);
    expect(after).toEqual([]);
    const list = await request(app).get(`/api/projects/${projectId}/scenes`);
    expect(list.body.data.scenes).toEqual([]);
  });

  it('scene DELETE tombstones the dependent docs, not just the nodes', async () => {
    // Regression: the dependent tables were cleared with raw SQL, which removes
    // the ROW but leaves the DOCUMENT alive in the replica with no tombstone.
    // A tab subscribing after the delete then received a snapshot describing
    // behaviors / effects / layers / clips whose rows no longer existed.
    const projectId = await newProject();
    const create = await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: true });
    const sceneId = create.body.data.id as string;

    const nodes = getMeshCollection('scene_node')!;
    const cameraId = nodes
      .all()
      .filter(
        (n) => sceneRootOf('scene_node', n.id as string) === sceneId
      )
      .find((n) => (n as { kind?: string }).kind === 'camera')!.id as string;

    const behaviorId = (
      await request(app)
        .post(`/api/scene-nodes/${cameraId}/behaviors`)
        .send({ kind: 'breathing' })
    ).body.data.id as string;
    const effectId = (
      await request(app)
        .post(`/api/scene-nodes/${cameraId}/effects`)
        .send({ kind: 'bloom' })
    ).body.data.id as string;
    const clipId = (
      await request(app)
        .post(`/api/scene-nodes/${cameraId}/track-clips`)
        .send({ name: 'C' })
    ).body.data.id as string;

    // populate:true creates a camera_view layer pointed at this scene's camera.
    const layers = getMeshCollection('compose_layer')!;
    const layerId = layers
      .all()
      .find((l) => (l as { cameraNodeId?: string }).cameraNodeId === cameraId)!
      .id as string;

    // All four are live in their replicas before the delete.
    expect(getMeshCollection('behavior')!.get(behaviorId)).toBeDefined();
    expect(getMeshCollection('camera_effect')!.get(effectId)).toBeDefined();
    expect(getMeshCollection('track_clip')!.get(clipId)).toBeDefined();
    expect(layers.get(layerId)).toBeDefined();

    expect((await request(app).delete(`/api/scenes/${sceneId}`)).status).toBe(
      200
    );

    // ...and gone from the replica afterwards, not just from SQLite.
    expect(getMeshCollection('behavior')!.get(behaviorId)).toBeUndefined();
    expect(getMeshCollection('camera_effect')!.get(effectId)).toBeUndefined();
    expect(getMeshCollection('track_clip')!.get(clipId)).toBeUndefined();
    expect(layers.get(layerId)).toBeUndefined();
  });
});

/**
 * The scene bundle with a mounted scene (phase 5 of
 * dev-notes/plans/mesh-home-tree.md): the mount is a scene row of this
 * project (a kind 'scene' node with components.remoteRef); the author's scene
 * is cached (mesh replica, mesh_cache) and never listed as a scene row.
 */
describe('scene bundle — mounted scenes', () => {
  let app: Express;
  let projectId: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'Mine' }))
      .body.data.id as string;
  });

  it('lists a mounted scene through its mount row', async () => {
    const mount = await request(app)
      .post('/api/connections/collab/mount')
      .send({ ownerPeerId: 'PEER', sceneId: 'mounted-scene', projectId });
    const mountId = mount.body.data.mountId as string;

    const res = await request(app).get(`/api/projects/${projectId}/scenes`);
    const ids = (res.body.data.scenes as { id: string }[]).map((s) => s.id);
    expect(ids).toEqual([mountId]);
    const row = getMeshCollection('scene_node')!.get(mountId) as {
      components: { remoteRef: unknown };
    };
    expect(parentOf(row)?.id).toBe(projectId);
    expect(row.components.remoteRef).toMatchObject({
      ownerPeerId: 'PEER',
      remoteObjectId: 'mounted-scene',
    });
  });
});
