/** Presets. Re-exported from `types.ts`. */

// --- Presets ---

export type PresetRootKind = 'scene_node' | 'compose_layer';

export interface Preset {
  id: string;
  projectId: string;
  name: string;
  description: string;
  rootKind: PresetRootKind;
  payload: unknown;
  thumbnailPath: string | null;
  createdAt: string;
  updatedAt: string;
}
