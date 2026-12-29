import { create } from 'zustand';
import { useLookEditStore } from './lookEditStore';
import {
  EMPTY_SELECTION,
  nextSelection,
  pruneSelection as prune,
  singleSelection,
  type ListSelection,
  type SelectMode,
  type SelectionKind,
} from './listSelection';

/** What is selected in the editor: the scene, a node and its behaviour or
 *  effect, a compose layer, a track clip, and the per-list multi-selections.
 *  Selecting a node or a layer closes the look editor (selectionStore →
 *  lookEditStore). */
export interface SelectionState {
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

  // Track clip actions
  selectTrackClip: (id: string | null) => void;
}

/** A primary setter's effect on the sets: the kind's set becomes just `id`
 *  (or empty) unless `id` is already in it — then the set stays and `id`
 *  becomes its primary. */
function primaryOf(
  kind: SelectionKind,
  id: string | null,
  sels: SelectionState['selections']
): Pick<SelectionState, 'selections'> {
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
  const s = useSelectionStore.getState();
  if (kind === 'scene_node') {
    s.selectNode(next.primary);
    useSelectionStore.setState((st) => ({
      selections: { ...st.selections, scene_node: next },
    }));
  } else if (kind === 'compose_layer') {
    s.selectComposeLayer(next.primary);
    useSelectionStore.setState((st) => ({
      selections: { ...st.selections, compose_layer: next },
    }));
  } else if (kind === 'track_clip') {
    s.selectTrackClip(next.primary);
    useSelectionStore.setState((st) => ({
      selections: { ...st.selections, track_clip: next },
    }));
  } else
    useSelectionStore.setState((st) => ({
      selections: { ...st.selections, [kind]: next },
    }));
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
  selectedNodeId: null,
  selections: {},
  sceneSelected: false,
  selectedBehaviorId: null,
  selectedEffect: null,
  selectedComposeLayerId: null,

  selectedTrackClipId: null,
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

  selectTrackClip: (id) =>
    set((s) => ({
      ...primaryOf('track_clip', id, s.selections),
      selectedTrackClipId: id,
    })),
}));
