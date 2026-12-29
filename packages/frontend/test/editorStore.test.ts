/**
 * editorStore.test.ts — Phase 7 frontend non-visual coverage
 *
 * Tests the Zustand editorStore outside React: call actions via getState(),
 * assert transitions via getState(). State is fully reset between tests with
 * setState(<initial-shape>, true).
 *
 * No Three.js / R3F / React Testing Library needed — the store imports only
 * pure TypeScript (api/client, @vspark/shared), which jsdom handles fine.
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useProjectStore } from '../src/store/projectStore';
import { useSelectionStore } from '../src/store/selectionStore';
import { useLogicViewStore } from '../src/store/logicViewStore';
import { useLayoutStore } from '../src/store/layoutStore';
import { useMediaStore } from '../src/store/mediaStore';
import { useRigStore } from '../src/store/rigStore';
import { useOverridesStore } from '../src/store/overridesStore';
import { useLiveViewStore } from '../src/store/liveViewStore';
import { useCatalogStore } from '../src/store/catalogStore';
import { setEditorState } from './helpers/stores';
import { useUpdateStore } from '../src/store/updateStore';
import type { StageObject, SceneItem } from '../src/store/editorTypes';
import type { CameraEffectRecord, TrackClipRecord } from '../src/api/client';

// ── helpers ───────────────────────────────────────────────────────────────────

/** Minimal initial state matching the store's create() defaults. */
const INITIAL_STATE = {
  projectId: null,
  projectName: '',
  scenes: [],
  activeSceneId: null,
  nodes: [],
  selectedNodeId: null,
  sceneSelected: false,
  selectedBehaviorId: null,
  assets: [],
  scheduledAnimations: {},
  animationClips: {},
  vrmBonesByNode: {},
  vrmExpressionsByNode: {},
  vrmMorphTargetsByNode: {},
  hoveredBoneName: null,
  hoveredBoneNodeId: null,
  behaviorKinds: [],
  overliveAccounts: [],
  activeLogicWritable: false,
  activeLogicId: null,
  selectedSignalNodeId: null,
  bodyMapNodeId: null,
  fbxDebugVisible: {},
  cameraEffects: [],
  previewEffectsCamera: null,
  selectedEffect: null,
  composeScenes: [],
  activeComposeSceneId: null,
  composeLayers: [],
  leftTab: 'scene' as const,
  bottomTab: 'models' as const,
  bottomTabFlash: 0,
  focusNameNonce: 0,
  bottomDockHeight: 200,
  editorAudioPreviewEnabled: false,
  clipboardPayload: null,
  selectedComposeLayerId: null,
  trackClips: [],
  selectedTrackClipId: null,
  clipPlayback: {},
  nodeTransformOverrides: {},
  composeLayerOverrides: {},
  runtimeNodeOverrides: {},
  runtimeLayerOverrides: {},
  dataChannels: {},
  suppressedOverrides: new Set<string>(),
  presets: [],
  updateAvailable: false,
  updateInfo: null,
  pendingReload: false,
};

function makeNode(overrides: Partial<StageObject> = {}): StageObject {
  return {
    id: 'node-1',
    rootSceneNodeId: 'scene-1',
    projectId: 'proj-1',
    parentId: null,
    name: 'My Node',
    kind: 'vrm',
    components: {},
    ...overrides,
  };
}

function makeScene(overrides: Partial<SceneItem> = {}): SceneItem {
  return {
    id: 'scene-1',
    name: 'Scene 1',
    runtimeSettings: {},
    ...overrides,
  };
}

function makeCameraEffect(
  overrides: Partial<CameraEffectRecord> = {}
): CameraEffectRecord {
  return {
    id: 'fx-1',
    nodeId: 'node-1',
    kind: 'fx_bloom',
    enabled: true,
    config: {},
    ...overrides,
  };
}

function makeTrackClip(
  overrides: Partial<TrackClipRecord> = {}
): TrackClipRecord {
  return {
    id: 'clip-1',
    ownerNodeId: 'node-1',
    ownerLayerId: null,
    name: 'Clip 1',
    duration: 2,
    loop: false,
    mode: 'override',
    autoplay: false,
    lanes: [],
    events: [],
    ...overrides,
  };
}

// ── reset between every test ──────────────────────────────────────────────────
// We use replace=false (the default) so action functions defined in the store
// are preserved. Only data slices need resetting.

beforeEach(() => {
  setEditorState(INITIAL_STATE);
});

// ── Project ───────────────────────────────────────────────────────────────────

describe('setProject', () => {
  test('writes projectId and projectName', () => {
    useProjectStore.getState().setProject('proj-42', 'My Project');
    const { projectId, projectName } = useProjectStore.getState();
    expect(projectId).toBe('proj-42');
    expect(projectName).toBe('My Project');
  });
});

// ── Scenes ────────────────────────────────────────────────────────────────────

