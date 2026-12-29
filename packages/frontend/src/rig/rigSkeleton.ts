/**
 * A loaded model's skeleton, for attaching nodes to its bones (VRM or not).
 *
 * Built once per canvas copy when an avatar or model loads, and kept on the
 * node's group (`userData.__rig`). It lists every bone of the rig (the
 * scene's `isBone` objects, plus a VRM's humanoid nodes), each with its
 * humanoid name when it has one: a VRM's own humanoid map, else the guess of
 * ./humanoidRigMap.ts.
 *
 * A stored bone attachment is either a humanoid name (`leftHand`) or a rig
 * bone by its own name (`raw:Tail_03`, see RAW_BONE_PREFIX);
 * {@link resolveRigBone} finds the Object3D for either.
 */
import type * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import { mapHumanoidRig, rawBoneName, vrm1BoneName } from './humanoidRigMap';

/** One bone of a rig, as the bone picker lists it. */
export interface SkeletonBone {
  /** The rig's own name for the bone. */
  name: string;
  /** Index of the parent bone in the same list; -1 at the top. */
  parent: number;
  /** The humanoid bone it is (VRM 1.0 name), if any. */
  humanoid: string | null;
}

export interface LoadedRig {
  bones: SkeletonBone[];
  /** The bones' objects, by the same index. */
  objects: THREE.Object3D[];
  /** humanoid name → bone index. */
  humanoidIndex: Map<string, number>;
  /** own name → index of the first bone with that name. */
  nameIndex: Map<string, number>;
}

function isUnder(obj: THREE.Object3D, root: THREE.Object3D | null): boolean {
  if (!root) return false;
  for (let p: THREE.Object3D | null = obj; p; p = p.parent)
    if (p === root) return true;
  return false;
}

/** The skeleton under `root` (a loaded glTF scene). With `vrm`, humanoid
 *  names come from the VRM; without, they are guessed from the bone names
 *  (none when the rig doesn't look humanoid). */
export function buildRig(root: THREE.Object3D, vrm?: VRM | null): LoadedRig {
  const humanByObj = new Map<THREE.Object3D, string>();
  if (vrm)
    for (const [name, hb] of Object.entries(vrm.humanoid.humanBones))
      if (hb?.node) humanByObj.set(hb.node, name);
  // three-vrm's normalized copy of the humanoid lives under the scene too;
  // it isn't part of the model's rig.
  const normalized =
    (vrm?.humanoid as { normalizedHumanBonesRoot?: THREE.Object3D } | undefined)
      ?.normalizedHumanBonesRoot ?? null;
  const objects: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (isUnder(o, normalized)) return;
    if ((o as THREE.Bone).isBone || humanByObj.has(o)) objects.push(o);
  });
  const indexOf = new Map(objects.map((o, i) => [o, i] as const));
  const parentOf = (o: THREE.Object3D) => {
    for (let p = o.parent; p; p = p.parent) {
      const i = indexOf.get(p);
      if (i !== undefined) return i;
    }
    return -1;
  };
  const guessed = vrm ? null : mapHumanoidRig(objects.map((o) => o.name));
  const bones = objects.map((o, i) => ({
    name: o.name,
    parent: parentOf(o),
    humanoid: vrm ? (humanByObj.get(o) ?? null) : (guessed!.get(i) ?? null),
  }));
  const humanoidIndex = new Map<string, number>();
  const nameIndex = new Map<string, number>();
  bones.forEach((b, i) => {
    if (b.humanoid && !humanoidIndex.has(b.humanoid))
      humanoidIndex.set(b.humanoid, i);
    if (b.name && !nameIndex.has(b.name)) nameIndex.set(b.name, i);
  });
  return { bones, objects, humanoidIndex, nameIndex };
}

/** The object for a stored bone reference: a humanoid name (VRM 0.x thumb
 *  names included) or `raw:<name>` — a rig bone by its own name; when two
 *  bones share that name, the first in rig order. */
export function resolveRigBone(
  rig: LoadedRig,
  ref: string
): THREE.Object3D | null {
  return rig.objects[rigBoneIndex(rig, ref)] ?? null;
}

/** The bone object `ref` names on a node's group (one canvas copy): through
 *  the rig stashed at load, else the group's VRM (`userData.__vrm`). */
export function boneOnGroup(
  group: THREE.Object3D | null | undefined,
  ref: string
): THREE.Object3D | null {
  if (!group) return null;
  const rig = group.userData.__rig as LoadedRig | undefined;
  if (rig) return resolveRigBone(rig, ref);
  const vrm = group.userData.__vrm as VRM | undefined;
  return (
    (vrm?.humanoid.getRawBoneNode(
      vrm1BoneName(ref) as Parameters<VRM['humanoid']['getRawBoneNode']>[0]
    ) as THREE.Object3D | null | undefined) ?? null
  );
}

/** Where to draw the highlight for bone `i`: from it to its first humanoid
 *  child (else its first child). Null for a leaf. */
export function highlightEnd(rig: LoadedRig, i: number): THREE.Object3D | null {
  let first: number | null = null;
  for (let c = 0; c < rig.bones.length; c++) {
    if (rig.bones[c]!.parent !== i) continue;
    if (rig.bones[c]!.humanoid) return rig.objects[c]!;
    first ??= c;
  }
  return first === null ? null : rig.objects[first]!;
}

/** The index of bone `ref` in the rig, or -1. */
export function rigBoneIndex(rig: LoadedRig, ref: string): number {
  const raw = rawBoneName(ref);
  return (
    (raw !== null
      ? rig.nameIndex.get(raw)
      : rig.humanoidIndex.get(vrm1BoneName(ref))) ?? -1
  );
}
