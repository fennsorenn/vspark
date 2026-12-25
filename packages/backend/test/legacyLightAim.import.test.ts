/**
 * Presets and project archives made before directional and spot lights shone
 * along their rotation get the same rewrite as migration 070 on import: a
 * preset when it lacks `lightsFollowRotation`, an archive when its manifest
 * does not list migration 070.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { readFileSync, rmSync } from 'fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { makeTestApp } from './helpers/testApp.js';
import { LIGHT_AIM_MIGRATION } from '../src/transform/legacyLightAim.js';

type V = [number, number, number];
type T = {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
};

// Euler 'XYZ' as three.js applies it: Rz, then Ry, then Rx.
const rot = ([x, y, z]: V, t: T): V => {
  const a = t.rz ?? 0;
  [x, y] = [
    x * Math.cos(a) - y * Math.sin(a),
    x * Math.sin(a) + y * Math.cos(a),
  ];
  const b = t.ry ?? 0;
  [x, z] = [
    x * Math.cos(b) + z * Math.sin(b),
    -x * Math.sin(b) + z * Math.cos(b),
  ];
  const c = t.rx ?? 0;
  [y, z] = [
    y * Math.cos(c) - z * Math.sin(c),
    y * Math.sin(c) + z * Math.cos(c),
  ];
  return [x, y, z];
};
const norm = (v: V): V => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const expectDir = (a: V, b: V) => {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], 6);
};

const lightBag = (lightType: string, t: T) => ({
  transform: { type: 'transform', sx: 1, sy: 1, sz: 1, ...t },
  light: { type: 'light', lightType, intensity: 1 },
});

/** A preset with a group holding a directional light at (2, 3, 0). */
const presetPayload = (current: boolean) => ({
  format: 'vspark.preset.v2',
  ...(current ? { lightsFollowRotation: true } : {}),
  rootKind: 'scene_node',
  exportedAt: new Date().toISOString(),
  exportedFrom: { projectId: 'x', rootId: 'x' },
  assets: [],
  sceneNodes: [
    {
      presetId: 'n1',
      parentPresetId: null,
      name: 'Rig',
      kind: 'group',
      filePresetAssetId: null,
      boneAttachment: null,
      hidden: false,
      properties: {},
      componentsBag: { transform: { type: 'transform', x: 0, y: 1, z: 0 } },
      components: [],
    },
    {
      presetId: 'n2',
      parentPresetId: 'n1',
      name: 'Key',
      kind: 'light',
      filePresetAssetId: null,
      boneAttachment: null,
      hidden: false,
      properties: {},
      componentsBag: lightBag('directional', { x: 2, y: 3, z: 0 }),
      components: [],
    },
  ],
});

describe('preset import of a light from before the change', () => {
  let app: Express;
  let projectId: string;
  let sceneId: string;
  let holder: string;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id;
    await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: false });
    sceneId = (await request(app).get(`/api/projects/${projectId}/scenes`)).body
      .data.scenes[0].id;
    // Where the preset lands: a group moved and turned a quarter about Y.
    holder = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({
          name: 'Holder',
          kind: 'group',
          components: {
            transform: { type: 'transform', x: 1, y: 0, z: 0, ry: Math.PI / 2 },
          },
        })
    ).body.data.id;
  });

  const placed = async (current: boolean) => {
    const res = await request(app)
      .post('/api/presets/instantiate')
      .send({
        payload: presetPayload(current),
        projectId,
        rootSceneNodeId: sceneId,
        parentId: holder,
      });
    expect(res.status).toBe(200);
    const id = res.body.data.idMap.n2 as string;
    const nodes = (await request(app).get(`/api/scenes/${sceneId}/nodes`)).body
      .data as { id: string; components: string }[];
    return JSON.parse(nodes.find((n) => n.id === id)!.components)
      .transform as T;
  };

  it('without the marker: aims the light where it shone, placed under its target parent', async () => {
    const t = await placed(false);
    // Before: one unit above the light in the rig, (2, 4, 0); the rig adds
    // (0, 1, 0); the holder turns it to (0, 5, -2) and moves it to (1, 5, -2).
    const old = norm([-1, -5, 2]);
    // Now: the light's -Z, turned by the light's rotation, then the holder's.
    const now = rot(rot([0, 0, -1], t), { ry: Math.PI / 2 });
    expectDir(now, old);
    expect([t.x, t.y, t.z]).toEqual([2, 3, 0]);
  });

  it('with the marker: keeps the light as it is', async () => {
    const t = await placed(true);
    expect([t.rx ?? 0, t.ry ?? 0, t.rz ?? 0]).toEqual([0, 0, 0]);
  });

  it('a serialized preset carries the marker, so a round trip does not turn its lights again', async () => {
    const light = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({
          name: 'Down',
          kind: 'light',
          components: lightBag('spot', { x: 0, y: 3, z: 0 }),
        })
    ).body.data.id;
    const ser = await request(app)
      .post('/api/presets/serialize')
      .send({ rootKind: 'scene_node', rootId: light });
    expect(ser.body.data.lightsFollowRotation).toBe(true);
    const res = await request(app)
      .post('/api/presets/instantiate')
      .send({ payload: ser.body.data, projectId, rootSceneNodeId: sceneId });
    const id = Object.values(res.body.data.idMap as Record<string, string>)[0];
    const nodes = (await request(app).get(`/api/scenes/${sceneId}/nodes`)).body
      .data as { id: string; components: string }[];
    const t = JSON.parse(nodes.find((n) => n.id === id)!.components).transform;
    expect([t.rx ?? 0, t.ry ?? 0, t.rz ?? 0]).toEqual([0, 0, 0]);
  });
  it('the built-in Three-Point rig keeps the Key Light it ships with', async () => {
    const builtin = (
      await request(app).get(
        '/api/presets/builtin/builtin:three-point-lighting'
      )
    ).body.data.payload;
    expect(builtin.lightsFollowRotation).toBe(true);
    const res = await request(app)
      .post('/api/presets/instantiate')
      .send({
        payload: builtin,
        projectId,
        rootSceneNodeId: sceneId,
        place: true,
      });
    expect(res.status).toBe(200);
    const id = res.body.data.idMap.n2 as string;
    const nodes = (await request(app).get(`/api/scenes/${sceneId}/nodes`)).body
      .data as { id: string; components: string }[];
    const shipped = builtin.sceneNodes.find(
      (n: { presetId: string }) => n.presetId === 'n2'
    ).componentsBag.transform;
    expect(
      JSON.parse(nodes.find((n) => n.id === id)!.components).transform
    ).toEqual(shipped);
  });
});

