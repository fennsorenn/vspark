/**
 * The one-time rewrite for directional and spot lights saved before they
 * shone along their rotation.
 *
 * Before dev f53de553 a directional or spot light ignored its node's rotation:
 * three.js placed it one unit up (`Object3D.DEFAULT_UP`) inside the light
 * node's group and aimed it at the world origin. Since then the light sits at
 * the group's origin and shines along the group's local -Z (frontend
 * components/editor/lightAim.ts). **Decided** (user, 2026-12-22, audit S#11
 * option A): saved lights with no rotation get a rotation that makes them aim
 * where they used to; the same rewrite runs on presets and project archives
 * made before the change (migration 070_light_aim, presets/deserialize.ts,
 * projectArchive/archive.ts).
 *
 * What the rewrite aims at (an implementation choice, not part of the
 * decision):
 *  - directional: the old ray direction exactly, from the old light position
 *    (the node's world position plus one unit along its parent's up) to the
 *    world origin. A directional light's look depends only on its direction;
 *    its shadow camera now sits one unit lower than before.
 *  - spot: from the node's world position (where the cone's apex now is) to
 *    the world origin, so the cone stays centred where it was. When the node
 *    sits at the world origin, the old ray direction is used instead.
 *  Positions are not changed, so a spot light's apex is one unit (in its
 *  parent's space) closer than before. Spot lights fade with distance (three.js
 *  default decay 2, Viewport.tsx sets none), so the lit area is clearly
 *  brighter and smaller: a spot at (0, 3, 0) used to be 4 units from the
 *  origin and is now 3, (4/3)^2 = 1.78x as bright there with a footprint 25%
 *  narrower. Moving the spot up one unit would match exactly but changes the
 *  position the user typed; that choice is open for the user.
 *
 * The rewrite reads saved transforms only. A light a track clip or runtime
 * override moves (or whose parent it transforms) used to re-aim at the origin
 * every frame; now it matches the old look at its saved pose only.
 *
 * Kept as they are (counted in the result): lights whose aim point coincides
 * with their position (at the world origin), lights attached to a bone or
 * under a bone-attached parent (no bone pose is known server-side), and
 * lights under a parent with zero scale.
 *
 * The light group applies no scale of its own (Viewport.tsx LightNode), so
 * only the parents' transforms enter. A light inside a scene that is shown
 * through a scene instance is aimed in its own scene's frame.
 */
import { localTRS, multiply, trsToMat4, type Mat4 } from './trs.js';

/** The migration whose presence in an archive's manifest means its rows
 *  already use rotation-aimed lights. */
export const LIGHT_AIM_MIGRATION = '070_light_aim.ts';

export interface AimNode {
  kind: string;
  /** The parsed `components` bag. */
  components: Record<string, unknown>;
  parentId: string | null;
  boneAttachment?: string | null;
}

export type AimOutcome =
  /** Rotated to aim where it used to. */
  | 'aimed'
  /** Not a directional or spot light with no rotation: left alone. */
  | 'skip'
  /** Its aim point is where the light sits. Kept. */
  | 'origin'
  /** Attached to a bone, or under a bone-attached parent. Kept. */
  | 'bone'
  /** A parent has zero scale; no rotation can aim it. Kept. */
  | 'degenerate';

export interface AimCounts {
  aimed: number;
  origin: number;
  bone: number;
  degenerate: number;
}

const EPS = 1e-9;

const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;

/** A directional or spot light whose rotation is identity (or missing). */
export function isUnrotatedAimedLight(node: AimNode): boolean {
  if (node.kind !== 'light') return false;
  const light = node.components.light as { lightType?: unknown } | undefined;
  if (light?.lightType !== 'directional' && light?.lightType !== 'spot')
    return false;
  const t = (node.components.transform ?? {}) as Record<string, unknown>;
  return num(t.rx) === 0 && num(t.ry) === 0 && num(t.rz) === 0;
}

/**
 * The XYZ Euler rotation (rz = 0) that turns local -Z onto `v`. With three.js's
 * XYZ order local -Z maps to (-sin ry, cos ry·sin rx, -cos ry·cos rx). Null
 * for a zero vector.
 */
export function rotationToward(
  vx: number,
  vy: number,
  vz: number
): { rx: number; ry: number; rz: number } | null {
  const len = Math.hypot(vx, vy, vz);
  if (len < EPS) return null;
  const x = vx / len;
  const y = vy / len;
  const z = vz / len;
  const ry = Math.asin(Math.max(-1, Math.min(1, -x)));
  // Straight along ±X: rx doesn't matter; keep it 0 rather than atan2(0, -0) = π.
  const rx = Math.abs(y) < EPS && Math.abs(z) < EPS ? 0 : Math.atan2(y, -z);
  return { rx, ry, rz: 0 };
}

