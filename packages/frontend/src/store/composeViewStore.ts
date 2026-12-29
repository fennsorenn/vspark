import { create } from 'zustand';
import { LS, lsGet, lsSet } from './prefs';

function initialComposeSnap(): boolean {
  return lsGet(LS.composeSnap) !== '0'; // default on
}
function initialComposeAttach(): boolean {
  return lsGet(LS.composeAttach) === '1'; // default off (deliberate mode)
}

/** The Compose view: its open compose scene and its drag toggles. */
export interface ComposeViewState {
  // Compose view. The layers themselves are mesh documents (mesh/compose.ts).
  activeComposeSceneId: string | null;
  /** Compose editor: snap layers to their parent's edges/centre while dragging
   *  or resizing. Persisted to localStorage. */
  composeSnapEnabled: boolean;
  /** Compose view: when on, dragging a 3D node inside a camera-view layer and
   *  dropping it over a model binds it to the bone under the drop (world→
   *  bone-local); dropping it clear of any model sends it back to top level.
   *  Holding Shift during a drag does the same as a one-shot. Persisted. */
  composeAttachEnabled: boolean;
  selectComposeScene: (id: string | null) => void;
  setComposeSnapEnabled: (on: boolean) => void;
  setComposeAttachEnabled: (on: boolean) => void;
}

export const useComposeViewStore = create<ComposeViewState>((set) => ({
  activeComposeSceneId: null,
  composeSnapEnabled: initialComposeSnap(),
  composeAttachEnabled: initialComposeAttach(),
  selectComposeScene: (id) => set({ activeComposeSceneId: id }),
  setComposeSnapEnabled: (on) => {
    lsSet(LS.composeSnap, on ? '1' : '0');
    set({ composeSnapEnabled: on });
  },
  setComposeAttachEnabled: (on) => {
    lsSet(LS.composeAttach, on ? '1' : '0');
    set({ composeAttachEnabled: on });
  },
}));
