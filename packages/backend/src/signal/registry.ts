import type {
  SignalNodeClass,
  NodeKindMeta,
  NodePortMeta,
} from '@vspark/shared/signal';
import { getNodeDisplay, logicKindAllowed } from '@vspark/shared/signal';
import { getPortMeta, type PortMeta } from '@vspark/shared/node';
import { typeTagToResolved } from '@vspark/shared/signal_types';
import { INFER_BY_KIND } from '@vspark/shared/infer_nodes';
import { checkContributionId, RegistrationError } from '@vspark/shared/actions';
import { BehaviorId } from './nodes/behavior_id.js';
import { SettingsNode } from './nodes/settings.js';
import { SceneEntity } from './nodes/scene_entity.js';
import { ManualTrigger } from './nodes/manual_trigger.js';
import { ArmIkCalibration } from './nodes/arm_ik_calibration.js';
import { VmcPacketSource } from './nodes/vmc_packet_source.js';
import { TrackingStatus } from './nodes/tracking_status.js';
import { IFacialMocapPacketSource } from './nodes/ifacialmocap_packet_source.js';
import { RhyliveBoneMapper } from './nodes/rhylive_bone_mapper.js';
import { ArkitVrmMapper } from './nodes/arkit_vrm_mapper.js';
import { BodyCalibration } from './nodes/body_calibration.js';
import { EyeRangeMap } from './nodes/eye_range_map.js';
import { PoseManualCalibration } from './nodes/pose_manual_calibration.js';
import { PoseStyleDrivers } from './nodes/pose_style_drivers.js';
import { PoseStylize } from './nodes/pose_stylize.js';
import { PoseBroadcast } from './nodes/pose_broadcast.js';
import { BlendshapesBroadcast } from './nodes/blendshapes_broadcast.js';
import { BlendshapesSum } from './nodes/blendshapes_sum.js';
import { UnpackEvent } from './nodes/unpack_event.js';
import { PackEvent } from './nodes/pack_event.js';
import { QueueEvents } from './nodes/queue_events.js';
import { OnPoseBroadcast } from './nodes/on_pose_broadcast.js';
import { PoseInterceptorBroadcast } from './nodes/pose_interceptor_broadcast.js';
import { OnBlendshapesBroadcast } from './nodes/on_blendshapes_broadcast.js';
import { BlendshapesInterceptorBroadcast } from './nodes/blendshapes_interceptor_broadcast.js';
import { BlendshapeLimits } from './nodes/blendshape_limits.js';
import { ModelShapeOverlap } from './nodes/model_shape_overlap.js';
import { ArkitShapesBroadcast } from './nodes/arkit_shapes_broadcast.js';
import { OnArkitShapes } from './nodes/on_arkit_shapes.js';
import { EmotionProfileNode } from './nodes/emotion_profile.js';
import { EmotionDetect } from './nodes/emotion_detect.js';
import { EmotionApply } from './nodes/emotion_apply.js';
import { EmotionCaptureNode } from './nodes/emotion_capture.js';
import { Clock } from './nodes/clock.js';
import { ColourSetColour } from './nodes/colour_set.js';
import { Smooth } from './nodes/smooth.js';
import { Time } from './nodes/time.js';
import { SineWave } from './nodes/sine_wave.js';
import { EulerToQuaternion } from './nodes/euler_to_quaternion.js';
import { Multiply } from './nodes/multiply.js';
import { MathNode, Clamp, StepLookup } from './nodes/math.js';
import { DateTime } from './nodes/date_time.js';
import { Deadline } from './nodes/deadline.js';
import { ShowSequencer } from './nodes/show_sequencer.js';
import { Tally } from './nodes/tally.js';
import { PoseApplyBone } from './nodes/pose_apply_bone.js';
import { PoseMerge } from './nodes/pose_merge.js';
// Lipsync nodes
import { LipsyncSource } from './nodes/lipsync_source.js';
import { ApiControllerSource } from './nodes/api_controller_source.js';
import { VisemePassthrough } from './nodes/viseme_passthrough.js';
// MediaPipe tracking nodes
import { MediapipeSource } from './nodes/mediapipe_source.js';
import { FaceLandmarksToBlendshapes } from './nodes/face_landmarks_to_blendshapes.js';
import { PoseTorsoHeadToBones } from './nodes/pose_torso_head_to_bones.js';
import { PoseArmsToBones } from './nodes/pose_arms_to_bones.js';
import { PoseSmooth } from './nodes/pose_smooth.js';
import { HandLandmarksToBones } from './nodes/hand_landmarks_to_bones.js';
import { PoseIkTargets } from './nodes/pose_ik_targets.js';
import { IkBroadcast } from './nodes/ik_broadcast.js';
import { NotBool } from './nodes/not_bool.js';
import { HandHeightCompare } from './nodes/hand_height_compare.js';
import { TrackClipTrigger } from './nodes/track_clip_trigger.js';
import { StartClip } from './nodes/start_clip.js';
import { SpawnClip } from './nodes/spawn_clip.js';
import { Random } from './nodes/random.js';
import { SetSceneNodeParam } from './nodes/set_scene_node_param.js';
import { SetBehaviorEnabled } from './nodes/set_behavior_enabled.js';
import { SetComposeLayerParam } from './nodes/set_compose_layer_param.js';
import { SetText } from './nodes/set_text.js';
import { SetData } from './nodes/set_data.js';
import { MediaControl } from './nodes/media_control.js';
import { PlaySound } from './nodes/play_sound.js';
import { LogNode } from './nodes/log.js';
// Overlive event nodes
import { OverliveRedemption } from './nodes/overlive/redemption.js';
import { OverliveSubscription } from './nodes/overlive/subscription.js';
import { OverliveGiftBomb } from './nodes/overlive/gift_bomb.js';
import { OverliveRaid } from './nodes/overlive/raid.js';
import { OverliveFollow } from './nodes/overlive/follow.js';
import { OverliveGoal } from './nodes/overlive/goal.js';
import { OverliveChatMessage } from './nodes/overlive/chat_message.js';
import { OverliveChatFeed } from './nodes/overlive/chat_feed.js';
import { OverliveChatCommand } from './nodes/overlive/chat_command.js';
import { OverliveChatDelete } from './nodes/overlive/chat_delete.js';
import { OverliveAdStart } from './nodes/overlive/ad_start.js';
import { OverliveAdEnd } from './nodes/overlive/ad_end.js';
import { OverliveBan } from './nodes/overlive/ban.js';
import { OverliveStreamOnline } from './nodes/overlive/stream_online.js';
import { OverliveStreamOffline } from './nodes/overlive/stream_offline.js';
import { OverliveSendChat } from './nodes/overlive/send_chat.js';
import { SystemHotkey } from './nodes/system_hotkey.js';
import { Cycle } from './nodes/cycle.js';
import { SetExpression } from './nodes/set_expression.js';
// Overlive outbound action nodes
import { OverliveAnnounce, OverliveShoutout, OverliveShoutoutUser, OverliveChatColor } from './nodes/overlive/actions_chat.js';
import {
  OverliveUpdateChannel,
  OverliveStreamMarker,
  OverliveCommercial,
  OverliveSnoozeAd,
} from './nodes/overlive/actions_channel.js';
import { OverliveRedemptionStatus } from './nodes/overlive/actions_points.js';
import {
  OverliveBanUser,
  OverliveUnban,
  OverliveDeleteMessage,
  OverliveChatSettings,
  OverliveWarn,
  OverliveAutoMod,
} from './nodes/overlive/actions_moderation.js';
import {
  OverliveAddVip,
  OverliveRemoveVip,
  OverliveAddModerator,
  OverliveRemoveModerator,
} from './nodes/overlive/actions_roles.js';
import {
  OverlivePollCreate,
  OverlivePollEnd,
  OverlivePredictionCreate,
  OverlivePredictionEnd,
  OverliveRaidStart,
  OverliveRaidCancel,
} from './nodes/overlive/actions_interactive.js';
import { OverliveWhisper } from './nodes/overlive/actions_dm.js';
// OBS browser-source bridge nodes
import { ObsSceneChanged } from './nodes/obs/scene_changed.js';
import { ObsOutputState } from './nodes/obs/output_state.js';
import { ObsSetScene } from './nodes/obs/set_scene.js';
import { ObsSetTransition } from './nodes/obs/set_transition.js';
import { ObsControl } from './nodes/obs/control.js';
// OBS power tier (obs-websocket) nodes
import { ObsSetVolume } from './nodes/obs/set_volume.js';
import { ObsMute } from './nodes/obs/mute.js';
import { ObsVolumeChanged } from './nodes/obs/volume_changed.js';
import { ObsMuteChanged } from './nodes/obs/mute_changed.js';
import { ObsReplayPath } from './nodes/obs/replay_path.js';
import { ObsConnectionState } from './nodes/obs/connection_state.js';
// Render-client lifecycle (vspark-native, driven by the browser-source bridge)
import { ClientLifecycle } from './nodes/client_lifecycle.js';
// General-purpose logic nodes (Actions plan, phase 1)
import { Regex } from './nodes/regex.js';
import { IfElse } from './nodes/if_else.js';
import { Equals } from './nodes/equals.js';
import { ChatRankNode } from './nodes/chat_rank.js';
import { FormatNumber, FormatRecord, TextFormat } from './nodes/text_format.js';
import { LogicId } from './nodes/logic_id.js';
import { Cooldown } from './nodes/cooldown.js';
import { ComboThreshold, ComboTimeout } from './nodes/combo.js';
import { SendTrigger, OnTrigger } from './nodes/trigger.js';
import {
  GetVariable,
  SetVariable,
  IncrementVariable,
} from './nodes/variable.js';

