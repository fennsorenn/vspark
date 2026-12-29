/**
 * Scene document types: scene nodes and what hangs off a node (behaviors,
 * camera effects, imported animation clips, the avatar's timeline).
 */
import { clockField, field, model } from '@fennsorenn/mesh';
import {
  type Dto,
  inProject,
  nonEmpty,
  type ParentRef,
  stringRef,
} from './parents.js';

/** The remote subtree a scene node points at through
 *  `components.remoteRef { ownerPeerId, remoteObjectId }`, if it has one. */
export function remoteRefOf(
  d: Dto
): { ownerPeerId: string; remoteObjectId: string } | null {
  const comps = d.components;
  const r =
    comps && typeof comps === 'object'
      ? (comps as Record<string, unknown>).remoteRef
      : undefined;
  if (!r || typeof r !== 'object') return null;
  const { ownerPeerId, remoteObjectId } = r as Record<string, unknown>;
  return nonEmpty(ownerPeerId) && nonEmpty(remoteObjectId)
    ? { ownerPeerId, remoteObjectId }
    : null;
}

/**
 * Top-level nodes have parentId null and hang off the scene root through
 * rootSceneNodeId; the scene root (rootSceneNodeId is its own id) hangs off
 * its project. A scene shared from another home is cached unchanged, so its
 * root still names its author's project; the receiving peer places it under
 * its share document in its own index (mesh share.ts), not under that
 * project. A mount document — a collab scene mount (kind 'scene') or a
 * placed object (kind 'remote_object') — is a node of this peer's own
 * project that points at such a subtree through components.remoteRef.
 */
@model('scene_node')
export class SceneNodeModel {
  @field('uuid') id!: string;
  @field('uuid') parentId!: string | null;
  @field('uuid') rootSceneNodeId!: string;
  @field('uuid') projectId!: string;
  @field('json') components!: Record<string, unknown>;

  static parent(d: Dto): ParentRef {
    return typeof d.parentId === 'string'
      ? { rtype: 'scene_node', id: d.parentId }
      : typeof d.rootSceneNodeId === 'string' && d.rootSceneNodeId !== d.id
        ? { rtype: 'scene_node', id: d.rootSceneNodeId }
        : inProject()(d);
  }

  /** A scene node with a remoteRef mounts the remote scene node it names. */
  static mountOf(
    d: Dto
  ): { home: string; root: { rtype: string; id: string } } | null {
    const r = remoteRefOf(d);
    return r
      ? {
          home: r.ownerPeerId,
          root: { rtype: 'scene_node', id: r.remoteObjectId },
        }
      : null;
  }
}

@model('behavior')
export class BehaviorModel {
  @field('uuid') id!: string;
  @field('uuid') nodeId!: string;

  static parent = stringRef('scene_node', 'nodeId');
}

@model('camera_effect')
export class CameraEffectModel {
  @field('uuid') id!: string;
  @field('uuid') nodeId!: string;

  static parent = stringRef('scene_node', 'nodeId');
}

/** FBX/BVH imports belong to their source node. */
@model('animation_clip')
export class AnimationClipModel {
  @field('uuid') id!: string;
  @field('uuid') sourceNodeId!: string;

  static parent = stringRef('scene_node', 'sourceNodeId');
}

/** A timeline entry belongs to its avatar node; startEpoch and cycleStart
 *  (the start of a repeating queue's first pass) are wall-clock anchors on
 *  the writer's clock. cycleMs is a length, not a time, so it isn't one. */
@model('scheduled_animation')
export class ScheduledAnimationModel {
  @field('uuid') id!: string;
  @field('uuid') avatarNodeId!: string;
  @clockField() @field('timestamp') startEpoch!: number;
  @clockField() @field('timestamp') cycleStart!: number;

  static parent = stringRef('scene_node', 'avatarNodeId');
}
