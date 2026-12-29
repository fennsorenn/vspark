import { create } from 'zustand';
import type { NodeKindMeta } from '@vspark/shared/signal';
import { useLayoutStore } from './layoutStore';
import { LS, lsGet, lsSet } from './prefs';

function initialLogicCompact(): boolean {
  return lsGet(LS.logicView) === 'compact'; // default Detailed
}

/** A wire selected on the graph canvas: the edge itself, the names its ends
 *  show, and whether the graph may be edited. */
export interface SelectedGraphWire {
  graphId: string;
  edge: {
    fromNodeId: string;
    fromPort: string;
    toNodeId: string;
    toPort: string;
  };
  fromLabel: string;
  toLabel: string;
  /** The two nodes' kinds, for the ports' plain names (the catalog entry,
   *  or just the kind id for a kind the catalog does not know). */
  fromKind?: Pick<NodeKindMeta, 'kind'> & Partial<NodeKindMeta>;
  toKind?: Pick<NodeKindMeta, 'kind'> & Partial<NodeKindMeta>;
  writable: boolean;
}

/** The logic (signal graph) view: the open graph, its selected node and
 *  wire, the Compact / Detailed preference, palette placement requests.
 *  Opening a graph switches the left dock to Graphs (logicViewStore →
 *  layoutStore). */
export interface LogicViewState {
  activeLogicId: string | null;
  /** True when the active graph is a writable standalone project graph;
   *  false when it's a behavior-owned (read-only) graph or no graph is active.
   *  Set by SignalGraphCanvas after it resolves the descriptor source. */
  activeLogicWritable: boolean;
  selectedSignalNodeId: string | null;
  /** The logic canvas shows Compact cards: only selected nodes show every
   *  port and setting. A view preference kept in this browser (decision 4 of
   *  plan ux-layout-b-bundles: not a document field, not undoable). */
  logicCompact: boolean;
  /** A palette card was clicked (or Enter pressed on it): the open canvas
   *  places that node in its middle and clears the request. */
  placeSignalNodeRequest: { kind: string; nonce: number } | null;
  /** The wire selected on the graph canvas (shown in the side panel, with
   *  Remove); null when none. Set by SignalGraphCanvas. */
  selectedGraphWire: SelectedGraphWire | null;
  setActiveLogic: (id: string | null) => void;
  setActiveLogicWritable: (writable: boolean) => void;
  setSelectedSignalNode: (id: string | null) => void;
  setLogicCompact: (compact: boolean) => void;
  requestPlaceSignalNode: (kind: string | null) => void;
  setSelectedGraphWire: (wire: SelectedGraphWire | null) => void;
}

export const useLogicViewStore = create<LogicViewState>((set) => ({
  activeLogicWritable: false,
  activeLogicId: null,
  selectedSignalNodeId: null,
  logicCompact: initialLogicCompact(),
  placeSignalNodeRequest: null,
  selectedGraphWire: null,
  setActiveLogicWritable: (writable) => set({ activeLogicWritable: writable }),
  setActiveLogic: (id) => {
    // Opening a graph (from any list — including scoped graphs in the scene /
    // compose trees) follows the main view to the Graphs tab, so the canvas is
    // what's actually shown. Clearing the active graph leaves the current tab
    // alone (the toggle-off path shouldn't yank the user away).
    set({
      activeLogicId: id,
      selectedSignalNodeId: null,
      selectedGraphWire: null,
      activeLogicWritable: false,
    });
    if (id != null) useLayoutStore.getState().setLeftTab('graphs');
  },
  setSelectedSignalNode: (id) => set({ selectedSignalNodeId: id }),
  setLogicCompact: (compact) => {
    lsSet(LS.logicView, compact ? 'compact' : 'detailed');
    set({ logicCompact: compact });
  },
  requestPlaceSignalNode: (kind) =>
    set((s) => ({
      placeSignalNodeRequest: kind
        ? { kind, nonce: (s.placeSignalNodeRequest?.nonce ?? 0) + 1 }
        : null,
    })),
  setSelectedGraphWire: (wire) => set({ selectedGraphWire: wire }),
}));
