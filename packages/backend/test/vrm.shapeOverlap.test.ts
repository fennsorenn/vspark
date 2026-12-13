/**
 * How much of each face shape an expression already shows, measured from a
 * model file's morph data (vrm/shapeOverlap.ts), and Expression Limits using
 * it (workstream H, dev-notes/plans/setup-session-fixes.md).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Blendshapes } from '@vspark/shared/signal';
import {
  measureShapeOverlap,
  resetShapeOverlapCache,
  shapeOverlapSoon,
} from '../src/vrm/shapeOverlap.js';
import { pullValue } from './helpers/nodeHarness.js';
import { BLENDSHAPE_LIMITER_TEMPLATE } from '../src/behaviors/blendshape_limiter/graph.js';

type Vec = [number, number, number];

/**
 * A GLB with one mesh of three vertices and three morph targets:
 *   Joy      v0 down 2, v1 right 1
 *   jawOpen  v0 down 1, v2 down 1
 *   mouthL   v1 left 1 (stored as a sparse accessor)
 */
function glb(extensions: Record<string, unknown>, extra: object = {}): string {
  const dense = (vs: Vec[]) => vs.flat();
  const chunks: number[][] = [
    dense([
      [0, -2, 0],
      [1, 0, 0],
      [0, 0, 0],
    ]),
    dense([
      [0, -1, 0],
      [0, 0, 0],
      [0, -1, 0],
    ]),
  ];
  const floats = chunks.flat();
  const bin = Buffer.alloc(floats.length * 4 + 4 + 12);
  floats.forEach((f, i) => bin.writeFloatLE(f, i * 4));
  const sparseIdx = floats.length * 4;
  bin.writeUInt32LE(1, sparseIdx); // vertex 1
  bin.writeFloatLE(-1, sparseIdx + 4);
  bin.writeFloatLE(0, sparseIdx + 8);
  bin.writeFloatLE(0, sparseIdx + 12);
  const json = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
      { buffer: 0, byteOffset: sparseIdx, byteLength: 4 },
      { buffer: 0, byteOffset: sparseIdx + 4, byteLength: 12 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      {
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        sparse: {
          count: 1,
          indices: { bufferView: 2, componentType: 5125 },
          values: { bufferView: 3 },
        },
      },
    ],
    meshes: [
      {
        extras: { targetNames: ['Joy', 'jawOpen', 'mouthL'] },
        primitives: [
          {
            attributes: {},
            targets: [{ POSITION: 0 }, { POSITION: 1 }, { POSITION: 2 }],
          },
        ],
      },
    ],
    nodes: [{ mesh: 0 }],
    extensions,
    ...extra,
  };
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const jsonBuf = Buffer.from(text);
  const out = Buffer.alloc(12 + 8 + jsonBuf.length + 8 + bin.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20);
  const binAt = 20 + jsonBuf.length;
  out.writeUInt32LE(bin.length, binAt);
  out.writeUInt32LE(0x004e4942, binAt + 4);
  bin.copy(out, binAt + 8);
  const file = join(mkdtempSync(join(tmpdir(), 'vs-overlap-')), 'm.vrm');
  writeFileSync(file, out);
  return file;
}

const vrm1 = {
  VRMC_vrm: {
    expressions: {
      preset: {
        happy: { morphTargetBinds: [{ node: 0, index: 0, weight: 1 }] },
      },
      custom: {
        halfJoy: { morphTargetBinds: [{ node: 0, index: 0, weight: 0.25 }] },
      },
    },
  },
};

afterEach(() => resetShapeOverlapCache());

