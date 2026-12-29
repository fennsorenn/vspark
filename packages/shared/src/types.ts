import type { IdMap } from './idMap.js';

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

// --- Media playback control (video / audio entities) ---

/** Target kinds a media command may address (scene-node entity or compose layer). */
export type MediaTargetKind = 'scene_node' | 'compose_layer';

/** Fire-and-forget media playback actions. Carried over the media-command bus
 *  (graph → frontend) and fired directly by the track-clip event lane. */
export type MediaAction =
  | 'play'
  | 'pause'
  | 'stop'
  | 'restart'
  | 'seek'
  | 'setVolume'
  | 'mute'
  | 'unmute';

export interface MediaCommand {
  action: MediaAction;
  /** Seconds — only for `action: 'seek'`. */
  t?: number;
  /** 0..1 — only for `action: 'setVolume'`. */
  volume?: number;
  /** Only for `play` / `restart`: play this collection video (asset id)
   *  instead of the entity's own, temporarily — the entity's saved settings
   *  are not changed. */
  assetId?: string;
}

/** A one-shot sound for a whole project (the `sound_cue` mesh document): every
 *  tab of the project that may play audio plays the sound once. No entity.
 *
 *  The sound is a collection asset (`assetId`) or generated audio held on the
 *  mesh as a blob (`audio`, e.g. a plugin's text-to-speech output via
 *  `ctx.media.play`). `action: 'stop'` stops the earlier cue named by `cueId`
 *  in every tab still playing it. */
export interface SoundCue {
  /** `soundCueId(projectId)`: one live slot per project. A collaborator's
   *  copy is `<sceneId>:sound` (see `sceneId`). */
  id: string;
  projectId: string;
  /** Default `play`. */
  action?: 'play' | 'stop';
  /** A collection asset to play. */
  assetId?: string;
  /** Generated audio, fetched over the mesh, used when there is no
   *  `assetId`. */
  audio?: BlobRefValue;
  /** 0..1, default 1. */
  volume?: number;
  /** Fresh per cue, so the same sound twice is still a change. For `stop`:
   *  the cue to stop. */
  cueId: string;
  /** Set on the copy an author addresses to one peer that mounts this shared
   *  scene (id `<sceneId>:sound`); that peer's server turns it into a cue of
   *  the project it mounted the scene into. Tabs never see it. */
  sceneId?: string;
}

/** The id of a project's sound cue slot. Not the project's own id: the cue
 *  hangs off the project, and the mesh's containment index keys documents by
 *  id across every type. */
export const soundCueId = (projectId: string): string => `sc:${projectId}`;

/** A reference to bytes held on the mesh (`@fennsorenn/mesh` blobs): documents
 *  carry this value, and a peer fetches the bytes by hash. */
export interface BlobRefValue {
  /** sha256 of the bytes, lowercase hex. */
  $blob: string;
  mime: string;
  size: number;
}

/** Payload of the `media_control` WS message (graph → frontend). */
export interface MediaControlMessage {
  targetKind: MediaTargetKind;
  targetId: string;
  command: MediaCommand;
}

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
  bones?: Partial<Record<import('./signal.js').VRMBoneName, number>>;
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

// --- Compose layers (2D overlays composited with the 3D scene render) ---

export type ComposeLayerKind =
  | 'compose_scene'
  | 'scene_include'
  | 'camera_view'
  | 'image'
  | 'video'
  | 'audio'
  | 'browser'
  | 'text'
  | 'feed'
  | 'frame'
  | 'cutout'
  | 'group';
/** Which edge of the parent x / y measure from; `center`: the offset of the
 *  layer's centre from the parent's centre. */
export type ComposeAnchorH = 'left' | 'center' | 'right';
export type ComposeAnchorV = 'top' | 'center' | 'bottom';

