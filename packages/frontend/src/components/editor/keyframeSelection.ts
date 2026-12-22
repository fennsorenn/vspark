/**
 * Several keyframes at once in the clip timeline (multi-select step 8,
 * dev-notes/plans/multi-select.md). A keyframe is addressed by its lane and
 * id; the selection lives in the timeline (it is view state of one clip).
 * Pure helpers — TrackClipTimeline wires them to clicks, drags and keys.
 */
import type {
  TrackClipKeyframeRecord,
  TrackClipRecord,
} from '../../api/client';

export const kfKey = (laneId: string, keyframeId: string) =>
  `${laneId}:${keyframeId}`;

export function parseKfKey(key: string): {
  laneId: string;
  keyframeId: string;
} {
  const i = key.indexOf(':');
  return { laneId: key.slice(0, i), keyframeId: key.slice(i + 1) };
}

/** Every keyframe of the clip, lane by lane, in time order. */
export function allKfKeys(clip: TrackClipRecord): string[] {
  return clip.lanes.flatMap((l) =>
    [...l.keyframes].sort((a, b) => a.t - b.t).map((k) => kfKey(l.id, k.id))
  );
}

/** The selection after a click on `key`. Plain click: just it — unless it is
 *  already part of a larger selection (so a drag moves the group). Ctrl/⌘:
 *  toggle. Shift: add the keyframes of the clicked lane between the anchor
 *  and the clicked one, in time (the anchor must be in that lane; otherwise
 *  just add the clicked one). */
export function nextKfSelection(
  clip: TrackClipRecord,
  current: ReadonlySet<string>,
  anchor: string | null,
  key: string,
  mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }
): Set<string> {
  if (mods.shiftKey) {
    const out = new Set(current);
    out.add(key);
    if (!anchor) return out;
    const a = parseKfKey(anchor);
    const b = parseKfKey(key);
    if (a.laneId !== b.laneId) return out;
    const lane = clip.lanes.find((l) => l.id === b.laneId);
    const ta = lane?.keyframes.find((k) => k.id === a.keyframeId)?.t;
    const tb = lane?.keyframes.find((k) => k.id === b.keyframeId)?.t;
    if (lane == null || ta == null || tb == null) return out;
    const [lo, hi] = ta <= tb ? [ta, tb] : [tb, ta];
    for (const k of lane.keyframes)
      if (k.t >= lo && k.t <= hi) out.add(kfKey(lane.id, k.id));
    return out;
  }
  if (mods.ctrlKey || mods.metaKey) {
    const out = new Set(current);
    if (out.has(key)) out.delete(key);
    else out.add(key);
    return out;
  }
  if (current.has(key) && current.size > 1) return new Set(current);
  return new Set([key]);
}

/** Keep only the keys whose keyframe still exists. */
export function pruneKfSelection(
  clip: TrackClipRecord,
  current: ReadonlySet<string>
): Set<string> {
  const alive = new Set(allKfKeys(clip));
  return new Set([...current].filter((k) => alive.has(k)));
}

export interface KfSnapshot {
  laneId: string;
  kf: TrackClipKeyframeRecord;
}

/** Snapshot the selected keyframes (at the start of a group drag). */
export function snapshotKfs(
  clip: TrackClipRecord,
  keys: ReadonlySet<string>
): Map<string, KfSnapshot> {
  const out = new Map<string, KfSnapshot>();
  for (const lane of clip.lanes)
    for (const kf of lane.keyframes) {
      const key = kfKey(lane.id, kf.id);
      if (keys.has(key)) out.set(key, { laneId: lane.id, kf });
    }
  return out;
}

/** Shift the snapshot in time by `dt`, limited so the whole group stays
 *  within [0, duration] (its spacing is kept). Returns the clamped shift and
 *  the moved keyframes. */
export function shiftKfs(
  snap: ReadonlyMap<string, KfSnapshot>,
  dt: number,
  duration: number
): { dt: number; moved: KfSnapshot[] } {
  const ts = [...snap.values()].map((s) => s.kf.t);
  if (ts.length === 0) return { dt: 0, moved: [] };
  const lo = -Math.min(...ts);
  const hi = duration - Math.max(...ts);
  const d = Math.max(lo, Math.min(hi, dt));
  return {
    dt: d,
    moved: [...snap.values()].map((s) => ({
      laneId: s.laneId,
      kf: { ...s.kf, t: s.kf.t + d },
    })),
  };
}
