import { create } from 'zustand';

export interface ClipboardState {
  /** In-memory mirror of the OS clipboard. Written on every editor copy;
   *  read synchronously by context menus to decide which Paste items are
   *  applicable. Null when the editor hasn't seen a copy in this session
   *  (a paste can still succeed via async OS-clipboard read). See
   *  packages/frontend/src/clipboard.ts. */
  clipboardPayload: import('../clipboard').ClipboardContent | null;
  setClipboard: (
    payload: import('../clipboard').ClipboardContent | null
  ) => void;
}

export const useClipboardStore = create<ClipboardState>((set) => ({
  clipboardPayload: null,
  setClipboard: (payload) => set({ clipboardPayload: payload }),
}));
