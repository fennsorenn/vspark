import { create } from 'zustand';
import type {
  AssetFile,
  BehaviorKindMeta,
  CameraEffectRecord,
  ComposeLayerRecord,
  TrackClipRecord,
  TrackClipLaneRecord,
  TrackClipKeyframeRecord,
  TrackClipEventRecord,
} from '../api/client';
import type { UpdateChannel } from '@vspark/shared';
import type { ClipPlaybackDoc } from '@vspark/shared/clipPlayback';
import type { NodeKindMeta } from '@vspark/shared/signal';
import type { SkeletonBone } from '../rig/rigSkeleton';
import { useHelpStore } from '../help/helpStore';
import { useAssistantStore } from './assistantStore';
import { highlightControl } from '../lib/uiHighlight';
import { COMPOSE_HIDDEN_TABS } from './dockTabs';
import {
  EMPTY_SELECTION,
  nextSelection,
  pruneSelection as prune,
  singleSelection,
  type ListSelection,
  type SelectMode,
  type SelectionKind,
} from './listSelection';

/** One entry on an avatar's animation timeline (a scheduled_animation doc). */
/** What a viewer or audio page may play (see EditorState.outputAudio). */
/** A theme or look (a colour set is a look) open in the look editor. */
export interface LookEntry {
  kind: 'theme' | 'look';
  id: string;
}
/** The element whose Properties opened the look editor ("Edit look"). */
export interface LookOrigin {
  kind: 'compose_layer' | 'scene_node';
  id: string;
}
/** The look editor's state: where it was opened from (null: the Looks
 *  dock) and the trail of what was opened in it, the current entry last
 *  (never empty). */
export interface LookEditing {
  origin: LookOrigin | null;
  trail: LookEntry[];
}

/** The entry the look editor shows (the trail's last), or null. */
export function currentLookEntry(e: LookEditing | null): LookEntry | null {
  return e?.trail[e.trail.length - 1] ?? null;
}

const sameEntry = (a: LookEntry, b: LookEntry) =>
  a.kind === b.kind && a.id === b.id;

export interface OutputAudio {
  media: boolean;
  cues: boolean;
  sinkId: string | null;
}

/** The captures the Media window runs: microphone (lip sync), camera
 *  (tracking). */
export interface MediaCapture {
  mic: boolean;
  camera: boolean;
}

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

export type {
  AssetFile,
  BehaviorKindMeta,
  CameraEffectRecord,
  ComposeLayerRecord,
  TrackClipRecord,
  TrackClipLaneRecord,
  TrackClipKeyframeRecord,
  TrackClipEventRecord,
};

/** Backend output-window runtime state (mirrors the backend's OutputRuntimeStatus). */
export type OutputWindowStatus =
  | { state: 'idle' }
  | { state: 'downloading'; progress: number }
  | { state: 'ready' }
  | { state: 'error'; message: string }
  | { state: 'unavailable' };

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

export type LeftDockTab = 'scene' | 'compose' | 'graphs' | 'actions';
/** Tabs of the Settings window (top bar → settings). */
export type SettingsTab =
  | 'general'
  | 'video'
  | 'audio'
  | 'accounts'
  | 'updates'
  | 'plugins';
/** The assistant's `open_window` names that open a Settings tab. */
const SETTINGS_TAB_FOR_WINDOW = {
  video: 'video',
  audio: 'audio',
  accounts: 'accounts',
  update: 'updates',
  plugins: 'plugins',
} as const satisfies Record<string, SettingsTab>;
export type BottomDockTab =
  | 'create'
  | 'models'
  | 'animations'
  | 'images'
  | 'videos'
  | 'audio'
  | 'components'
  | 'effects'
  | 'clips'
  | 'presets'
  | 'looks';

