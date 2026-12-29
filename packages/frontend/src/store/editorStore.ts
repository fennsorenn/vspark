import { create } from 'zustand';
import { useHelpStore } from '../help/helpStore';
import { useAssistantStore } from './assistantStore';
import { highlightControl } from '../lib/uiHighlight';
import { useComposeViewStore } from './composeViewStore';
import { useMediaStore } from './mediaStore';
import { useWindowsStore, type SettingsTab } from './windowsStore';
import { useLookEditStore } from './lookEditStore';
import { useLogicViewStore } from './logicViewStore';
import {
  BOTTOM_TABS,
  LEFT_TABS,
  useLayoutStore,
  type BottomDockTab,
  type LeftDockTab,
} from './layoutStore';
import {
  EMPTY_SELECTION,
  nextSelection,
  pruneSelection as prune,
  singleSelection,
  type ListSelection,
  type SelectMode,
  type SelectionKind,
} from './listSelection';

/** The assistant's `open_window` names that open a Settings tab. */
const SETTINGS_TAB_FOR_WINDOW = {
  video: 'video',
  audio: 'audio',
  accounts: 'accounts',
  update: 'updates',
  plugins: 'plugins',
} as const satisfies Record<string, SettingsTab>;

export interface EditorState {
  projectId: string | null;
  projectName: string;
  activeSceneId: string | null;
  selectedNodeId: string | null;
  /** Multi-selection per list (store/listSelection.ts). For scene nodes and
   *  compose layers the primary is also `selectedNodeId` /
   *  `selectedComposeLayerId`; only one of those two kinds has a set at a
   *  time. Not undoable (user decision 2026-12-17). */
  selections: Partial<Record<SelectionKind, ListSelection>>;
  sceneSelected: boolean;
  selectedBehaviorId: string | null;
  selectedEffect: { nodeId: string; kind: string } | null;
  selectedComposeLayerId: string | null;

  // Track clips
  selectedTrackClipId: string | null;

  // Actions
  setProject: (id: string, name: string) => void;
  setActiveScene: (id: string | null) => void;
  setSceneSelected: (selected: boolean) => void;
  selectNode: (id: string | null) => void;
  /** Click `id` in a list of `kind` (see listSelection.ts); `order` is the
   *  list's visual order, for Shift ranges. */
  select: (
    kind: SelectionKind,
    id: string,
    mode: SelectMode,
    order?: readonly string[]
  ) => void;
  /** Set a kind's selection to exactly `ids` (in that order; the last is the
   *  primary). Empty clears it. */
  setSelection: (kind: SelectionKind, ids: readonly string[]) => void;
  clearSelection: (kind: SelectionKind) => void;
  /** Drop ids that no longer exist (deleted, here or by another peer). */
  pruneSelection: (kind: SelectionKind, alive: (id: string) => boolean) => void;
  selectBehavior: (id: string | null) => void;
  selectEffect: (nodeId: string, kind: string) => void;
  clearSelectedEffect: () => void;
  selectComposeLayer: (id: string | null) => void;

  /** Apply a UI-control action pushed by the assistant agent over the
   *  ui_action WS message (select entity, open panel/help/window, highlight). */
  dispatchUiAction: (action: unknown) => void;

  // Track clip actions
  selectTrackClip: (id: string | null) => void;
}

/** A primary setter's effect on the sets: the kind's set becomes just `id`
 *  (or empty) unless `id` is already in it — then the set stays and `id`
 *  becomes its primary. */
function primaryOf(
  kind: SelectionKind,
  id: string | null,
  sels: EditorState['selections']
): Pick<EditorState, 'selections'> {
  const cur = sels[kind];
  const next =
    id && cur?.ids.includes(id) ? { ...cur, primary: id } : singleSelection(id);
  const out = { ...sels, [kind]: next };
  const other = otherElementKind(kind);
  if (id && other) delete out[other];
  return { selections: out };
}

function otherElementKind(kind: SelectionKind): SelectionKind | null {
  if (kind === 'scene_node') return 'compose_layer';
  if (kind === 'compose_layer') return 'scene_node';
  return null;
}

/** Store a kind's new selection and move its primary field along. */
function applySelection(kind: SelectionKind, next: ListSelection): void {
  const s = useEditorStore.getState();
  if (kind === 'scene_node') {
    s.selectNode(next.primary);
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, scene_node: next },
    }));
  } else if (kind === 'compose_layer') {
    s.selectComposeLayer(next.primary);
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, compose_layer: next },
    }));
  } else if (kind === 'track_clip') {
    s.selectTrackClip(next.primary);
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, track_clip: next },
    }));
  } else
    useEditorStore.setState((st) => ({
      selections: { ...st.selections, [kind]: next },
    }));
}

