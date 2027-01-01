/**
 * Track clips, read from the replica (writes: ./clipWrites; transport state:
 * ./playbackReads).
 */
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import { mapTrackClip, type TrackClipRecord } from '../api/client';

/** Clip document (children keyed by id) → the ordered record the timeline and
 *  evaluator work with, once per document version. */
const clipCache = new WeakMap<object, TrackClipRecord>();
export function trackClipRecordOf(
  raw: Record<string, unknown> | undefined
): TrackClipRecord | undefined {
  if (!raw) return undefined;
  let rec = clipCache.get(raw);
  if (!rec) clipCache.set(raw, (rec = mapTrackClip(raw)));
  return rec;
}

/** Every track clip this tab holds, as records. */
export function useTrackClips(): TrackClipRecord[] {
  return useMeshSelector(
    useCollection<Record<string, unknown>>('track_clip'),
    '**',
    (c) => c.all().map((d) => trackClipRecordOf(d)!)
  );
}

/** One track clip, as a record. */
export function useTrackClip(id: string | null | undefined) {
  return useMeshSelector(
    useCollection<Record<string, unknown>>('track_clip'),
    id ?? '',
    (c) => trackClipRecordOf(id ? c.get(id) : undefined)
  );
}
