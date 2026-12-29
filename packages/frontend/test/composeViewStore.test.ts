/**
 * composeViewStore unit tests: the open compose scene. Actions are called and
 * state read through getState(), outside React; the store is reset before each
 * test. (Split from the former editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useComposeViewStore } from '../src/store/composeViewStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useComposeViewStore.setState({
    activeComposeSceneId: null,
  });
});

describe('selectComposeScene', () => {
  test('sets activeComposeSceneId', () => {
    useComposeViewStore.getState().selectComposeScene('cscene-1');
    expect(useComposeViewStore.getState().activeComposeSceneId).toBe(
      'cscene-1'
    );
  });

  test('selectComposeScene(null) clears the active id', () => {
    useComposeViewStore.getState().selectComposeScene('cscene-1');
    useComposeViewStore.getState().selectComposeScene(null);
    expect(useComposeViewStore.getState().activeComposeSceneId).toBeNull();
  });
});
