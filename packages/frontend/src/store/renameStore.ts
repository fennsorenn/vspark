/**
 * Which name is being edited in place, if any.
 *
 * A name turns into a text field where it is shown (a tree row's title), and
 * three gestures start that: a click on the name of the row that is already
 * open, the row's "Rename…" menu entry, and F2. The menu and the key live far
 * from the row that renders the field, so the target is kept here rather than
 * in the row's own state. One edit at a time: starting another ends the first
 * (its field blurs and saves).
 */
import { create } from 'zustand';

interface RenameState {
  /** `renameKey.*` of the name being edited, or null. */
  target: string | null;
  start: (target: string) => void;
  stop: () => void;
}

export const useRenameStore = create<RenameState>((set) => ({
  target: null,
  start: (target) => set({ target }),
  stop: () => set({ target: null }),
}));

export const renameKey = {
  logic: (id: string) => `logic:${id}`,
  /** The open graph's name in the logic canvas header — its own key, so the
   *  header and the list row never both turn into a field. */
  logicHeader: (id: string) => `logic-header:${id}`,
  scene: (id: string) => `scene:${id}`,
  layer: (id: string) => `layer:${id}`,
  node: (id: string) => `node:${id}`,
};

/** Start editing a name from outside its row (menu entry, F2). */
export const startRename = (target: string) =>
  useRenameStore.getState().start(target);

/** Whether the name with this key is being edited. */
export const useRenaming = (target: string) =>
  useRenameStore((s) => s.target === target);
