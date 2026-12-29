import { create } from 'zustand';

/** What the action drawer lists: ready-made actions, triggers or steps. */
export type ActionDrawerMode = 'actions' | 'triggers' | 'steps';
/** How the Actions list groups its rows. */
export type ActionGrouping =
  | 'triggerCategory'
  | 'stepCategory'
  | 'trigger'
  | 'step';

/** The Actions tab's view: the open action, the drawer mode, the list
 *  grouping. */
export interface ActionsViewState {
  /** The action whose settings the Actions tab shows in the main view. */
  activeActionId: string | null;
  /** What the action drawer lists (the editor's "Change trigger" / "Add
   *  step" switch it). */
  actionDrawerMode: ActionDrawerMode;
  /** How the Actions list groups its rows. */
  actionGrouping: ActionGrouping;
  setActiveAction: (id: string | null) => void;
  setActionDrawerMode: (mode: ActionDrawerMode) => void;
  setActionGrouping: (g: ActionGrouping) => void;
}

export const useActionsViewStore = create<ActionsViewState>((set) => ({
  activeActionId: null,
  actionDrawerMode: 'actions',
  actionGrouping: 'triggerCategory',
  setActiveAction: (id) => set({ activeActionId: id }),
  setActionDrawerMode: (mode) => set({ actionDrawerMode: mode }),
  setActionGrouping: (g) => set({ actionGrouping: g }),
}));