// ── Dock-layout persistence ────────────────────────────────────────────────
// The active tabs + dock height are session-spanning UI prefs, persisted to
// localStorage so the editor reopens the way the user left it. Guarded so a
// disabled/again unavailable storage never throws.
const LS = {
  leftTab: 'vspark.leftTab',
  bottomTab: 'vspark.bottomTab',
  bottomDockHeight: 'vspark.bottomDockHeight',
  composeSnap: 'vspark.composeSnap',
  composeAttach: 'vspark.composeAttach',
  workLight: 'vspark.workLight',
  collapsedSections: 'vspark.collapsedSections',
  logicView: 'vspark.logicView',
};
function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — ignore */
  }
}
const LEFT_TABS: LeftDockTab[] = ['scene', 'compose', 'graphs', 'actions'];
const BOTTOM_TABS: BottomDockTab[] = [
  'create',
  'models',
  'animations',
  'images',
  'videos',
  'audio',
  'components',
  'effects',
  'clips',
  'presets',
  'looks',
];
function initialLeftTab(): LeftDockTab {
  const v = lsGet(LS.leftTab) as LeftDockTab | null;
  return v && LEFT_TABS.includes(v) ? v : 'scene';
}
function initialBottomTab(): BottomDockTab {
  const v = lsGet(LS.bottomTab) as BottomDockTab | null;
  return v && BOTTOM_TABS.includes(v) ? v : 'models';
}
function initialBottomDockHeight(): number {
  const n = Number(lsGet(LS.bottomDockHeight));
  return Number.isFinite(n) && n >= 120 && n <= 800 ? n : 200;
}
function initialComposeSnap(): boolean {
  return lsGet(LS.composeSnap) !== '0'; // default on
}
function initialCollapsedSections(): string[] {
  try {
    const v = JSON.parse(lsGet(LS.collapsedSections) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function initialComposeAttach(): boolean {
  return lsGet(LS.composeAttach) === '1'; // default off (deliberate mode)
}
function initialLogicCompact(): boolean {
  return lsGet(LS.logicView) === 'compact'; // default Detailed
}
function initialWorkLight(): boolean {
  return lsGet(LS.workLight) === '1'; // default off: the scene's own lights
}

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

export interface PresetSummary {
  id: string;
  projectId: string;
  name: string;
  description: string;
  rootKind: 'scene_node' | 'compose_layer';
  thumbnailPath: string | null;
  createdAt: string;
  updatedAt: string;
}

let _compSeq = 0;
export const newBehaviorId = () => `comp-${++_compSeq}-${Date.now()}`;

export {
  CAMERA_EFFECT_KINDS,
  type CameraEffectKind,
} from '@vspark/shared/cameraEffects';

/** What the action drawer lists: ready-made actions, triggers or steps. */
export type ActionDrawerMode = 'actions' | 'triggers' | 'steps';
/** How the Actions list groups its rows. */
export type ActionGrouping =
  | 'triggerCategory'
  | 'stepCategory'
  | 'trigger'
  | 'step';

/** A wire selected on the graph canvas: the edge itself, the names its ends
 *  show, and whether the graph may be edited. */
export interface SelectedGraphWire {
  graphId: string;
  edge: {
    fromNodeId: string;
    fromPort: string;
    toNodeId: string;
    toPort: string;
  };
  fromLabel: string;
  toLabel: string;
  /** The two nodes' kinds, for the ports' plain names (the catalog entry,
   *  or just the kind id for a kind the catalog does not know). */
  fromKind?: Pick<NodeKindMeta, 'kind'> & Partial<NodeKindMeta>;
  toKind?: Pick<NodeKindMeta, 'kind'> & Partial<NodeKindMeta>;
  writable: boolean;
}

export interface EditorState {
  projectId: string | null;
  projectName: string;
  activeSceneId: string | null;
  /** Nodes projected from a peer's placed object (Phase 6, see
   *  sync/sharedProjection.ts) — a derived view, read with the project's own
   *  nodes through mesh/nodes.ts. Goes with the Phase-6 legacy (W7). */
  projectedNodes: StageObject[];
  /** What this tab shows for a node's transform while a local gesture or a
   *  received preview's tween is running, before the documents catch up. View
   *  state, merged over the documents by mesh/nodes.ts. */
  liveNodes: Record<string, Record<string, number>>;
  selectedNodeId: string | null;
  /** Multi-selection per list (store/listSelection.ts). For scene nodes and
   *  compose layers the primary is also `selectedNodeId` /
   *  `selectedComposeLayerId`; only one of those two kinds has a set at a
   *  time. Not undoable (user decision 2026-12-17). */
  selections: Partial<Record<SelectionKind, ListSelection>>;
  sceneSelected: boolean;
  selectedBehaviorId: string | null;
  vrmBonesByNode: Record<string, string[]>; // nodeId → VRM humanoid bone names
  /** nodeId → the loaded rig's whole skeleton (avatars and models, VRM or
   *  not; rig/rigSkeleton.ts). Set while any canvas has the model loaded. */
  skeletonByNode: Record<string, SkeletonBone[]>;
  vrmExpressionsByNode: Record<string, string[]>; // nodeId → VRM expression names
  vrmMorphTargetsByNode: Record<string, string[]>; // nodeId → mesh morph target names
  live2dParamsByNode: Record<string, string[]>; // nodeId → Live2D parameter ids
  vrmMaterialsByNode: Record<string, string[]>; // nodeId → VRM material (surface) names
  hoveredBoneName: string | null;
  /** The avatar whose bone `hoveredBoneName` is; null highlights that bone
   *  on every avatar. */
  hoveredBoneNodeId: string | null;
  behaviorKinds: BehaviorKindMeta[];
  /** Overlive login accounts for the current project. Populated lazily by Editor.tsx;
   *  consumed by signal-graph Account port dropdowns. */
  overliveAccounts: import('../api/client').OverliveAccountRecord[];
  /** OBS (obs-websocket) connections for the current project. Populated lazily
   *  by the OBS Connections modal; status kept live by `server_status` docs. */
  obsConnections: import('../api/client').ObsConnectionRecord[];
  activeLogicId: string | null;
  /** The action whose settings the Actions tab shows in the main view. */
  activeActionId: string | null;
  /** What the action drawer lists (the editor's "Change trigger" / "Add
   *  step" switch it). */
  actionDrawerMode: ActionDrawerMode;
  /** How the Actions list groups its rows. */
  actionGrouping: ActionGrouping;
  /** True when the active graph is a writable standalone project graph;
   *  false when it's a behavior-owned (read-only) graph or no graph is active.
   *  Set by SignalGraphCanvas after it resolves the descriptor source. */
  activeLogicWritable: boolean;
  selectedSignalNodeId: string | null;
  /** The logic canvas shows Compact cards: only selected nodes show every
   *  port and setting. A view preference kept in this browser (decision 4 of
   *  plan ux-layout-b-bundles: not a document field, not undoable). */
  logicCompact: boolean;
  /** The served signal node catalog (loaded once by Editor.tsx): the canvas,
   *  the palette and the node inspector in Properties read it. */
  signalKindMeta: import('@vspark/shared/signal').NodeKindMeta[];
  /** A palette card was clicked (or Enter pressed on it): the open canvas
   *  places that node in its middle and clears the request. */
  placeSignalNodeRequest: { kind: string; nonce: number } | null;
  /** The wire selected on the graph canvas (shown in the side panel, with
   *  Remove); null when none. Set by SignalGraphCanvas. */
  selectedGraphWire: SelectedGraphWire | null;
  /** The avatar whose body map (BoneBodyMap) is open, in the scene tree or
   *  in Properties; the viewport shows its skeleton meanwhile. */
  bodyMapNodeId: string | null;
  fbxDebugVisible: Record<string, boolean>; // nodeId → FBX debug model shown
  previewEffectsCamera: string | null; // nodeId of the camera with Preview Effects active
  selectedEffect: { nodeId: string; kind: string } | null;

  // Compose view. The layers themselves are mesh documents (mesh/compose.ts).
  activeComposeSceneId: string | null;
  /** What this tab shows for a layer while a local gesture or a received
   *  preview's tween is running, before the documents catch up. View state:
   *  merged over the documents by the compose hooks, cleared when it ends. */
  liveLayers: Record<string, Partial<ComposeLayerRecord>>;
  leftTab: LeftDockTab;
  bottomTab: BottomDockTab;
  /** Bumped (to a fresh timestamp) every time something asks the bottom dock to
   *  draw attention to its currently-active tab — e.g. the scene "+" button
   *  routing the user to the Create tab, or a Properties picker button routing
   *  to an asset tab. The dock tab bar watches this and briefly pulses. */
  bottomTabFlash: number;
  /** Bumped every time something wants the Properties name field to take focus
   *  and select its text — e.g. right after creating a node so the user can
   *  immediately rename it. */
  focusNameNonce: number;
  /** In-memory mirror of the OS clipboard. Written on every editor copy;
   *  read synchronously by context menus to decide which Paste items are
   *  applicable. Null when the editor hasn't seen a copy in this session
   *  (a paste can still succeed via async OS-clipboard read). See
   *  packages/frontend/src/clipboard.ts. */
  clipboardPayload: import('../clipboard').ClipboardContent | null;
  /** Height of the bottom dock (AssetManager / NodePalette) in pixels.
   *  Persisted in-session only; clamped at the call site. */
  bottomDockHeight: number;
  /** Whether audio (audio nodes + unmuted video) is audible in the EDITOR
   *  viewport. Off by default so authoring isn't noisy; the viewer/output page
   *  always plays audio regardless. Session-only, not persisted. */
  editorAudioPreviewEnabled: boolean;
  /** What a viewer or audio page may play, from the project's audio route
   *  (audio/output.ts): media audio, project sounds, and the output device
   *  (an id of this page's, output windows only). Audible until a route says
   *  otherwise, so a server without one plays as before. */
  outputAudio: OutputAudio;
  /** Compose editor: snap layers to their parent's edges/centre while dragging
   *  or resizing. Persisted to localStorage. */
  composeSnapEnabled: boolean;
  /** Collapsed sections of the theme-sectioned lists (Assets dock, preset
   *  library): theme ids, `__project` for the project's own. Persisted. */
  collapsedSections: string[];
  /** Compose view: when on, dragging a 3D node inside a camera-view layer and
   *  dropping it over a model binds it to the bone under the drop (world→
   *  bone-local); dropping it clear of any model sends it back to top level.
   *  Holding Shift during a drag does the same as a one-shot. Persisted. */
  composeAttachEnabled: boolean;
  /** Editor viewport: light the scene with the default lights even when it
   *  has lights of its own (a scene without lights always gets them).
   *  Persisted. */
  workLightEnabled: boolean;
  selectedComposeLayerId: string | null;
  /** The right-hand look editor: what it was opened from and the trail of
   *  themes and looks opened in it (the current one last). It takes the
   *  Properties panel's place until something else is selected. */
  lookEditing: LookEditing | null;
  /** Open `sel` on a new trail (from the Looks dock: no origin; from an
   *  element's "Edit look": that element), or close the editor (null). */
  editLook: (sel: LookEntry | null, origin?: LookOrigin | null) => void;
  /** Open `sel` one step further along the trail ("Edit ›"); an entry
   *  already on the trail is gone back to instead. */
  pushLookEdit: (sel: LookEntry) => void;
  /** Show `sel` in place of the current entry (a duplicate replacing what
   *  was duplicated). */
  replaceLookEdit: (sel: LookEntry) => void;
  /** One step back along the trail; from its first entry, close. */
  lookEditBack: () => void;
  /** Go back to the trail's entry at `index`. */
  lookEditTo: (index: number) => void;

  // Track clips
  selectedTrackClipId: string | null;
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

  // Actions
  setProject: (id: string, name: string) => void;
  setActiveScene: (id: string | null) => void;
  setSceneSelected: (selected: boolean) => void;
  /** Upsert / drop a projected node (sync/sharedProjection.ts). */
  putProjectedNode: (node: StageObject) => void;
  dropProjectedNode: (id: string) => void;
  /** Merge live transform fields for a node; `null` drops them. */
  setLiveNode: (id: string, fields: Record<string, number> | null) => void;
  selectNode: (id: string | null) => void;
  /** Click `id` in a list of `kind` (see listSelection.ts); `order` is the
   *  list's visual order, for Shift ranges. */
  select: (
    kind: SelectionKind,
    id: string,
    mode: SelectMode,
    order?: readonly string[]
  ) => void;
  /** Set a kind's selection to exactly `ids` (in that order; the last is the
   *  primary). Empty clears it. */
  setSelection: (kind: SelectionKind, ids: readonly string[]) => void;
  clearSelection: (kind: SelectionKind) => void;
  /** Drop ids that no longer exist (deleted, here or by another peer). */
  pruneSelection: (kind: SelectionKind, alive: (id: string) => boolean) => void;
  selectBehavior: (id: string | null) => void;
  setVrmBonesForNode: (nodeId: string, bones: string[]) => void;
  clearVrmBonesForNode: (nodeId: string) => void;
  setSkeletonForNode: (nodeId: string, bones: SkeletonBone[] | null) => void;
  setVrmExpressionsForNode: (nodeId: string, expressions: string[]) => void;
  clearVrmExpressionsForNode: (nodeId: string) => void;
  setVrmMorphTargetsForNode: (nodeId: string, names: string[]) => void;
  clearVrmMorphTargetsForNode: (nodeId: string) => void;
  setLive2dParamsForNode: (nodeId: string, paramIds: string[]) => void;
  clearLive2dParamsForNode: (nodeId: string) => void;
  setVrmMaterialsForNode: (nodeId: string, names: string[]) => void;
  clearVrmMaterialsForNode: (nodeId: string) => void;
  setHoveredBone: (name: string | null, nodeId?: string | null) => void;
  setBehaviorKinds: (kinds: BehaviorKindMeta[]) => void;
  setOverliveAccounts: (
    accounts: import('../api/client').OverliveAccountRecord[]
  ) => void;
  setObsConnections: (
    connections: import('../api/client').ObsConnectionRecord[]
  ) => void;
  setActiveLogic: (id: string | null) => void;
  setActiveAction: (id: string | null) => void;
  setActionDrawerMode: (mode: ActionDrawerMode) => void;
  setActionGrouping: (g: ActionGrouping) => void;
  setActiveLogicWritable: (writable: boolean) => void;
  setSelectedSignalNode: (id: string | null) => void;
  setLogicCompact: (compact: boolean) => void;
  setSignalKindMeta: (
    kinds: import('@vspark/shared/signal').NodeKindMeta[]
  ) => void;
  requestPlaceSignalNode: (kind: string | null) => void;
  setSelectedGraphWire: (wire: SelectedGraphWire | null) => void;
  setBodyMapNode: (nodeId: string | null) => void;
  setFbxDebugVisible: (nodeId: string, visible: boolean) => void;
  setPreviewEffectsCamera: (nodeId: string | null) => void;
  selectEffect: (nodeId: string, kind: string) => void;
  clearSelectedEffect: () => void;

  selectComposeScene: (id: string | null) => void;
  /** Merge live display fields for a layer; `null` drops them. */
  setLiveLayer: (id: string, patch: Partial<ComposeLayerRecord> | null) => void;
  setLeftTab: (tab: LeftDockTab) => void;
  /** Switch the bottom dock to `tab`. A tab the Compose dock hides (Models,
   *  Animations, Behaviors, Effects) switches the left dock to Stage, so the
   *  tab can show. */
  setBottomTab: (tab: BottomDockTab) => void;
  /** Switch the bottom dock to `tab` (as `setBottomTab`) and pulse it as a
   *  hint. */
  flashBottomTab: (tab: BottomDockTab) => void;
  /** Top-bar windows, store-driven so the assistant can open them via a
   *  ui_action (open_window). The Settings window and its current tab (kept
   *  while closed, so it reopens where it was). */
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  /** Open the Settings window, at `tab` if given. */
  openSettings: (tab?: SettingsTab) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  closeSettings: () => void;
  /** A plugin account provider (`<pluginId>:<provider>`) the Accounts tab
   *  scrolls to when it opens (set by `openAccounts`). */
  accountsFocus: string | null;
  /** Open the Settings window's Accounts tab, optionally at one plugin
   *  provider's section. */
  openAccounts: (provider?: string) => void;
  mediaModalOpen: boolean;
  setMediaModalOpen: (open: boolean) => void;
  /** Which captures this tab's Media window is running (lip sync from the
   *  microphone, tracking from the camera), so the top bar can show them
   *  while the window is hidden. Written by MediaInputWindow; the standalone
   *  `/media-input` tab runs in another tab and is not seen here. */
  mediaCapture: MediaCapture;
  setMediaCapture: (c: Partial<MediaCapture>) => void;
  /** Bumped by {@link stopMediaCapture}; MediaInputWindow stops the
   *  microphone and the camera whenever it changes. */
  mediaStopNonce: number;
  /** Ask the Media window to stop every capture it runs ("Stop all"). */
  stopMediaCapture: () => void;
  /** Learned Tracking behavior whose camera preview window is open, if any. */
  learnedPreviewBehavior: string | null;
  setLearnedPreviewBehavior: (behaviorId: string | null) => void;
  connectionsModalOpen: boolean;
  setConnectionsModalOpen: (open: boolean) => void;
  /** Ask the Properties name field to focus + select-all. */
  requestFocusName: () => void;
  setBottomDockHeight: (h: number) => void;
  setEditorAudioPreviewEnabled: (on: boolean) => void;
  setOutputAudio: (o: OutputAudio) => void;
  setComposeSnapEnabled: (on: boolean) => void;
  toggleSectionCollapsed: (key: string) => void;
  setComposeAttachEnabled: (on: boolean) => void;
  setWorkLightEnabled: (on: boolean) => void;
  setClipboard: (
    payload: import('../clipboard').ClipboardContent | null
  ) => void;
  selectComposeLayer: (id: string | null) => void;

  /** Apply a UI-control action pushed by the assistant agent over the
   *  ui_action WS message (select entity, open panel/help/window, highlight). */
  dispatchUiAction: (action: unknown) => void;

  // Track clip actions
  selectTrackClip: (id: string | null) => void;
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

  // Presets
  presets: PresetSummary[];
  setPresets: (presets: PresetSummary[]) => void;
  addPreset: (preset: PresetSummary) => void;
  removePreset: (id: string) => void;

  // Update state
  updateAvailable: boolean;
  updateInfo: {
    latestVersion: string;
    releaseNotes: string | null;
    channel: UpdateChannel;
  } | null;
  pendingReload: boolean;
  setUpdateAvailable: (
    available: boolean,
    info: EditorState['updateInfo']
  ) => void;
  setPendingReload: (pending: boolean) => void;
}

/** A primary setter's effect on the sets: the kind's set becomes just `id`
 *  (or empty) unless `id` is already in it — then the set stays and `id`
 *  becomes its primary. */
function primaryOf(
  kind: SelectionKind,
  id: string | null,
  sels: EditorState['selections']
): Pick<EditorState, 'selections'> {
  const cur = sels[kind];
  const next =
    id && cur?.ids.includes(id) ? { ...cur, primary: id } : singleSelection(id);
  const out = { ...sels, [kind]: next };
  const other = otherElementKind(kind);
  if (id && other) delete out[other];
  return { selections: out };
}

function otherElementKind(kind: SelectionKind): SelectionKind | null {
  if (kind === 'scene_node') return 'compose_layer';
  if (kind === 'compose_layer') return 'scene_node';
  return null;
}

/** Store a kind's new selection and move its primary field along. */
function applySelection(kind: SelectionKind, next: ListSelection): void {
  const s = useEditorStore.getState();
  if (kind === 'scene_node') {
    s.selectNode(next.primary);
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, scene_node: next },
    }));
  } else if (kind === 'compose_layer') {
    s.selectComposeLayer(next.primary);
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, compose_layer: next },
    }));
  } else if (kind === 'track_clip') {
    s.selectTrackClip(next.primary);
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, track_clip: next },
    }));
  } else
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, [kind]: next },
    }));
}

