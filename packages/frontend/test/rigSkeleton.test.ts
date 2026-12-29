/** A loaded model's skeleton and resolving stored bone references
 *  (rig/rigSkeleton.ts), on small synthetic rigs. */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import {
  boneOnGroup,
  buildRig,
  highlightEnd,
  resolveRigBone,
  rigBoneIndex,
} from '../src/rig/rigSkeleton';

/** A chain of bones under `parent`, by name; returns them by name. */
function bones(
  parent: THREE.Object3D,
  tree: Record<string, string | null>
): Record<string, THREE.Bone> {
  const out: Record<string, THREE.Bone> = {};
  for (const [name, p] of Object.entries(tree)) {
    const b = new THREE.Bone();
    b.name = name;
    (p ? out[p]! : parent).add(b);
    out[name] = b;
  }
  return out;
}

/** A Mixamo-named humanoid with a non-humanoid accessory chain. */
function mixamoScene() {
  const scene = new THREE.Group();
  const armature = new THREE.Object3D(); // not a bone: skipped
  armature.name = 'Armature';
  scene.add(armature);
  const b = bones(armature, {
    'mixamorig:Hips': null,
    'mixamorig:Spine': 'mixamorig:Hips',
    'mixamorig:Neck': 'mixamorig:Spine',
    'mixamorig:Head': 'mixamorig:Neck',
    Ponytail_01: 'mixamorig:Head',
    Ponytail_02: 'Ponytail_01',
    'mixamorig:LeftArm': 'mixamorig:Spine',
    'mixamorig:RightArm': 'mixamorig:Spine',
    'mixamorig:LeftUpLeg': 'mixamorig:Hips',
    'mixamorig:RightUpLeg': 'mixamorig:Hips',
  });
  return { scene, b };
}

describe('buildRig', () => {
  it('lists a non-VRM rig with parents and guessed humanoid names', () => {
    const { scene, b } = mixamoScene();
    const rig = buildRig(scene);
    expect(rig.bones.map((x) => x.name)).toEqual([
      'mixamorig:Hips',
      'mixamorig:Spine',
      'mixamorig:Neck',
      'mixamorig:Head',
      'Ponytail_01',
      'Ponytail_02',
      'mixamorig:LeftArm',
      'mixamorig:RightArm',
      'mixamorig:LeftUpLeg',
      'mixamorig:RightUpLeg',
    ]);
    expect(rig.bones[0]).toEqual({
      name: 'mixamorig:Hips',
      parent: -1,
      humanoid: 'hips',
    });
    expect(rig.bones[4]).toEqual({
      name: 'Ponytail_01',
      parent: 3,
      humanoid: null,
    });
    expect(resolveRigBone(rig, 'head')).toBe(b['mixamorig:Head']);
    expect(resolveRigBone(rig, 'leftUpperArm')).toBe(b['mixamorig:LeftArm']);
    expect(resolveRigBone(rig, 'raw:Ponytail_02')).toBe(b.Ponytail_02);
    // A raw ref names any bone, humanoid ones included.
    expect(resolveRigBone(rig, 'raw:mixamorig:Head')).toBe(b['mixamorig:Head']);
    expect(resolveRigBone(rig, 'leftHand')).toBeNull();
    expect(resolveRigBone(rig, 'raw:Nope')).toBeNull();
  });

  it('gives a non-humanoid rig no humanoid names', () => {
    const scene = new THREE.Group();
    bones(scene, { Root: null, Tail_01: 'Root', Tail_02: 'Tail_01' });
    const rig = buildRig(scene);
    expect(rig.bones.every((x) => x.humanoid === null)).toBe(true);
    expect(rigBoneIndex(rig, 'raw:Tail_02')).toBe(2);
    expect(rigBoneIndex(rig, 'hips')).toBe(-1);
  });

  it('resolves a duplicate name to the first bone in rig order', () => {
    const scene = new THREE.Group();
    const b = bones(scene, { Root: null, Joint: 'Root' });
    const second = new THREE.Bone();
    second.name = 'Joint';
    b.Root!.add(second);
    const rig = buildRig(scene);
    expect(rig.bones.filter((x) => x.name === 'Joint')).toHaveLength(2);
    expect(resolveRigBone(rig, 'raw:Joint')).toBe(b.Joint);
  });

  it("takes a VRM's own humanoid map and skips its normalized copy", () => {
    const scene = new THREE.Group();
    const b = bones(scene, {
      J_Bip_C_Hips: null,
      Hair_01: 'J_Bip_C_Hips',
    });
    // A humanoid node that isn't a joint (not a Bone) still counts.
    const head = new THREE.Object3D();
    head.name = 'HeadNode';
    b.J_Bip_C_Hips!.add(head);
    const normalized = new THREE.Object3D();
    const nb = new THREE.Bone();
    nb.name = 'Normalized_hips';
    normalized.add(nb);
    scene.add(normalized);
    const vrm = {
      humanoid: {
        humanBones: { hips: { node: b.J_Bip_C_Hips }, head: { node: head } },
        normalizedHumanBonesRoot: normalized,
      },
    } as unknown as VRM;
    const rig = buildRig(scene, vrm);
    expect(rig.bones).toEqual([
      { name: 'J_Bip_C_Hips', parent: -1, humanoid: 'hips' },
      { name: 'Hair_01', parent: 0, humanoid: null },
      { name: 'HeadNode', parent: 0, humanoid: 'head' },
    ]);
    expect(resolveRigBone(rig, 'head')).toBe(head);
  });

  it('reads a VRM 0.x thumb name as the VRM 1.0 bone', () => {
    const scene = new THREE.Group();
    const b = bones(scene, { Thumb2: null });
    const vrm = {
      humanoid: { humanBones: { leftThumbProximal: { node: b.Thumb2 } } },
    } as unknown as VRM;
    const rig = buildRig(scene, vrm);
    expect(resolveRigBone(rig, 'leftThumbIntermediate')).toBe(b.Thumb2);
  });
});

describe('boneOnGroup', () => {
  it("uses the rig on the group, else the group's VRM", () => {
    const { scene, b } = mixamoScene();
    const group = new THREE.Group();
    group.userData.__rig = buildRig(scene);
    expect(boneOnGroup(group, 'raw:Ponytail_01')).toBe(b.Ponytail_01);

    const bone = new THREE.Object3D();
    const vrmGroup = new THREE.Group();
    vrmGroup.userData.__vrm = {
      humanoid: { getRawBoneNode: (n: string) => (n === 'head' ? bone : null) },
    };
    expect(boneOnGroup(vrmGroup, 'head')).toBe(bone);
    expect(boneOnGroup(vrmGroup, 'hips')).toBeNull();
    expect(boneOnGroup(null, 'head')).toBeNull();
  });
});

describe('highlightEnd', () => {
  it('prefers a humanoid child, else the first child; none for a leaf', () => {
    const { scene, b } = mixamoScene();
    const rig = buildRig(scene);
    const at = (name: string) => rig.bones.findIndex((x) => x.name === name);
    // Head: only the ponytail below it.
    expect(highlightEnd(rig, at('mixamorig:Head'))).toBe(b.Ponytail_01);
    // Spine: neck and arms are humanoid; the first in rig order wins.
    expect(highlightEnd(rig, at('mixamorig:Spine'))).toBe(b['mixamorig:Neck']);
    expect(highlightEnd(rig, at('Ponytail_02'))).toBeNull();
  });
});
