import type { ClipPlaybackDoc } from '@vspark/shared/clipPlayback';

/** One entry on an avatar's animation timeline (a scheduled_animation doc). */
export interface ScheduledAnimation {
  id: string;
  avatarNodeId: string;
  clipId: string;
  /** Clock-anchored start time (ms). Translated to this client's clock. */
  startEpoch: number;
  speed: number;
  loop: boolean;
  /** A repeating queue's first pass start (ms, clock-anchored like
   *  startEpoch); null/absent for an entry that plays once. */
  cycleStart?: number | null;
  /** Length of one pass of a repeating queue (ms); the entry starts again
   *  every cycleMs. Null/absent without a cycle. */
  cycleMs?: number | null;
}

/** A track clip's transport state (a clip_playback doc), keyed by clip id.
 *
 *  The playhead is DERIVED, not stored: while playing it is
 *  `(now - startEpoch) * speed / 1000`, and while paused it is `pausedAtT`.
 *  Nothing streams evaluated frames — every peer holds the clip and this, and
 *  evaluates for itself (principle 1 in dev-notes/modules/mesh.md).
 *
 *  `state: 'stopped'` is a real entry, not an absent one; a clip that has never
 *  been played simply has no entry at all. */
export type ClipPlayback = ClipPlaybackDoc;

/** A content-addressed animation clip (an animation_clip doc). The avatar
 *  animation driver resolves a timeline/idle `clipId` to its source asset URL
 *  (already localized per-server) and authored `duration`. Fed from the mesh
 *  replica, keyed by clip id. */
export interface AnimationClipMeta {
  id: string;
  sourceNodeId: string;
  sourceFilePath: string;
  duration: number;
}

/** Backend output-window runtime state (mirrors the backend's OutputRuntimeStatus). */
export type OutputWindowStatus =
  | { state: 'idle' }
  | { state: 'downloading'; progress: number }
  | { state: 'ready' }
  | { state: 'error'; message: string }
  | { state: 'unavailable' };

/** Runtime overrides driven by signal-graph nodes (set_*_param, set_text, etc.).
 *  Parallel to the track-clip override slices above; keyed by paramPath (e.g.
 *  "position.x", "opacity", "text.content") with the value's scalar type.
 *  Conflict policy with track-clip overrides on transform paths: track-clip
 *  wins, so an in-progress clip is not interrupted by a stale runtime
 *  override. Non-transform paths (opacity, text.content, width, height) have
 *  no track-clip surface and read from here directly.
 *  See dev-notes/modules/runtime-overrides.md. */
export type RuntimeOverrideValue = number | string | boolean;
export type RuntimeOverrideMap = Record<string, RuntimeOverrideValue>;

/** Per-node free-form properties (mirror of backend `scene_nodes.properties`). */
export interface NodeProperties {
  /** VRM avatar: seconds to ramp between override and additive on bus mode flip. */
  blendTransitionTime?: number;
  /** VRM avatar: seconds a tracking dropout is tolerated before the avatar is
   *  treated as untracked and falls back to idle. Pairs with
   *  `blendTransitionTime` — this is when the return starts, that is how fast it
   *  runs. Shared by every tracking source on the node. Default 2. */
  trackingGracePeriod?: number;
  /** VRM avatar: resting expression weights (expression name → 0..1) applied as a
   *  baseline each frame; live blendshape broadcasts override them per-key. */
  defaultExpressions?: Record<string, number>;
  /** VRM avatar: per-material shader/param overrides (MToon ⇄ PBR), keyed by a
   *  stable material identity. See components/editor/materialOverrides.ts. */
  materialOverrides?: import('../components/editor/materialOverrides').MaterialOverrides;
  /** Avatar animation config. `idle` is the content-addressed resting loop
   *  (animation_clip id + speed); the scheduled timeline layers over it. `base`
   *  is the loop live tracking stacks onto while a source is connected (raw url
   *  slot; falls back to `idle` when unset). */
  animation?: {
    idle?: { clipId: string; speed: number };
    base?: { clipId?: string; url?: string; speed?: number };
  };
  /** VRM avatar: the motion filter for broadcast (tracking) bone rotations
   *  (interpolation, smoothing, spring; poseFilter.ts). Default: Minimal. */
  poseFilter?: Partial<import('../poseFilter').PoseFilterConfig>;
  /** VRM avatar: synthesize forearm twist bones when the model lacks them, so
   *  wrist pronation spreads along the forearm instead of pinching at the
   *  elbow. Models with their own twist bones are driven regardless. */
  forceTwistBone?: boolean;
  /** VRM avatar: when synthesizing twist bones, keep their weight off loose
   *  sleeve/cuff geometry (twist kept only on mesh reachable from the hand
   *  through connected twist-weighted vertices). */
  excludeSleeves?: boolean;
  /** VRM avatar: per-source tracking influence (Tracking Mix). Absent
   *  weights are 1. Replaced `poseSource` (migration 044). */
  trackingMix?: import('@vspark/shared').TrackingMix;
}

export interface StageObject {
  id: string;
  rootSceneNodeId: string;
  projectId: string;
  parentId: string | null;
  boneAttachment?: string | null;
  name: string;
  kind: string;
  filePath?: string | null;
  components: Record<string, unknown>;
  properties?: NodeProperties;
  hidden?: boolean;
  /** True for nodes projected from a peer's shared object (multiplayer). These
   *  live only in memory, are not persisted, and should be treated read-only:
   *  they're cleared on reload, unshare, or disconnect and restocked from the
   *  owner's live snapshot. `remoteOwnerPeerId` is the sharing peer. */
  remote?: boolean;
  remoteOwnerPeerId?: string;
}

export interface SceneRuntimeSettings {
  broadcastTickHz?: number;
}

export interface SceneItem {
  /** The scene's document id: for a mount, the mount document's (ours). */
  id: string;
  name: string;
  runtimeSettings: SceneRuntimeSettings;
  /** The scene root its nodes hang off (their `rootSceneNodeId`): the
   *  scene's own id, or for a mount the shared scene's root on its author. */
  contentRootId: string;
  /** Set when the scene is a mount of a scene another server shares with
   *  ours: its author's home and the share it goes through. */
  mount?: { home: string; shareId: string };
}

export interface Behavior {
  id: string;
  nodeId: string;
  kind: string;
  enabled: boolean;
  config: Record<string, unknown>;
  /** Fingerprint of the template output its stored graph was generated from
   *  (mesh/behaviorGraphs.ts); null when unknown. */
  templateFingerprint?: string | null;
}

let _compSeq = 0;
export const newBehaviorId = () => `comp-${++_compSeq}-${Date.now()}`;