describe('measuring the overlap', () => {
  it('per vertex, in the shape’s direction, capped where the expression moves further', () => {
    const t = measureShapeOverlap(glb(vrm1))!.overlap;
    // jawOpen: v0 covered fully (joy moves it 2, jaw 1), v2 not at all → ½.
    expect(t.happy.jawOpen).toBeCloseTo(0.5);
    // Opposite movement (joy right, mouthL left) counts as none.
    expect(t.happy.mouthL).toBeUndefined();
    // Its own morph, under the morph's name.
    expect(t.happy.Joy).toBe(1);
    // A weaker bind shows less: v0 moved 0.5 of jaw's 1 → ¼.
    expect(t.halfJoy.jawOpen).toBeCloseTo(0.25);
  });

  it('reads VRM 0.x groups under the names three-vrm gives them', () => {
    const t = measureShapeOverlap(
      glb({
        VRM: {
          blendShapeMaster: {
            blendShapeGroups: [
              {
                name: 'Joy',
                presetName: 'joy',
                binds: [{ mesh: 0, index: 0, weight: 100 }],
              },
            ],
          },
        },
      })
    )!.overlap;
    expect(t.happy.jawOpen).toBeCloseTo(0.5);
  });

  it('keeps every shape’s dot products and each expression’s morphs', () => {
    const fit = measureShapeOverlap(glb(vrm1))!.fit!;
    const at = (a: string, b: string) =>
      fit.gram[fit.names.indexOf(a)][fit.names.indexOf(b)];
    // Joy·Joy 5 (the largest, scaled to 1), Joy·jaw 2, Joy·mouthL −1, jaw·jaw 2.
    expect(at('Joy', 'Joy')).toBeCloseTo(1);
    expect(at('happy', 'jawOpen')).toBeCloseTo(0.4);
    expect(at('jawOpen', 'happy')).toBeCloseTo(0.4);
    expect(at('happy', 'mouthL')).toBeCloseTo(-0.2);
    expect(at('halfJoy', 'jawOpen')).toBeCloseTo(0.1);
    expect(fit.binds.happy).toEqual([['Joy', 1]]);
    expect(fit.binds.halfJoy).toEqual([['Joy', 0.25]]);
  });

  it('no table for compressed meshes or a file that is not a GLB', () => {
    expect(
      measureShapeOverlap(
        glb(vrm1, { extensionsRequired: ['KHR_draco_mesh_compression'] })
      )
    ).toBeNull();
    const bad = join(mkdtempSync(join(tmpdir(), 'vs-overlap-')), 'x.vrm');
    writeFileSync(bad, 'nope');
    expect(measureShapeOverlap(bad)).toBeNull();
  });

  it('is measured once per file, off the frame’s path', async () => {
    const file = glb(vrm1);
    expect(shapeOverlapSoon(file)).toBeUndefined();
    await new Promise((r) => setImmediate(r));
    expect(shapeOverlapSoon(file)?.overlap.happy.jawOpen).toBeCloseTo(0.5);
  });
});

describe('Expression Limits with the model’s overlap', () => {
  it('without fit data the limits node only caps, by the overlap table', () => {
    const out = pullValue('blendshape_limits', 'blendshapes', {
      blendshapes: Blendshapes.fromRecord({ happy: 1, jawOpen: 1 }),
      limits: {},
      overlap: { overlap: { happy: { mouthL: 0.5 } } },
    }) as Blendshapes;
    expect(out.get('jawOpen')).toBe(1); // no fit data: nothing to shift
    const capped = pullValue('blendshape_limits', 'blendshapes', {
      blendshapes: Blendshapes.fromRecord({ happy: 1, mouthL: 1 }),
      limits: {},
      overlap: { overlap: { happy: { mouthL: 0.5 } } },
    }) as Blendshapes;
    expect(capped.get('mouthL')).toBeCloseTo(0.5);
  });

  it('the limits node shifts the tracked mouth by the emotion, measured from the file', () => {
    // happy (Joy) fits onto jawOpen with c = Joy·jaw / jaw·jaw = 1.
    const model = measureShapeOverlap(glb(vrm1))!;
    const out = pullValue('blendshape_limits', 'blendshapes', {
      blendshapes: Blendshapes.fromRecord({ happy: 1, jawOpen: 0.3 }),
      limits: {},
      overlap: model,
    }) as Blendshapes;
    expect(out.get('jawOpen')).toBeCloseTo(-0.7);
    expect(out.get('happy')).toBe(1);
  });

  it('ignores a value that is not the model’s shape data', () => {
    const out = pullValue('blendshape_limits', 'blendshapes', {
      blendshapes: Blendshapes.fromRecord({ happy: 1, mouthL: 1 }),
      limits: {},
      overlap: { happy: { mouthL: 0.5 } },
    }) as Blendshapes;
    expect(out.get('mouthL')).toBe(1);
  });

  it('the behavior template feeds it the avatar model’s table', () => {
    const kinds = BLENDSHAPE_LIMITER_TEMPLATE.nodes.map((n) => n.kind);
    expect(kinds).toContain('model_shape_overlap');
    expect(BLENDSHAPE_LIMITER_TEMPLATE.edges).toContainEqual(
      expect.objectContaining({
        fromNodeId: 'overlap',
        toNodeId: 'limits',
        toPort: 'overlap',
      })
    );
  });
});