/** Decided (user, 2026-12-28, plan D74): something that sends the bottom dock
 *  to a tab the Compose dock hides switches the left dock to Stage, so the tab
 *  shows. Returns the state patch for that (empty when nothing changes). */
function stageForHiddenTab(tab: BottomDockTab): Partial<EditorState> {
  if (
    useEditorStore.getState().leftTab !== 'compose' ||
    !COMPOSE_HIDDEN_TABS.has(tab)
  )
    return {};
  lsSet(LS.leftTab, 'scene');
  return { leftTab: 'scene' };
}

export const useEditorStore = create<EditorState>((set, get) => ({
  projectId: null,
  projectName: '',
  activeSceneId: null,
  projectedNodes: [],
  liveNodes: {},
  selectedNodeId: null,
  selections: {},
  sceneSelected: false,
  selectedBehaviorId: null,
  vrmBonesByNode: {},
  skeletonByNode: {},
  vrmExpressionsByNode: {},
  live2dParamsByNode: {},
  vrmMorphTargetsByNode: {},
  vrmMaterialsByNode: {},
  hoveredBoneName: null,
  hoveredBoneNodeId: null,
  behaviorKinds: [],
  overliveAccounts: [],
  obsConnections: [],
  activeLogicWritable: false,
  activeLogicId: null,
  activeActionId: null,
  actionDrawerMode: 'actions',
  actionGrouping: 'triggerCategory',
  selectedSignalNodeId: null,
  logicCompact: initialLogicCompact(),
  signalKindMeta: [],
  placeSignalNodeRequest: null,
  selectedGraphWire: null,
  // Remembered per node in this browser (lib/folds.ts).
  bodyMapNodeId: null,
  fbxDebugVisible: {},

  previewEffectsCamera: null,
  selectedEffect: null,

  activeComposeSceneId: null,
  liveLayers: {},
  leftTab: initialLeftTab(),
  bottomTab: initialBottomTab(),
  bottomTabFlash: 0,
  focusNameNonce: 0,
  bottomDockHeight: initialBottomDockHeight(),
  editorAudioPreviewEnabled: false,
  outputAudio: { media: true, cues: true, sinkId: null },
  composeSnapEnabled: initialComposeSnap(),
  collapsedSections: initialCollapsedSections(),
  composeAttachEnabled: initialComposeAttach(),
  workLightEnabled: initialWorkLight(),
  clipboardPayload: null,
  selectedComposeLayerId: null,
  lookEditing: null,
  editLook: (sel, origin = null) =>
    set({ lookEditing: sel ? { origin, trail: [sel] } : null }),
  pushLookEdit: (sel) =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur) return { lookEditing: { origin: null, trail: [sel] } };
      const at = cur.trail.findIndex((e) => sameEntry(e, sel));
      return {
        lookEditing: {
          ...cur,
          trail: at >= 0 ? cur.trail.slice(0, at + 1) : [...cur.trail, sel],
        },
      };
    }),
  replaceLookEdit: (sel) =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur) return { lookEditing: { origin: null, trail: [sel] } };
      return {
        lookEditing: { ...cur, trail: [...cur.trail.slice(0, -1), sel] },
      };
    }),
  lookEditBack: () =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur || cur.trail.length <= 1) return { lookEditing: null };
      return { lookEditing: { ...cur, trail: cur.trail.slice(0, -1) } };
    }),
  lookEditTo: (index) =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur || index < 0 || index >= cur.trail.length) return {};
      return { lookEditing: { ...cur, trail: cur.trail.slice(0, index + 1) } };
    }),

  selectedTrackClipId: null,
  nodeTransformOverrides: {},
  composeLayerOverrides: {},
  suppressedOverrides: new Set<string>(),

  setProject: (id, name) => set({ projectId: id, projectName: name }),
  setActiveScene: (id) => set({ activeSceneId: id }),
  setSceneSelected: (selected) => set({ sceneSelected: selected }),
  putProjectedNode: (node) =>
    set((s) => ({
      projectedNodes: s.projectedNodes.some((n) => n.id === node.id)
        ? s.projectedNodes.map((n) => (n.id === node.id ? node : n))
        : [...s.projectedNodes, node],
    })),
  dropProjectedNode: (id) =>
    set((s) => ({
      projectedNodes: s.projectedNodes.filter((n) => n.id !== id),
    })),
  setLiveNode: (id, fields) =>
    set((s) => {
      const next = { ...s.liveNodes };
      if (fields) next[id] = { ...next[id], ...fields };
      else delete next[id];
      return { liveNodes: next };
    }),
  selectNode: (id) =>
    set((s) => ({
      ...primaryOf('scene_node', id, s.selections),
      selectedNodeId: id,
      // Only clear the scene selection when actually selecting a node, not when clearing.
      sceneSelected: id != null ? false : s.sceneSelected,
      lookEditing: id != null ? null : s.lookEditing,
      selectedBehaviorId: null,
      selectedEffect: null,
    })),
  selectBehavior: (id) => set({ selectedBehaviorId: id, selectedEffect: null }),

  setVrmBonesForNode: (nodeId, bones) =>
    set((s) => ({ vrmBonesByNode: { ...s.vrmBonesByNode, [nodeId]: bones } })),
  setSkeletonForNode: (nodeId, bones) =>
    set((s) => {
      const next = { ...s.skeletonByNode };
      if (bones) next[nodeId] = bones;
      else delete next[nodeId];
      return { skeletonByNode: next };
    }),
  clearVrmBonesForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmBonesByNode };
      delete next[nodeId];
      return { vrmBonesByNode: next };
    }),
  setVrmExpressionsForNode: (nodeId, expressions) =>
    set((s) => ({
      vrmExpressionsByNode: {
        ...s.vrmExpressionsByNode,
        [nodeId]: expressions,
      },
    })),
  clearVrmExpressionsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmExpressionsByNode };
      delete next[nodeId];
      return { vrmExpressionsByNode: next };
    }),
  setVrmMorphTargetsForNode: (nodeId, names) =>
    set((s) => ({
      vrmMorphTargetsByNode: { ...s.vrmMorphTargetsByNode, [nodeId]: names },
    })),
  clearVrmMorphTargetsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmMorphTargetsByNode };
      delete next[nodeId];
      return { vrmMorphTargetsByNode: next };
    }),
  setLive2dParamsForNode: (nodeId, paramIds) =>
    set((s) => ({
      live2dParamsByNode: { ...s.live2dParamsByNode, [nodeId]: paramIds },
    })),
  clearLive2dParamsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.live2dParamsByNode };
      delete next[nodeId];
      return { live2dParamsByNode: next };
    }),
  setVrmMaterialsForNode: (nodeId, names) =>
    set((s) => ({
      vrmMaterialsByNode: { ...s.vrmMaterialsByNode, [nodeId]: names },
    })),
  clearVrmMaterialsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmMaterialsByNode };
      delete next[nodeId];
      return { vrmMaterialsByNode: next };
    }),
  setHoveredBone: (name, nodeId = null) =>
    set({ hoveredBoneName: name, hoveredBoneNodeId: name ? nodeId : null }),
  setBehaviorKinds: (kinds) => set({ behaviorKinds: kinds }),
  setOverliveAccounts: (accounts) => set({ overliveAccounts: accounts }),
  setObsConnections: (connections) => set({ obsConnections: connections }),
  setActiveLogicWritable: (writable) => set({ activeLogicWritable: writable }),
  setActiveLogic: (id) => {
    // Opening a graph (from any list — including scoped graphs in the scene /
    // compose trees) follows the main view to the Graphs tab, so the canvas is
    // what's actually shown. Clearing the active graph leaves the current tab
    // alone (the toggle-off path shouldn't yank the user away).
    if (id != null) lsSet(LS.leftTab, 'graphs');
    set((s) => ({
      activeLogicId: id,
      selectedSignalNodeId: null,
      selectedGraphWire: null,
      activeLogicWritable: false,
      leftTab: id != null ? 'graphs' : s.leftTab,
    }));
  },
  setActiveAction: (id) => set({ activeActionId: id }),
  setActionDrawerMode: (mode) => set({ actionDrawerMode: mode }),
  setActionGrouping: (g) => set({ actionGrouping: g }),
  setSelectedSignalNode: (id) => set({ selectedSignalNodeId: id }),
  setLogicCompact: (compact) => {
    lsSet(LS.logicView, compact ? 'compact' : 'detailed');
    set({ logicCompact: compact });
  },
  setSignalKindMeta: (kinds) => set({ signalKindMeta: kinds }),
  requestPlaceSignalNode: (kind) =>
    set((s) => ({
      placeSignalNodeRequest: kind
        ? { kind, nonce: (s.placeSignalNodeRequest?.nonce ?? 0) + 1 }
        : null,
    })),
  setSelectedGraphWire: (wire) => set({ selectedGraphWire: wire }),
  setBodyMapNode: (nodeId) => set({ bodyMapNodeId: nodeId }),
  setFbxDebugVisible: (nodeId, visible) =>
    set((s) => ({
      fbxDebugVisible: { ...s.fbxDebugVisible, [nodeId]: visible },
    })),
  setPreviewEffectsCamera: (nodeId) =>
    set((s) => ({
      previewEffectsCamera: s.previewEffectsCamera === nodeId ? null : nodeId,
    })),
  selectEffect: (nodeId, kind) =>
    set({ selectedEffect: { nodeId, kind }, selectedBehaviorId: null }),
  clearSelectedEffect: () => set({ selectedEffect: null }),

  selectComposeScene: (id) => set({ activeComposeSceneId: id }),
  setLiveLayer: (id, patch) =>
    set((s) => {
      const next = { ...s.liveLayers };
      if (patch) next[id] = { ...next[id], ...patch };
      else delete next[id];
      return { liveLayers: next };
    }),
  setLeftTab: (tab) => {
    lsSet(LS.leftTab, tab);
    set({ leftTab: tab });
  },
  setBottomTab: (tab) => {
    lsSet(LS.bottomTab, tab);
    set({ bottomTab: tab, ...stageForHiddenTab(tab) });
  },
  flashBottomTab: (tab) => {
    lsSet(LS.bottomTab, tab);
    set({
      bottomTab: tab,
      bottomTabFlash: Date.now(),
      ...stageForHiddenTab(tab),
    });
  },
  settingsOpen: false,
  settingsTab: 'accounts',
  openSettings: (tab) =>
    set((s) => ({ settingsOpen: true, settingsTab: tab ?? s.settingsTab })),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  closeSettings: () => set({ settingsOpen: false, accountsFocus: null }),
  accountsFocus: null,
  openAccounts: (provider) =>
    set({
      settingsOpen: true,
      settingsTab: 'accounts',
      accountsFocus: provider ?? null,
    }),
  mediaModalOpen: false,
  setMediaModalOpen: (open) => set({ mediaModalOpen: open }),
  mediaCapture: { mic: false, camera: false },
  setMediaCapture: (c) =>
    set((s) => {
      const next = { ...s.mediaCapture, ...c };
      return next.mic === s.mediaCapture.mic &&
        next.camera === s.mediaCapture.camera
        ? s
        : { mediaCapture: next };
    }),
  mediaStopNonce: 0,
  stopMediaCapture: () =>
    set((s) => ({ mediaStopNonce: s.mediaStopNonce + 1 })),
  learnedPreviewBehavior: null,
  setLearnedPreviewBehavior: (behaviorId) =>
    set({ learnedPreviewBehavior: behaviorId }),
  connectionsModalOpen: false,
  setConnectionsModalOpen: (open) => set({ connectionsModalOpen: open }),
  requestFocusName: () =>
    set((s) => ({ focusNameNonce: s.focusNameNonce + 1 })),
  setClipboard: (payload) => set({ clipboardPayload: payload }),
  setBottomDockHeight: (h) => {
    const clamped = Math.max(120, Math.min(800, Math.round(h)));
    lsSet(LS.bottomDockHeight, String(clamped));
    set({ bottomDockHeight: clamped });
  },
  setEditorAudioPreviewEnabled: (on) => set({ editorAudioPreviewEnabled: on }),
  setOutputAudio: (o) => {
    const cur = get().outputAudio;
    if (cur.media !== o.media || cur.cues !== o.cues || cur.sinkId !== o.sinkId)
      set({ outputAudio: o });
  },
  setComposeSnapEnabled: (on) => {
    lsSet(LS.composeSnap, on ? '1' : '0');
    set({ composeSnapEnabled: on });
  },
  toggleSectionCollapsed: (key) => {
    const cur = get().collapsedSections;
    const next = cur.includes(key)
      ? cur.filter((k) => k !== key)
      : [...cur, key];
    lsSet(LS.collapsedSections, JSON.stringify(next));
    set({ collapsedSections: next });
  },
  setComposeAttachEnabled: (on) => {
    lsSet(LS.composeAttach, on ? '1' : '0');
    set({ composeAttachEnabled: on });
  },
  setWorkLightEnabled: (on) => {
    lsSet(LS.workLight, on ? '1' : '0');
    set({ workLightEnabled: on });
  },
  select: (kind, id, mode, order) =>
    applySelection(
      kind,
      nextSelection(get().selections[kind], id, mode, order)
    ),
  setSelection: (kind, ids) =>
    applySelection(kind, {
      ids: [...ids],
      anchor: ids[ids.length - 1] ?? null,
      primary: ids[ids.length - 1] ?? null,
    }),
  clearSelection: (kind) => applySelection(kind, EMPTY_SELECTION),
  pruneSelection: (kind, alive) => {
    const cur = get().selections[kind];
    if (!cur) return;
    const next = prune(cur, alive);
    if (next !== cur) applySelection(kind, next);
  },
  selectComposeLayer: (id) =>
    set((s) => ({
      ...primaryOf('compose_layer', id, s.selections),
      selectedComposeLayerId: id,
      lookEditing: id != null ? null : s.lookEditing,
    })),

  dispatchUiAction: (action) => {
    if (!action || typeof action !== 'object') return;
    const a = action as Record<string, unknown>;
    const s = get();
    switch (a.type) {
      case 'select_entity': {
        const id = typeof a.id === 'string' ? a.id : null;
        // Several scene nodes or compose layers at once (multi-select
        // step 8): the last id is the primary.
        const ids = Array.isArray(a.ids)
          ? a.ids.filter((x): x is string => typeof x === 'string')
          : [];
        if (
          ids.length > 1 &&
          (a.entityKind === 'scene_node' || a.entityKind === 'compose_layer')
        ) {
          s.setLeftTab(a.entityKind === 'scene_node' ? 'scene' : 'compose');
          s.setSelection(a.entityKind, ids);
          break;
        }
        if (a.entityKind === 'scene_node') {
          s.setLeftTab('scene');
          s.selectNode(id);
        } else if (a.entityKind === 'compose_layer') {
          s.setLeftTab('compose');
          s.selectComposeLayer(id);
        } else if (a.entityKind === 'scene') {
          // Like a click on the scene row: no node or behavior stays
          // selected behind the scene settings.
          s.selectNode(null);
          if (id) s.setActiveScene(id);
          s.setSceneSelected(true);
        } else if (a.entityKind === 'compose_scene') {
          s.setLeftTab('compose');
          s.selectComposeScene(id);
        } else if (a.entityKind === 'behavior') {
          s.selectBehavior(id);
        }
        break;
      }
      case 'select_effect': {
        if (typeof a.nodeId === 'string' && typeof a.kind === 'string') {
          s.selectNode(a.nodeId);
          s.selectEffect(a.nodeId, a.kind);
        }
        break;
      }
      case 'open_logic': {
        if (typeof a.id === 'string') {
          s.setLeftTab('graphs');
          s.setActiveLogic(a.id);
        }
        break;
      }
      case 'open_panel': {
        const tab = a.tab;
        if (a.dock === 'left' && LEFT_TABS.includes(tab as LeftDockTab))
          s.setLeftTab(tab as LeftDockTab);
        else if (
          a.dock === 'bottom' &&
          BOTTOM_TABS.includes(tab as BottomDockTab)
        )
          s.flashBottomTab(tab as BottomDockTab);
        break;
      }
      case 'open_help': {
        if (typeof a.topic === 'string')
          useHelpStore
            .getState()
            .openHelp(a.topic, typeof a.anchor === 'string' ? a.anchor : null);
        break;
      }
      case 'open_window': {
        if (a.window === 'assistant') {
          const as = useAssistantStore.getState();
          if (a.open === false) as.closeAssistant();
          else as.openAssistant();
        } else if (
          a.window === 'video' ||
          a.window === 'audio' ||
          a.window === 'accounts' ||
          a.window === 'update' ||
          a.window === 'plugins'
        ) {
          // Tabs of the Settings window; closing one closes the window only
          // while that tab is showing.
          const tab = SETTINGS_TAB_FOR_WINDOW[a.window];
          if (a.open !== false) s.openSettings(tab);
          else if (s.settingsOpen && s.settingsTab === tab) s.closeSettings();
        } else if (a.window === 'media') {
          s.setMediaModalOpen(a.open !== false);
        } else if (a.window === 'connections') {
          s.setConnectionsModalOpen(a.open !== false);
        }
        break;
      }
      case 'highlight_control': {
        if (typeof a.handle === 'string') {
          // The Media button only shows while the project uses it; with it
          // hidden, open the window it stands for instead.
          if (
            !highlightControl(a.handle) &&
            a.handle.trim().replace(/^\.?(vs-)?/, '') === 'topbar-media'
          )
            s.setMediaModalOpen(true);
        }
        break;
      }
    }
  },

  selectTrackClip: (id) =>
    set((s) => ({
      ...primaryOf('track_clip', id, s.selections),
      selectedTrackClipId: id,
    })),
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
  presets: [],
  setPresets: (presets) => set({ presets }),
  addPreset: (preset) => set((s) => ({ presets: [preset, ...s.presets] })),
  removePreset: (id) =>
    set((s) => ({ presets: s.presets.filter((p) => p.id !== id) })),

  updateAvailable: false,
  updateInfo: null,
  pendingReload: false,
  setUpdateAvailable: (available, info) =>
    set({ updateAvailable: available, updateInfo: info }),
  setPendingReload: (pending) => set({ pendingReload: pending }),
}));

// Dev-only handle for debugging / e2e harnesses (inspect or poke store state
// from the console or Playwright). Never present in production builds.
if (import.meta.env.DEV) {
  (
    globalThis as unknown as { __editorStore?: typeof useEditorStore }
  ).__editorStore = useEditorStore;
}
