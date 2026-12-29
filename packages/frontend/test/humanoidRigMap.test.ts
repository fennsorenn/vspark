/** Guessing humanoid bone names for non-VRM rigs (rig/humanoidRigMap.ts). */
import { describe, it, expect } from 'vitest';
import {
  classifyBoneName,
  mapHumanoidRig,
  rawBoneName,
  rawBoneRef,
  tokenizeBoneName,
  vrm1BoneName,
  vrm1BoneNames,
} from '../src/rig/humanoidRigMap';

/** name → humanoid name for a rig's bone list. */
function mapped(names: string[]): Record<string, string> {
  const m = mapHumanoidRig(names);
  return Object.fromEntries([...m].map(([i, h]) => [names[i]!, h]));
}

const MIXAMO = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'HeadTop_End',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'LeftHandThumb1',
  'LeftHandThumb2',
  'LeftHandThumb3',
  'LeftHandThumb4',
  'LeftHandIndex1',
  'LeftHandIndex2',
  'LeftHandIndex3',
  'LeftHandIndex4',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'LeftToeBase',
  'LeftToe_End',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
];

describe('tokenizeBoneName', () => {
  it('splits on separators, namespaces, camelCase and digits', () => {
    expect(tokenizeBoneName('mixamorig:LeftHandIndex1')).toEqual([
      'mixamorig',
      'left',
      'hand',
      'index',
      '1',
    ]);
    expect(tokenizeBoneName('DEF-upper_arm.L.001')).toEqual([
      'def',
      'upper',
      'arm',
      'l',
      '001',
    ]);
    expect(tokenizeBoneName('Bip01 L Thigh')).toEqual([
      'bip',
      '01',
      'l',
      'thigh',
    ]);
    expect(tokenizeBoneName('J_Bip_C_UpperChest')).toEqual([
      'j',
      'bip',
      'c',
      'upper',
      'chest',
    ]);
  });
});

describe('classifyBoneName', () => {
  it('reads part, side and number', () => {
    expect(classifyBoneName('upperarm_l')).toMatchObject({
      part: 'UpperArm',
      side: 'left',
    });
    expect(classifyBoneName('spine_02')).toMatchObject({ part: 'spine', n: 2 });
    expect(classifyBoneName('f_index.01.R')).toMatchObject({
      part: 'Index',
      side: 'right',
      n: 1,
      finger: true,
    });
    expect(classifyBoneName('DEF-thigh.L')).toMatchObject({ deform: true });
  });

  it('skips helpers and contradictions', () => {
    for (const n of [
      'upperarm_twist_01_l',
      'ik_hand_l',
      'MCH-thigh_parent.L',
      'ORG-thigh.L',
      'thigh_fk.L',
      'HeadTop_End',
      'index_metacarpal_l',
      'root',
      'Left_Right_Hand',
      'pelvis.L',
      'hand',
      'Tail_03',
    ])
      expect(classifyBoneName(n), n).toBeNull();
  });
});