export interface ComposeLayer {
  id: string;
  projectId: string;
  /** null = this IS a compose_scene; non-null = belongs to this compose_scene */
  rootComposeSceneId: string | null;
  /** References a camera scene_node for kind='camera_view' */
  cameraNodeId: string | null;
  /** null = root layer; set to nest under another layer */
  parentId: string | null;
  name: string;
  kind: ComposeLayerKind;
  assetId: string | null;
  /** kind-specific: { url?: string; opacity?: number; objectFit?: 'cover'|'contain'|'fill'; ... } */
  config: Record<string, unknown>;
  x: number;
  y: number;
  width: number;
  height: number;
  /** degrees, clockwise around layer center */
  rotation: number;
  anchorH: ComposeAnchorH;
  anchorV: ComposeAnchorV;
  /** Sibling order: a string fractional key, sorted lexicographically and
   *  tie-broken by `id`. Ascending = back→front. Scoped to the sibling set
   *  (rootComposeSceneId, parentId). See fracIndex. */
  orderKey: string;
  visible: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Title of a compose scene's off-screen output window (`config.obsWindowCapture`).
 * OBS Window Capture lists and matches windows by this title, so the backend
 * (which opens the window) and the editor (which tells the user what to pick)
 * must agree on it.
 */
export function obsOutputWindowTitle(composeSceneName: string): string {
  return `vspark – ${composeSceneName}`;
}

// --- Logic (user-built signal graphs with owner scoping) ---

export type LogicOwnerKind =
  | 'project'
  | 'scene_node'
  | 'compose_layer'
  /** An Action's graph (dev-notes/modules/actions.md). */
  | 'action'
  /** A Behavior's graph (dev-notes/modules/component-managers.md). Stored
   *  as Logic so the canvas, mesh sync and undo are shared, but run by the
   *  behavior's manager, never by LogicManager. */
  | 'behavior';

export interface Logic {
  id: string;
  ownerKind: LogicOwnerKind;
  ownerId: string;
  name: string;
  enabled: boolean;
  descriptor: unknown;
  nodeState?: unknown;
  createdAt: string;
  updatedAt: string;
}

// --- Track clips (timeline-based parameter animation) ---

export type TrackClipMode = 'override' | 'relative';
export type TrackClipTargetKind = 'scene_node' | 'compose_layer';
export type TrackClipEasing = 'linear' | 'step' | 'bezier';

/** Scalar parameter paths supported in v1.
 *  Scene node:    'position.x' | 'position.y' | 'position.z'
 *                | 'rotation.x' | 'rotation.y' | 'rotation.z'
 *                | 'scale.x'    | 'scale.y'    | 'scale.z'
 *  Compose layer: 'x' | 'y' | 'rotation' */
export type TrackClipParamPath = string;

/** The clip document's child collections are id-keyed, not arrays: an array is
 *  a single path, so two peers editing different keyframes would clobber each
 *  other. See idMap.ts for the reasoning and the read helpers. */
export interface TrackClipKeyframe {
  id: string;
  t: number; // seconds from clip start
  value: number;
  easing: TrackClipEasing;
  /** Bezier handle offsets stored as fractions of the adjoining segment (only
   *  present for easing='bezier'). The absolute (Δt, Δv) used by the evaluator
   *  is resolved at use time as:
   *     out: dt = outHandleTFraction * (next.t  - kf.t)
   *          dv = outHandleVFraction * (next.value  - kf.value)
   *     in:  dt = -inHandleTFraction * (kf.t   - prev.t)        (negative)
   *          dv = -inHandleVFraction * (kf.value   - prev.value)
   *  When the adjoining neighbour is missing the handle is hidden / no curve
   *  is drawn on that side (the segment is flat). Δt fractions are clamped to
   *  [0, 1]; Δv fractions are unbounded. */
  inHandleTFraction: number | null;
  inHandleVFraction: number | null;
  outHandleTFraction: number | null;
  outHandleVFraction: number | null;
}

export interface TrackClipLane {
  id: string;
  clipId: string;
  targetKind: TrackClipTargetKind;
  targetId: string;
  paramPath: TrackClipParamPath;
  /** "Rest" value the keyframes are offsets from when the clip is in relative mode. */
  defaultValue: number;
  /** Keyed by keyframe id so each one is its own mesh path — two people can
   *  drag different keyframes on the same lane without one losing. Read with
   *  `sortedBy(kfs, k => k.t)`; the map itself has no order. */
  keyframes: IdMap<TrackClipKeyframe>;
}

/** A discrete marker on a track clip that fires a fire-and-forget media command
 *  when the playhead crosses time `t` (re-armed each loop). Unlike lanes (scalar
 *  interpolation), events are one-shot. Evaluated client-side and dispatched to
 *  the media registry. See dev-notes/modules/track-clips.md. */
export interface TrackClipEvent {
  id: string;
  /** Seconds from clip start. */
  t: number;
  action: MediaAction;
  targetKind: MediaTargetKind;
  /** Scene-node or compose-layer id of the media entity to control. */
  targetId: string;
  /** Optional extra args (e.g. { t } for seek, { volume } for setVolume). */
  payload: Record<string, unknown> | null;
}

export interface TrackClip {
  id: string;
  /** Owner is exactly one of these: a scene node (scene roots included) or a
   *  compose layer. The other is null. */
  ownerNodeId: string | null;
  ownerLayerId: string | null;
  name: string;
  duration: number; // seconds
  loop: boolean;
  mode: TrackClipMode;
  /** When true AND loop=true, playback resumes at boot — the anchor lives on
   *  the clip's `clip_playback` document, not here. */
  autoplay: boolean;
  createdAt: string;
  /** Keyed by lane id — see the note on `TrackClipLane.keyframes`. */
  lanes: IdMap<TrackClipLane>;
  /** Timed media-command markers (event lane), keyed by event id. */
  events: IdMap<TrackClipEvent>;
}

// Player/identity
export interface Player {
  id: string;
  username: string;
  email: string;
  displayAvatarId: string | null;
  createdAt: string;
}

// Session & presence
export interface Session {
  id: string;
  playerId: string;
  sceneId: string;
  token: string;
  wsConnected: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface PresenceState {
  sessionId: string;
  nodeId: string;
  position: [number, number, number];
  rotation: [number, number, number];
  updatedAt: string;
}

// Avatar and asset
export interface Avatar {
  id: string;
  playerId: string;
  vrmFilePath: string;
  name: string;
  isDefault: boolean;
  createdAt: string;
}

/**
 * UI-population metadata extracted from a VRM/GLB at upload time (and refreshed
 * when the file's content hash drifts). Lets the frontend list bones, materials,
 * blendshapes and expressions without loading the model in the viewport. Not
 * used for live rendering. All lists are deduped; non-VRM models simply have
 * empty bone/expression lists.
 */
export interface VrmAssetMetadata {
  bones: string[]; // VRM humanoid bone names
  materials: string[]; // glTF material names
  morphTargets: string[]; // morph target (blendshape) names
  expressions: string[]; // VRM expression / blendshape-group names
}

export interface AssetFile {
  id: string;
  projectId: string;
  originalName: string;
  storedPath: string;
  mimeType: string;
  size: number;
  hash: string;
  isDeduplicated: boolean;
  createdAt: string;
  metadata: VrmAssetMetadata | null;
  /** The file on disk is gone (deleted outside vspark); the entry stays so
   *  putting the file back restores everything that uses it. */
  missing?: boolean;
}

// Animation clip
export interface AnimationClip {
  id: string;
  name: string;
  sourceNodeId: string;
  sourceFilePath: string;
  clipIndex: number;
  label: string;
  startTime: number;
  endTime: number;
  duration: number;
  fps: number;
  createdAt: string;
}

// Trigger
export interface Trigger {
  id: string;
  nodeId: string;
  kind: string;
  condition: Record<string, unknown>;
  action: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
}

// Preference
export interface Preference {
  id: string;
  playerId: string;
  key: string;
  value: string;
  updatedAt: string;
}

// Audit log
export interface AuditLog {
  id: string;
  projectId: string;
  playerId: string | null;
  action: string;
  targetKind: string;
  targetId: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

// WebSocket message types
/** A single IK end-effector target. */
export interface IkTarget {
  /** VRM bone name being targeted (end-effector). */
  bone: string;
  /** Bones to solve, ordered root→tip. Tip must equal `bone`. */
  chain: string[];
  /** Target position, relative to the frame's `referenceBone` world position. */
  position?: [number, number, number];
  /** Target orientation in world space (optional). */
  orientation?: [number, number, number, number];
  /** Landmark visibility confidence 0–1. */
  confidence: number;
}

/** A frame of IK targets broadcast per tracking update. */
export interface IkTargetFrame {
  nodeId: string;
  /** VRM bone whose world position is the coordinate origin for all target positions. */
  referenceBone: string;
  /** Distance between the source skeleton's shoulders (e.g. tracked human), in the same units
   *  as `targets[].position`. Used by consumers to scale the input frame to fit the target rig. */
  sourceShoulderWidth?: number;
  /** Source skeleton's left shoulder position, expressed in the same reference frame as `targets[].position`
   *  (i.e. relative to `referenceBone`). Lets consumers correct for shoulder-to-chest offsets that
   *  differ between source and target rigs while keeping a single chest anchor. */
  sourceLeftShoulder?: [number, number, number];
  sourceRightShoulder?: [number, number, number];
  targets: IkTarget[];
}

export type WSMessageKind =
  | 'node_update'
  | 'node_add'
  | 'node_remove'
  | 'presence_move'
  | 'presence_join'
  | 'presence_leave'
  | 'animation_play'
  | 'trigger_fire'
  | 'scene_dirty'
  | 'lipsync_input'
  | 'lipsync_status'
  | 'tracking_input'
  | 'tracking_status'
  | 'pose_ik_targets'
  | 'server_update'
  | 'compose_layer_added'
  | 'compose_layer_removed'
  | 'track_clip_added'
  | 'track_clip_removed'
  // Render-client lifecycle (client_hello / client_status). An OBS
  // connection's status is a `server_status` mesh document now.
  | 'client_hello'
  | 'client_status'
  // Assistant (in-app agent). Inbound: assistant_user_message, assistant_reset.
  // Outbound (per-connection): the rest.
  | 'assistant_user_message'
  | 'assistant_reset'
  | 'assistant_text'
  | 'assistant_tool_call'
  | 'assistant_tool_result'
  | 'assistant_error'
  | 'assistant_done'
  // UI-control channel. Outbound session_hello hands the client its session id;
  // inbound ui_register tags the session with its project; outbound ui_action
  // drives the editor (select entity, open panel/help/window, highlight control).
  | 'session_hello'
  | 'ui_register'
  | 'ui_action';

export type UpdateChannel = 'stable' | 'recent' | 'experimental';

export interface UpdateStatus {
  updateAvailable: boolean;
  downloadReady: boolean;
  /** Bytes downloaded so far while a download is in progress (else null). */
  downloadedBytes: number | null;
  /** Total bytes to download, from Content-Length (null if unknown). */
  totalBytes: number | null;
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string | null;
  channel: UpdateChannel;
}

/** In-app assistant (agent) configuration. Points at any OpenAI-compatible
 *  chat endpoint (vLLM, Ollama, OpenAI, …). Persisted in config.json; the
 *  apiKey is redacted when read back over the API. */
export interface AssistantConfig {
  enabled: boolean;
  baseUrl: string;
  /** Bearer token for the LLM endpoint. Optional for keyless local servers. */
  apiKey: string;
  model: string;
  /** Completion budget per LLM call (`max_tokens`). Unset → the client default
   *  (1024). Raise it for models that think or summarize large reads. */
  maxTokens?: number;
}

export interface AppConfig {
  channel: UpdateChannel;
  /**
   * Whether the user has acknowledged the Live2D Cubism SDK license. The
   * proprietary Cubism Core is fetched at runtime (never bundled) only after
   * this opt-in. See dev-notes/plans/live2d-integration.md.
   */
  live2dLicenseAccepted?: boolean;
  assistant?: AssistantConfig;
  /** Plugin settings (see dev-notes/plans/plugin-system.md). */
  plugins?: PluginsConfig;
}

export interface PluginsConfig {
  /** Absolute paths of unpacked plugin folders (a built `dist/`) loaded
   *  without installing — for plugin development. */
  dev?: string[];
  /** Per-plugin settings, by plugin id (the plugin's `ctx.config`). */
  settings?: Record<string, Record<string, unknown>>;
  /** Registries the Plugins window lists (default: the official one). A
   *  registry that is not `trusted` is listed but cannot be installed from. */
  registries?: { url: string; trusted: boolean }[];
}

/** An editor element the user attached to an assistant message via the attach
 *  picker, so the agent can resolve "this/that" references to a concrete id. */
export interface AssistantAttachment {
  kind: 'asset' | 'scene_node' | 'compose_layer';
  id: string;
  name: string;
  /** For assets: the served /uploads URL (usable in feed CSS / as filePath). */
  url?: string;
}

/** Shape of the assistant config exposed over the API — apiKey replaced by a
 *  boolean so the secret never leaves the backend. */
export interface AssistantConfigPublic {
  enabled: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  model: string;
  maxTokens?: number;
}

export interface WSMessage {
  kind: WSMessageKind;
  payload: Record<string, unknown>;
  timestamp: number;
}

// Raw landmark point as emitted by MediaPipe
export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface LipsyncInputMessage {
  kind: 'lipsync_input';
  behaviorId: string;
  visemes: Record<string, number>;
}

export interface LipsyncStatusMessage {
  kind: 'lipsync_status';
  behaviorId: string;
  active: boolean;
  error?: string;
}

export interface TrackingInputMessage {
  kind: 'tracking_input';
  behaviorId: string;
  face?: Landmark[]; // 478 points
  leftHand?: Landmark[]; // 21 points
  rightHand?: Landmark[]; // 21 points
  pose?: Landmark[]; // 33 points
  faceBlendshapes?: Record<string, number>; // 52 ARKit shapes (name → 0..1)
}

export interface TrackingStatusMessage {
  kind: 'tracking_status';
  behaviorId: string;
  active: boolean;
  error?: string;
}

// API controller — frontend-driven animation playback synced via startedAt.
export type ApiAnimationLoopMode = 'none' | 'last' | 'queue';

export interface ApiAnimationQueueEntry {
  /** Animation clip id. */
  animationId: string;
  /** Resolved URL of the clip source file (so the frontend can load directly). */
  sourceUrl: string;
  /** Duration in seconds (used to schedule queue advancement). */
  duration: number;
}

/** Frontend → backend report of the VRM expression list for a loaded avatar node. */
export interface AvatarExpressionsReportMessage {
  kind: 'avatar_expressions_report';
  nodeId: string;
  /** Empty array signals the avatar was unloaded. */
  expressions: string[];
}

// ── OBS event payloads ───────────────────────────────────────────────────────
// The shapes `ObsWsManager` delivers into the `obs_scene_changed` and
// `obs_output_state` nodes. They predate obs-websocket — the browser-source
// bridge normalised `window.obsstudio` events into exactly this union — and are
// kept verbatim so graphs built against the bridge still match.
// See dev-notes/modules/obs.md.

/** The OBS output whose run-state changed (folded into one event family). */
export type ObsOutputKind = 'streaming' | 'recording' | 'replay' | 'virtualcam';

/** Run-state transition for an OBS output. `saved` only occurs for `replay`. */
export type ObsOutputState =
  | 'starting'
  | 'started'
  | 'stopping'
  | 'stopped'
  | 'paused'
  | 'unpaused'
  | 'saved';

/** A normalised OBS event, as routed into a project's graph nodes. */
export type ObsEvent =
  | {
      type: 'scene_changed';
      /** Active program scene name. */
      name: string;
      width?: number;
      height?: number;
    }
  | {
      type: 'output_state';
      output: ObsOutputKind;
      state: ObsOutputState;
      /** Whether the output is active after this transition. */
      active: boolean;
    };

// ── OBS power tier (obs-websocket connection) ────────────────────────────────
// A per-project, backend-held obs-websocket connection unlocks OBS control the
// browser-source API can't reach (audio volume/mute, replay path, source
// control). Credentials live in the Accounts UI. See
// dev-notes/plans/obs-websocket-tier.md.

/** Connection state, mirroring the overlive account status vocabulary. */
export type ObsConnectionStatus =
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

/**
 * A request on the `obs_command` collection (control channel), from a tab to
 * its own server, which acts on the project's OBS connection.
 *
 * `add_compose_scene` puts a compose scene into OBS: a Browser Source showing
 * its viewer, or — when the scene has `config.obsWindowCapture` — a Window
 * Capture source on its output window. `target` is OBS's current program
 * scene or a new scene called `sceneName`.
 */
export type ObsCommand = {
  action: 'add_compose_scene';
  projectId: string;
  composeSceneId: string;
  target: 'current' | 'new';
  sceneName?: string;
};

/**
 * A request on the `project_archive` collection (control channel), from a tab
 * to its own server: export a project to a `.vspark` file, or import one
 * (dev-notes/plans/project-export-import.md). The file travels as a mesh blob
 * both ways (`BlobRefValue`).
 *
 * Export: `data`, `assets` and `secrets` choose what goes in; a file without
 * data is an asset pack. Import: a project file becomes a new project (fresh
 * ids); an asset pack adds its files to `targetProjectId`. Duplicate: the
 * server exports the project to a temp file and imports it again, without
 * the file passing through the tab.
 */
export type ProjectArchiveCommand =
  | {
      action: 'export';
      projectId: string;
      data: boolean;
      assets: boolean;
      secrets: boolean;
      /** The receiving server's peer id (see the import variant). */
      home?: string;
    }
  | {
      action: 'import';
      file: BlobRefValue;
      /** Where an asset pack's files go (ignored for a project file). */
      targetProjectId?: string;
      /** The receiving server's peer id: the request hangs off its home
       *  when it names no project. */
      home?: string;
    }
  | {
      /** A copy of a project next to it on the same server: everything
       *  (data, asset files, logins), arriving switched off like an import. */
      action: 'duplicate';
      projectId: string;
      /** The copy's name (the tab sends the localized "<name> (copy)");
       *  without one the server names it "<name> (copy)". */
      name?: string;
      /** The receiving server's peer id (see the import variant). */
      home?: string;
    };

/** Why a `project_archive` request failed (`home:archive.error.*`). */
export type ProjectArchiveError =
  | 'offline'
  | 'not_found'
  | 'nothing_selected'
  | 'not_an_archive'
  | 'newer_version'
  | 'no_target_project'
  | 'too_large'
  | 'failed';

/** The reply to a `project_archive` request. */
export interface ProjectArchiveReply {
  ok: boolean;
  error?: ProjectArchiveError | string;
  message?: string;
  /** Export: the file, and a name to save it under. */
  file?: BlobRefValue;
  filename?: string;
  /** Import / duplicate: what the file was, and the project it went into. */
  kind?: 'project' | 'assets';
  projectId?: string;
  projectName?: string;
  /** Import: how many asset files were written. */
  assetCount?: number;
}

/** Why an `obs_command` failed (`obs:addToObs.error.*` in the editor). */
export type ObsCommandError =
  | 'offline'
  | 'not_connected'
  | 'not_found'
  | 'no_scene_name'
  | 'scene_exists'
  | 'source_name_taken'
  | 'window_capture_unsupported'
  | 'obs_error';

/** The reply to an `obs_command` request. */
export interface ObsCommandReply {
  ok: boolean;
  error?: ObsCommandError | string;
  /** OBS's own message, for `obs_error`. */
  message?: string;
  /** The OBS scene the source went into. */
  sceneName?: string;
  /** The OBS source's name. */
  sourceName?: string;
  mode?: 'browser' | 'window';
  /** An existing source of that name was reused (its settings refreshed). */
  reused?: boolean;
  /** The source was already in that scene; nothing was added. */
  alreadyInScene?: boolean;
}

// ── Render-client lifecycle ──────────────────────────────────────────────────
// A render client (a browser tab or OBS browser source showing a vspark scene)
// announces itself on connect with a stable `target` marker so logic graphs can
// react to it appearing/disappearing. The WS socket itself is ephemeral and
// project-anonymous, so identity must be carried explicitly here.

/** Frontend → backend: sent once per (re)connection to identify the client. */
export interface ClientHelloMessage {
  kind: 'client_hello';
  projectId: string;
  /** Stable, user/route-assigned render-target id (e.g. compose-scene id or an
   *  `?obsTarget=` URL param). Empty string when unscoped. */
  target: string;
}

export interface ApiAnimationMessage {
  nodeId: string;
  behaviorId: string;
  queue: ApiAnimationQueueEntry[];
  loopMode: ApiAnimationLoopMode;
  /** ms epoch when the queue started; null when stopped. */
  startedAt: number | null;
}

// --- Presets ---

export type PresetRootKind = 'scene_node' | 'compose_layer';

export interface Preset {
  id: string;
  projectId: string;
  name: string;
  description: string;
  rootKind: PresetRootKind;
  payload: unknown;
  thumbnailPath: string | null;
  createdAt: string;
  updatedAt: string;
}

// API response types
export interface APIError {
  status: number;
  message: string;
  code: string;
}

export type APIResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: APIError };

/** What a plugin registered (plugin API 2), by id. */
export interface PluginContributes {
  nodes: string[];
  triggers: string[];
  steps: string[];
  presets: string[];
  composites: string[];
}

/** A `plugin` mesh document: one plugin as one server loaded it. Its own tabs
 *  see every field; remote peers only `name` (the id carries server + plugin). */
export interface PluginDoc {
  /** `${serverPeerId}:${pluginId}`. */
  id: string;
  /** Localized names (`{ en, de, … }`). Remote peers do not read this
   *  document: they read the same names from the `plugin_name` document
   *  ({@link PluginNameDoc}). */
  name: Record<string, string>;
  pluginId: string;
  server: string;
  version: string;
  description: Record<string, string>;
  author: string;
  homepage: string | null;
  network: string[];
  source: 'installed' | 'dev';
  status: 'active' | 'failed' | 'incompatible';
  error: string | null;
  contributes: PluginContributes;
  /** Browser entries, served as static files under `baseUrl` (decided: user,
   *  2026-11-27 — plugin code travels like the app bundle, not over the mesh). */
  baseUrl: string;
  entries: { shared: string | null; ui: string | null };
  /** Merged locale bundle per language (i18n namespace `plugin-<id>`). */
  locales: Record<string, Record<string, unknown>>;
  /** Help pages per language: page name (without `.md`) → markdown. */
  help: Record<string, Record<string, string>>;
  /** Account providers it defined. */
  providers: PluginProviderInfo[];
}

/** Split a `plugin` document id into its server and plugin id. */
export function splitPluginDocId(id: string): {
  server: string;
  pluginId: string;
} {
  const i = id.lastIndexOf(':');
  return i < 0
    ? { server: '', pluginId: id }
    : { server: id.slice(0, i), pluginId: id.slice(i + 1) };
}

/** A `plugin_name` mesh document: a loaded plugin's localized names, split
 *  off its `plugin` document so peers a server shares content with can read
 *  the names (to say which plugin a node or object they cannot run needs)
 *  without the rest. Written by the server that loaded the plugin, alongside
 *  the `plugin` document. Id {@link pluginNameId}. */
export interface PluginNameDoc {
  id: string;
  /** Peer id of the server that loaded the plugin. */
  server: string;
  pluginId: string;
  /** Localized names (`{ en, de, … }`). */
  name: Record<string, string>;
}

/** The id of a `plugin_name` document. It differs from the `plugin`
 *  document's id because the containment index is keyed by id across types. */
export function pluginNameId(server: string, pluginId: string): string {
  return 'pn:' + server + ':' + pluginId;
}

/** A `plugin_account` mesh document. Tokens are not part of it. For an
 *  `api_key` account, `identity` is `{ fields, hasSecret }`: the non-secret
 *  values and which secret ones are set (`PluginApiKeyIdentity`). */
export interface PluginAccountDoc {
  id: string;
  projectId: string;
  /** `<pluginId>:<provider>`. */
  provider: string;
  label: string;
  identity: Record<string, unknown>;
  isDefault: boolean;
  createdAt?: string;
}

/** `identity` of an `api_key` plugin account. */
export interface PluginApiKeyIdentity {
  fields: Record<string, string>;
  hasSecret: Record<string, true>;
}

/** A `plugin_app` mesh document: a provider's app credentials in a project,
 *  id `<projectId>:<provider>` (e.g. `{ clientId }`). Non-secret fields only. */
export interface PluginAppDoc {
  id: string;
  projectId: string;
  provider: string;
  /** Non-secret fields only. */
  fields: Record<string, string>;
  /** Which secret fields are set (values stay on the server). */
  hasSecret?: Record<string, true>;
}

/** An account provider as the editor sees it (in its plugin's document). */
export interface PluginProviderInfo {
  /** `<pluginId>:<provider>`. */
  id: string;
  /** i18n key in the plugin namespace. */
  label: string;
  /** Absent: `oauth_pkce` (sign in with Connect). `api_key`: accounts are
   *  typed in (`accountFields`), saved with `save_api_key_account`. */
  kind?: 'api_key';
  appFields: { path: string; label: string; hint?: string; secret?: boolean }[];
  /** `api_key` only: the fields of one account. */
  accountFields?: {
    path: string;
    label: string;
    hint?: string;
    placeholder?: string;
    secret?: boolean;
    required?: boolean;
  }[];
  /** i18n key of a markdown walkthrough; `{{redirectUri}}` is filled in. */
  setupHelp?: string;
  /** The redirect URI to register with the provider. */
  redirectUri: string;
}

/** A `plugin_status` mesh document (server-written, our tabs read): one
 *  status a plugin published (`ctx.status.set`), shown as a circle beside the
 *  fields that name it. Id = `<pluginId>:<statusId>`. */
export interface PluginStatusDoc {
  id: string;
  /** The publishing server's peer id: the document hangs off its home. */
  home: string;
  pluginId: string;
  statusId: string;
  state: 'missing' | 'busy' | 'ready' | 'error';
  progress?: number;
  action?: string;
  message?: string;
}

/** The reply to a `plugin_command` request. `run`: `audio` is what the
 *  plugin's command returned, held as a mesh blob for a few minutes, for the
 *  requesting tab to play. */
export interface PluginCommandReply {
  ok: boolean;
  error?: string;
  audio?: BlobRefValue;
  volume?: number;
}

/** A `plugin_catalog` mesh document (server-written, our tabs read): one
 *  plugin as the Plugins window shows it — offered by a registry, installed,
 *  or both. Id = plugin id. */
export interface PluginCatalogDoc {
  id: string;
  /** The publishing server's peer id: the document hangs off its home. */
  home: string;
  pluginId: string;
  name: Record<string, string>;
  description: Record<string, string>;
  author: string;
  homepage: string | null;
  tags: string[];
  network: string[];
  registry: { url: string; trusted: boolean; official: boolean } | null;
  versions: {
    version: string;
    channel: string;
    compatible: boolean;
    notes: Record<string, string>;
  }[];
  /** Newest compatible version on the user's update channel. */
  latest: string | null;
  installed: {
    version: string;
    enabled: boolean;
    source: 'installed' | 'dev';
  } | null;
  running: {
    version: string;
    status: 'active' | 'failed' | 'incompatible';
    error: string | null;
  } | null;
  /** Takes effect at the next start. */
  pending: {
    action: 'disable' | 'enable' | 'uninstall' | 'update';
    version?: string;
  } | null;
  job: {
    action: 'install' | 'update';
    state: 'running' | 'done' | 'failed';
    version: string;
    error: string | null;
    progress: number | null;
  } | null;
}

/** The plugin host's state (`server_status` kind `plugins`, key `main`). */
export interface PluginHostStatus {
  registries: {
    url: string;
    trusted: boolean;
    official: boolean;
    ok: boolean;
    error: string | null;
    problems: string[];
    checkedAt: string | null;
    count: number;
  }[];
  /** Something changes only after a restart. */
  restartRequired: boolean;
  /** A packaged build (its start script relaunches); dev servers cannot. */
  canRestart: boolean;
  hostVersion: string;
  channel: string;
}

/** A request on the `plugin_command` collection (control channel), from a
 *  tab to its server; the reply is `{ ok, error? }`. */
export type PluginCommand =
  | { action: 'refresh' }
  | { action: 'install' | 'update'; pluginId: string; version?: string }
  | {
      action: 'enable' | 'disable' | 'uninstall' | 'cancel_pending';
      pluginId: string;
    }
  | {
      action: 'set_registries';
      registries: { url: string; trusted: boolean }[];
    }
  /** Store (value '' clears) a secret app field — server-side only. */
  | {
      action: 'set_app_secret';
      projectId: string;
      provider: string;
      field: string;
      value: string;
    }
  /** Create (no `accountId`) or update an `api_key` account. Secret values
   *  stay on the server; an empty or missing secret keeps the stored one. */
  | {
      action: 'save_api_key_account';
      projectId: string;
      provider: string;
      accountId?: string;
      label?: string;
      values: Record<string, string>;
    }
  /** Run an `api_key` provider's check again for one account. */
  | { action: 'check_api_key_account'; accountId: string }
  /** Run a plugin's command (a field button, or a status circle's action)
   *  with the form's current values (`ctx.commands.handle`). */
  | {
      action: 'run';
      pluginId: string;
      command: string;
      projectId: string;
      values: Record<string, unknown>;
      /** The editor's language (`en`, `de`). */
      locale?: string;
    }
  | { action: 'restart' };

/** A `plugin_command` document as a tab sends it: the command, its request
 *  id, and `home`, the receiving server's peer id (the request hangs off that
 *  server's home). */
export type PluginCommandRequest = PluginCommand & {
  id: string;
  home?: string;
};

/**
 * A request on the `theme_file` collection (control channel): pack a theme
 * file from what the tab gathered (`theme` without `files`, the asset ids it
 * uses), or read one into a project (the reply carries `theme.json` and where
 * each of its files landed). Themes plan phase 6.
 */
export type ThemeFileCommand =
  | {
      action: 'export';
      projectId: string;
      theme: Record<string, unknown>;
      assetIds: string[];
    }
  | { action: 'import'; projectId: string; file: BlobRefValue };

/** `library_command` requests (control channel): what the editor's file
 *  and preset library asks the server for (backend mesh/libraryCommands.ts).
 *  `copy_asset`: a separate copy of a project file (a Live2D model's whole
 *  folder too) as a new asset. `create_preset`: a project preset from a
 *  payload (a theme preset moved out of its theme). */
export type LibraryCommand =
  | { action: 'copy_asset'; projectId: string; assetId: string }
  | {
      action: 'copy_assets';
      projectId: string;
      /** Each source file and the id its copy gets. */
      copies: { from: string; id: string }[];
    }
  | { action: 'delete_assets'; projectId: string; assetIds: string[] }
  | {
      action: 'create_preset';
      projectId: string;
      name: string;
      description?: string;
      rootKind: string;
      payload: unknown;
    };

export interface LibraryReply {
  ok: boolean;
  error?: 'offline' | 'not_found' | 'failed' | string;
  message?: string;
  /** `copy_asset`: the new asset's id. `create_preset`: the new preset's. */
  newId?: string;
  /** `copy_assets`: the copies' ids, in order. */
  newIds?: string[];
}

export interface ThemeFileReply {
  ok: boolean;
  error?: 'offline' | 'not_a_theme' | 'too_large' | 'failed' | string;
  message?: string;
  /** Export: the file and a name to save it under. */
  file?: BlobRefValue;
  filename?: string;
  /** Import: `theme.json`, and file id → the project's asset id. */
  theme?: Record<string, unknown>;
  assets?: Record<string, string>;
}
