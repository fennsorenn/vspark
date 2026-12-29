/** Compose layers. Re-exported from `types.ts`. */

// --- Compose layers (2D overlays composited with the 3D scene render) ---

export type ComposeLayerKind =
  | 'compose_scene'
  | 'scene_include'
  | 'camera_view'
  | 'image'
  | 'video'
  | 'audio'
  | 'browser'
  | 'text'
  | 'feed'
  | 'frame'
  | 'cutout'
  | 'group';
/** Which edge of the parent x / y measure from; `center`: the offset of the
 *  layer's centre from the parent's centre. */
export type ComposeAnchorH = 'left' | 'center' | 'right';
export type ComposeAnchorV = 'top' | 'center' | 'bottom';

export interface ComposeLayer {
  id: string;
  projectId: string;
  /** null = this IS a compose_scene; non-null = belongs to this compose_scene */
  rootComposeSceneId: string | null;
  /** References a camera scene_node for kind='camera_view' */
  cameraNodeId: string | null;
  /** null = root layer; set to nest under another layer */
  parentId: string | null;
  name: string;
  kind: ComposeLayerKind;
  assetId: string | null;
  /** kind-specific: { url?: string; opacity?: number; objectFit?: 'cover'|'contain'|'fill'; ... } */
  config: Record<string, unknown>;
  x: number;
  y: number;
  width: number;
  height: number;
  /** degrees, clockwise around layer center */
  rotation: number;
  anchorH: ComposeAnchorH;
  anchorV: ComposeAnchorV;
  /** Sibling order: a string fractional key, sorted lexicographically and
   *  tie-broken by `id`. Ascending = back→front. Scoped to the sibling set
   *  (rootComposeSceneId, parentId). See fracIndex. */
  orderKey: string;
  visible: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Title of a compose scene's off-screen output window (`config.obsWindowCapture`).
 * OBS Window Capture lists and matches windows by this title, so the backend
 * (which opens the window) and the editor (which tells the user what to pick)
 * must agree on it.
 */
export function obsOutputWindowTitle(composeSceneName: string): string {
  return `vspark – ${composeSceneName}`;
}