describe('mapHumanoidRig', () => {
  it('maps Mixamo, with or without a namespace', () => {
    const want = {
      Hips: 'hips',
      Spine: 'spine',
      Spine1: 'chest',
      Spine2: 'upperChest',
      Neck: 'neck',
      Head: 'head',
      LeftShoulder: 'leftShoulder',
      LeftArm: 'leftUpperArm',
      LeftForeArm: 'leftLowerArm',
      LeftHand: 'leftHand',
      LeftHandThumb1: 'leftThumbMetacarpal',
      LeftHandThumb2: 'leftThumbProximal',
      LeftHandThumb3: 'leftThumbDistal',
      LeftHandIndex1: 'leftIndexProximal',
      LeftHandIndex2: 'leftIndexIntermediate',
      LeftHandIndex3: 'leftIndexDistal',
      RightShoulder: 'rightShoulder',
      RightArm: 'rightUpperArm',
      RightForeArm: 'rightLowerArm',
      RightHand: 'rightHand',
      LeftUpLeg: 'leftUpperLeg',
      LeftLeg: 'leftLowerLeg',
      LeftFoot: 'leftFoot',
      LeftToeBase: 'leftToes',
      RightUpLeg: 'rightUpperLeg',
      RightLeg: 'rightLowerLeg',
      RightFoot: 'rightFoot',
    };
    expect(mapped(MIXAMO)).toEqual(want);
    for (const prefix of ['mixamorig:', 'mixamorig1:', 'mixamorig_']) {
      const names = MIXAMO.map((n) => prefix + n);
      const got = mapped(names);
      expect(got[`${prefix}LeftHandIndex2`]).toBe('leftIndexIntermediate');
      expect(Object.keys(got)).toHaveLength(Object.keys(want).length);
    }
  });

  it('maps Unreal (UE4 mannequin)', () => {
    const names = [
      'root',
      'pelvis',
      'spine_01',
      'spine_02',
      'spine_03',
      'neck_01',
      'head',
      'clavicle_l',
      'upperarm_l',
      'upperarm_twist_01_l',
      'lowerarm_l',
      'hand_l',
      'thumb_01_l',
      'thumb_02_l',
      'thumb_03_l',
      'index_01_l',
      'index_02_l',
      'index_03_l',
      'pinky_01_l',
      'clavicle_r',
      'upperarm_r',
      'lowerarm_r',
      'hand_r',
      'thigh_l',
      'calf_l',
      'foot_l',
      'ball_l',
      'thigh_r',
      'calf_r',
      'foot_r',
      'ball_r',
      'ik_hand_root',
      'ik_hand_l',
    ];
    expect(mapped(names)).toMatchObject({
      pelvis: 'hips',
      spine_01: 'spine',
      spine_02: 'chest',
      spine_03: 'upperChest',
      neck_01: 'neck',
      head: 'head',
      clavicle_l: 'leftShoulder',
      upperarm_l: 'leftUpperArm',
      lowerarm_l: 'leftLowerArm',
      hand_l: 'leftHand',
      thumb_01_l: 'leftThumbMetacarpal',
      thumb_03_l: 'leftThumbDistal',
      index_02_l: 'leftIndexIntermediate',
      pinky_01_l: 'leftLittleProximal',
      thigh_l: 'leftUpperLeg',
      calf_l: 'leftLowerLeg',
      foot_l: 'leftFoot',
      ball_r: 'rightToes',
    });
    const got = mapped(names);
    expect(got.upperarm_twist_01_l).toBeUndefined();
    expect(got.ik_hand_l).toBeUndefined();
    expect(got.root).toBeUndefined();
  });

  it('maps a Rigify metarig spine chain and DEF bones', () => {
    const names = [
      'DEF-spine',
      'DEF-spine.001',
      'DEF-spine.002',
      'DEF-spine.003',
      'DEF-spine.004',
      'DEF-spine.005',
      'DEF-spine.006',
      'ORG-spine',
      'head',
      'DEF-shoulder.L',
      'DEF-upper_arm.L',
      'DEF-upper_arm.L.001',
      'DEF-forearm.L',
      'DEF-hand.L',
      'DEF-f_index.01.L',
      'DEF-thumb.01.L',
      'DEF-upper_arm.R',
      'DEF-forearm.R',
      'DEF-hand.R',
      'upper_arm_fk.R',
      'DEF-thigh.L',
      'DEF-shin.L',
      'DEF-foot.L',
      'DEF-toe.L',
      'DEF-thigh.R',
      'DEF-shin.R',
    ];
    expect(mapped(names)).toMatchObject({
      'DEF-spine': 'hips',
      'DEF-spine.001': 'spine',
      'DEF-spine.002': 'chest',
      'DEF-spine.003': 'upperChest',
      'DEF-spine.004': 'neck',
      'DEF-spine.006': 'head',
      'DEF-shoulder.L': 'leftShoulder',
      'DEF-upper_arm.L': 'leftUpperArm',
      'DEF-forearm.L': 'leftLowerArm',
      'DEF-hand.L': 'leftHand',
      'DEF-f_index.01.L': 'leftIndexProximal',
      'DEF-thumb.01.L': 'leftThumbMetacarpal',
      'DEF-thigh.L': 'leftUpperLeg',
      'DEF-shin.L': 'leftLowerLeg',
      'DEF-foot.L': 'leftFoot',
      'DEF-toe.L': 'leftToes',
    });
    const got = mapped(names);
    expect(got['DEF-upper_arm.L.001']).toBeUndefined();
    expect(got.head).toBeUndefined();
  });

  it('maps a plain metarig and look-alike schemes', () => {
    expect(
      mapped([
        'spine',
        'spine.001',
        'spine.004',
        'spine.006',
        'upper_arm.L',
        'upper_arm.R',
        'thigh.L',
        'thigh.R',
        'shin.L',
      ])
    ).toMatchObject({
      spine: 'hips',
      'spine.001': 'spine',
      'spine.006': 'head',
      'shin.L': 'leftLowerLeg',
    });
    expect(
      mapped([
        'J_Bip_C_Hips',
        'J_Bip_C_Spine',
        'J_Bip_C_Chest',
        'J_Bip_C_UpperChest',
        'J_Bip_C_Neck',
        'J_Bip_C_Head',
        'J_Bip_L_UpperArm',
        'J_Bip_R_UpperArm',
        'J_Bip_L_UpperLeg',
        'J_Bip_R_UpperLeg',
        'J_Sec_Hair1_01',
      ])
    ).toMatchObject({
      J_Bip_C_Spine: 'spine',
      J_Bip_C_Chest: 'chest',
      J_Bip_C_UpperChest: 'upperChest',
      J_Bip_L_UpperArm: 'leftUpperArm',
    });
    expect(
      mapped([
        'Bip01 Pelvis',
        'Bip01 Spine',
        'Bip01 Head',
        'Bip01 L UpperArm',
        'Bip01 R UpperArm',
        'Bip01 L Thigh',
        'Bip01 R Thigh',
      ])
    ).toMatchObject({
      'Bip01 Pelvis': 'hips',
      'Bip01 L Thigh': 'leftUpperLeg',
    });
  });

  it('is case- and separator-insensitive', () => {
    const names = [
      'HIPS',
      'spine',
      'HEAD',
      'Upper-Arm-L',
      'upper arm r',
      'THIGH_L',
      'Thigh.R',
    ];
    expect(mapped(names)).toEqual({
      HIPS: 'hips',
      spine: 'spine',
      HEAD: 'head',
      'Upper-Arm-L': 'leftUpperArm',
      'upper arm r': 'rightUpperArm',
      THIGH_L: 'leftUpperLeg',
      'Thigh.R': 'rightUpperLeg',
    });
  });

  it('gives no humanoid names to a rig missing core bones', () => {
    // A tail rig, a quadruped and a half body: no hips / head / legs.
    expect(mapHumanoidRig(['Root', 'Tail_01', 'Tail_02']).size).toBe(0);
    expect(
      mapHumanoidRig(['pelvis', 'spine_01', 'neck_01', 'head', 'tail_01']).size
    ).toBe(0);
    expect(
      mapHumanoidRig(['Hips', 'Spine', 'Head', 'LeftArm', 'RightArm']).size
    ).toBe(0);
  });
});

describe('bone references', () => {
  it('raw: refs round-trip and never look humanoid', () => {
    expect(rawBoneRef('Tail_03')).toBe('raw:Tail_03');
    expect(rawBoneName('raw:Tail_03')).toBe('Tail_03');
    expect(rawBoneName('leftHand')).toBeNull();
  });

  it('VRM 0.x thumb names become VRM 1.0 names', () => {
    expect(
      vrm1BoneNames([
        'leftThumbProximal',
        'leftThumbIntermediate',
        'leftThumbDistal',
      ])
    ).toEqual(['leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal']);
    // A 1.0 list stays as it is.
    expect(vrm1BoneNames(['leftThumbProximal', 'leftThumbMetacarpal'])).toEqual(
      ['leftThumbProximal', 'leftThumbMetacarpal']
    );
    expect(vrm1BoneName('rightThumbIntermediate')).toBe('rightThumbProximal');
    expect(vrm1BoneName('head')).toBe('head');
  });
});
