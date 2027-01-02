/**
 * Stage tree folds and renaming a scene node in its tree row.
 *
 * The fold sets are remembered per project (lib/folds.ts); SceneGraph reads
 * them, and {@link startNodeRename} opens them up from outside the tree (the
 * F2 key) so the row is there to edit.
 */
import { updateFoldSet } from '../../lib/folds';
import { renameKey, startRename } from '../../store/renameStore';
import { useProjectStore } from '../../store/projectStore';
import {
  sceneIdsForContentRoot,
  sceneNodesNow,
  scenesNow,
} from '../../mesh/nodes';
import { parentIdOf, rootsIn } from '../../mesh/tree';

/** Collapsed scene rows of the stage tree (scene ids), per project. */
export const stageSceneFoldSet = (projectId: string | null | undefined) =>
  `sceneGraph.scenes:${projectId ?? ''}`;
/** Collapsed node rows of the stage tree, per project. */
export const stageNodeFoldSet = (projectId: string | null | undefined) =>
  `sceneGraph.nodes:${projectId ?? ''}`;

/** Rename the node in place, in its stage tree row: unfold its scene and
 *  every node around it first, so the row is there to edit. */
export function startNodeRename(nodeId: string): void {
  const nodes = sceneNodesNow();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const node = byId.get(nodeId);
  if (!node) return;
  const projectId = useProjectStore.getState().projectId;
  const ancestors = new Set<string>();
  let cur = byId.get(parentIdOf(node));
  while (cur && !ancestors.has(cur.id)) {
    ancestors.add(cur.id);
    cur = byId.get(parentIdOf(cur));
  }
  if (ancestors.size)
    updateFoldSet(stageNodeFoldSet(projectId), (s) => {
      for (const id of ancestors) s.delete(id);
      return s;
    });
  const root = rootsIn(nodes)(node);
  if (root) {
    const sceneIds = [root, ...sceneIdsForContentRoot(scenesNow(), root)];
    updateFoldSet(stageSceneFoldSet(projectId), (s) => {
      for (const id of sceneIds) s.delete(id);
      return s;
    });
  }
  startRename(renameKey.node(nodeId));
}
