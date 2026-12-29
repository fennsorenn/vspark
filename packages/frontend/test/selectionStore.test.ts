/**
 * selectionStore unit tests: scene, node, compose layer and track clip
 * selection. Actions are called and state read through getState(), outside
 * React; the store is reset before each test. (Split from the former
 * editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useSelectionStore } from '../src/store/selectionStore';
import { useProjectStore } from '../src/store/projectStore';
import { useLiveViewStore } from '../src/store/liveViewStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useSelectionStore.setState({
    selectedNodeId: null,
    sceneSelected: false,
    selectedBehaviorId: null,
    selectedEffect: null,
    selectedComposeLayerId: null,
    selectedTrackClipId: null,
  });
  useProjectStore.setState({
    projectId: null,
    projectName: '',
    activeSceneId: null,
  });
});

describe('setSceneSelected', () => {
  test('sets and clears sceneSelected flag', () => {
    useSelectionStore.getState().setSceneSelected(true);
    expect(useSelectionStore.getState().sceneSelected).toBe(true);
    useSelectionStore.getState().setSceneSelected(false);
    expect(useSelectionStore.getState().sceneSelected).toBe(false);
  });
});

describe('selectComposeLayer', () => {
  test('sets selectedComposeLayerId', () => {
    useSelectionStore.getState().selectComposeLayer('layer-1');
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('layer-1');
  });

  test('selectComposeLayer(null) clears the selection', () => {
    useSelectionStore.getState().selectComposeLayer('layer-1');
    useSelectionStore.getState().selectComposeLayer(null);
    expect(useSelectionStore.getState().selectedComposeLayerId).toBeNull();
  });
});

describe('track clip selection', () => {
  test('selectTrackClip sets selectedTrackClipId', () => {
    useSelectionStore.getState().selectTrackClip('clip-1');
    expect(useSelectionStore.getState().selectedTrackClipId).toBe('clip-1');
    useSelectionStore.getState().selectTrackClip(null);
    expect(useSelectionStore.getState().selectedTrackClipId).toBeNull();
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