/** M · p for a point (column-major 4x4). */
function transformPoint(m: Mat4, p: [number, number, number]) {
  const [x, y, z] = p;
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ] as [number, number, number];
}

/** Solve L · v = d for the 3x3 linear part L of `m`; null when singular. */
function solveLinear(
  m: Mat4,
  d: [number, number, number]
): [number, number, number] | null {
  const a = m[0],
    b = m[4],
    c = m[8];
  const e = m[1],
    f = m[5],
    g = m[9];
  const h = m[2],
    i = m[6],
    j = m[10];
  const det = a * (f * j - g * i) - b * (e * j - g * h) + c * (e * i - f * h);
  if (Math.abs(det) < EPS) return null;
  const inv = [
    (f * j - g * i) / det,
    (c * i - b * j) / det,
    (b * g - c * f) / det,
    (g * h - e * j) / det,
    (a * j - c * h) / det,
    (c * e - a * g) / det,
    (e * i - f * h) / det,
    (b * h - a * i) / det,
    (a * f - b * e) / det,
  ];
  return [
    inv[0] * d[0] + inv[1] * d[1] + inv[2] * d[2],
    inv[3] * d[0] + inv[4] * d[1] + inv[5] * d[2],
    inv[6] * d[0] + inv[7] * d[1] + inv[8] * d[2],
  ];
}

/**
 * The rotation to give `nodeId` so it aims where it did before rotation
 * counted, or why it is kept. `get` resolves a node by id (the light and its
 * ancestors).
 */
export function legacyLightAim(
  nodeId: string,
  get: (id: string) => AimNode | undefined
): { outcome: AimOutcome; rotation?: { rx: number; ry: number; rz: number } } {
  const node = get(nodeId);
  if (!node || !isUnrotatedAimedLight(node)) return { outcome: 'skip' };
  if (node.boneAttachment) return { outcome: 'bone' };

  // Parent world matrix: root · … · parent.
  let parentWorld: Mat4 = trsToMat4(localTRS({}));
  const seen = new Set<string>([nodeId]);
  for (let id = node.parentId; id && !seen.has(id); ) {
    seen.add(id);
    const p = get(id);
    if (!p) break;
    if (p.boneAttachment) return { outcome: 'bone' };
    parentWorld = multiply(trsToMat4(localTRS(p.components)), parentWorld);
    id = p.parentId;
  }

  const t = localTRS(node.components);
  const here = transformPoint(parentWorld, [t.x, t.y, t.z]);
  const old = transformPoint(parentWorld, [t.x, t.y + 1, t.z]);
  const type = (node.components.light as { lightType?: string }).lightType;
  let d: [number, number, number] = [-old[0], -old[1], -old[2]];
  if (type === 'spot' && Math.hypot(...here) >= EPS)
    d = [-here[0], -here[1], -here[2]];
  if (Math.hypot(...d) < EPS) return { outcome: 'origin' };

  const local = solveLinear(parentWorld, d);
  if (!local) return { outcome: 'degenerate' };
  const rotation = rotationToward(...local);
  if (!rotation) return { outcome: 'degenerate' };
  return { outcome: 'aimed', rotation };
}

/** `components` with its transform's rotation replaced. A missing transform
 *  gets the editor's defaults. */
export function withRotation(
  components: Record<string, unknown>,
  r: { rx: number; ry: number; rz: number }
): Record<string, unknown> {
  const t = (components.transform ?? {
    type: 'transform',
    x: 0,
    y: 0,
    z: 0,
    sx: 1,
    sy: 1,
    sz: 1,
  }) as Record<string, unknown>;
  return { ...components, transform: { ...t, ...r } };
}

/**
 * Rewrite every listed node that needs it. `set` receives the new components
 * of each aimed light; the counts say what was kept.
 */
export function rewriteLegacyLights(
  ids: Iterable<string>,
  get: (id: string) => AimNode | undefined,
  set: (id: string, components: Record<string, unknown>) => void
): AimCounts {
  const counts: AimCounts = { aimed: 0, origin: 0, bone: 0, degenerate: 0 };
  for (const id of ids) {
    const { outcome, rotation } = legacyLightAim(id, get);
    if (outcome === 'skip') continue;
    counts[outcome]++;
    if (outcome === 'aimed')
      set(id, withRotation(get(id)!.components, rotation!));
  }
  return counts;
}

/** Parse a stored `components` column; malformed or empty → {}. */
export function parseComponents(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  try {
    const v = JSON.parse(typeof raw === 'string' && raw ? raw : '{}');
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
