/**
 * The bottom dock's tab set (B11 / DOCK-1, DOCK-2): grouped tabs, the Compose
 * set without 3D-only tabs, and the fallback that does not overwrite the
 * remembered tab. Plus the store rule (plan D74): sending the dock to a tab
 * Compose hides switches the left dock to Stage.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import {
  dockTabGroups,
  shownDockTab,
  COMPOSE_HIDDEN_TABS,
} from '../src/store/dockTabs';
import { useLayoutStore } from '../src/store/layoutStore';

describe('dockTabGroups', () => {
  test('Stage: Add · Files · Attach · Libraries, then Timeline unlabelled', () => {
    const groups = dockTabGroups(false);
    expect(groups.map((g) => g.id)).toEqual([
      'add',
      'files',
      'attach',
      'libraries',
      'timeline',
    ]);
    expect(groups.flatMap((g) => g.tabs)).toEqual([
      'create',
      'models',
      'animations',
      'images',
      'videos',
      'audio',
      'components',
      'effects',
      'presets',
      'looks',
      'clips',
    ]);
    expect(groups.at(-1)!.labelKey).toBeNull();
  });

  test('Compose drops the 3D-only tabs and the empty Attach group', () => {
    const groups = dockTabGroups(true);
    expect(groups.map((g) => g.id)).toEqual([
      'add',
      'files',
      'libraries',
      'timeline',
    ]);
    const tabs = groups.flatMap((g) => g.tabs);
    expect(tabs).toEqual([
      'create',
      'images',
      'videos',
      'audio',
      'presets',
      'looks',
      'clips',
    ]);
    for (const t of COMPOSE_HIDDEN_TABS) expect(tabs).not.toContain(t);
  });
});

describe('shownDockTab', () => {
  test('a hidden tab shows as Create on Compose, unchanged on Stage', () => {
    expect(shownDockTab('models', true)).toBe('create');
    expect(shownDockTab('effects', true)).toBe('create');
    expect(shownDockTab('models', false)).toBe('models');
    expect(shownDockTab('images', true)).toBe('images');
  });
});

describe('store: hidden tab on Compose (D74)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ leftTab: 'compose', bottomTab: 'images' });
  });

  test('setBottomTab to a hidden tab switches the left dock to Stage', () => {
    useLayoutStore.getState().setBottomTab('models');
    const s = useLayoutStore.getState();
    expect(s.bottomTab).toBe('models');
    expect(s.leftTab).toBe('scene');
  });

  test('flashBottomTab to a hidden tab does the same', () => {
    useLayoutStore.getState().flashBottomTab('animations');
    expect(useLayoutStore.getState().leftTab).toBe('scene');
  });

  test('a tab Compose shows keeps the left dock on Compose', () => {
    useLayoutStore.getState().flashBottomTab('videos');
    expect(useLayoutStore.getState().leftTab).toBe('compose');
  });

  test('outside Compose the left dock is left alone', () => {
    useLayoutStore.setState({ leftTab: 'graphs' });
    useLayoutStore.getState().setBottomTab('models');
    expect(useLayoutStore.getState().leftTab).toBe('graphs');
  });
});
