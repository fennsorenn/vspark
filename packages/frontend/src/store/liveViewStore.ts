import { create } from 'zustand';
import type { ComposeLayerRecord } from '../api/client';

/** Live gesture / preview overlays: what this tab shows for nodes and layers
 *  ahead of their documents. */
export interface LiveViewState {
  /** What this tab shows for a node's transform while a local gesture or a
   *  received preview's tween is running, before the documents catch up. View
   *  state, merged over the documents by mesh/nodes.ts. */
  liveNodes: Record<string, Record<string, number>>;
  /** What this tab shows for a layer while a local gesture or a received
   *  preview's tween is running, before the documents catch up. View state:
   *  merged over the documents by the compose hooks, cleared when it ends. */
  liveLayers: Record<string, Partial<ComposeLayerRecord>>;
  /** Merge live transform fields for a node; `null` drops them. */
  setLiveNode: (id: string, fields: Record<string, number> | null) => void;
  /** Merge live display fields for a layer; `null` drops them. */
  setLiveLayer: (id: string, patch: Partial<ComposeLayerRecord> | null) => void;
}

export const useLiveViewStore = create<LiveViewState>((set) => ({
  liveNodes: {},
  liveLayers: {},
  setLiveNode: (id, fields) =>
    set((s) => {
      const next = { ...s.liveNodes };
      if (fields) next[id] = { ...next[id], ...fields };
      else delete next[id];
      return { liveNodes: next };
    }),
  setLiveLayer: (id, patch) =>
    set((s) => {
      const next = { ...s.liveLayers };
      if (patch) next[id] = { ...next[id], ...patch };
      else delete next[id];
      return { liveLayers: next };
    }),
}));
