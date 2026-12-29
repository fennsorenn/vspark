/**
 * A list's side of multi-selection (plan: dev-notes/plans/multi-select.md):
 * which of its items are selected, and what a click on one does.
 * `order` is the list's visual order (for Shift ranges and "select all").
 */
import { useCallback, useMemo } from 'react';
import { useSelectionStore } from '../store/selectionStore';
import {
  EMPTY_SELECTION,
  inOrder,
  selectModeOf,
  type SelectionKind,
} from '../store/listSelection';

export interface ListSelectionApi {
  /** The selected ids in visual order. */
  ids: string[];
  primary: string | null;
  isSelected: (id: string) => boolean;
  /** Handle a click on an item (plain, Ctrl/⌘, Shift, Ctrl+Shift). */
  onItemClick: (
    e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
    id: string
  ) => void;
  /** Select `id` alone unless it is already selected (before a drag or a
   *  context menu on it). */
  ensureSelected: (id: string) => void;
  selectAll: () => void;
  clear: () => void;
}

export function useListSelection(
  kind: SelectionKind,
  order: readonly string[]
): ListSelectionApi {
  const sel = useSelectionStore((s) => s.selections[kind]) ?? EMPTY_SELECTION;
  const ids = useMemo(() => inOrder(sel.ids, order), [sel.ids, order]);
  const set = useMemo(() => new Set(sel.ids), [sel.ids]);
  const isSelected = useCallback((id: string) => set.has(id), [set]);
  const onItemClick = useCallback<ListSelectionApi['onItemClick']>(
    (e, id) =>
      useSelectionStore.getState().select(kind, id, selectModeOf(e), order),
    [kind, order]
  );
  const ensureSelected = useCallback(
    (id: string) => {
      if (!set.has(id))
        useSelectionStore.getState().select(kind, id, 'replace');
    },
    [kind, set]
  );
  const selectAll = useCallback(
    () => useSelectionStore.getState().setSelection(kind, order),
    [kind, order]
  );
  const clear = useCallback(
    () => useSelectionStore.getState().clearSelection(kind),
    [kind]
  );
  return {
    ids,
    primary: sel.primary,
    isSelected,
    onItemClick,
    ensureSelected,
    selectAll,
    clear,
  };
}
