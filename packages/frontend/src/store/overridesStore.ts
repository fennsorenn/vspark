import { create } from 'zustand';

/** Per-node ephemeral transform overrides produced by the track-clip evaluator.
 *  Never persisted; cleared each frame the evaluator decides to stop driving a param.
 *  Read by Viewport.tsx inside an existing useFrame and applied directly to Three.js objects. */
export interface NodeTransformOverride {
  position?: { x?: number; y?: number; z?: number };
  rotation?: { x?: number; y?: number; z?: number };
  scale?: { x?: number; y?: number; z?: number };
  /** Uniform descendant-mesh opacity (applied by the viewport's per-frame
   *  material walk). 1 = fully opaque; <1 forces material.transparent = true. */
  opacity?: number;
}

/** Per-compose-layer ephemeral DOM-space overrides produced by the evaluator. */
export interface ComposeLayerOverride {
  x?: number;
  y?: number;
  rotation?: number;
  width?: number;
  height?: number;
  opacity?: number;
}

/** The track-clip evaluator's ephemeral overrides, and the params the user
 *  took over from it. */
export interface OverridesState {
  /** clipId → active playback anchor */
  /** nodeId → ephemeral transform override produced by the evaluator (never persisted) */
  nodeTransformOverrides: Record<string, NodeTransformOverride>;
  /** composeLayerId → ephemeral DOM-space override produced by the evaluator */
  composeLayerOverrides: Record<string, ComposeLayerOverride>;
  /** Per-(target, param) suppression set: while a key is present, the evaluator
   *  must NOT apply that lane's value as an override, and the existing override
   *  slot for it should be cleared. Set when the user edits a numeric input on
   *  a driven param; cleared when the clip is triggered / paused / scrubbed
   *  (any track_clip_started or track_clip_paused WS arrival), at which point
   *  the override is re-asserted on the next evaluator tick.
   *  Key format: `${targetKind}:${targetId}:${paramPath}` */
  suppressedOverrides: Set<string>;
  /** Bulk replace (used by playback snapshot on (re)connect). */
  setNodeTransformOverride: (
    nodeId: string,
    override: NodeTransformOverride | null
  ) => void;
  setComposeLayerOverride: (
    layerId: string,
    override: ComposeLayerOverride | null
  ) => void;
  /** Mark a (target, param) as user-edited so the evaluator stops overwriting it
   *  until the next clip event. `paramPath` matches the lane's param path. */
  suppressOverride: (
    targetKind: 'scene_node' | 'compose_layer',
    targetId: string,
    paramPath: string
  ) => void;
  /** Drop all suppressions — called when a clip is triggered / paused / scrubbed. */
  clearOverrideSuppressions: () => void;
}

export const useOverridesStore = create<OverridesState>((set) => ({
  nodeTransformOverrides: {},
  composeLayerOverrides: {},
  suppressedOverrides: new Set<string>(),
  setNodeTransformOverride: (nodeId, override) =>
    set((s) => {
      const next = { ...s.nodeTransformOverrides };
      if (override == null) delete next[nodeId];
      else next[nodeId] = override;
      return { nodeTransformOverrides: next };
    }),
  suppressOverride: (targetKind, targetId, paramPath) =>
    set((s) => {
      const key = `${targetKind}:${targetId}:${paramPath}`;
      if (s.suppressedOverrides.has(key)) return {};
      const next = new Set(s.suppressedOverrides);
      next.add(key);
      return { suppressedOverrides: next };
    }),
  clearOverrideSuppressions: () =>
    set((s) =>
      s.suppressedOverrides.size === 0
        ? {}
        : { suppressedOverrides: new Set<string>() }
    ),
  setComposeLayerOverride: (layerId, override) =>
    set((s) => {
      const next = { ...s.composeLayerOverrides };
      if (override == null) delete next[layerId];
      else next[layerId] = override;
      return { composeLayerOverrides: next };
    }),
}));