describe('setSceneSelected', () => {
  test('sets and clears sceneSelected flag', () => {
    useSelectionStore.getState().setSceneSelected(true);
    expect(useSelectionStore.getState().sceneSelected).toBe(true);
    useSelectionStore.getState().setSceneSelected(false);
    expect(useSelectionStore.getState().sceneSelected).toBe(false);
  });
});

// ── Nodes ─────────────────────────────────────────────────────────────────────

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

// ── Scheduled animations ──────────────────────────────────────────────────────

describe('setActiveLogic / setActiveLogicWritable / setSelectedSignalNode', () => {
  test('setActiveLogic sets id and switches leftTab to graphs', () => {
    useLogicViewStore.getState().setActiveLogic('graph-1');
    const st = useLogicViewStore.getState();
    const stLayout = useLayoutStore.getState();
    expect(st.activeLogicId).toBe('graph-1');
    expect(stLayout.leftTab).toBe('graphs');
    expect(st.selectedSignalNodeId).toBeNull();
    expect(st.activeLogicWritable).toBe(false);
  });

  test('setActiveLogic(null) clears id but preserves leftTab', () => {
    useLayoutStore.getState().setLeftTab('compose');
    useLogicViewStore.getState().setActiveLogic(null);
    const st = useLogicViewStore.getState();
    const stLayout = useLayoutStore.getState();
    expect(st.activeLogicId).toBeNull();
    expect(stLayout.leftTab).toBe('compose');
  });

  test('setActiveLogicWritable toggles writable flag', () => {
    useLogicViewStore.getState().setActiveLogicWritable(true);
    expect(useLogicViewStore.getState().activeLogicWritable).toBe(true);
    useLogicViewStore.getState().setActiveLogicWritable(false);
    expect(useLogicViewStore.getState().activeLogicWritable).toBe(false);
  });

  test('setSelectedSignalNode sets the signal node id', () => {
    useLogicViewStore.getState().setSelectedSignalNode('sn-42');
    expect(useLogicViewStore.getState().selectedSignalNodeId).toBe('sn-42');
    useLogicViewStore.getState().setSelectedSignalNode(null);
    expect(useLogicViewStore.getState().selectedSignalNodeId).toBeNull();
  });
});

// ── Dock UI tabs ──────────────────────────────────────────────────────────────

describe('setLeftTab / setBottomTab / flashBottomTab', () => {
  test('setLeftTab switches the left panel tab', () => {
    useLayoutStore.getState().setLeftTab('compose');
    expect(useLayoutStore.getState().leftTab).toBe('compose');
  });

  test('setBottomTab switches the bottom dock tab', () => {
    useLayoutStore.getState().setBottomTab('animations');
    expect(useLayoutStore.getState().bottomTab).toBe('animations');
  });

  test('flashBottomTab switches tab and bumps bottomTabFlash', () => {
    const before = useLayoutStore.getState().bottomTabFlash;
    useLayoutStore.getState().flashBottomTab('models');
    const st = useLayoutStore.getState();
    expect(st.bottomTab).toBe('models');
    expect(st.bottomTabFlash).toBeGreaterThan(before);
  });
});

describe('requestFocusName', () => {
  test('increments focusNameNonce each call', () => {
    const n0 = useLayoutStore.getState().focusNameNonce;
    useLayoutStore.getState().requestFocusName();
    expect(useLayoutStore.getState().focusNameNonce).toBe(n0 + 1);
    useLayoutStore.getState().requestFocusName();
    expect(useLayoutStore.getState().focusNameNonce).toBe(n0 + 2);
  });
});

describe('setBottomDockHeight', () => {
  test('clamps height to [120, 800]', () => {
    useLayoutStore.getState().setBottomDockHeight(50);
    expect(useLayoutStore.getState().bottomDockHeight).toBe(120);
    useLayoutStore.getState().setBottomDockHeight(9000);
    expect(useLayoutStore.getState().bottomDockHeight).toBe(800);
    useLayoutStore.getState().setBottomDockHeight(300);
    expect(useLayoutStore.getState().bottomDockHeight).toBe(300);
  });
});

// ── Node / compose-layer transform overrides ──────────────────────────────────

describe('setNodeTransformOverride', () => {
  test('sets and clears a transform override', () => {
    useOverridesStore
      .getState()
      .setNodeTransformOverride('node-1', { position: { x: 1 } });
    expect(
      useOverridesStore.getState().nodeTransformOverrides['node-1']
    ).toEqual({
      position: { x: 1 },
    });
    useOverridesStore.getState().setNodeTransformOverride('node-1', null);
    expect(
      useOverridesStore.getState().nodeTransformOverrides['node-1']
    ).toBeUndefined();
  });
});

describe('setComposeLayerOverride', () => {
  test('sets and clears a compose-layer override', () => {
    useOverridesStore
      .getState()
      .setComposeLayerOverride('layer-1', { opacity: 0.5, x: 10 });
    expect(
      useOverridesStore.getState().composeLayerOverrides['layer-1']
    ).toEqual({
      opacity: 0.5,
      x: 10,
    });
    useOverridesStore.getState().setComposeLayerOverride('layer-1', null);
    expect(
      useOverridesStore.getState().composeLayerOverrides['layer-1']
    ).toBeUndefined();
  });
});

