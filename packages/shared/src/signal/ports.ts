/** The `Event<T>` push wrapper and the port type map (`SignalTypeMap`).
 *  Re-exported from `signal.ts`. */
import type { VRMBoneName } from './bones.js';
import type { Quaternion } from './quaternion.js';
import type {
  BlendshapeInterceptorFrame,
  Blendshapes,
  BoneRotations,
  InterceptorFrame,
  NormalizedPose,
  PoseFrame,
} from './pose.js';

// ──────────────────────────────────────────────────────────────────────────────
// Event<T> — push signal wrapper
// ──────────────────────────────────────────────────────────────────────────────

export interface Event<T> {
  readonly payload: T;
  readonly timestamp: number;
}

export function mkEvent<T>(payload: T, timestamp = Date.now()): Event<T> {
  return { payload, timestamp };
}

// ──────────────────────────────────────────────────────────────────────────────
// Signal type system — port types and connection safety
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Per-bone tracking confidence in [0, 1], keyed by VRM bone name. A bone absent from the map
 * counts as fully confident. Produced by converters alongside their pose (e.g. from landmark
 * visibility) and consumed by `pose_smooth`.
 */
export type BoneConfidence = Partial<Record<VRMBoneName, number>>;

export interface SignalTypeMap {
  BoneRotations: BoneRotations;
  NormalizedPose: NormalizedPose;
  Blendshapes: Blendshapes;
  /** Raw ARKit 52-shape weights before any VRM expression mapping. */
  ArkitBlendshapes: Blendshapes;
  PoseFrame: PoseFrame;
  Float: number;
  Bool: boolean;
  Trigger: void;
  /** General-purpose string value (IDs, names). */
  String: string;
  /** A component's full config JSON, pulled as a value. */
  BehaviorConfig: Record<string, unknown>;
  /**
   * Reference to a scene NODE — carried as the node's bare id string at runtime.
   * The narrow counterpart of `SceneEntity` (a `SceneNode` is assignable to a
   * `SceneEntity` input, but not vice versa). See `isAssignable`.
   */
  SceneNode: string;
  /** Reference to a compose LAYER — its bare id string at runtime. Narrow
   *  counterpart of `SceneEntity`, like `SceneNode`. */
  ComposeLayer: string;
  /** ARKit→target mapping table: shape name → [(targetName, weight), ...] */
  MappingTable: Record<string, [string, number][]> | null;
  /** Opaque token passed through the pose interceptor chain. */
  InterceptorFrame: InterceptorFrame;
  /** Opaque token passed through the blendshape interceptor chain. */
  BlendshapeInterceptorFrame: BlendshapeInterceptorFrame;
  /** A single unit quaternion rotation. */
  Quaternion: Quaternion;
  /**
   * One frame of stylized-tracking drivers — the low-dimensional performance
   * summary (head/body orientation, arm height, energy) that the `pose_stylizer`
   * behavior fans back out across the whole body. See `style_rig.ts`.
   */
  StyleDrivers: import('../style_rig.js').StyleDrivers;
  /** Wildcard — compatible with any other type for generic nodes. */
  Any: unknown;
  /** Raw MediaPipe landmark array (face=478, hand=21, pose=33 points). */
  LandmarkList: Array<{ x: number; y: number; z: number; visibility?: number }>;
  /** IK end-effector targets for a single frame, ready for frontend solve. */
  IkTargets: import('../types.js').IkTargetFrame;
  /** Per-bone tracking confidence — see `BoneConfidence`. */
  BoneConfidence: BoneConfidence;
  /**
   * Reference to a configured overlive login account (Twitch / StreamElements).
   * Carried as the account row id string at runtime; the frontend port editor
   * renders a dropdown of the project's accounts when nothing is wired in.
   */
  Account: string;
  /**
   * Payload emitted by `spawn_clip`. Carries the id of the spawned copy (the
   * `spawn` document's id, in both fields: the clip that runs on the copy is
   * its source's, and the spawn is that run), plus which kind of entity was
   * spawned. `set_*_param` nodes accept a
   * `Event<SpawnRef>` on a `spawnRef` input to retarget the call to the
   * tmp entity for that fire. See dev-notes/modules/spawn.md.
   */
  SpawnRef: {
    tmpNodeId: string;
    tmpClipId: string;
    kind: 'scene_node' | 'compose_layer';
  };
  /**
   * Reference to a scene entity — EITHER a scene node or a compose layer —
   * carried as that entity's bare id string at runtime (ids are unique across
   * both, so the kind isn't needed at runtime). The generic supertype: a
   * `SceneNode` or `ComposeLayer` output is assignable into a `SceneEntity`
   * input (see `isAssignable`). Used as the `scope` input on `set_data` to target
   * which consumer a published field-set is visible to (the consumer listens on
   * its own id). The port editor renders a node/layer dropdown when nothing is
   * wired in.
   */
  SceneEntity: string;
}

export type SignalTypeName = keyof SignalTypeMap;
