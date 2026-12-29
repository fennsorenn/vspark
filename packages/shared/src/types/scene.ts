/** Scene nodes, their components and properties, scenes and projects.
 *  Re-exported from `types.ts`. */

// Core identity types
export type NodeKind =
  | 'scene'
  | 'scene_instance'
  | 'avatar'
  | 'model'
  | 'light'
  | 'camera'
  | 'trigger'
  | 'particle'
  | 'sfx'
  | 'fx'
  | 'prop'
  | 'godray_caster'
  | 'billboard'
  | 'video'
  | 'audio'
  | 'group'
  | 'text_troika'
  | 'text_canvas'
  | 'feed'
  | 'live2d';

// Animation tracking: tracks which clip is playing and when it started
export interface AnimationState {
  clipId: string;
  startedAt: number; // performance.now() timestamp
}

// A component carries animation state per node
export interface AnimationComponent {
  kind: 'animation';
  state: AnimationState | null;
}

export interface TransformComponent {
  kind: 'transform';
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

export interface VisibilityComponent {
  kind: 'visibility';
  visible: boolean;
}

export type Component =
  | AnimationComponent
  | TransformComponent
  | VisibilityComponent;

/** Per-node free-form properties stored in the `scene_nodes.properties` JSON column.
 *  Kind-specific fields are namespaced on this object; readers should treat unknown
 *  keys as opaque so different node kinds can carry their own settings. */
export interface SceneNodeProperties {
  /** Seconds to ramp between override and additive when the broadcast bus flips
   *  blend modes for this avatar. Applies to VRM avatar nodes. Default 0.5. */
  blendTransitionTime?: number;
  /** Seconds a tracking dropout is tolerated before the avatar is considered
   *  untracked and falls back to its idle animation. Paired with
   *  `blendTransitionTime`: this is *when* the transition starts, that is how
   *  fast it runs. Every tracking source on the node (vmc_receiver,
   *  mediapipe_tracker) honours it, so the avatar cannot hold two conflicting
   *  windows. Applies to VRM avatar nodes. Default 2.
   *  Moved here from the per-behavior config in migration 035. */
  trackingGracePeriod?: number;
  /** Resting expression weights (VRM expression preset name → 0..1) applied to
   *  the avatar every frame as a baseline. Live blendshape broadcasts (VMC,
   *  lipsync, tracking) override them per-key. Applies to VRM avatar nodes. */
  defaultExpressions?: Record<string, number>;
  /** Broadcast Bus tick rate in Hz. Applies to kind='scene' nodes. Default 60. */
  broadcastTickHz?: number;
  /** References another kind='scene' node. Applies to kind='scene_instance' nodes. */
  sourceSceneId?: string;
  /** Motion filter for broadcast (tracking) bone rotations on the frontend:
   *  interpolation between samples, optional jitter smoothing and spring, in
   *  one pass. Applies to VRM avatar nodes. Default: preset 'minimal'. Replaced
   *  `poseDynamics` (snappiness on top of a fixed One Euro filter), 2026-11-23. */
  poseFilter?: PoseFilter;
  /** Synthesize forearm twist bones when the model lacks them, so wrist
   *  pronation spreads along the forearm instead of pinching at the elbow.
   *  Models with their own twist bones are driven automatically regardless.
   *  Applies to VRM avatar nodes. Default false. */
  forceTwistBone?: boolean;
  /** When synthesizing forearm twist bones, keep their weight off loose sleeve /
   *  cuff geometry: twist weight is retained only on mesh reachable from the
   *  hand through connected twist-weighted vertices. Applies to VRM avatar
   *  nodes. Default false. */
  excludeSleeves?: boolean;
  /** Tracking Mix: per-source influence weights on each bone / blendshape,
   *  plus the order tracking sources are composed in. Absent weights are 1
   *  (legacy stacking). The backend bus applies the tracking-source weights;
   *  the frontend applies the `animation` weights. Replaced the per-section
   *  `poseSource` ("partial tracking", migration 044). See
   *  `@vspark/shared/trackingMix`. Applies to VRM avatar nodes. */
  trackingMix?: TrackingMix;
  /** Locked (any node kind): it can't be picked or dragged in a compose
   *  camera view and gets no transform gizmo in the Stage viewport; it can
   *  still be selected in the tree and edited in Properties. Mirrors the
   *  compose layer lock (`config.locked`). Default false. */
  locked?: boolean;
}

/** One source's weights in a Tracking Mix. Key = VRM bone / blendshape name,
 *  value 0..2. Absent = 1. */
export interface TrackingMixSource {
  bones?: Partial<Record<import('../signal.js').VRMBoneName, number>>;
  blendshapes?: Record<string, number>;
}

/** Per-avatar tracking composition. `sources` is keyed by behavior id, or the
 *  reserved key `'animation'` for the frontend animation layer. `order` lists
 *  tracking-source behavior ids, first applied first; unlisted sources follow
 *  by their legacy bus priority. */
export interface TrackingMix {
  order?: string[];
  sources?: Record<string, TrackingMixSource>;
}

/** Per-avatar motion filter for broadcast pose (frontend `poseFilter.ts`). A
 *  preset other than 'custom' brings its own parameter values; the stored
 *  numbers apply with 'custom'. */
export interface PoseFilter {
  preset: 'minimal' | 'smooth' | 'springy' | 'custom';
  /** 0 = interpolation only … 1 = heavy smoothing at rest. */
  smoothing?: number;
  /** Follow-frequency increase per rad/s of movement speed. */
  adaptation?: number;
  /** Damping ratio ζ: <1 overshoots, 1 critical, >1 sluggish. */
  damping?: number;
  /** Response r: 0 none, >0 anticipation, <0 wind-up. */
  response?: number;
}

// A node in a scene tree
export interface StageObject {
  id: string;
  projectId: string;
  rootSceneNodeId: string;
  parentId: string | null;
  /** The bone of its parent (an avatar or a rigged model) this node is
   *  pinned to: a VRM humanoid bone name (`leftHand`), or `raw:<name>` for a
   *  bone by the rig's own name (frontend rig/humanoidRigMap.ts). */
  boneAttachment: string | null;
  name: string;
  kind: NodeKind;
  filePath: string | null; // local path to asset file
  components: Record<string, Component>;
  properties: SceneNodeProperties;
  createdAt: string;
  updatedAt: string;
}

/** Per-scene runtime parameters that live in the scene node's `properties` JSON column. */
export interface SceneRuntimeSettings {
  /** Broadcast Bus tick rate in Hz. Defaults to 60. */
  broadcastTickHz?: number;
}

/** How the frontend should composite a broadcast pose against the active animation clip. */
export type AnimationBlendMode = 'override' | 'additive';

export interface Scene {
  id: string;
  projectId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  runtimeSettings: SceneRuntimeSettings;
  nodes: StageObject[];
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  scenes: Scene[];
}
