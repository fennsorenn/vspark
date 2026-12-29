import { create } from 'zustand';
import type { BehaviorKindMeta } from '../api/client';

export interface PresetSummary {
  id: string;
  projectId: string;
  name: string;
  description: string;
  rootKind: 'scene_node' | 'compose_layer';
  thumbnailPath: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The lists the editor loads over REST rather than from the mesh: behaviour
 *  and signal node kinds, Overlive accounts, OBS connections, presets. */
export interface CatalogState {
  behaviorKinds: BehaviorKindMeta[];
  /** Overlive login accounts for the current project. Populated lazily by Editor.tsx;
   *  consumed by signal-graph Account port dropdowns. */
  overliveAccounts: import('../api/client').OverliveAccountRecord[];
  /** OBS (obs-websocket) connections for the current project. Populated lazily
   *  by the OBS Connections modal; status kept live by `server_status` docs. */
  obsConnections: import('../api/client').ObsConnectionRecord[];
  /** The served signal node catalog (loaded once by Editor.tsx): the canvas,
   *  the palette and the node inspector in Properties read it. */
  signalKindMeta: import('@vspark/shared/signal').NodeKindMeta[];
  setBehaviorKinds: (kinds: BehaviorKindMeta[]) => void;
  setOverliveAccounts: (
    accounts: import('../api/client').OverliveAccountRecord[]
  ) => void;
  setObsConnections: (
    connections: import('../api/client').ObsConnectionRecord[]
  ) => void;
  setSignalKindMeta: (
    kinds: import('@vspark/shared/signal').NodeKindMeta[]
  ) => void;

  // Presets
  presets: PresetSummary[];
  setPresets: (presets: PresetSummary[]) => void;
  addPreset: (preset: PresetSummary) => void;
  removePreset: (id: string) => void;
}

export const useCatalogStore = create<CatalogState>((set) => ({
  behaviorKinds: [],
  overliveAccounts: [],
  obsConnections: [],
  signalKindMeta: [],
  setBehaviorKinds: (kinds) => set({ behaviorKinds: kinds }),
  setOverliveAccounts: (accounts) => set({ overliveAccounts: accounts }),
  setObsConnections: (connections) => set({ obsConnections: connections }),
  setSignalKindMeta: (kinds) => set({ signalKindMeta: kinds }),
  presets: [],
  setPresets: (presets) => set({ presets }),
  addPreset: (preset) => set((s) => ({ presets: [preset, ...s.presets] })),
  removePreset: (id) =>
    set((s) => ({ presets: s.presets.filter((p) => p.id !== id) })),
}));
