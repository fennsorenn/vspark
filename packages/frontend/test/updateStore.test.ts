/**
 * updateStore unit tests: app update state. Actions are called and state read
 * through getState(), outside React; the store is reset before each test.
 * (Split from the former editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useUpdateStore } from '../src/store/updateStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useUpdateStore.setState({
    updateAvailable: false,
    updateInfo: null,
    pendingReload: false,
  });
});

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