// ──────────────────────────────────────────────────────────────────────────────
// All known node kinds. Import a new class here to auto-register it.
// ──────────────────────────────────────────────────────────────────────────────

const ALL_NODE_CLASSES: SignalNodeClass[] = [
  // Context / value nodes (internal — hidden from user palette)
  BehaviorId,
  SettingsNode,
  SceneEntity,
  ManualTrigger,
  ArmIkCalibration,
  // Processing nodes
  VmcPacketSource,
  TrackingStatus,
  IFacialMocapPacketSource,
  RhyliveBoneMapper,
  ArkitVrmMapper,
  BodyCalibration,
  EyeRangeMap,
  PoseManualCalibration,
  PoseStyleDrivers,
  PoseStylize,
  // Output nodes
  PoseBroadcast,
  BlendshapesBroadcast,
  BlendshapesSum,
  UnpackEvent,
  PackEvent,
  QueueEvents,
  // Interceptor nodes
  OnPoseBroadcast,
  PoseInterceptorBroadcast,
  OnBlendshapesBroadcast,
  BlendshapesInterceptorBroadcast,
  BlendshapeLimits,
  ModelShapeOverlap,
  // Raw ARKit shapes, before the mappers (tap, not an interceptor)
  ArkitShapesBroadcast,
  OnArkitShapes,
  // Emotion detection (calibrated, from the raw ARKit shapes)
  EmotionProfileNode,
  EmotionDetect,
  EmotionApply,
  EmotionCaptureNode,
  // Math / procedural nodes
  Clock,
  Time,
  SineWave,
  EulerToQuaternion,
  Multiply,
  MathNode,
  Clamp,
  Smooth,
  ColourSetColour,
  StepLookup,
  DateTime,
  Deadline,
  ShowSequencer,
  Tally,
  PoseApplyBone,
  PoseMerge,
  // Lipsync nodes
  LipsyncSource,
  VisemePassthrough,
  // API Controller entry point
  ApiControllerSource,
  // MediaPipe tracking nodes
  MediapipeSource,
  FaceLandmarksToBlendshapes,
  PoseTorsoHeadToBones,
  PoseArmsToBones,
  PoseSmooth,
  HandLandmarksToBones,
  PoseIkTargets,
  IkBroadcast,
  // Logic utilities
  NotBool,
  HandHeightCompare,
  // Track clips
  TrackClipTrigger,
  StartClip,
  SpawnClip,
  // Runtime mutation / spawn primitives (Phase 1.5)
  Random,
  SetSceneNodeParam,
  SetBehaviorEnabled,
  SetComposeLayerParam,
  SetText,
  SetData,
  // Media playback control (fire-and-forget command bus)
  MediaControl,
  PlaySound,
  // Debug
  LogNode,
  // Overlive event nodes
  OverliveRedemption,
  OverliveSubscription,
  OverliveGiftBomb,
  OverliveRaid,
  OverliveFollow,
  OverliveGoal,
  OverliveChatMessage,
  OverliveChatFeed,
  OverliveChatCommand,
  OverliveChatDelete,
  OverliveAdStart,
  OverliveAdEnd,
  OverliveBan,
  OverliveStreamOnline,
  OverliveStreamOffline,
  OverliveSendChat,
  // Overlive outbound action nodes
  OverliveAnnounce,
  OverliveShoutout,
  OverliveShoutoutUser,
  OverliveChatColor,
  OverliveUpdateChannel,
  OverliveStreamMarker,
  OverliveCommercial,
  OverliveSnoozeAd,
  OverliveRedemptionStatus,
  OverliveBanUser,
  OverliveUnban,
  OverliveDeleteMessage,
  OverliveChatSettings,
  OverliveWarn,
  OverliveAutoMod,
  OverliveAddVip,
  OverliveRemoveVip,
  OverliveAddModerator,
  OverliveRemoveModerator,
  OverlivePollCreate,
  OverlivePollEnd,
  OverlivePredictionCreate,
  OverlivePredictionEnd,
  OverliveRaidStart,
  OverliveRaidCancel,
  OverliveWhisper,
  // OBS browser-source bridge — event sources + control actions
  ObsSceneChanged,
  ObsOutputState,
  ObsSetScene,
  ObsSetTransition,
  ObsControl,
  // OBS power tier (obs-websocket) — audio + connection
  ObsSetVolume,
  ObsMute,
  ObsVolumeChanged,
  ObsMuteChanged,
  ObsReplayPath,
  ObsConnectionState,
  // Render-client lifecycle
  ClientLifecycle,
  // System input
  SystemHotkey,
  // Flow control
  Cycle,
  IfElse,
  Cooldown,
  ComboThreshold,
  ComboTimeout,
  SendTrigger,
  OnTrigger,
  // Text / comparison helpers
  Regex,
  TextFormat,
  FormatNumber,
  FormatRecord,
  Equals,
  ChatRankNode,
  // Variables
  LogicId,
  GetVariable,
  SetVariable,
  IncrementVariable,
  // Runtime output
  SetExpression,
];

