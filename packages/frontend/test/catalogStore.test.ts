/**
 * catalogStore unit tests: the preset list. Actions are called and state read
 * through getState(), outside React; the store is reset before each test.
 * (Split from the former editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useCatalogStore } from '../src/store/catalogStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useCatalogStore.setState({
    behaviorKinds: [],
    overliveAccounts: [],
    presets: [],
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
