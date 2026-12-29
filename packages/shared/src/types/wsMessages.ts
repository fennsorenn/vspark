/** WebSocket message kinds and payloads. Re-exported from `types.ts`. */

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