describe('project archive import of an old-version file', () => {
  let db: typeof import('../src/db/index.js');
  let archive: typeof import('../src/projectArchive/archive.js');
  const pid = 'bbbbbbbb-1111-4111-8111-000000000001';
  const root = 'bbbbbbbb-1111-4111-8111-000000000002';
  const lightId = 'bbbbbbbb-1111-4111-8111-000000000003';

  beforeEach(async () => {
    await makeTestApp({ mesh: true });
    db = await import('../src/db/index.js');
    archive = await import('../src/projectArchive/archive.js');
    const d = db.getDb();
    d.prepare('INSERT INTO projects (id, name) VALUES (?, ?)').run(pid, 'Old');
    d.prepare(
      "INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, project_id) VALUES (?, ?, NULL, 'Scene', 'scene', ?)"
    ).run(root, root, pid);
    d.prepare(
      "INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, project_id, components) VALUES (?, ?, NULL, 'Key', 'light', ?, ?)"
    ).run(
      lightId,
      root,
      pid,
      JSON.stringify(lightBag('directional', { x: 2, y: 3, z: 2 }))
    );
  });

  /** Export, optionally drop migration 070 from the manifest, import. */
  async function reimport(old: boolean) {
    const out = await archive.exportProject(pid, {
      data: true,
      assets: false,
      secrets: false,
    });
    const files = unzipSync(new Uint8Array(readFileSync(out.path)));
    rmSync(out.path, { force: true });
    const manifest = JSON.parse(strFromU8(files['manifest.json']!));
    expect(manifest.migrations).toContain(LIGHT_AIM_MIGRATION);
    if (old)
      manifest.migrations = manifest.migrations.filter(
        (m: string) => m !== LIGHT_AIM_MIGRATION
      );
    files['manifest.json'] = strToU8(JSON.stringify(manifest));
    const bytes = zipSync(files);
    const res = await archive.importArchive({
      size: bytes.length,
      read: async (o: number, l: number) => bytes.subarray(o, o + l),
    });
    const rows = db
      .getDb()
      .prepare(
        "SELECT components FROM scene_nodes WHERE project_id = ? AND kind = 'light'"
      )
      .all(res.projectId) as { components: string }[];
    expect(rows).toHaveLength(1);
    return JSON.parse(rows[0]!.components).transform as T;
  }

  it('a file from before migration 070: the light aims where it shone', async () => {
    const t = await reimport(true);
    expectDir(rot([0, 0, -1], t), norm([-2, -4, -2]));
    expect([t.x, t.y, t.z]).toEqual([2, 3, 2]);
  });

  it('a current file: the light is kept as it is', async () => {
    const t = await reimport(false);
    expect([t.rx ?? 0, t.ry ?? 0, t.rz ?? 0]).toEqual([0, 0, 0]);
  });
});
