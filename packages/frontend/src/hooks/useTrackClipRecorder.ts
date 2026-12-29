import { useCallback } from 'react';
import { useSelectionStore } from '../store/selectionStore';
import { useLayoutStore } from '../store/layoutStore';
import { displayPlayhead } from '@vspark/shared/clipPlayback';
import { commitKeyframe, commitLaneCreate } from '../mesh/clipWrites';
import type {
  TrackClipKeyframeRecord,
  TrackClipLaneRecord,
  TrackClipTargetKind,
} from '../api/client';
import { defaultBezierHandles } from '../components/editor/TrackClipTimeline';
import { trackClipRecordOf, useTrackClip } from '../mesh/clipReads';
import { useClipPlaybacks } from '../mesh/playbackReads';
import { collectionOf } from '../mesh/docs';

const KF_TIME_EPSILON = 1e-3;

interface RecordOpts {
  targetKind: TrackClipTargetKind;
  targetId: string;
  paramPath: string;
  value: number;
}

/** Hook: emits keyframe-recording actions targeted at the currently-selected track clip,
 *  at the clip's current playhead (live playback time, or 0 when stopped).
 *  `canRecord` is true only when the bottom dock is on the Clips tab AND a clip is selected. */
export function useTrackClipRecorder(): {
  canRecord: boolean;
  recordKeyframe: (opts: RecordOpts) => Promise<void>;
  recordKeyframes: (entries: RecordOpts[]) => Promise<void>;
} {
  const bottomTab = useLayoutStore((s) => s.bottomTab);
  const selectedClipId = useSelectionStore((s) => s.selectedTrackClipId);
  const playback = useClipPlaybacks();
  const selectedClip = useTrackClip(selectedClipId) ?? null;
  const canRecord = bottomTab === 'clips' && selectedClip != null;

  const currentPlayhead = useCallback((): number => {
    if (!selectedClip) return 0;
    // Derived from the synced document, same as everywhere else — recording a
    // keyframe at "now" has to mean the same instant the viewport is showing.
    return (
      displayPlayhead(playback[selectedClip.id], selectedClip.duration) ?? 0
    );
  }, [selectedClip, playback]);

  /** Find an existing lane for (targetKind, targetId, paramPath), or create it. */
  const ensureLane = useCallback(
    async (
      clipId: string,
      opts: {
        targetKind: TrackClipTargetKind;
        targetId: string;
        paramPath: string;
        defaultValue: number;
      }
    ): Promise<TrackClipLaneRecord> => {
      // Re-read from the replica each time so we don't stale-cache between calls within one frame.
      const clip = trackClipRecordOf(collectionOf('track_clip').get(clipId));
      const existing = clip?.lanes.find(
        (l) =>
          l.targetKind === opts.targetKind &&
          l.targetId === opts.targetId &&
          l.paramPath === opts.paramPath
      );
      if (existing) return existing;
      return commitLaneCreate(clipId, {
        targetKind: opts.targetKind,
        targetId: opts.targetId,
        paramPath: opts.paramPath,
        defaultValue: opts.defaultValue,
      });
    },
    []
  );

  /** Insert (or update at same t) a keyframe on the given lane and persist.
   *  New keyframes default to bezier easing with handle offsets seeded from the
   *  surrounding segments (Δt = 0.5 of the segment length, Δv = 0). */
  const upsertKeyframe = useCallback(
    async (
      lane: TrackClipLaneRecord,
      t: number,
      value: number
    ): Promise<void> => {
      const existing = lane.keyframes.find(
        (k) => Math.abs(k.t - t) <= KF_TIME_EPSILON
      );
      let next: TrackClipKeyframeRecord;
      if (existing) {
        next = { ...existing, value };
      } else {
        const draft: TrackClipKeyframeRecord = {
          id: cryptoId(),
          t,
          value,
          easing: 'bezier',
          inHandleTFraction: null,
          inHandleVFraction: null,
          outHandleTFraction: null,
          outHandleVFraction: null,
        };
        next = { ...draft, ...defaultBezierHandles(draft) };
      }
      // One keyframe, one write: recording a take used to re-send the lane's
      // whole keyframe list per sample, which on a 60Hz record is the entire
      // lane on the wire every frame — and one undo entry per sample.
      commitKeyframe(lane.clipId, lane.id, next);
    },
    []
  );

  const recordKeyframe = useCallback(
    async (opts: RecordOpts) => {
      if (!selectedClip) return;
      const t = currentPlayhead();
      const lane = await ensureLane(selectedClip.id, {
        targetKind: opts.targetKind,
        targetId: opts.targetId,
        paramPath: opts.paramPath,
        defaultValue: opts.value,
      });
      // Re-read the lane after possible creation, so we have the latest keyframes.
      const liveLane =
        trackClipRecordOf(
          collectionOf('track_clip').get(selectedClip.id)
        )?.lanes.find((l) => l.id === lane.id) ?? lane;
      await upsertKeyframe(liveLane, t, opts.value);
    },
    [selectedClip, currentPlayhead, ensureLane, upsertKeyframe]
  );

  const recordKeyframes = useCallback(
    async (entries: RecordOpts[]) => {
      // Sequential to avoid races on ensureLane reads from the store snapshot.
      for (const e of entries) await recordKeyframe(e);
    },
    [recordKeyframe]
  );

  return { canRecord, recordKeyframe, recordKeyframes };
}

function cryptoId(): string {
  const c: { randomUUID?: () => string } = (globalThis.crypto ?? {}) as {
    randomUUID?: () => string;
  };
  return c.randomUUID
    ? c.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
