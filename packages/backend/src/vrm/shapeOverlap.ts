/**
 * How much of each face shape an expression already contains, measured from a
 * VRM file's morph data (workstream H, dev-notes/plans/setup-session-fixes.md).
 *
 * An emotion expression such as `happy` moves vertices: on a VRoid face its
 * one morph (`Fcl_ALL_Joy`) smiles AND opens the mouth. Face tracking then
 * opens the mouth again through its own shape (`jawOpen`). The two morphs are
 * different, so nothing adds up to more than 1 on any one morph, yet both move
 * the same vertices the same way and the face breaks (teeth through the chin).
 *
 * The overlap of expression E on shape S is, per vertex, the share of S's
 * movement that E already makes in S's direction, weighted by how far S moves
 * that vertex, over every mesh both touch:
 *
 *     overlap(E, S) = Σ_v |dS_v|² · clamp(dE_v·dS_v / |dS_v|², 0, 1) / Σ_v |dS_v|²
 *
 * — "E already moves the face as far as `overlap` of S does". Opposite
 * movement counts as none, and a vertex E moves further than S does counts
 * once, so one strongly moved spot can't stand for the whole shape. Expression
 * Limits uses it to cap S while E is on (@vspark/shared/blendshapeLimits).
 *
 * Shapes are named as the avatar's blendshape frame names them, resolved the
 * way the viewer resolves them (Viewport.tsx): a morph target name drives every
 * morph of that name directly; any other name is an expression (VRM 0.x
 * presets under their VRM 1.0 names, as three-vrm loads them).
 *
 * Reads plain and sparse float accessors from a GLB. Compressed meshes
 * (Draco, meshopt, quantized morphs) are not read: no table (null).
 *
 * Alongside the table it keeps the dot products of all shapes (`ShapeFit`),
 * so Expression Limits can fit an emotion out of whichever tracked shapes a
 * frame carries and lower those instead of capping them.
 */
import { readFileSync, statSync } from 'fs';
import type {
  ShapeFit,
  ShapeModel,
  ShapeOverlapTable,
} from '@vspark/shared/blendshapeLimits';

interface Accessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
  sparse?: {
    count: number;
    indices: { bufferView: number; byteOffset?: number; componentType: number };
    values: { bufferView: number; byteOffset?: number };
  };
}
interface BufferView {
  buffer?: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}
interface Primitive {
  targets?: Array<{ POSITION?: number }>;
  extras?: { targetNames?: string[] };
}
interface Mesh {
  primitives?: Primitive[];
  extras?: { targetNames?: string[] };
}
interface Gltf {
  extensionsRequired?: string[];
  accessors?: Accessor[];
  bufferViews?: BufferView[];
  meshes?: Mesh[];
  nodes?: Array<{ mesh?: number }>;
  extensions?: {
    VRM?: {
      blendShapeMaster?: {
        blendShapeGroups?: Array<{
          name?: string;
          presetName?: string;
          binds?: Array<{ mesh: number; index: number; weight: number }>;
        }>;
      };
    };
    VRMC_vrm?: {
      expressions?: Record<
        string,
        | Record<
            string,
            {
              morphTargetBinds?: Array<{
                node: number;
                index: number;
                weight: number;
              }>;
            }
          >
        | undefined
      >;
    };
  };
}

/** One morph of one mesh, with its weight in a shape. */
interface Bind {
  mesh: number;
  index: number;
  weight: number;
}

/** VRM 0.x preset names → the names three-vrm gives them (VRM 1.0). */
const VRM0_PRESETS: Record<string, string> = {
  a: 'aa',
  i: 'ih',
  u: 'ou',
  e: 'ee',
  o: 'oh',
  blink: 'blink',
  blink_l: 'blinkLeft',
  blink_r: 'blinkRight',
  joy: 'happy',
  angry: 'angry',
  sorrow: 'sad',
  fun: 'relaxed',
  lookup: 'lookUp',
  lookdown: 'lookDown',
  lookleft: 'lookLeft',
  lookright: 'lookRight',
  neutral: 'neutral',
};

