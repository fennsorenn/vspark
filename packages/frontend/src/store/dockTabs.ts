import type { BottomDockTab } from './editorStore';

/** A labelled group of bottom-dock tabs. `labelKey` is an `assets` i18n key;
 *  null for the unlabelled group at the end (Timeline). */
export interface DockTabGroup {
  id: 'add' | 'files' | 'attach' | 'libraries' | 'timeline';
  labelKey: string | null;
  tabs: BottomDockTab[];
}

/** The tab bar on Stage, in order: Add · Files · Attach · Libraries · Timeline. */
const STAGE_GROUPS: DockTabGroup[] = [
  { id: 'add', labelKey: 'tabGroups.add', tabs: ['create'] },
  {
    id: 'files',
    labelKey: 'tabGroups.files',
    tabs: ['models', 'animations', 'images', 'videos', 'audio'],
  },
  {
    id: 'attach',
    labelKey: 'tabGroups.attach',
    tabs: ['components', 'effects'],
  },
  {
    id: 'libraries',
    labelKey: 'tabGroups.libraries',
    tabs: ['presets', 'looks'],
  },
  { id: 'timeline', labelKey: null, tabs: ['clips'] },
];

/** Tabs that only make sense for the 3D scene; the dock hides them while the
 *  left dock is on Compose. */
export const COMPOSE_HIDDEN_TABS: ReadonlySet<BottomDockTab> = new Set([
  'models',
  'animations',
  'components',
  'effects',
]);

/** The file tabs: the ones the search box filters. */
export const FILE_TABS: ReadonlySet<BottomDockTab> = new Set([
  'models',
  'animations',
  'images',
  'videos',
  'audio',
]);

/** The dock's tab groups for the current left-dock context. On Compose the
 *  3D-only tabs drop out, and a group left empty (Attach) with them. */
export function dockTabGroups(compose: boolean): DockTabGroup[] {
  if (!compose) return STAGE_GROUPS;
  return STAGE_GROUPS.map((g) => ({
    ...g,
    tabs: g.tabs.filter((t) => !COMPOSE_HIDDEN_TABS.has(t)),
  })).filter((g) => g.tabs.length > 0);
}

/** The tab the dock shows. On Compose a remembered 3D-only tab falls back to
 *  Create (shown as "Layers") without changing what is stored, so going back
 *  to Stage brings that tab back. */
export function shownDockTab(
  tab: BottomDockTab,
  compose: boolean
): BottomDockTab {
  return compose && COMPOSE_HIDDEN_TABS.has(tab) ? 'create' : tab;
}
