import type { VRM } from '@pixiv/three-vrm';
import { useEditorStore } from './store/editorStore';

/**
 * nodeId → the VRMs loaded for that avatar node, one per canvas that draws it
 * (the editor viewport and every compose camera view each load their own
 * copy). Like the scene-node group registry in Viewport.tsx, the first copy
 * registered is the one `getVrm` returns, and a copy that unmounts removes only
 * itself. Code inside a canvas that needs that canvas's own copy uses
 * `getVrmForScene` (Viewport.tsx) instead.
 */
const copies = new Map<string, VRM[]>();

/** Record a loaded copy; returns the function that removes it again. */
export function registerVrm(nodeId: string, vrm: VRM): () => void {
  const list = copies.get(nodeId);
  if (list) list.push(vrm);
  else copies.set(nodeId, [vrm]);
  return () => {
    const cur = copies.get(nodeId);
    if (!cur) return;
    const idx = cur.indexOf(vrm);
    if (idx >= 0) cur.splice(idx, 1);
    if (cur.length === 0) copies.delete(nodeId);
  };
}

/** The first loaded copy of the avatar's VRM, if any canvas has one. */
export function getVrm(nodeId: string): VRM | undefined {
  return copies.get(nodeId)?.[0];
}

/** Whether any canvas still has the avatar's VRM loaded. */
export function hasVrm(nodeId: string): boolean {
  return copies.has(nodeId);
}

/**
 * Called when one canvas drops its copy of an avatar's VRM (unmount or model
 * change): removes that copy (if it had loaded one), and only when no canvas
 * holds a copy any more clears the per-node lists in the store (bones,
 * expressions, morph targets, materials) and reports the avatar's expressions
 * as empty through `reportExpressions`.
 */
export function releaseVrmCopy(
  nodeId: string,
  unregister: (() => void) | null,
  reportExpressions: (nodeId: string, expressions: string[]) => void
): void {
  unregister?.();
  if (hasVrm(nodeId)) return;
  const s = useEditorStore.getState();
  s.clearVrmBonesForNode(nodeId);
  s.clearVrmExpressionsForNode(nodeId);
  reportExpressions(nodeId, []);
  s.clearVrmMorphTargetsForNode(nodeId);
  s.clearVrmMaterialsForNode(nodeId);
}
