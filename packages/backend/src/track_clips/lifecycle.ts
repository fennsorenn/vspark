/**
 * Clip lifecycle on the backend: spotting a finished clip, and starting the
 * autoplay ones at boot.
 *
 * This is what replaces `TrackClipPlaybackManager`. The manager owned the
 * playhead in memory and scheduled a `setTimeout` per clip to stop it; there is
 * nothing to own any more, because the playhead is derived from the
 * `clip_playback` document. So finishing is derived too: read the documents this
 * server already holds, compute each playhead, and stop the ones that have run
 * past their duration.
 *
 * Only NON-LOOPING clips can finish. A looping clip's playhead wraps forever,
 * which is why the old manager only ever armed a timer for non-looping ones.
 *
 * Other clock-derived endings ride the same timer: a spawned copy ends at its
 * `endsAt` (spawn/manager.ts registers its sweep with `onSweep`).
 *
 * A clip's transport being STOPPED is a separate signal (`onClipStopped`):
 * whoever stops it — a tab's stop button, `POST /track-clips/:id/stop`, MCP's
 * `control_track_clip` (which calls that route) — writes the `clip_playback`
 * document, so the stop is spotted there, on the collection, rather than at
 * each caller. Switching a project off counts as a stop for each of its clips.
 * Running to the end does not (that is `onClipFinished`): a spawn of the clip
 * keeps its own end (spawn.md). One finish usually arrives as several
 * `stopped` writes (the sweep, every tab's evaluator); the repeats are told
 * from a stop by time (`FINISH_ECHO_S`).
 */
import { parentOf } from '@fennsorenn/mesh';
import {
  playbackDocId,
  playheadAt,
  type ClipPlaybackDoc,
} from '@vspark/shared/clipPlayback';
import { getDb } from '../db/index.js';
import { ACTIVE_PROJECT_NODES } from '../projects/activeSql.js';
import { getMeshCollection } from '../mesh/index.js';
import { stopClip, triggerClip } from './playbackDoc.js';
import { tickMediaEvents } from './mediaEvents.js';

export type ClipFinishedListener = (clipId: string) => void;
export type ClipStoppedListener = (clipId: string) => void;

const listeners = new Set<ClipFinishedListener>();
const stopListeners = new Set<ClipStoppedListener>();
/** The `clip_playback` collection the stop watch is tapped on, and its untap.
 *  Re-tapped when the collection changes (a mesh rebuild): `onClipStopped` and
 *  every sweep check, so the watch does not depend on the mesh existing when
 *  the first listener registers. */
let watched: { col: unknown; untap: () => void } | null = null;
/** The last playing transport per clip, to tell a stop from a finish. */
const lastPlaying = new Map<string, ClipPlaybackDoc>();
/** A stop this close (seconds) to the clip's end counts as the clip finishing:
 *  the peer that wrote it saw the end on its own clock. */
const FINISH_SLACK_S = 0.25;
/** When (wall clock, ms) each clip last finished. Every tab running the
 *  evaluator writes `stopped` when it sees the end, and so does the sweep; the
 *  writes after the first arrive with the transport already stopped. A
 *  `stopped` write this soon (seconds) after a finish is one of those, not a
 *  stop. Later ones are stops (e.g. the route stopping an idle clip). */
const lastFinish = new Map<string, number>();
const FINISH_ECHO_S = 2;
/** Clips the sweep is stopping right now because they finished. */
const finishing = new Set<string>();
/** Run on every sweep, after the finished clips have stopped. */
const sweepers = new Set<(now: number) => void>();
let timer: NodeJS.Timeout | null = null;

