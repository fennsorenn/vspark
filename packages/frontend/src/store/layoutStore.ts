import { create } from 'zustand';
import { COMPOSE_HIDDEN_TABS } from './dockTabs';
import { LS, lsGet, lsSet } from './prefs';

export type LeftDockTab = 'scene' | 'compose' | 'graphs' | 'actions';
export type BottomDockTab =
  | 'create'
  | 'models'
  | 'animations'
  | 'images'
  | 'videos'
  | 'audio'
  | 'components'
  | 'effects'
  | 'clips'
  | 'presets'
  | 'looks';

export const LEFT_TABS: LeftDockTab[] = [
  'scene',
  'compose',
  'graphs',
  'actions',
];
export const BOTTOM_TABS: BottomDockTab[] = [
  'create',
  'models',
  'animations',
  'images',
  'videos',
  'audio',
  'components',
  'effects',
  'clips',
  'presets',
  'looks',
];
function initialLeftTab(): LeftDockTab {
  const v = lsGet(LS.leftTab) as LeftDockTab | null;
  return v && LEFT_TABS.includes(v) ? v : 'scene';
}
function initialBottomTab(): BottomDockTab {
  const v = lsGet(LS.bottomTab) as BottomDockTab | null;
  return v && BOTTOM_TABS.includes(v) ? v : 'models';
}
function initialBottomDockHeight(): number {
  const n = Number(lsGet(LS.bottomDockHeight));
  return Number.isFinite(n) && n >= 120 && n <= 800 ? n : 200;
}
function initialCollapsedSections(): string[] {
  try {
    const v = JSON.parse(lsGet(LS.collapsedSections) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
/** Decided (user, 2026-12-28, plan D74): something that sends the bottom dock
 *  to a tab the Compose dock hides switches the left dock to Stage, so the tab
 *  shows. Returns the state patch for that (empty when nothing changes). */
function stageForHiddenTab(tab: BottomDockTab): Partial<LayoutState> {
  if (
    useLayoutStore.getState().leftTab !== 'compose' ||
    !COMPOSE_HIDDEN_TABS.has(tab)
  )
    return {};
  lsSet(LS.leftTab, 'scene');
  return { leftTab: 'scene' };
}

/** The editor's dock layout: the left and bottom dock tabs, the bottom dock
 *  height, collapsed list sections, and the dock / Properties attention
 *  nonces. */
export interface LayoutState {
  leftTab: LeftDockTab;
  bottomTab: BottomDockTab;
  /** Bumped (to a fresh timestamp) every time something asks the bottom dock to
   *  draw attention to its currently-active tab — e.g. the scene "+" button
   *  routing the user to the Create tab, or a Properties picker button routing
   *  to an asset tab. The dock tab bar watches this and briefly pulses. */
  bottomTabFlash: number;
  /** Bumped every time something wants the Properties name field to take focus
   *  and select its text — e.g. right after creating a node so the user can
   *  immediately rename it. */
  focusNameNonce: number;
  /** Height of the bottom dock (AssetManager / NodePalette) in pixels.
   *  Persisted in-session only; clamped at the call site. */
  bottomDockHeight: number;
  /** Collapsed sections of the theme-sectioned lists (Assets dock, preset
   *  library): theme ids, `__project` for the project's own. Persisted. */
  collapsedSections: string[];
  setLeftTab: (tab: LeftDockTab) => void;
  /** Switch the bottom dock to `tab`. A tab the Compose dock hides (Models,
   *  Animations, Behaviors, Effects) switches the left dock to Stage, so the
   *  tab can show. */
  setBottomTab: (tab: BottomDockTab) => void;
  /** Switch the bottom dock to `tab` (as `setBottomTab`) and pulse it as a
   *  hint. */
  flashBottomTab: (tab: BottomDockTab) => void;
  /** Ask the Properties name field to focus + select-all. */
  requestFocusName: () => void;
  setBottomDockHeight: (h: number) => void;
  toggleSectionCollapsed: (key: string) => void;
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  leftTab: initialLeftTab(),
  bottomTab: initialBottomTab(),
  bottomTabFlash: 0,
  focusNameNonce: 0,
  bottomDockHeight: initialBottomDockHeight(),
  collapsedSections: initialCollapsedSections(),
  setLeftTab: (tab) => {
    lsSet(LS.leftTab, tab);
    set({ leftTab: tab });
  },
  setBottomTab: (tab) => {
    lsSet(LS.bottomTab, tab);
    set({ bottomTab: tab, ...stageForHiddenTab(tab) });
  },
  flashBottomTab: (tab) => {
    lsSet(LS.bottomTab, tab);
    set({
      bottomTab: tab,
      bottomTabFlash: Date.now(),
      ...stageForHiddenTab(tab),
    });
  },
  requestFocusName: () =>
    set((s) => ({ focusNameNonce: s.focusNameNonce + 1 })),
  setBottomDockHeight: (h) => {
    const clamped = Math.max(120, Math.min(800, Math.round(h)));
    lsSet(LS.bottomDockHeight, String(clamped));
    set({ bottomDockHeight: clamped });
  },
  toggleSectionCollapsed: (key) => {
    const cur = get().collapsedSections;
    const next = cur.includes(key)
      ? cur.filter((k) => k !== key)
      : [...cur, key];
    lsSet(LS.collapsedSections, JSON.stringify(next));
    set({ collapsedSections: next });
  },
}));
