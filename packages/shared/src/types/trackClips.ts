/** Track clips. Re-exported from `types.ts`. */
import type { IdMap } from '../idMap.js';
import type { MediaAction, MediaTargetKind } from './media.js';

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
