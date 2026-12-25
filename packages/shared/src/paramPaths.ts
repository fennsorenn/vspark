/**
 * Registry of paramPaths that can be addressed for runtime mutation.
 *
 * Consumed by:
 *   - Track-clip lane validation (only Float paths are animatable).
 *   - The `set_*_param` signal-graph nodes — to validate the path and resolve
 *     the expected value type at fire time.
 *   - The runtime-overrides bus — to coerce / route incoming values.
 *
 * This is the single source of truth. When adding a new animatable or
 * graph-mutatable parameter, register it here and the rest of the system
 * (clip evaluator, set_*_param nodes, override bus) follows.
 *
 * Paths use dotted form (e.g. "position.x", "text.content"). A path may be
 * applicable only to a subset of node/layer kinds — see `kinds`.
 */

import { getPath } from './composites.js';

export type ParamTargetKind = 'scene_node' | 'compose_layer';
export type ParamValueType = 'Float' | 'String' | 'Bool';

export interface ParamPathSpec {
  /** Conceptual dotted path used in lanes, set-param calls, and override keys. */
  path: string;
  /** The saved field this path stands for, as a path into the entity's
   *  document — where a set-param node's `persist` writes the value. */
  docPath: string;
  /** The saved field holds the opposite boolean (`visible` ↔ `hidden`). */
  invert?: true;
  /** Scalar type carried over the wire. */
  type: ParamValueType;
  /** Default value when neither override nor stored value is present. */
  defaultValue: number | string | boolean;
  /** Float only: the range the value is clamped to when a graph sets it —
   *  the same range the renderer applies to the live value, so a persisted
   *  value matches what was shown. Absent = unbounded on that side. */
  min?: number;
  max?: number;
  /** If true, eligible for track-clip lane targeting (only Float). */
  animatable: boolean;
  /**
   * Node/layer kinds this path applies to. Empty = applies to all kinds of
   * the given target kind.
   */
  kinds?: readonly string[];
}

const SCENE_NODE_PARAM_PATHS: readonly ParamPathSpec[] = [
  // Transform: existing animatable scalars.
  {
    path: 'position.x',
    docPath: 'components.transform.x',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  },
  {
    path: 'position.y',
    docPath: 'components.transform.y',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  },
  {
    path: 'position.z',
    docPath: 'components.transform.z',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  },
  {
    path: 'rotation.x',
    docPath: 'components.transform.rx',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  },
  {
    path: 'rotation.y',
    docPath: 'components.transform.ry',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  },
  {
    path: 'rotation.z',
    docPath: 'components.transform.rz',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  },
  {
    path: 'scale.x',
    docPath: 'components.transform.sx',
    type: 'Float',
    defaultValue: 1,
    animatable: true,
  },
  {
    path: 'scale.y',
    docPath: 'components.transform.sy',
    type: 'Float',
    defaultValue: 1,
    animatable: true,
  },
  {
    path: 'scale.z',
    docPath: 'components.transform.sz',
    type: 'Float',
    defaultValue: 1,
    animatable: true,
  },
  // New: uniform mesh opacity walked across descendant materials.
  {
    path: 'opacity',
    docPath: 'components.transform.opacity',
    type: 'Float',
    defaultValue: 1,
    min: 0,
    max: 1,
    animatable: true,
  },
  // Runtime visibility toggle (graph-driven show/hide). A runtime-only override
  // layered over the persisted per-node `hidden` flag — it does not rewrite the
  // saved scene. Not animatable (boolean).
  {
    path: 'visible',
    docPath: 'hidden',
    invert: true,
    type: 'Bool',
    defaultValue: true,
    animatable: false,
  },
  // New: text content for the text scene-node kinds.
  {
    path: 'text.content',
    docPath: 'components.text.content',
    type: 'String',
    defaultValue: '',
    animatable: false,
    kinds: ['text_troika', 'text_canvas'],
  },
  // A light's colour and brightness, set by graphs (a colour from the
  // default colour set, user decision 2026-12-22). Runtime-only like
  // `visible`: the saved light keeps its own. Not animatable by clips yet.
  {
    path: 'light.color',
    docPath: 'components.light.color',
    type: 'String',
    defaultValue: '#ffffff',
    animatable: false,
    kinds: ['light'],
  },
  {
    path: 'light.intensity',
    docPath: 'components.light.intensity',
    type: 'Float',
    defaultValue: 1,
    min: 0,
    animatable: false,
    kinds: ['light'],
  },
] as const;

