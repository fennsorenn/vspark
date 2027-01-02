/**
 * A scene node's resolved transform: the saved transform with its live overlay,
 * a track clip's override and a graph's runtime override folded on top
 * (clip > runtime > base, via {@link compositeScalars}). The 3D renderer's
 * `useTransformWithOverride` resolves each node this way and nests it in its
 * parents' groups; {@link nodeWorldMatrix} composes the same chain outside
 * React (e.g. to place something relative to a camera's world pose).
 */
import * as THREE from 'three';
import { compositeScalars, type ScalarLayer } from '../../compositor';
import type { NodeTransformOverride } from '../../store/overridesStore';
import type { RuntimeOverrideMap, StageObject } from '../../store/editorTypes';
import { useOverridesStore } from '../../store/overridesStore';
import { sceneNodesNow } from '../../mesh/nodes';
import { runtimeOverridesNow } from '../../mesh/runtime';
import { parentIdOf } from '../../mesh/tree';

export interface Transform {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  /** Uniform descendant-mesh opacity (1 = fully opaque). Persisted on
   *  components.transform; applied per-frame by useApplyMeshFlags. */
  opacity: number;
  /** Whether this node's descendant meshes cast shadows. Only has a visible
   *  effect when the active camera has shadows enabled. Default true. */
  castShadow: boolean;
  /** Whether this node's descendant meshes receive shadows. Default true. */
  receiveShadow: boolean;
}

export function getTransform(
  node: StageObject,
  transform: Record<string, unknown> | undefined = node.components
    ?.transform as Record<string, unknown> | undefined
): Transform {
  const t = transform as Partial<Transform> | undefined;
  return {
    x: t?.x ?? 0,
    y: t?.y ?? 0,
    z: t?.z ?? 0,
    rx: t?.rx ?? 0,
    ry: t?.ry ?? 0,
    rz: t?.rz ?? 0,
    sx: t?.sx ?? 1,
    sy: t?.sy ?? 1,
    sz: t?.sz ?? 1,
    opacity: t?.opacity ?? 1,
    castShadow: t?.castShadow ?? true,
    receiveShadow: t?.receiveShadow ?? true,
  };
}

/** Fold a track-clip override and a runtime override over a base transform.
 *  Per field: track-clip override > runtime override > base. */
export function resolveTransform(
  base: Transform,
  clipOverride: NodeTransformOverride | undefined,
  runtimeOverride: RuntimeOverrideMap | undefined
): Transform {
  if (!clipOverride && !runtimeOverride) return base;
  // Base + both override layers keyed by paramPath, folded low → high.
  const baseMap = {
    'position.x': base.x,
    'position.y': base.y,
    'position.z': base.z,
    'rotation.x': base.rx,
    'rotation.y': base.ry,
    'rotation.z': base.rz,
    'scale.x': base.sx,
    'scale.y': base.sy,
    'scale.z': base.sz,
    opacity: base.opacity,
  };
  const clipLayer: ScalarLayer = clipOverride
    ? {
        'position.x': clipOverride.position?.x,
        'position.y': clipOverride.position?.y,
        'position.z': clipOverride.position?.z,
        'rotation.x': clipOverride.rotation?.x,
        'rotation.y': clipOverride.rotation?.y,
        'rotation.z': clipOverride.rotation?.z,
        'scale.x': clipOverride.scale?.x,
        'scale.y': clipOverride.scale?.y,
        'scale.z': clipOverride.scale?.z,
        opacity: clipOverride.opacity,
      }
    : undefined;
  const r = compositeScalars(baseMap, [
    runtimeOverride as ScalarLayer,
    clipLayer,
  ]);
  return {
    ...base,
    x: r['position.x'],
    y: r['position.y'],
    z: r['position.z'],
    rx: r['rotation.x'],
    ry: r['rotation.y'],
    rz: r['rotation.z'],
    sx: r['scale.x'],
    sy: r['scale.y'],
    sz: r['scale.z'],
    opacity: r.opacity,
  };
}

/** The overrides that apply to one node right now. */
export interface NodeOverrides {
  clip?: NodeTransformOverride;
  runtime?: RuntimeOverrideMap;
}

/**
 * A node's world matrix: its resolved transform composed under each ancestor's
 * resolved transform (the chain of parents, the nesting the 3D renderer uses).
 * With `ownScale: false` the node's own scale is left out — output cameras
 * render from their position and rotation only.
 *
 * Not covered: a bone-attached ancestor is treated as a child of its avatar's
 * transform (the bone pose is only known to the renderer).
 */
export function nodeWorldMatrix(
  nodeId: string,
  nodes: readonly StageObject[],
  overridesOf: (id: string) => NodeOverrides,
  { ownScale = true }: { ownScale?: boolean } = {}
): THREE.Matrix4 {
  const byId = new Map(nodes.map((n) => [n.id, n] as const));
  const out = new THREE.Matrix4();
  const seen = new Set<string>();
  let cur = byId.get(nodeId);
  let first = true;
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler();
  const local = new THREE.Matrix4();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const ov = overridesOf(cur.id);
    const t = resolveTransform(getTransform(cur), ov.clip, ov.runtime);
    pos.set(t.x, t.y, t.z);
    quat.setFromEuler(euler.set(t.rx, t.ry, t.rz, 'XYZ'));
    if (first && !ownScale) scl.set(1, 1, 1);
    else scl.set(t.sx, t.sy, t.sz);
    local.compose(pos, quat, scl);
    out.premultiply(local);
    first = false;
    cur = byId.get(parentIdOf(cur));
  }
  return out;
}

/** {@link nodeWorldMatrix} from the current replica, live overlays, track-clip
 *  overrides and runtime overrides (outside React). */
export function nodeWorldMatrixNow(
  nodeId: string,
  opts?: { ownScale?: boolean }
): THREE.Matrix4 {
  const clips = useOverridesStore.getState().nodeTransformOverrides;
  return nodeWorldMatrix(
    nodeId,
    sceneNodesNow(),
    (id) => ({
      clip: clips[id],
      runtime: runtimeOverridesNow('scene_node', id),
    }),
    opts
  );
}
