import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { lightTransformToward } from '../src/presets/builtin_presets/helpers.js';
import { BUILTIN_PRESETS } from '../src/presets/builtins.js';

/**
 * Directional and spot lights shine along their node's local -Z (frontend
 * lightAim.ts). The lights the server writes — the new-project seed and the
 * Three-Point preset — are rotated so they still shine at the origin, as they
 * did when the lights ignored rotation and aimed at the world origin.
 */

type T = {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
};

/** Local -Z rotated by an XYZ Euler (matrix Rx·Ry·Rz, as three.js builds it). */
function shineDirection(t: T): [number, number, number] {
  let v: [number, number, number] = [0, 0, -1];
  const rotZ = ([x, y, z]: number[], a: number): [number, number, number] => [
    x * Math.cos(a) - y * Math.sin(a),
    x * Math.sin(a) + y * Math.cos(a),
    z,
  ];
  const rotY = ([x, y, z]: number[], a: number): [number, number, number] => [
    x * Math.cos(a) + z * Math.sin(a),
    y,
    -x * Math.sin(a) + z * Math.cos(a),
  ];
  const rotX = ([x, y, z]: number[], a: number): [number, number, number] => [
    x,
    y * Math.cos(a) - z * Math.sin(a),
    y * Math.sin(a) + z * Math.cos(a),
  ];
  v = rotZ(v, t.rz);
  v = rotY(v, t.ry);
  v = rotX(v, t.rx);
  return v;
}

function expectAimsAtOrigin(t: T) {
  const d = shineDirection(t);
  const len = Math.hypot(t.x, t.y, t.z);
  expect(d[0]).toBeCloseTo(-t.x / len, 6);
  expect(d[1]).toBeCloseTo(-t.y / len, 6);
  expect(d[2]).toBeCloseTo(-t.z / len, 6);
}

describe('lightTransformToward', () => {
  it('rotates local -Z onto the direction to the target', () => {
    for (const p of [
      [2, 3, 1],
      [-2, 2, 1],
      [0, 5, 0],
      [3, -1, -4],
      [0, 0, 2],
    ] as const)
      expectAimsAtOrigin(lightTransformToward(p[0], p[1], p[2]) as T);
  });

  it('aims at a given target', () => {
    const t = lightTransformToward(0, 4, 0, [0, 1, 3]) as T;
    const d = shineDirection(t);
    expect(d[0]).toBeCloseTo(0, 6);
    expect(d[1]).toBeCloseTo(-3 / Math.hypot(3, 3), 6);
    expect(d[2]).toBeCloseTo(3 / Math.hypot(3, 3), 6);
  });

  it('keeps identity rotation when the light sits on its target', () => {
    const t = lightTransformToward(1, 1, 1, [1, 1, 1]) as T;
    expect([t.rx, t.ry, t.rz]).toEqual([0, 0, 0]);
  });
});

describe('server-written directional lights shine at the origin', () => {
  let app: Express;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  it('new-project seed: key and fill lights', async () => {
    const p = await request(app).post('/api/projects').send({ name: 'P' });
    const res = await request(app)
      .post(`/api/projects/${p.body.data.id}/scenes`)
      .send({ name: 'Seeded', populate: true });
    expect(res.status).toBe(201);
    const nodes = (
      await request(app).get(`/api/scenes/${res.body.data.id}/nodes`)
    ).body.data as { kind: string; components: string }[];
    const lights = nodes
      .filter((n) => n.kind === 'light')
      .map(
        (n) =>
          JSON.parse(n.components) as {
            transform: T;
            light: { lightType: string };
          }
      );
    expect(lights).toHaveLength(2);
    for (const l of lights) {
      expect(l.light.lightType).toBe('directional');
      expectAimsAtOrigin(l.transform);
    }
  });

  it('built-in presets: every directional or spot light', () => {
    let checked = 0;
    for (const preset of BUILTIN_PRESETS) {
      const nodes = (preset.payload.sceneNodes ?? []) as {
        componentsBag?: { transform?: T; light?: { lightType?: string } };
      }[];
      for (const n of nodes) {
        const type = n.componentsBag?.light?.lightType;
        if (type !== 'directional' && type !== 'spot') continue;
        expectAimsAtOrigin(n.componentsBag!.transform!);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
