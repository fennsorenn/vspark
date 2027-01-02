/**
 * Track-clip transport state, read from the replica (writes: ./playbackWrites).
 */
import { useMeshDoc, useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import type { ClipPlayback } from '../store/editorTypes';
import { playbackDocId } from '@vspark/shared/clipPlayback';
import { parentOf } from './tree';

/** Clip transport state, by clip id (the documents are keyed `pb:<clipId>`). */
export function useClipPlaybacks(): Record<string, ClipPlayback> {
  return useMeshSelector(
    useCollection<ClipPlayback>('clip_playback'),
    '**',
    (c) => Object.fromEntries(c.all().map((p) => [parentOf(p)?.id, p]))
  );
}

/** One clip's transport state. */
export function useClipPlayback(clipId: string): ClipPlayback | undefined {
  return useMeshDoc(
    useCollection<ClipPlayback>('clip_playback'),
    playbackDocId(clipId)
  );
}
