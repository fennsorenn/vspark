import { create } from 'zustand';

/** A theme or look (a colour set is a look) open in the look editor. */
export interface LookEntry {
  kind: 'theme' | 'look';
  id: string;
}
/** The element whose Properties opened the look editor ("Edit look"). */
export interface LookOrigin {
  kind: 'compose_layer' | 'scene_node';
  id: string;
}
/** The look editor's state: where it was opened from (null: the Looks
 *  dock) and the trail of what was opened in it, the current entry last
 *  (never empty). */
export interface LookEditing {
  origin: LookOrigin | null;
  trail: LookEntry[];
}

/** The entry the look editor shows (the trail's last), or null. */
export function currentLookEntry(e: LookEditing | null): LookEntry | null {
  return e?.trail[e.trail.length - 1] ?? null;
}

const sameEntry = (a: LookEntry, b: LookEntry) =>
  a.kind === b.kind && a.id === b.id;

/** The right-hand look editor's trail. Selecting a node or a compose layer
 *  closes it (selectionStore → lookEditStore). */
export interface LookEditState {
  /** The right-hand look editor: what it was opened from and the trail of
   *  themes and looks opened in it (the current one last). It takes the
   *  Properties panel's place until something else is selected. */
  lookEditing: LookEditing | null;
  /** Open `sel` on a new trail (from the Looks dock: no origin; from an
   *  element's "Edit look": that element), or close the editor (null). */
  editLook: (sel: LookEntry | null, origin?: LookOrigin | null) => void;
  /** Open `sel` one step further along the trail ("Edit ›"); an entry
   *  already on the trail is gone back to instead. */
  pushLookEdit: (sel: LookEntry) => void;
  /** Show `sel` in place of the current entry (a duplicate replacing what
   *  was duplicated). */
  replaceLookEdit: (sel: LookEntry) => void;
  /** One step back along the trail; from its first entry, close. */
  lookEditBack: () => void;
  /** Go back to the trail's entry at `index`. */
  lookEditTo: (index: number) => void;
}

export const useLookEditStore = create<LookEditState>((set) => ({
  lookEditing: null,
  editLook: (sel, origin = null) =>
    set({ lookEditing: sel ? { origin, trail: [sel] } : null }),
  pushLookEdit: (sel) =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur) return { lookEditing: { origin: null, trail: [sel] } };
      const at = cur.trail.findIndex((e) => sameEntry(e, sel));
      return {
        lookEditing: {
          ...cur,
          trail: at >= 0 ? cur.trail.slice(0, at + 1) : [...cur.trail, sel],
        },
      };
    }),
  replaceLookEdit: (sel) =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur) return { lookEditing: { origin: null, trail: [sel] } };
      return {
        lookEditing: { ...cur, trail: [...cur.trail.slice(0, -1), sel] },
      };
    }),
  lookEditBack: () =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur || cur.trail.length <= 1) return { lookEditing: null };
      return { lookEditing: { ...cur, trail: cur.trail.slice(0, -1) } };
    }),
  lookEditTo: (index) =>
    set((s) => {
      const cur = s.lookEditing;
      if (!cur || index < 0 || index >= cur.trail.length) return {};
      return { lookEditing: { ...cur, trail: cur.trail.slice(0, index + 1) } };
    }),
}));