/** Overlaps below this are left out of the table. */
const MIN_OVERLAP = 0.01;

interface Glb {
  json: Gltf;
  bin: Buffer | null;
}

function readGlb(filePath: string): Glb {
  const buf = readFileSync(filePath);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67)
    throw new Error('not a GLB file');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen)) as Gltf;
  const binAt = 20 + jsonLen;
  let bin: Buffer | null = null;
  if (binAt + 8 <= buf.length && buf.readUInt32LE(binAt + 4) === 0x004e4942) {
    const len = buf.readUInt32LE(binAt);
    bin = buf.subarray(binAt + 8, binAt + 8 + len);
  }
  return { json, bin };
}

/** A VEC3 float accessor as a dense Float32Array, or null if it can't be read. */
function readVec3(glb: Glb, index: number): Float32Array | null {
  const acc = glb.json.accessors?.[index];
  if (!acc || acc.type !== 'VEC3' || acc.componentType !== 5126) return null;
  const out = new Float32Array(acc.count * 3);
  const view = (i: number | undefined) =>
    i === undefined ? undefined : glb.json.bufferViews?.[i];
  if (acc.bufferView !== undefined) {
    const bv = view(acc.bufferView);
    if (!bv || !glb.bin || (bv.buffer ?? 0) !== 0) return null;
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = bv.byteStride ?? 12;
    if (base + stride * (acc.count - 1) + 12 > glb.bin.length) return null;
    for (let v = 0; v < acc.count; v++)
      for (let k = 0; k < 3; k++)
        out[v * 3 + k] = glb.bin.readFloatLE(base + v * stride + k * 4);
  }
  if (acc.sparse) {
    const s = acc.sparse;
    const ib = view(s.indices.bufferView);
    const vb = view(s.values.bufferView);
    if (!ib || !vb || !glb.bin) return null;
    const iBase = (ib.byteOffset ?? 0) + (s.indices.byteOffset ?? 0);
    const vBase = (vb.byteOffset ?? 0) + (s.values.byteOffset ?? 0);
    const size =
      s.indices.componentType === 5125
        ? 4
        : s.indices.componentType === 5123
          ? 2
          : 1;
    for (let j = 0; j < s.count; j++) {
      const at = iBase + j * size;
      const v =
        size === 4
          ? glb.bin.readUInt32LE(at)
          : size === 2
            ? glb.bin.readUInt16LE(at)
            : glb.bin.readUInt8(at);
      if (v >= acc.count) return null;
      for (let k = 0; k < 3; k++)
        out[v * 3 + k] = glb.bin.readFloatLE(vBase + (j * 3 + k) * 4);
    }
  }
  return out;
}

/** The names of a mesh's morph targets (mesh extras, else its first primitive's). */
function targetNames(mesh: Mesh): string[] {
  return (
    mesh.extras?.targetNames ?? mesh.primitives?.[0]?.extras?.targetNames ?? []
  );
}

/** Every frame name the model resolves, with the morphs it moves. */
function shapesOf(json: Gltf): {
  expressions: Map<string, Bind[]>;
  morphs: Map<string, Bind[]>;
} {
  const morphs = new Map<string, Bind[]>();
  (json.meshes ?? []).forEach((mesh, m) =>
    targetNames(mesh).forEach((name, index) => {
      if (!morphs.has(name)) morphs.set(name, []);
      morphs.get(name)!.push({ mesh: m, index, weight: 1 });
    })
  );
  const expressions = new Map<string, Bind[]>();
  const add = (name: string | undefined, binds: Bind[]) => {
    if (name && !morphs.has(name) && !expressions.has(name))
      expressions.set(name, binds);
  };
  const v1 = json.extensions?.VRMC_vrm?.expressions;
  if (v1) {
    for (const group of [v1.preset, v1.custom])
      for (const [name, e] of Object.entries(group ?? {}))
        add(
          name,
          (e.morphTargetBinds ?? []).flatMap((b) => {
            const mesh = json.nodes?.[b.node]?.mesh;
            return mesh === undefined
              ? []
              : [{ mesh, index: b.index, weight: b.weight }];
          })
        );
  } else {
    for (const g of json.extensions?.VRM?.blendShapeMaster?.blendShapeGroups ??
      []) {
      const preset = (g.presetName ?? '').toLowerCase();
      add(
        VRM0_PRESETS[preset] ?? g.name,
        (g.binds ?? []).map((b) => ({
          mesh: b.mesh,
          index: b.index,
          weight: b.weight / 100,
        }))
      );
    }
  }
  return { expressions, morphs };
}

