/**
 * Multi-selection in lists (plan: dev-notes/plans/multi-select.md).
 *
 * The click rules every list shares: a plain click selects only that item,
 * Ctrl/⌘-click adds or removes it, Shift-click selects the range from the
 * anchor (the last item clicked without Shift) in the list's visual order,
 * Ctrl+Shift adds that range. Pure functions; the store keeps one
 * `ListSelection` per kind (`selectionStore` `selections`).
 */

/** What can be selected together. Scene nodes and compose layers are never
 *  selected together (user decision 2026-12-17); files are a list of their
 *  own beside either. */
export type SelectionKind =
  | 'scene_node'
  | 'compose_layer'
  | 'asset'
  | 'track_clip'
  | 'preset'
  | 'look'
  | 'action'
  | 'logic'
  | 'behavior'
  | 'camera_effect';

export interface ListSelection {
  /** The selected ids, in the order they were added. */
  ids: string[];
  /** Where a Shift-click range starts. */
  anchor: string | null;
  /** The focused item: the one last clicked, or (when that was removed) the
   *  last one left. Null when nothing is selected. */
  primary: string | null;
}

export type SelectMode = 'replace' | 'toggle' | 'range' | 'add-range';

/** The mode a click with these keys means. */
export function selectModeOf(e: {
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}): SelectMode {
  const add = !!(e.ctrlKey || e.metaKey);
  if (e.shiftKey) return add ? 'add-range' : 'range';
  return add ? 'toggle' : 'replace';
}

export const EMPTY_SELECTION: ListSelection = {
  ids: [],
  anchor: null,
  primary: null,
};

/** The selection after clicking `id` with `mode`. `order` is the list's
 *  visual order (needed for ranges; without it a range selects only `id`). */
export function nextSelection(
  cur: ListSelection | undefined,
  id: string,
  mode: SelectMode,
  order: readonly string[] = []
): ListSelection {
  const prev = cur ?? EMPTY_SELECTION;
  if (mode === 'replace') return { ids: [id], anchor: id, primary: id };
  if (mode === 'toggle') {
    if (prev.ids.includes(id)) {
      const ids = prev.ids.filter((x) => x !== id);
      return {
        ids,
        anchor: id,
        primary:
          prev.primary === id ? (ids[ids.length - 1] ?? null) : prev.primary,
      };
    }
    return { ids: [...prev.ids, id], anchor: id, primary: id };
  }
  // A range from the anchor (kept for the next Shift-click).
  const anchor =
    prev.anchor && order.includes(prev.anchor) ? prev.anchor : null;
  const range = rangeOf(order, anchor ?? id, id);
  const ids =
    mode === 'add-range'
      ? [...prev.ids, ...range.filter((x) => !prev.ids.includes(x))]
      : range;
  return { ids, anchor: anchor ?? id, primary: id };
}

/** The ids from `a` to `b` in `order` (either direction), or just `b`. */
function rangeOf(order: readonly string[], a: string, b: string): string[] {
  const i = order.indexOf(a);
  const j = order.indexOf(b);
  if (i < 0 || j < 0) return [b];
  return order.slice(Math.min(i, j), Math.max(i, j) + 1);
}

/** The selection without the ids not in `alive` (deleted items), or the same
 *  object if nothing went. */
export function pruneSelection(
  cur: ListSelection,
  alive: (id: string) => boolean
): ListSelection {
  if (cur.ids.every(alive)) return cur;
  const ids = cur.ids.filter(alive);
  return {
    ids,
    anchor: cur.anchor && alive(cur.anchor) ? cur.anchor : null,
    primary:
      cur.primary && alive(cur.primary)
        ? cur.primary
        : (ids[ids.length - 1] ?? null),
  };
}

/** One item: a selection of just `id`, or empty. */
export function singleSelection(id: string | null): ListSelection {
  return id ? { ids: [id], anchor: id, primary: id } : EMPTY_SELECTION;
}

/** `ids` in `order`'s order (ids not in it last, as they came). */
export function inOrder(
  ids: readonly string[],
  order: readonly string[]
): string[] {
  const at = new Map(order.map((x, i) => [x, i]));
  const pos = (x: string) => at.get(x) ?? order.length;
  return [...ids].sort((a, b) => pos(a) - pos(b));
}

/** The ids with no ancestor among `ids` — acting on a tree selection, a
 *  selected item inside another selected one goes with its ancestor. */
export function topmostIds(
  ids: readonly string[],
  parentOf: (id: string) => string | null | undefined
): string[] {
  const set = new Set(ids);
  return ids.filter((id) => {
    const seen = new Set<string>();
    let p = parentOf(id) ?? null;
    while (p && !seen.has(p)) {
      if (set.has(p)) return false;
      seen.add(p);
      p = parentOf(p) ?? null;
    }
    return true;
  });
}

/** The elements a copy, a preset or a duplicate acts on: the selected
 *  compose layers (they take precedence, as for Delete and Ctrl+C), else the
 *  selected scene nodes — several when the primary is part of a
 *  multi-selection, else just the primary. Null when nothing is selected. */
export function elementRoots(state: {
  selectedComposeLayerId: string | null;
  selectedNodeId: string | null;
  selections: Partial<Record<SelectionKind, ListSelection>>;
}): { rootKind: 'compose_layer' | 'scene_node'; ids: string[] } | null {
  const pick = (
    kind: 'compose_layer' | 'scene_node',
    primary: string | null
  ) => {
    if (!primary) return null;
    const ids = state.selections[kind]?.ids ?? [];
    return {
      rootKind: kind,
      ids: ids.length > 1 && ids.includes(primary) ? [...ids] : [primary],
    };
  };
  return (
    pick('compose_layer', state.selectedComposeLayerId) ??
    pick('scene_node', state.selectedNodeId)
  );
}