/** Notified when a clip's playback ends. Returns an unsubscribe function. */
export function onClipFinished(fn: ClipFinishedListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Run `fn` on every sweep (with the sweep's clock). Returns an unsubscribe
 *  function. */
export function onSweep(fn: (now: number) => void): () => void {
  sweepers.add(fn);
  return () => {
    sweepers.delete(fn);
  };
}

/** Duration in seconds, or undefined if this server knows of no such clip. */
function durationOf(clipId: string): number | undefined {
  const row = getDb()
    .prepare('SELECT duration FROM track_clips WHERE id = ?')
    .get(clipId) as { duration: number } | undefined;
  return row?.duration;
}

/** Duration from the clip document (a collab-mounted clip has no row), else
 *  the row. */
function clipDuration(clipId: string): number | undefined {
  const d = getMeshCollection('track_clip')?.get(clipId)?.duration;
  return typeof d === 'number' ? d : durationOf(clipId);
}

/**
 * Whether a transport going to `stopped` after `prev` is the clip running to
 * its end rather than someone stopping it. Pure, like `finishedClips`.
 */
export function isFinishStop(
  prev: ClipPlaybackDoc | undefined,
  duration: number | undefined,
  now = Date.now()
): boolean {
  if (!prev || prev.state !== 'playing' || prev.loop) return false;
  if (duration === undefined || duration <= 0) return false;
  const t = playheadAt(prev, now);
  return t !== null && t >= duration - FINISH_SLACK_S;
}

function notifyStopped(clipId: string): void {
  for (const fn of stopListeners) fn(clipId);
}

/** A `stopped` write that repeats the clip's last finish. */
function isFinishEcho(clipId: string, now: number): boolean {
  const at = lastFinish.get(clipId);
  return at !== undefined && now - at <= FINISH_ECHO_S * 1000;
}

/** Tap the `clip_playback` collection (once per collection) for stops. */
function watchStops(): void {
  const col = getMeshCollection('clip_playback');
  if (!col || watched?.col === col) return;
  watched?.untap();
  lastPlaying.clear();
  lastFinish.clear();
  for (const d of col.all() as unknown as ClipPlaybackDoc[])
    if (d.state === 'playing') lastPlaying.set(parentOf(d)!.id, d);
  const untap = col.onCommitted((c) => {
    const doc = c.doc as unknown as ClipPlaybackDoc | undefined;
    const clipId = parentOf(doc)?.id;
    if (c.op === 'remove' || !doc || !clipId) return;
    if (doc.state !== 'stopped') {
      lastFinish.delete(clipId);
      if (doc.state === 'playing') lastPlaying.set(clipId, doc);
      else lastPlaying.delete(clipId);
      return;
    }
    const prev = lastPlaying.get(clipId);
    lastPlaying.delete(clipId);
    const now = Date.now();
    if (
      finishing.has(clipId) ||
      isFinishStop(prev, clipDuration(clipId), now)
    ) {
      lastFinish.set(clipId, now);
      return;
    }
    if (!prev && isFinishEcho(clipId, now)) return;
    lastFinish.delete(clipId);
    notifyStopped(clipId);
  });
  watched = { col, untap };
}

/** Notified when a clip's transport is stopped (by a tab, a route, MCP) or its
 *  project is switched off — not when it runs to its end. Returns an
 *  unsubscribe function. */
export function onClipStopped(fn: ClipStoppedListener): () => void {
  watchStops();
  stopListeners.add(fn);
  return () => {
    stopListeners.delete(fn);
  };
}

/**
 * The clips whose playhead has run past their duration.
 *
 * Pure over its inputs so the rule can be tested without a clock, a database or
 * a mesh peer — the arithmetic is the same `playheadAt` every peer uses, which
 * is the point: a clip finishes at the moment the evaluator stops finding
 * anything to drive, not at whatever moment a timer happens to fire.
 */
export function finishedClips(
  docs: ClipPlaybackDoc[],
  duration: (clipId: string) => number | undefined,
  now = Date.now()
): string[] {
  const out: string[] = [];
  for (const d of docs) {
    if (d.state !== 'playing' || d.loop) continue;
    const clipId = parentOf(d)?.id;
    const dur = clipId && duration(clipId);
    if (!dur || dur <= 0) continue;
    const t = playheadAt(d, now);
    if (t !== null && t >= dur) out.push(clipId);
  }
  return out;
}

/** One pass: stop everything that has finished and tell the listeners. */
export function sweepFinished(now = Date.now()): string[] {
  const col = getMeshCollection('clip_playback');
  if (!col) return [];
  if (stopListeners.size > 0) watchStops();
  // A clip about to be stopped still fires the markers before its end.
  tickMediaEvents(now);
  const done = finishedClips(
    col.all() as unknown as ClipPlaybackDoc[],
    durationOf,
    now
  );
  for (const clipId of done) {
    finishing.add(clipId);
    try {
      stopClip(clipId);
    } finally {
      finishing.delete(clipId);
    }
    for (const fn of listeners) fn(clipId);
  }
  for (const fn of sweepers) fn(now);
  return done;
}

/**
 * Start the autoplay clips.
 *
 * A clip that was already playing when the process stopped needs nothing: its
 * document persisted, anchor included, so it resumes IN PHASE — that is the
 * whole reason the collection is persisted rather than replicate-only. This only
 * has to start the ones that are not playing.
 */
export function startAutoplayClips(): void {
  const col = getMeshCollection('clip_playback');
  if (!col) return;
  // Only clips of active projects (projects/activation.ts).
  const rows = getDb()
    .prepare(
      `SELECT id, loop FROM track_clips WHERE autoplay = 1 AND loop = 1 AND (${ACTIVE_CLIP_OWNER})`
    )
    .all() as { id: string; loop: number }[];
  for (const r of rows) {
    const doc = col.get(playbackDocId(r.id)) as unknown as
      | ClipPlaybackDoc
      | undefined;
    if (doc?.state === 'playing' && doc.startEpoch != null) continue;
    triggerClip(r.id, true);
  }
}

/** The clips of one project (owned by its nodes or compose layers). */
const PROJECT_CLIPS = `SELECT id, autoplay, loop FROM track_clips
  WHERE owner_node_id IN (SELECT id FROM scene_nodes WHERE project_id = ?)
     OR owner_layer_id IN (SELECT id FROM compose_layers WHERE project_id = ?)`;

/** A clip's owner belongs to an active project. */
const ACTIVE_CLIP_OWNER = `owner_node_id IN (${ACTIVE_PROJECT_NODES})
  OR owner_layer_id IN (SELECT l.id FROM compose_layers l JOIN projects p ON p.id = l.project_id WHERE p.active = 1)`;

/**
 * A project was switched on or off. Off: every clip of it that plays stops
 * (nothing of an inactive project moves), and every clip of it is reported to
 * `onClipStopped`, playing or not, so its spawns end. On: its autoplay clips
 * start.
 */
export function reconcileProjectClips(
  projectId: string,
  active: boolean
): void {
  const col = getMeshCollection('clip_playback');
  const rows = getDb().prepare(PROJECT_CLIPS).all(projectId, projectId) as {
    id: string;
    autoplay: number;
    loop: number;
  }[];
  for (const r of rows) {
    const doc = col?.get(playbackDocId(r.id)) as unknown as
      | ClipPlaybackDoc
      | undefined;
    const playing = doc?.state === 'playing' && doc.startEpoch != null;
    if (!active) {
      if (playing) stopClip(r.id);
      // Stopped or not, nothing of the clip may keep running (its spawns).
      notifyStopped(r.id);
    } else if (r.autoplay === 1 && r.loop === 1 && !playing) {
      triggerClip(r.id, true);
    }
  }
}

/** Sweep on an interval. 250ms is well inside a frame budget's tolerance for
 *  "the clip stopped": the evaluator already stops driving at `duration`, so
 *  this only governs how promptly the document catches up and dependents
 *  (spawn teardown at `endsAt`) run. */
export function startClipLifecycle(intervalMs = 250): void {
  stopClipLifecycle();
  startAutoplayClips();
  timer = setInterval(() => sweepFinished(), intervalMs);
  timer.unref?.();
}

export function stopClipLifecycle(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Test seam: drop all listeners and sweepers. */
export function resetClipLifecycle(): void {
  stopClipLifecycle();
  listeners.clear();
  sweepers.clear();
  stopListeners.clear();
  watched?.untap();
  watched = null;
  lastPlaying.clear();
  lastFinish.clear();
}