const COMPOSE_LAYER_PARAM_PATHS: readonly ParamPathSpec[] = [
  // Layout: existing animatable scalars.
  { path: 'x', docPath: 'x', type: 'Float', defaultValue: 0, animatable: true },
  { path: 'y', docPath: 'y', type: 'Float', defaultValue: 0, animatable: true },
  {
    path: 'rotation',
    docPath: 'rotation',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  },
  // New: dimension overrides + opacity (opacity was already in config; now first-class).
  {
    path: 'width',
    docPath: 'width',
    type: 'Float',
    defaultValue: 100,
    animatable: true,
  },
  {
    path: 'height',
    docPath: 'height',
    type: 'Float',
    defaultValue: 100,
    animatable: true,
  },
  {
    path: 'opacity',
    docPath: 'config.opacity',
    type: 'Float',
    defaultValue: 1,
    min: 0,
    max: 1,
    animatable: true,
  },
  // Runtime visibility toggle (graph-driven show/hide), layered over the
  // persisted `visible` field. Not animatable (boolean).
  {
    path: 'visible',
    docPath: 'visible',
    type: 'Bool',
    defaultValue: true,
    animatable: false,
  },
  // New: text content for the text compose-layer kind.
  {
    path: 'text.content',
    docPath: 'config.content',
    type: 'String',
    defaultValue: '',
    animatable: false,
    kinds: ['text'],
  },
] as const;

const REGISTRY: Record<ParamTargetKind, ReadonlyMap<string, ParamPathSpec>> = {
  scene_node: new Map(SCENE_NODE_PARAM_PATHS.map((s) => [s.path, s])),
  compose_layer: new Map(COMPOSE_LAYER_PARAM_PATHS.map((s) => [s.path, s])),
};

/** Look up a paramPath spec. Returns undefined if the path is not registered
 *  for the given target kind. */
export function getParamPathSpec(
  targetKind: ParamTargetKind,
  paramPath: string
): ParamPathSpec | undefined {
  // Own-key check: an unchecked kind from a request body ('constructor',
  // 'toString', …) would otherwise reach an Object.prototype member.
  return Object.prototype.hasOwnProperty.call(REGISTRY, targetKind)
    ? REGISTRY[targetKind].get(paramPath)
    : undefined;
}

/** Convenience: is this path valid for the given target kind, and (optionally)
 *  for the given node/layer kind? */
export function isParamPathValid(
  targetKind: ParamTargetKind,
  paramPath: string,
  entityKind?: string
): boolean {
  const spec = getParamPathSpec(targetKind, paramPath);
  if (!spec) return false;
  if (spec.kinds && entityKind != null && !spec.kinds.includes(entityKind))
    return false;
  return true;
}

/** All paths that may be used as track-clip lanes (Float + animatable). */
export function listAnimatableParamPaths(
  targetKind: ParamTargetKind
): readonly ParamPathSpec[] {
  const out: ParamPathSpec[] = [];
  for (const spec of REGISTRY[targetKind].values()) {
    if (spec.animatable && spec.type === 'Float') out.push(spec);
  }
  return out;
}

/** All registered paths for a target kind (irrespective of animatability). */
export function listAllParamPaths(
  targetKind: ParamTargetKind
): readonly ParamPathSpec[] {
  return Array.from(REGISTRY[targetKind].values());
}

/** The paths a target can take: every one of `targetKind`, or — with
 *  `entityKind` (a node's / layer's kind) — only those that apply to it. */
export function paramPathsFor(
  targetKind: ParamTargetKind,
  entityKind?: string | null
): readonly ParamPathSpec[] {
  const all = listAllParamPaths(targetKind);
  if (entityKind == null) return all;
  return all.filter((s) => !s.kinds || s.kinds.includes(entityKind));
}

/** The value a Float path has on `entity` before any lane or override acts:
 *  the number at the path's `docPath` in the entity's document (or record —
 *  same shape), else the spec's `defaultValue`, else 0. A new track-clip lane
 *  starts from this, so an empty lane leaves the target where it is and, in
 *  relative mode, its keyframes are offsets from the value the lane was made
 *  at — the same as a lane the recorder creates. */
export function paramBaseValue(
  targetKind: ParamTargetKind,
  paramPath: string,
  entity?: unknown
): number {
  const spec = getParamPathSpec(targetKind, paramPath);
  if (!spec) return 0;
  const v = getPath(entity, spec.docPath);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return typeof spec.defaultValue === 'number' ? spec.defaultValue : 0;
}

/** Coerce an arbitrary JS value to the path's declared scalar type, and
 *  clamp a Float into the spec's `min`/`max`. Returns null when coercion is impossible (caller decides whether to log /
 *  reject the fire). */
export function coerceParamValue(
  spec: ParamPathSpec,
  value: unknown
): number | string | boolean | null {
  switch (spec.type) {
    case 'Float': {
      let n: number | null = null;
      if (typeof value === 'number') n = value;
      else if (typeof value === 'string') n = Number(value);
      else if (typeof value === 'boolean') n = value ? 1 : 0;
      if (n == null || !Number.isFinite(n)) return null;
      if (spec.min != null && n < spec.min) n = spec.min;
      if (spec.max != null && n > spec.max) n = spec.max;
      return n;
    }
    case 'String': {
      if (typeof value === 'string') return value;
      if (typeof value === 'number' || typeof value === 'boolean')
        return String(value);
      return null;
    }
    case 'Bool': {
      if (typeof value === 'boolean') return value;
      if (typeof value === 'number') return value !== 0;
      if (typeof value === 'string')
        return value === 'true' || value === '1' || value === 'yes';
      return null;
    }
  }
}
