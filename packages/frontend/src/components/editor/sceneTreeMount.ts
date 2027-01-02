/**
 * Which scene nodes a 3D canvas mounts, and where (pure; no React/WebGL).
 *
 * The scene tree (`SceneNodes` → `renderNodeElement` in Viewport.tsx) nests a
 * node in its parent's group only when the parent renders its children:
 * groups, avatars, remote objects and model-like kinds do; the kinds in
 * {@link CHILDLESS_KINDS} render no children, and the {@link FLAT_MOUNTED_KINDS}
 * are mounted flat at the top level (their children aren't nested under them).
 * Bone-attached children are rendered only under avatars and models. A node whose parent
 * chain hits one of those, or a parent missing from the canvas' node set, isn't
 * mounted by the tree.
 */
import type { StageObject } from '../../store/editorTypes';
import { sceneContentRoot } from '../../mesh/nodes';
import { inScene, parentIdOf, rootsIn } from '../../mesh/tree';

/** Kinds that render no child nodes (renderNodeElement's leaf branches). */
export const CHILDLESS_KINDS: ReadonlySet<string> = new Set([
  'light',
  'audio',
  'camera',
  'godray_caster',
  'scene_instance',
  'scene',
]);

/** Kinds whose bone-attached children the tree renders (BoneAttacher). */
export const BONE_PARENT_KINDS: ReadonlySet<string> = new Set([
  'avatar',
  'model',
]);

/** Kinds SceneNodes mounts flat at the top level (renderNodeElement returns
 *  null for them, so their children aren't rendered through them). */
export const FLAT_MOUNTED_KINDS: ReadonlySet<string> = new Set([
  'particle',
  'billboard',
  'video',
  'text_troika',
  'text_canvas',
  'feed',
  'live2d',
]);

/** The nodes one canvas renders: the scene's nodes minus `omitNodeId` and the
 *  `omitKinds`, keeping the canvas' view camera even when cameras are omitted. */
export function selectSceneNodes(
  nodes: readonly StageObject[],
  opts: {
    sceneId: string | null | undefined;
    omitNodeId?: string;
    omitKinds?: readonly string[];
    viewCameraId?: string;
  }
): StageObject[] {
  // A mounted scene's nodes hang off the shared scene's root (mesh/nodes.ts).
  const root = sceneContentRoot(opts.sceneId);
  return inScene(nodes, root).filter(
    (n) =>
      n.id !== opts.omitNodeId &&
      (n.id === opts.viewCameraId || !opts.omitKinds?.includes(n.kind))
  );
}

/** Whether the scene tree mounts `nodeId` nested in its parents' groups, given
 *  the canvas' node set (from {@link selectSceneNodes}) and the root of its
 *  scene. */
export function isMountedInTree(
  nodeId: string,
  sceneNodes: readonly StageObject[],
  rootId: string
): boolean {
  const byId = new Map(sceneNodes.map((n) => [n.id, n] as const));
  const seen = new Set<string>();
  let cur = byId.get(nodeId);
  if (!cur || FLAT_MOUNTED_KINDS.has(cur.kind)) return false;
  while (cur) {
    if (seen.has(cur.id)) return false;
    seen.add(cur.id);
    if (parentIdOf(cur) === rootId) return true;
    const parent = byId.get(parentIdOf(cur));
    if (!parent) return false;
    if (CHILDLESS_KINDS.has(parent.kind) || FLAT_MOUNTED_KINDS.has(parent.kind))
      return false;
    if (cur.boneAttachment && !BONE_PARENT_KINDS.has(parent.kind)) return false;
    cur = parent;
  }
  return false;
}

/** Where a canvas mounts its view camera: `tree` nests it in its parents'
 *  groups (like the editor's camera gizmo); `world` mounts it at the top level,
 *  placed by its composed world pose, when the tree wouldn't mount it; `none`
 *  when there is no such camera node. */
export function viewCameraMount(
  viewCameraId: string | undefined,
  nodes: readonly StageObject[],
  sceneNodes: readonly StageObject[]
): { node: StageObject; mount: 'tree' | 'world' } | null {
  if (!viewCameraId) return null;
  const node =
    sceneNodes.find((n) => n.id === viewCameraId) ??
    nodes.find((n) => n.id === viewCameraId);
  if (!node) return null;
  return {
    node,
    mount: isMountedInTree(viewCameraId, sceneNodes, rootsIn(nodes)(node))
      ? 'tree'
      : 'world',
  };
}