/**
 * Measure a GLB/VRM file's shapes: the overlap table (rows the model's
 * expressions, columns every other frame name) and the fit data (every
 * shape's dot product with every other, each expression's morphs by name).
 * Null when the file can't be read (not a GLB, compressed meshes).
 */
export function measureShapeOverlap(filePath: string): ShapeModel | null {
  let glb: Glb;
  try {
    glb = readGlb(filePath);
  } catch {
    return null;
  }
  const { json } = glb;
  if (
    (json.extensionsRequired ?? []).some((x) =>
      /draco|meshopt|quantization/i.test(x)
    )
  )
    return null;
  const { expressions, morphs } = shapesOf(json);

  // Morph deltas per (mesh, primitive, target), read once.
  const cache = new Map<string, Float32Array | null>();
  const delta = (m: number, p: number, t: number) => {
    const key = `${m}/${p}/${t}`;
    if (!cache.has(key)) {
      const acc = json.meshes?.[m]?.primitives?.[p]?.targets?.[t]?.POSITION;
      cache.set(key, acc === undefined ? null : readVec3(glb, acc));
    }
    return cache.get(key)!;
  };

  /** A shape's movement per primitive ("mesh/prim" → dense deltas). */
  const movement = (binds: Bind[]): Map<string, Float32Array> => {
    const out = new Map<string, Float32Array>();
    for (const b of binds) {
      const prims = json.meshes?.[b.mesh]?.primitives ?? [];
      prims.forEach((_, p) => {
        const d = delta(b.mesh, p, b.index);
        if (!d || b.weight === 0) return;
        const key = `${b.mesh}/${p}`;
        let acc = out.get(key);
        if (!acc) out.set(key, (acc = new Float32Array(d.length)));
        if (acc.length !== d.length) return;
        for (let i = 0; i < d.length; i++) acc[i] += b.weight * d[i];
      });
    }
    return out;
  };

  const columns = new Map<
    string,
    { move: Map<string, Float32Array>; norm: number }
  >();
  for (const [name, binds] of [...expressions, ...morphs]) {
    const move = movement(binds);
    let norm = 0;
    for (const d of move.values()) for (const x of d) norm += x * x;
    if (norm > 0) columns.set(name, { move, norm });
  }

  const table: ShapeOverlapTable = {};
  for (const name of expressions.keys()) {
    const e = columns.get(name);
    if (!e) continue;
    const row: Record<string, number> = {};
    for (const [other, s] of columns) {
      if (other === name) continue;
      // Per vertex: the share of S's movement E already makes in S's
      // direction (0..1), weighted by how far S moves that vertex.
      let covered = 0;
      for (const [key, dE] of e.move) {
        const dS = s.move.get(key);
        if (!dS) continue;
        for (let i = 0; i < dE.length; i += 3) {
          const ss =
            dS[i] * dS[i] + dS[i + 1] * dS[i + 1] + dS[i + 2] * dS[i + 2];
          if (ss === 0) continue;
          const es =
            dE[i] * dS[i] + dE[i + 1] * dS[i + 1] + dE[i + 2] * dS[i + 2];
          if (es > 0) covered += Math.min(es, ss);
        }
      }
      const overlap = covered / s.norm;
      if (overlap >= MIN_OVERLAP)
        row[other] = Math.round(overlap * 1000) / 1000;
    }
    if (Object.keys(row).length) table[name] = row;
  }
  return { overlap: table, fit: fitOf(json, expressions, columns) };
}

