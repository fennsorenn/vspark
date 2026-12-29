/**
 * logicViewStore unit tests: the open logic graph and its selection. Actions
 * are called and state read through getState(), outside React; the store is
 * reset before each test. (Split from the former editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useLogicViewStore } from '../src/store/logicViewStore';
import { useLayoutStore } from '../src/store/layoutStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useLogicViewStore.setState({
    activeLogicWritable: false,
    activeLogicId: null,
    selectedSignalNodeId: null,
  });
  useLayoutStore.setState({
    leftTab: 'scene' as const,
    bottomTab: 'models' as const,
    bottomTabFlash: 0,
    focusNameNonce: 0,
    bottomDockHeight: 200,
  });
});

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