// ── Runtime overrides ─────────────────────────────────────────────────────────

describe('suppressOverride / clearOverrideSuppressions', () => {
  test('suppressOverride adds a key to the set', () => {
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    expect(
      useOverridesStore
        .getState()
        .suppressedOverrides.has('scene_node:node-1:opacity')
    ).toBe(true);
  });

  test('suppressOverride is idempotent', () => {
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    const before = useOverridesStore.getState().suppressedOverrides;
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    // Same Set reference returned (no-op branch)
    expect(useOverridesStore.getState().suppressedOverrides).toBe(before);
  });

  test('clearOverrideSuppressions empties the set', () => {
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    useOverridesStore
      .getState()
      .suppressOverride('compose_layer', 'layer-1', 'x');
    useOverridesStore.getState().clearOverrideSuppressions();
    expect(useOverridesStore.getState().suppressedOverrides.size).toBe(0);
  });

  test('clearOverrideSuppressions is a no-op when set is already empty', () => {
    const before = useOverridesStore.getState().suppressedOverrides;
    useOverridesStore.getState().clearOverrideSuppressions();
    expect(useOverridesStore.getState().suppressedOverrides).toBe(before);
  });
});

// ── Data channels ─────────────────────────────────────────────────────────────

describe('track clip selection', () => {
  test('selectTrackClip sets selectedTrackClipId', () => {
    useSelectionStore.getState().selectTrackClip('clip-1');
    expect(useSelectionStore.getState().selectedTrackClipId).toBe('clip-1');
    useSelectionStore.getState().selectTrackClip(null);
    expect(useSelectionStore.getState().selectedTrackClipId).toBeNull();
  });
});

describe('presets', () => {
  const preset = {
    id: 'preset-1',
    projectId: 'proj-1',
    name: 'My Preset',
    description: '',
    rootKind: 'scene_node' as const,
    thumbnailPath: null,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
  };

  test('setPresets replaces the list', () => {
    useCatalogStore.getState().setPresets([preset]);
    expect(useCatalogStore.getState().presets).toHaveLength(1);
  });

  test('addPreset prepends to the list', () => {
    useCatalogStore.getState().setPresets([{ ...preset, id: 'p-2' }]);
    useCatalogStore.getState().addPreset({ ...preset, id: 'p-1' });
    expect(useCatalogStore.getState().presets[0].id).toBe('p-1');
  });

  test('removePreset removes by id', () => {
    useCatalogStore.getState().setPresets([preset]);
    useCatalogStore.getState().removePreset('preset-1');
    expect(useCatalogStore.getState().presets).toHaveLength(0);
  });
});

// ── Update state ──────────────────────────────────────────────────────────────

describe('setUpdateAvailable / setPendingReload', () => {
  test('setUpdateAvailable stores available flag and info', () => {
    const info = {
      latestVersion: '2.0.0',
      releaseNotes: 'New stuff',
      channel: 'stable' as const,
    };
    useUpdateStore.getState().setUpdateAvailable(true, info);
    const st = useUpdateStore.getState();
    expect(st.updateAvailable).toBe(true);
    expect(st.updateInfo).toEqual(info);
  });

  test('setPendingReload sets the flag', () => {
    useUpdateStore.getState().setPendingReload(true);
    expect(useUpdateStore.getState().pendingReload).toBe(true);
  });
});

// ── Misc ──────────────────────────────────────────────────────────────────────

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

describe('setEditorAudioPreviewEnabled', () => {
  test('sets the audio preview flag', () => {
    expect(useMediaStore.getState().editorAudioPreviewEnabled).toBe(false);
    useMediaStore.getState().setEditorAudioPreviewEnabled(true);
    expect(useMediaStore.getState().editorAudioPreviewEnabled).toBe(true);
  });
});

describe('scene and node selection', () => {
  test('setActiveScene sets activeSceneId', () => {
    useProjectStore.getState().setActiveScene('scene-2');
    expect(useProjectStore.getState().activeSceneId).toBe('scene-2');
  });

  test('selectNode sets selectedNodeId and clears sceneSelected', () => {
    useSelectionStore.getState().setSceneSelected(true);
    useSelectionStore.getState().selectNode('node-1');
    const st = useSelectionStore.getState();
    expect(st.selectedNodeId).toBe('node-1');
    expect(st.sceneSelected).toBe(false);
  });

  test('setLiveNode merges and drops live transform fields', () => {
    const st = useLiveViewStore.getState();
    st.setLiveNode('n1', { x: 1 });
    st.setLiveNode('n1', { y: 2 });
    expect(useLiveViewStore.getState().liveNodes.n1).toEqual({ x: 1, y: 2 });
    st.setLiveNode('n1', null);
    expect(useLiveViewStore.getState().liveNodes.n1).toBeUndefined();
  });
});
