/**
 * Avatar animation, read from the replica: the imported animation clips and
 * each avatar's clip timeline (`scheduled_animation`).
 */
import { useMeshChildren, useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import type {
  AnimationClipMeta,
  ScheduledAnimation,
} from '../store/editorTypes';

/** Imported animation clips, by id. */
export function useAnimationClips(): Record<string, AnimationClipMeta> {
  return useMeshSelector(
    useCollection<AnimationClipMeta>('animation_clip'),
    '**',
    (c) => Object.fromEntries(c.all().map((a) => [a.id, a]))
  );
}

/** An avatar's clip timeline. */
export function useNodeSchedule(nodeId: string): ScheduledAnimation[] {
  return useMeshChildren(
    useCollection<ScheduledAnimation>('scheduled_animation'),
    nodeId
  );
}
