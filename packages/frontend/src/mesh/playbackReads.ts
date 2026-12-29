/**
 * Track-clip transport state, read from the replica (writes: ./playbackWrites).
 */
import {
  useCollection,
  useMeshDoc,
  useMeshSelector,
} from '@fennsorenn/mesh-react';
import type { ClipPlayback } from '../store/editorStore';
import { playbackDocId } from '@vspark/shared/clipPlayback';

/** Clip transport state, by clip id (the documents are keyed `pb:<clipId>`). */
export function useClipPlaybacks(): Record<string, ClipPlayback> {
  return useMeshSelector(
    useCollection<ClipPlayback>('clip_playback'),
    '**',
    (c) => Object.fromEntries(c.all().map((p) => [p.clipId, p]))
  );
}

/** One clip's transport state. */
export function useClipPlayback(clipId: string): ClipPlayback | undefined {
  return useMeshDoc(
    useCollection<ClipPlayback>('clip_playback'),
    playbackDocId(clipId)
  );
}
