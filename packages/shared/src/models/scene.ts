/**
 * Scene document types: scenes, their nodes and what hangs off a node (behaviors,
 * camera effects, imported animation clips, the avatar's timeline).
 */
import { clockField, field, model } from '@fennsorenn/mesh';
import { type Dto, nonEmpty } from './rows.js';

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

/** What a node of a scene may hang off: another node, or the scene itself. What
 *  hangs off a node may hang off the scene too. */
export const SCENE_PARENTS = ['scene', 'scene_node'];

/** What a scene and a node of one have in common. Not a document type. */
class SceneObject {
  @field('uuid') id!: string;
  @field('json') components!: Record<string, unknown>;
}

/** The share a document with a remoteRef mounts: of a scene, or of an object
 *  placed in one. */
const mounted = (rtype: 'scene' | 'scene_node', d: Dto) => {
  const r = remoteRefOf(d);
  return r
    ? { home: r.ownerPeerId, root: { rtype, id: r.remoteObjectId } }
    : null;
};

/**
 * A scene: the root of its nodes, below its project. Its `properties` are the
 * scene's runtime settings. A node never becomes a scene, nor the other way
 * round.
 *
 * A scene shared from another home is cached unchanged, below its share document
 * in the receiving peer's tree (mesh share.ts). A scene with a remoteRef is a
 * mount: it belongs to this peer's own project and shows the scene it names.
 */
@model('scene', { parents: ['project'], ordered: false })
export class SceneModel extends SceneObject {
  static mountOf(d: Dto) {
    return mounted('scene', d);
  }
}

/** Everything in a scene: avatars, cameras, lights, groups ... One of kind
 *  'remote_object' mounts an object another home shares. */
@model('scene_node', { parents: SCENE_PARENTS, ordered: false })
export class SceneNodeModel extends SceneObject {
  static mountOf(d: Dto) {
    return mounted('scene_node', d);
  }
}

@model('behavior', { parents: SCENE_PARENTS, ordered: false })
export class BehaviorModel {
  @field('uuid') id!: string;
}

@model('camera_effect', { parents: SCENE_PARENTS, ordered: false })
export class CameraEffectModel {
  @field('uuid') id!: string;
}

/** FBX/BVH imports belong to their source node. */
@model('animation_clip', { parents: SCENE_PARENTS, ordered: false })
export class AnimationClipModel {
  @field('uuid') id!: string;
}

/** A timeline entry belongs to its avatar node; startEpoch and cycleStart
 *  (the start of a repeating queue's first pass) are wall-clock anchors on
 *  the writer's clock. cycleMs is a length, not a time, so it isn't one. */
@model('scheduled_animation', { parents: SCENE_PARENTS, ordered: false })
export class ScheduledAnimationModel {
  @field('uuid') id!: string;
  @clockField() @field('timestamp') startEpoch!: number;
  @clockField() @field('timestamp') cycleStart!: number;
}
