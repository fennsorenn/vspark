import { create } from 'zustand';
import type { StageObject } from './editorTypes';

export interface ProjectedNodesState {
  /** Nodes projected from a peer's placed object (Phase 6, see
   *  sync/sharedProjection.ts) — a derived view, read with the project's own
   *  nodes through mesh/nodes.ts. Goes with the Phase-6 legacy (W7). */
  projectedNodes: StageObject[];
  /** Upsert / drop a projected node (sync/sharedProjection.ts). */
  putProjectedNode: (node: StageObject) => void;
  dropProjectedNode: (id: string) => void;
}

export const useProjectedNodesStore = create<ProjectedNodesState>((set) => ({
  projectedNodes: [],
  putProjectedNode: (node) =>
    set((s) => ({
      projectedNodes: s.projectedNodes.some((n) => n.id === node.id)
        ? s.projectedNodes.map((n) => (n.id === node.id ? node : n))
        : [...s.projectedNodes, node],
    })),
  dropProjectedNode: (id) =>
    set((s) => ({
      projectedNodes: s.projectedNodes.filter((n) => n.id !== id),
    })),
}));