const registry = new Map<string, SignalNodeClass>(
  ALL_NODE_CLASSES.map((cls) => [cls.kind, cls])
);

/** Every node kind: the built-ins, then plugin kinds in registration order.
 *  Consumers hold this map, so kinds registered later are seen by them. */
export const NODE_REGISTRY: ReadonlyMap<string, SignalNodeClass> = registry;

/** kind → plugin id, for kinds a plugin registered. */
const PLUGIN_OF = new Map<string, string>();

/**
 * Add a plugin's node kinds. Each kind must start with `<pluginId>_` and the
 * class must be decorated with the host's `@SignalNode` (a plugin that bundled
 * its own copy of the decorators produces classes the engine cannot see the
 * ports of — refused here rather than failing later in a graph).
 * All-or-nothing: nothing is registered when one class is refused.
 */
export function registerNodeKinds(
  pluginId: string,
  classes: readonly SignalNodeClass[]
): void {
  const seen = new Set<string>();
  for (const cls of classes) {
    checkContributionId(pluginId, cls.kind, 'node kind');
    if (registry.has(cls.kind) || seen.has(cls.kind))
      throw new RegistrationError(`node kind "${cls.kind}" already exists`);
    if (!getNodeDisplay(cls))
      throw new RegistrationError(
        `node kind "${cls.kind}" is not decorated with the host's @SignalNode`
      );
    seen.add(cls.kind);
  }
  for (const cls of classes) {
    registry.set(cls.kind, cls);
    PLUGIN_OF.set(cls.kind, pluginId);
  }
}

