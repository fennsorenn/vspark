import * as THREE from 'three';

/** A node group moved under a bone. See `attachToBone`. */
export interface BoneAttachment {
  group: THREE.Object3D;
  bone: THREE.Object3D;
  holder: THREE.Group;
  /** Where the group was mounted — its visibility wrapper. */
  prev: THREE.Object3D | null;
}

/** Is `obj` and every ancestor up to the root visible? */
export function visibleChain(obj: THREE.Object3D | null): boolean {
  for (let o = obj; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** Move a node's group under a bone so it follows the bone's transform, keeping
 *  its local transform (which then reads bone-local).
 *
 *  The group goes into a `holder` under the bone rather than directly: the
 *  node's visibility (its `hidden` flag, runtime overrides, hidden ancestors)
 *  lives on the wrapper `<group visible>` it was mounted in, which the move
 *  leaves behind. `syncBoneAttachmentVisibility` copies that wrapper chain onto
 *  the holder. */
export function attachToBone(
  group: THREE.Object3D,
  bone: THREE.Object3D,
  name = 'bone-attach'
): BoneAttachment {
  const holder = new THREE.Group();
  holder.name = name;
  const prev = group.parent;
  bone.add(holder);
  holder.add(group);
  return { group, bone, holder, prev };
}

/** Undo `attachToBone`: the group returns to the parent it came from — never to
 *  the scene root, which left a deleted prop behind in the scene — and the
 *  holder leaves the bone. Safe when the group was already taken elsewhere. */
export function detachFromBone(a: BoneAttachment): void {
  if (a.group.parent === a.holder) {
    if (a.prev) a.prev.add(a.group);
    else a.holder.remove(a.group);
  }
  a.bone.remove(a.holder);
}

/** Per frame: show the holder only while the group's wrapper chain is visible. */
export function syncBoneAttachmentVisibility(a: BoneAttachment): void {
  a.holder.visible = visibleChain(a.prev);
}