/**
 * Every shape's dot product with every other (`ShapeFit`), from the measured
 * movements. Only the moved vertices are visited.
 */
function fitOf(
  json: Gltf,
  expressions: Map<string, Bind[]>,
  columns: Map<string, { move: Map<string, Float32Array>; norm: number }>
): ShapeFit {
  const names = [...columns.keys()];
  const sparse = names.map((n) => {
    const parts = new Map<string, { at: Uint32Array; d: Float32Array }>();
    for (const [key, d] of columns.get(n)!.move) {
      const at: number[] = [];
      for (let i = 0; i < d.length; i++) if (d[i] !== 0) at.push(i);
      if (at.length) parts.set(key, { at: Uint32Array.from(at), d });
    }
    return parts;
  });
  const scale = Math.max(...names.map((n) => columns.get(n)!.norm));
  const gram = names.map(() => new Array<number>(names.length).fill(0));
  for (let i = 0; i < names.length; i++) {
    gram[i][i] = columns.get(names[i])!.norm / scale;
    for (let j = i + 1; j < names.length; j++) {
      // Walk whichever of the two moves fewer vertices.
      let dot = 0;
      for (const [key, a] of sparse[i]) {
        const b = sparse[j].get(key);
        if (!b) continue;
        const [few, other] = a.at.length <= b.at.length ? [a, b] : [b, a];
        for (const k of few.at) dot += few.d[k] * other.d[k];
      }
      gram[i][j] = gram[j][i] = dot / scale;
    }
  }
  const binds: ShapeFit['binds'] = {};
  for (const [name, bs] of expressions) {
    const named: Array<[string, number]> = [];
    for (const b of bs) {
      const morph = targetNames(json.meshes?.[b.mesh] ?? {})[b.index];
      // A morph without a name can't be sent: leave the expression as it is.
      if (morph === undefined) {
        named.length = 0;
        break;
      }
      named.push([morph, b.weight]);
    }
    if (named.length) binds[name] = named;
  }
  return { names, gram, binds };
}

const measured = new Map<string, { stamp: string; table: ShapeModel | null }>();

/**
 * What a model file's shapes measure (`ShapeModel`), measured once per file version (path,
 * size, modification time) and kept in memory.
 */
export function shapeOverlapOf(absPath: string): ShapeModel | null {
  let stamp: string;
  try {
    const st = statSync(absPath);
    stamp = `${st.size}:${st.mtimeMs}`;
  } catch {
    return null;
  }
  const hit = measured.get(absPath);
  if (hit?.stamp === stamp) return hit.table;
  const table = measureShapeOverlap(absPath);
  measured.set(absPath, { stamp, table });
  return table;
}

const pending = new Set<string>();

/**
 * The measured shapes of a model file without blocking: what is measured
 * already, else undefined while it is measured on the next turn of the event
 * loop (a large model takes a few hundred milliseconds — not on a frame's
 * path). Null: the file can't be measured.
 */
export function shapeOverlapSoon(
  absPath: string
): ShapeModel | null | undefined {
  const hit = measured.get(absPath);
  if (hit) {
    // Re-measure in the background when the file changed.
    if (!pending.has(absPath)) {
      try {
        const st = statSync(absPath);
        if (hit.stamp === `${st.size}:${st.mtimeMs}`) return hit.table;
      } catch {
        return null;
      }
    } else return hit.table;
  }
  if (!pending.has(absPath)) {
    pending.add(absPath);
    setImmediate(() => {
      try {
        shapeOverlapOf(absPath);
      } finally {
        pending.delete(absPath);
      }
    });
  }
  return hit?.table;
}

/** Test seam. */
export function resetShapeOverlapCache(): void {
  measured.clear();
  pending.clear();
}