/** Remove a plugin's node kinds (a failed activation, tests). Graphs that use
 *  them load the nodes as unknown kinds. */
export function unregisterNodeKinds(pluginId: string): void {
  for (const [kind, p] of PLUGIN_OF) {
    if (p !== pluginId) continue;
    registry.delete(kind);
    PLUGIN_OF.delete(kind);
  }
}

/** The plugin that registered `kind`, or undefined for a built-in kind. */
export function pluginOfNodeKind(kind: string): string | undefined {
  return PLUGIN_OF.get(kind);
}

function toPortMeta(p: PortMeta): NodePortMeta {
  return {
    name: p.name,
    resolved: typeTagToResolved(p.typeTag, p.transport),
    typeTag: p.typeTag,
    transport: p.transport,
  };
}

/**
 * Refuse the nodes of `d` that a graph owned by `ownerKind` may not hold (the
 * kind's `owners` metadata, `logicKindAllowed`). A node `prev` already had
 * (same id and kind) is kept: the graph was saved before its kind's owner list
 * left this owner out, and refusing every write would leave the rest of it
 * uneditable. Only ADDING such a node is refused. A kind that is not
 * registered has no metadata and is not refused here.
 */
export function checkNodeOwners(
  d: { nodes: ReadonlyArray<{ id: string; kind: string }> },
  ownerKind: string,
  graphName: string,
  prev?: { nodes: ReadonlyArray<{ id: string; kind: string }> }
): void {
  const kept = new Set(
    (prev?.nodes ?? []).map((n) => `${n.id}\u0000${n.kind}`)
  );
  for (const n of d.nodes) {
    const cls = registry.get(n.kind);
    const display = cls ? getNodeDisplay(cls) : undefined;
    if (logicKindAllowed(display, ownerKind)) continue;
    if (kept.has(`${n.id}\u0000${n.kind}`)) continue;
    throw new Error(
      `${graphName} cannot use the "${display?.label ?? n.kind}" node ` +
        `(${n.kind}): it only works in ${display!.owners!.join(', ')} ` +
        `graphs, not '${ownerKind}'.`
    );
  }
}

export function getAllNodeKindMeta(): NodeKindMeta[] {
  return [...registry.values()].map((cls) => {
    const ports = getPortMeta(cls);
    const plugin = PLUGIN_OF.get(cls.kind);
    return {
      kind: cls.kind,
      inputPorts: ports.filter((p) => p.direction === 'in').map(toPortMeta),
      outputPorts: ports.filter((p) => p.direction === 'out').map(toPortMeta),
      display: getNodeDisplay(cls),
      dynamic: cls.kind in INFER_BY_KIND,
      ...(plugin ? { plugin } : {}),
    };
  });
}
