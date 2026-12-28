import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import type { StageObject } from '../../store/editorStore';
import { commitNodePatch } from '../../mesh/writes';
import { worldToBoneLocalTransform, worldTransform } from './boneAttachPick';

/** Re-attaching and detaching from Properties ("Attached to"). Both keep the
 *  node where it is on screen (decided 2026-12-28, bone-workflow decision 11),
 *  the way the Compose attach-on-drop does: the node's drawn world transform is
 *  re-expressed under the new bone, or under the scene's top level. When the
 *  node or the avatar is not drawn (its scene isn't the one in the viewport,
 *  or the model hasn't loaded) only the attachment changes, as a tree drop
 *  does. One patch, so it is one undo step.
 *
 *  The viewport module is loaded on use: Properties doesn't otherwise pull
 *  in the 3D renderer. */

async function nodeGroup(nodeId: string) {
  const { getNodeGroup } = await import('./Viewport');
  return getNodeGroup(nodeId);
}

/** Attach `nodeId` to `bone` of `avatarId`. */
export async function reattachToBone(
  nodeId: string,
  avatarId: string,
  bone: string
): Promise<void> {
  const patch: Partial<StageObject> = {
    parentId: avatarId,
    boneAttachment: bone,
  };
  const group = await nodeGroup(nodeId);
  // The avatar's VRM in the same canvas as the node's group (each canvas
  // loads its own copy; the group carries it, see getVrmForScene).
  const vrm = (await nodeGroup(avatarId))?.userData.__vrm as VRM | undefined;
  const boneNode =
    vrm?.humanoid.getRawBoneNode(bone as VRMHumanBoneName) ?? null;
  if (group && boneNode)
    patch.components = {
      transform: {
        type: 'transform',
        ...worldToBoneLocalTransform(group, boneNode),
      },
    } as StageObject['components'];
  commitNodePatch(nodeId, patch);
}

/** Detach `nodeId` from its bone to the scene's top level. */
export async function detachFromBoneKeepPlace(nodeId: string): Promise<void> {
  const patch: Partial<StageObject> = { parentId: null, boneAttachment: null };
  const group = await nodeGroup(nodeId);
  if (group)
    patch.components = {
      transform: { type: 'transform', ...worldTransform(group) },
    } as StageObject['components'];
  commitNodePatch(nodeId, patch);
}
