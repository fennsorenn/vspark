/**
 * The assistant's UI actions (the ui_action WS message, useWsSync.ts): select
 * an entity, open a panel, help page or window, highlight a control. Each
 * action calls the stores it touches; nothing imports this module but its
 * callers, so it sits at the top of the store dependency graph.
 */
import { useHelpStore } from '../help/helpStore';
import { useAssistantStore } from './assistantStore';
import { highlightControl } from '../lib/uiHighlight';
import { useComposeViewStore } from './composeViewStore';
import { useMediaStore } from './mediaStore';
import { useWindowsStore, type SettingsTab } from './windowsStore';
import { useLogicViewStore } from './logicViewStore';
import { useProjectStore } from './projectStore';
import { useSelectionStore } from './selectionStore';
import {
  BOTTOM_TABS,
  LEFT_TABS,
  useLayoutStore,
  type BottomDockTab,
  type LeftDockTab,
} from './layoutStore';

/** The assistant's `open_window` names that open a Settings tab. */
const SETTINGS_TAB_FOR_WINDOW = {
  video: 'video',
  audio: 'audio',
  accounts: 'accounts',
  update: 'updates',
  plugins: 'plugins',
} as const satisfies Record<string, SettingsTab>;

/** Apply a UI-control action pushed by the assistant agent over the
 *  ui_action WS message (select entity, open panel/help/window, highlight). */
export function dispatchUiAction(action: unknown): void {
  if (!action || typeof action !== 'object') return;
  const a = action as Record<string, unknown>;
  const s = useProjectStore.getState();
  const layout = useLayoutStore.getState();
  const sel = useSelectionStore.getState();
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
        layout.setLeftTab(a.entityKind === 'scene_node' ? 'scene' : 'compose');
        sel.setSelection(a.entityKind, ids);
        break;
      }
      if (a.entityKind === 'scene_node') {
        layout.setLeftTab('scene');
        sel.selectNode(id);
      } else if (a.entityKind === 'compose_layer') {
        layout.setLeftTab('compose');
        sel.selectComposeLayer(id);
      } else if (a.entityKind === 'scene') {
        // Like a click on the scene row: no node or behavior stays
        // selected behind the scene settings.
        sel.selectNode(null);
        if (id) s.setActiveScene(id);
        sel.setSceneSelected(true);
      } else if (a.entityKind === 'compose_scene') {
        layout.setLeftTab('compose');
        useComposeViewStore.getState().selectComposeScene(id);
      } else if (a.entityKind === 'behavior') {
        sel.selectBehavior(id);
      }
      break;
    }
    case 'select_effect': {
      if (typeof a.nodeId === 'string' && typeof a.kind === 'string') {
        sel.selectNode(a.nodeId);
        sel.selectEffect(a.nodeId, a.kind);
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
}
