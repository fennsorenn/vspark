/**
 * rigStore unit tests: per-node rig metadata, body map and FBX debug toggles.
 * Actions are called and state read through getState(), outside React; the
 * store is reset before each test. (Split from the former
 * editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useRigStore } from '../src/store/rigStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useRigStore.setState({
    vrmBonesByNode: {},
    vrmExpressionsByNode: {},
    vrmMorphTargetsByNode: {},
    hoveredBoneName: null,
    hoveredBoneNodeId: null,
    bodyMapNodeId: null,
    fbxDebugVisible: {},
  });
});

describe('VRM bones / expressions / morph targets', () => {
  test('setVrmBonesForNode registers bones; clear removes them', () => {
    useRigStore.getState().setVrmBonesForNode('node-1', ['hips', 'spine']);
    expect(useRigStore.getState().vrmBonesByNode['node-1']).toEqual([
      'hips',
      'spine',
    ]);
    useRigStore.getState().clearVrmBonesForNode('node-1');
    expect(useRigStore.getState().vrmBonesByNode['node-1']).toBeUndefined();
  });

  test('setVrmExpressionsForNode registers expressions; clear removes them', () => {
    useRigStore.getState().setVrmExpressionsForNode('node-1', ['happy', 'sad']);
    expect(useRigStore.getState().vrmExpressionsByNode['node-1']).toEqual([
      'happy',
      'sad',
    ]);
    useRigStore.getState().clearVrmExpressionsForNode('node-1');
    expect(
      useRigStore.getState().vrmExpressionsByNode['node-1']
    ).toBeUndefined();
  });

  test('setVrmMorphTargetsForNode registers morph targets; clear removes them', () => {
    useRigStore
      .getState()
      .setVrmMorphTargetsForNode('node-1', ['blink_L', 'blink_R']);
    expect(useRigStore.getState().vrmMorphTargetsByNode['node-1']).toEqual([
      'blink_L',
      'blink_R',
    ]);
    useRigStore.getState().clearVrmMorphTargetsForNode('node-1');
    expect(
      useRigStore.getState().vrmMorphTargetsByNode['node-1']
    ).toBeUndefined();
  });

  test('setHoveredBone stores the hovered bone name', () => {
    useRigStore.getState().setHoveredBone('leftShoulder');
    expect(useRigStore.getState().hoveredBoneName).toBe('leftShoulder');
    expect(useRigStore.getState().hoveredBoneNodeId).toBeNull();
    useRigStore.getState().setHoveredBone('head', 'avatar-1');
    expect(useRigStore.getState().hoveredBoneNodeId).toBe('avatar-1');
    useRigStore.getState().setHoveredBone(null, 'avatar-1');
    expect(useRigStore.getState().hoveredBoneName).toBeNull();
    expect(useRigStore.getState().hoveredBoneNodeId).toBeNull();
  });
});

describe('setBodyMapNode / setFbxDebugVisible', () => {
  test('setBodyMapNode stores the avatar whose body map is open', () => {
    useRigStore.getState().setBodyMapNode('node-1');
    expect(useRigStore.getState().bodyMapNodeId).toBe('node-1');
    useRigStore.getState().setBodyMapNode(null);
    expect(useRigStore.getState().bodyMapNodeId).toBeNull();
  });

  test('setFbxDebugVisible stores per-node debug visibility', () => {
    useRigStore.getState().setFbxDebugVisible('node-1', true);
    expect(useRigStore.getState().fbxDebugVisible['node-1']).toBe(true);
  });
});
