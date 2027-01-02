/**
 * Which clip an avatar's `scheduled_animation` timeline plays right now.
 *
 * Pure functions of the timeline, the clip metadata and a time, so every tab
 * derives the same answer from the synced documents (startEpoch and cycleStart
 * arrive translated onto this tab's clock). Nothing rewrites the timeline as
 * it plays: a repeating queue (api_controller loopMode 'queue') is a set of
 * entries stamped with a cycle, and each entry's current pass is computed here
 * from `(now - cycleStart) mod cycleMs`.
 */
import type {
  AnimationClipMeta,
  ScheduledAnimation,
} from './store/editorTypes';
import { parentIdOf } from './mesh/tree';

/** Playback layer driving a clock-anchored playhead. `startEpoch` is in this
 *  client's clock; 0 means "anchored to the epoch" (the idle base loop, so every
 *  client lands on the same phase). */
export interface ActiveAnimLayer {
  startEpoch: number;
  speed: number;
  loop: boolean;
}

/** An entry's pass relevant at `nowMs`: `start` is the latest start at or
 *  before now (null while the entry hasn't started yet), `next` the next start
 *  after now (null when it never starts again).
 *
 *  An entry without a cycle starts once, at `startEpoch`. An entry with a
 *  cycle (`cycleStart` + `cycleMs` > 0) starts at `startEpoch` and again every
 *  `cycleMs` after it: its offset into a pass is `startEpoch - cycleStart`, and
 *  the current pass's phase is `(now - cycleStart) mod cycleMs`. */
export function scheduledOccurrence(
  e: Pick<ScheduledAnimation, 'startEpoch' | 'cycleStart' | 'cycleMs'>,
  nowMs: number
): { start: number | null; next: number | null } {
  if (e.startEpoch > nowMs) return { start: null, next: e.startEpoch };
  const cycleMs = e.cycleMs;
  const cycleStart = e.cycleStart;
  if (
    typeof cycleStart !== 'number' ||
    !(typeof cycleMs === 'number' && cycleMs > 0)
  )
    return { start: e.startEpoch, next: null };
  const mod = (a: number, n: number) => ((a % n) + n) % n;
  const phase = mod(nowMs - cycleStart, cycleMs);
  const offset = mod(e.startEpoch - cycleStart, cycleMs);
  const passStart = nowMs - phase;
  const start =
    offset <= phase ? passStart + offset : passStart + offset - cycleMs;
  return { start, next: start + cycleMs };
}

interface ActiveEntry {
  entry: ScheduledAnimation;
  clip: AnimationClipMeta;
  /** This pass's start (equals entry.startEpoch without a cycle). */
  start: number;
  speed: number;
}

/** The latest started pass of any entry that resolves to a known clip and
 *  (when finite and non-looping) hasn't ended, plus the next start of any
 *  entry. */
function pickActive(
  nodeId: string,
  scheduled: ScheduledAnimation[],
  clips: Record<string, AnimationClipMeta>,
  nowMs: number
): { active: ActiveEntry | null; nextStartMs: number | null } {
  let active: ActiveEntry | null = null;
  let nextStartMs: number | null = null;
  for (const e of scheduled) {
    if (parentIdOf(e) !== nodeId) continue;
    const clip = clips[e.clipId];
    if (!clip) continue; // not yet synced/preloaded — re-resolves when it lands
    const occ = scheduledOccurrence(e, nowMs);
    if (occ.next != null && (nextStartMs == null || occ.next < nextStartMs))
      nextStartMs = occ.next;
    if (occ.start == null) continue;
    const speed = e.speed > 0 ? e.speed : 1;
    const endMs = occ.start + (clip.duration / speed) * 1000;
    if (!e.loop && endMs <= nowMs) continue; // finished, non-looping
    if (!active || occ.start > active.start)
      active = { entry: e, clip, start: occ.start, speed };
  }
  return { active, nextStartMs };
}

const layerOf = (a: ActiveEntry): ActiveAnimLayer => ({
  startEpoch: a.start,
  speed: a.speed,
  loop: a.entry.loop,
});

const endOf = (a: ActiveEntry): number | null =>
  a.entry.loop ? null : a.start + (a.clip.duration / a.speed) * 1000;

/**
 * Resolve which clip should play on an avatar right now from its idle config +
 * scheduled timeline, anchored to the synced clock (`nowMs`). The active entry
 * is the latest scheduled pass that has started, resolves to a known clip, and
 * (for a finite, non-looping entry) hasn't ended; otherwise the idle base loop.
 * Returns the clip URL to load, the playback layer, and ms until the active
 * entry next changes (for re-resolution scheduling) — any field may be null.
 */
export function resolveAvatarAnimation(
  nodeId: string,
  idle: { url: string; speed: number } | null,
  scheduled: ScheduledAnimation[],
  clips: Record<string, AnimationClipMeta>,
  nowMs: number
): {
  url: string | null;
  layer: ActiveAnimLayer | null;
  msUntilNext: number | null;
} {
  const { active, nextStartMs } = pickActive(nodeId, scheduled, clips, nowMs);
  if (active) {
    const bounds = [endOf(active), nextStartMs].filter(
      (x): x is number => x != null
    );
    return {
      url: active.clip.sourceFilePath,
      layer: layerOf(active),
      msUntilNext:
        bounds.length > 0 ? Math.max(0, Math.min(...bounds) - nowMs) : null,
    };
  }

  const msUntilNext =
    nextStartMs != null ? Math.max(0, nextStartMs - nowMs) : null;
  if (idle) {
    // Idle base loop anchored to the epoch (shared phase across clients).
    return {
      url: idle.url,
      layer: {
        startEpoch: 0,
        speed: idle.speed > 0 ? idle.speed : 1,
        loop: true,
      },
      msUntilNext,
    };
  }
  return { url: null, layer: null, msUntilNext };
}

/**
 * Resolve only the **scheduled** timeline entry active right now — no idle/base
 * fallback. Used to drive the `scheduled` clip slot independently of the loop
 * slots, so a one-shot can be faded against whatever loop is playing underneath
 * instead of replacing it outright.
 *
 * Same selection rules as `resolveAvatarAnimation`. `endsAtMs` is null for a
 * looping entry (it never retires on its own).
 */
export function resolveScheduledAnimation(
  nodeId: string,
  scheduled: ScheduledAnimation[],
  clips: Record<string, AnimationClipMeta>,
  nowMs: number
): {
  url: string | null;
  layer: ActiveAnimLayer | null;
  /** When this entry stops being active, for fade-out scheduling. */
  endsAtMs: number | null;
  /** When the next not-yet-started pass begins, for re-resolution. */
  nextStartMs: number | null;
} {
  const { active, nextStartMs } = pickActive(nodeId, scheduled, clips, nowMs);
  if (!active) return { url: null, layer: null, endsAtMs: null, nextStartMs };
  return {
    url: active.clip.sourceFilePath,
    layer: layerOf(active),
    endsAtMs: endOf(active),
    nextStartMs,
  };
}
