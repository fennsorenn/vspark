/**
 * Clip event lanes, run by the backend.
 *
 * A track clip's event lane holds markers that fire a media command (play,
 * pause, seek, …) at a video or audio entity when the playhead crosses them.
 * They used to fire in every open tab, each writing its own command; now this
 * server alone fires them (decided by the user, 2026-12-11), and each command
 * lands in the entity's shared playback document stamped with the moment the
 * marker was crossed — so a video a marker starts is in phase with the clip
 * however late this tick runs.
 *
 * Positions are worked out in the clip's raw time (seconds since its anchor,
 * not wrapped), so a looping clip's n-th pass over a marker is simply
 * `marker + n × duration`.
 */
import { playheadAt, type ClipPlaybackDoc } from '@vspark/shared/clipPlayback';
import type {
  MediaAction,
  MediaCommand,
  MediaTargetKind,
} from '@vspark/shared';
import { getMeshCollection } from '../mesh/index.js';
import { mediaControlManager } from '../media_control/manager.js';

/** An event marker as a clip document holds it. */
export interface ClipMarker {
  t: number;
  action: MediaAction;
  targetKind: MediaTargetKind;
  targetId: string;
  payload?: Record<string, unknown> | null;
}

/** A marker crossing: the marker and the clip-raw time it was crossed at. */
export interface Crossing {
  marker: ClipMarker;
  rawT: number;
}

/**
 * The markers crossed going from raw clip time `prev` (exclusive) to `cur`
 * (inclusive), in order. A looping clip crosses each marker once per pass; a
 * non-looping one only within its duration.
 */
export function crossings(
  markers: readonly ClipMarker[],
  prev: number,
  cur: number,
  duration: number,
  loop: boolean
): Crossing[] {
  if (!(cur > prev) || duration <= 0) return [];
  const out: Crossing[] = [];
  for (const m of markers) {
    if (!loop) {
      if (m.t > prev && m.t <= Math.min(cur, duration))
        out.push({ marker: m, rawT: m.t });
      continue;
    }
    // Passes n with prev < m.t + n·duration <= cur.
    const first = Math.floor((prev - m.t) / duration) + 1;
    for (let n = Math.max(0, first); m.t + n * duration <= cur; n++)
      out.push({ marker: m, rawT: m.t + n * duration });
  }
  return out.sort((a, b) => a.rawT - b.rawT);
}

/** The command a marker fires. */
export function markerCommand(m: ClipMarker): MediaCommand {
  const cmd: MediaCommand = { action: m.action };
  const p = m.payload;
  if (p && typeof p.t === 'number') cmd.t = p.t;
  if (p && typeof p.volume === 'number') cmd.volume = p.volume;
  return cmd;
}

/** A newly seen anchor this close to its start fires from 0 (a clip just
 *  started); a later one fires only what comes next (this server restarted,
 *  or a paused clip resumed) instead of replaying the past. */
const FRESH_START_S = 1;

interface LaneState {
  anchor: number;
  prev: number;
}

/** Per clip: the anchor last seen and the raw time last evaluated. */
const lanes = new Map<string, LaneState>();
let timer: NodeJS.Timeout | null = null;

/** One pass over the playing clips: fire every marker crossed since the last
 *  pass. Returns how many fired (tests). */
export function tickMediaEvents(now = Date.now()): number {
  const playback = getMeshCollection('clip_playback');
  const clips = getMeshCollection('track_clip');
  if (!playback || !clips) return 0;
  let fired = 0;
  const seen = new Set<string>();
  for (const pb of playback.all() as unknown as ClipPlaybackDoc[]) {
    if (pb.state !== 'playing' || pb.startEpoch == null) continue;
    const clip = clips.get(pb.clipId) as
      | { duration?: number; events?: Record<string, ClipMarker> }
      | undefined;
    const markers = Object.values(clip?.events ?? {});
    if (!clip || markers.length === 0) continue;
    seen.add(pb.clipId);
    const cur = playheadAt(pb, now) ?? 0;
    let lane = lanes.get(pb.clipId);
    if (!lane || lane.anchor !== pb.startEpoch) {
      lane = {
        anchor: pb.startEpoch,
        prev: cur < FRESH_START_S ? -Number.EPSILON : cur,
      };
      lanes.set(pb.clipId, lane);
    }
    const speed = pb.speed || 1;
    for (const c of crossings(
      markers,
      lane.prev,
      cur,
      clip.duration ?? 0,
      pb.loop
    )) {
      const at = pb.startEpoch + (c.rawT * 1000) / speed;
      mediaControlManager.dispatch(
        c.marker.targetKind,
        c.marker.targetId,
        markerCommand(c.marker),
        at
      );
      fired++;
    }
    lane.prev = cur;
  }
  for (const id of [...lanes.keys()]) if (!seen.has(id)) lanes.delete(id);
  return fired;
}

/** Run the event lanes on an interval. A late tick only delays the write:
 *  each command carries the moment its marker was crossed. */
export function startMediaEvents(intervalMs = 50): void {
  stopMediaEvents();
  timer = setInterval(() => tickMediaEvents(), intervalMs);
  timer.unref?.();
}

export function stopMediaEvents(): void {
  if (timer) clearInterval(timer);
  timer = null;
  lanes.clear();
}
