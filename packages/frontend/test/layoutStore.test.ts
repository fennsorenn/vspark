/**
 * layoutStore unit tests: dock tabs, the bottom dock height and the name-focus
 * nonce. Actions are called and state read through getState(), outside React;
 * the store is reset before each test. (Split from the former
 * editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useLayoutStore } from '../src/store/layoutStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useLayoutStore.setState({
    leftTab: 'scene' as const,
    bottomTab: 'models' as const,
    bottomTabFlash: 0,
    focusNameNonce: 0,
    bottomDockHeight: 200,
  });
});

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
