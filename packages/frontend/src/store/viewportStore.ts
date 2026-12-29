import { create } from 'zustand';
import { LS, lsGet, lsSet } from './prefs';

function initialWorkLight(): boolean {
  return lsGet(LS.workLight) === '1'; // default off: the scene's own lights
}

/** Editor viewport view state: the camera previewing its effects, and the
 *  work light. */
export interface ViewportState {
  previewEffectsCamera: string | null; // nodeId of the camera with Preview Effects active
  /** Editor viewport: light the scene with the default lights even when it
   *  has lights of its own (a scene without lights always gets them).
   *  Persisted. */
  workLightEnabled: boolean;
  setPreviewEffectsCamera: (nodeId: string | null) => void;
  setWorkLightEnabled: (on: boolean) => void;
}

export const useViewportStore = create<ViewportState>((set) => ({
  previewEffectsCamera: null,
  workLightEnabled: initialWorkLight(),
  setPreviewEffectsCamera: (nodeId) =>
    set((s) => ({
      previewEffectsCamera: s.previewEffectsCamera === nodeId ? null : nodeId,
    })),
  setWorkLightEnabled: (on) => {
    lsSet(LS.workLight, on ? '1' : '0');
    set({ workLightEnabled: on });
  },
}));