export const useEditorStore = create<EditorState>((set, get) => ({
  projectId: null,
  projectName: '',
  activeSceneId: null,
  selectedNodeId: null,
  selections: {},
  sceneSelected: false,
  selectedBehaviorId: null,
  selectedEffect: null,
  selectedComposeLayerId: null,

  selectedTrackClipId: null,

  setProject: (id, name) => set({ projectId: id, projectName: name }),
  setActiveScene: (id) => set({ activeSceneId: id }),
  setSceneSelected: (selected) => set({ sceneSelected: selected }),
  selectNode: (id) => {
    set((s) => ({
      ...primaryOf('scene_node', id, s.selections),
      selectedNodeId: id,
      // Only clear the scene selection when actually selecting a node, not when clearing.
      sceneSelected: id != null ? false : s.sceneSelected,
      selectedBehaviorId: null,
      selectedEffect: null,
    }));
    // Selecting a node closes the look editor (clearing leaves it open).
    if (id != null) useLookEditStore.getState().editLook(null);
  },
  selectBehavior: (id) => set({ selectedBehaviorId: id, selectedEffect: null }),
  selectEffect: (nodeId, kind) =>
    set({ selectedEffect: { nodeId, kind }, selectedBehaviorId: null }),
  clearSelectedEffect: () => set({ selectedEffect: null }),
  select: (kind, id, mode, order) =>
    applySelection(
      kind,
      nextSelection(get().selections[kind], id, mode, order)
    ),
  setSelection: (kind, ids) =>
    applySelection(kind, {
      ids: [...ids],
      anchor: ids[ids.length - 1] ?? null,
      primary: ids[ids.length - 1] ?? null,
    }),
  clearSelection: (kind) => applySelection(kind, EMPTY_SELECTION),
  pruneSelection: (kind, alive) => {
    const cur = get().selections[kind];
    if (!cur) return;
    const next = prune(cur, alive);
    if (next !== cur) applySelection(kind, next);
  },
  selectComposeLayer: (id) => {
    set((s) => ({
      ...primaryOf('compose_layer', id, s.selections),
      selectedComposeLayerId: id,
    }));
    // Selecting a layer closes the look editor (clearing leaves it open).
    if (id != null) useLookEditStore.getState().editLook(null);
  },

  dispatchUiAction: (action) => {
    if (!action || typeof action !== 'object') return;
    const a = action as Record<string, unknown>;
    const s = get();
    const layout = useLayoutStore.getState();
    switch (a.type) {
      case 'select_entity': {
        const id = typeof a.id === 'string' ? a.id : null;
        // Several scene nodes or compose layers at once (multi-select
        // step 8): the last id is the primary.
        const ids = Array.isArray(a.ids)
          ? a.ids.filter((x): x is string => typeof x === 'string')
          : [];
        if (
          ids.length > 1 &&
          (a.entityKind === 'scene_node' || a.entityKind === 'compose_layer')
        ) {
          layout.setLeftTab(
            a.entityKind === 'scene_node' ? 'scene' : 'compose'
          );
          s.setSelection(a.entityKind, ids);
          break;
        }
        if (a.entityKind === 'scene_node') {
          layout.setLeftTab('scene');
          s.selectNode(id);
        } else if (a.entityKind === 'compose_layer') {
          layout.setLeftTab('compose');
          s.selectComposeLayer(id);
        } else if (a.entityKind === 'scene') {
          // Like a click on the scene row: no node or behavior stays
          // selected behind the scene settings.
          s.selectNode(null);
          if (id) s.setActiveScene(id);
          s.setSceneSelected(true);
        } else if (a.entityKind === 'compose_scene') {
          layout.setLeftTab('compose');
          useComposeViewStore.getState().selectComposeScene(id);
        } else if (a.entityKind === 'behavior') {
          s.selectBehavior(id);
        }
        break;
      }
      case 'select_effect': {
        if (typeof a.nodeId === 'string' && typeof a.kind === 'string') {
          s.selectNode(a.nodeId);
          s.selectEffect(a.nodeId, a.kind);
        }
        break;
      }
      case 'open_logic': {
        if (typeof a.id === 'string') {
          layout.setLeftTab('graphs');
          useLogicViewStore.getState().setActiveLogic(a.id);
        }
        break;
      }
      case 'open_panel': {
        const tab = a.tab;
        if (a.dock === 'left' && LEFT_TABS.includes(tab as LeftDockTab))
          layout.setLeftTab(tab as LeftDockTab);
        else if (
          a.dock === 'bottom' &&
          BOTTOM_TABS.includes(tab as BottomDockTab)
        )
          layout.flashBottomTab(tab as BottomDockTab);
        break;
      }
      case 'open_help': {
        if (typeof a.topic === 'string')
          useHelpStore
            .getState()
            .openHelp(a.topic, typeof a.anchor === 'string' ? a.anchor : null);
        break;
      }
      case 'open_window': {
        if (a.window === 'assistant') {
          const as = useAssistantStore.getState();
          if (a.open === false) as.closeAssistant();
          else as.openAssistant();
        } else if (
          a.window === 'video' ||
          a.window === 'audio' ||
          a.window === 'accounts' ||
          a.window === 'update' ||
          a.window === 'plugins'
        ) {
          // Tabs of the Settings window; closing one closes the window only
          // while that tab is showing.
          const tab = SETTINGS_TAB_FOR_WINDOW[a.window];
          const w = useWindowsStore.getState();
          if (a.open !== false) w.openSettings(tab);
          else if (w.settingsOpen && w.settingsTab === tab) w.closeSettings();
        } else if (a.window === 'media') {
          useMediaStore.getState().setMediaModalOpen(a.open !== false);
        } else if (a.window === 'connections') {
          useWindowsStore.getState().setConnectionsModalOpen(a.open !== false);
        }
        break;
      }
      case 'highlight_control': {
        if (typeof a.handle === 'string') {
          // The Media button only shows while the project uses it; with it
          // hidden, open the window it stands for instead.
          if (
            !highlightControl(a.handle) &&
            a.handle.trim().replace(/^\.?(vs-)?/, '') === 'topbar-media'
          )
            useMediaStore.getState().setMediaModalOpen(true);
        }
        break;
      }
    }
  },

  selectTrackClip: (id) =>
    set((s) => ({
      ...primaryOf('track_clip', id, s.selections),
      selectedTrackClipId: id,
    })),
}));

// Dev-only handle for debugging / e2e harnesses (inspect or poke store state
// from the console or Playwright). Never present in production builds.
if (import.meta.env.DEV) {
  (
    globalThis as unknown as { __editorStore?: typeof useEditorStore }
  ).__editorStore = useEditorStore;
}
