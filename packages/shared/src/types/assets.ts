/** Avatars, asset files and animation clips. Re-exported from `types.ts`. */

// Avatar and asset
export interface Avatar {
  id: string;
  playerId: string;
  vrmFilePath: string;
  name: string;
  isDefault: boolean;
  createdAt: string;
}

/**
 * UI-population metadata extracted from a VRM/GLB at upload time (and refreshed
 * when the file's content hash drifts). Lets the frontend list bones, materials,
 * blendshapes and expressions without loading the model in the viewport. Not
 * used for live rendering. All lists are deduped; non-VRM models simply have
 * empty bone/expression lists.
 */
export interface VrmAssetMetadata {
  bones: string[]; // VRM humanoid bone names
  materials: string[]; // glTF material names
  morphTargets: string[]; // morph target (blendshape) names
  expressions: string[]; // VRM expression / blendshape-group names
}

export interface AssetFile {
  id: string;
  projectId: string;
  originalName: string;
  storedPath: string;
  mimeType: string;
  size: number;
  hash: string;
  isDeduplicated: boolean;
  createdAt: string;
  metadata: VrmAssetMetadata | null;
  /** The file on disk is gone (deleted outside vspark); the entry stays so
   *  putting the file back restores everything that uses it. */
  missing?: boolean;
}

// Animation clip
export interface AnimationClip {
  id: string;
  name: string;
  sourceNodeId: string;
  sourceFilePath: string;
  clipIndex: number;
  label: string;
  startTime: number;
  endTime: number;
  duration: number;
  fps: number;
  createdAt: string;
}
