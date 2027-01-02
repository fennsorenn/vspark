/**
 * Locking 3D scene nodes, like the compose layer lock (2D): a locked node
 * can't be picked or dragged in a compose camera view and gets no transform
 * gizmo in the Stage viewport. It stays selectable in the tree and editable
 * in Properties. The flag is `properties.locked` on the node's document, so it
 * travels with saves, copies and undo like any other property. A lock is the
 * node's own: children are not locked with it (no inheritance).
 */
import { useMemo } from 'react';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import type { StageObject } from '../../store/editorTypes';
import { useProjectedNodesStore } from '../../store/projectedNodesStore';
import { collectionOf } from '../../mesh/docs';
import { commitNodePath } from '../../mesh/writes';
import { meshBatch } from '../../mesh/peer';
import { sceneContentRoot, sceneNodesNow } from '../../mesh/nodes';
import type { TFunction } from 'i18next';
import type { ContextMenuItem } from './ContextMenu';
import { inScene, parentIdOf } from '../../mesh/tree';

/** Whether the node is locked. */
export function isNodeLocked(
  node: Pick<StageObject, 'properties'> | null | undefined
): boolean {
  return (
    (node?.properties as { locked?: unknown } | undefined)?.locked === true
  );
}

/** Whether the node with this id is locked, read without building the node
 *  list (pickers call it per hit). */
export function nodeLockedNow(id: string): boolean {
  const doc = collectionOf<StageObject>('scene_node').get(id);
  if (doc) return isNodeLocked(doc);
  return isNodeLocked(
    useProjectedNodesStore.getState().projectedNodes.find((n) => n.id === id)
  );
}

/** Lock (`on`) or unlock the nodes, as one undo step. */
export function setNodesLocked(ids: readonly string[], on: boolean): void {
  if (!ids.length) return;
  meshBatch(() => {
    for (const id of ids) commitNodePath(id, 'properties.locked', on);
  });
}

/** Lock the nodes, or unlock them when all of them are locked already. */
export function toggleNodesLocked(ids: readonly string[]): void {
  const all = ids.every(nodeLockedNow);
  setNodesLocked(ids, !all);
}

/** The node and every node under it (attached to its bones included). */
export function subtreeIds(
  rootId: string,
  nodes: readonly StageObject[] = sceneNodesNow()
): string[] {
  const byParent = new Map<string, string[]>();
  for (const n of nodes) {
    const up = parentIdOf(n);
    const list = byParent.get(up) ?? [];
    list.push(n.id);
    byParent.set(up, list);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push(id);
    for (const c of byParent.get(id) ?? []) walk(c);
  };
  walk(rootId);
  return out;
}

/** Every node of the scene whose content root is `rootId` (not the scene
 *  node itself, not a peer's projected nodes). */
export function sceneNodeIds(
  rootId: string,
  nodes: readonly StageObject[] = sceneNodesNow()
): string[] {
  return inScene(nodes, rootId)
    .filter((n) => n.kind !== 'scene' && !n.remote)
    .map((n) => n.id);
}

/** The ids of every locked node, for renderers (the Stage gizmo). Served as
 *  a string snapshot, so a reader only re-renders when a lock changes, not on
 *  every edit to a node. */
export function useLockedNodeIds(): ReadonlySet<string> {
  const docsKey = useMeshSelector(
    useCollection<StageObject>('scene_node'),
    '**',
    (c) =>
      c
        .all()
        .filter(isNodeLocked)
        .map((n) => n.id)
        .sort()
        .join(',')
  );
  const projectedKey = useProjectedNodesStore((s) =>
    s.projectedNodes
      .filter(isNodeLocked)
      .map((n) => n.id)
      .sort()
      .join(',')
  );
  return useMemo(
    () =>
      new Set([docsKey, projectedKey].flatMap((k) => (k ? k.split(',') : []))),
    [docsKey, projectedKey]
  );
}

// ---- Menu entries -------------------------------------------------------------

/** "Lock all" / "Unlock all" for `ids`: each disabled when there is nothing
 *  for it to do. */
function lockAllItems(
  ids: readonly string[],
  labels: { lock: string; unlock: string },
  classes: { lock: string; unlock: string }
): ContextMenuItem[] {
  const locked = ids.filter(nodeLockedNow).length;
  return [
    {
      kind: 'item',
      label: labels.lock,
      className: classes.lock,
      disabled: locked === ids.length,
      onClick: () => setNodesLocked(ids, true),
    },
    {
      kind: 'item',
      label: labels.unlock,
      className: classes.unlock,
      disabled: locked === 0,
      onClick: () => setNodesLocked(ids, false),
    },
  ];
}

/** A stage node's lock entries: Lock / Unlock, and with children Lock with
 *  children / Unlock with children. */
export function nodeLockItems(t: TFunction, nodeId: string): ContextMenuItem[] {
  const nodes = sceneNodesNow();
  const items: ContextMenuItem[] = [
    {
      kind: 'item',
      label: nodeLockedNow(nodeId)
        ? t('sceneGraph:context.unlock')
        : t('sceneGraph:context.lock'),
      className: 'vs-node-ctx-lock',
      onClick: () => toggleNodesLocked([nodeId]),
    },
  ];
  const subtree = subtreeIds(nodeId, nodes);
  if (subtree.length > 1)
    items.push(
      ...lockAllItems(
        subtree,
        {
          lock: t('sceneGraph:context.lockWithChildren'),
          unlock: t('sceneGraph:context.unlockWithChildren'),
        },
        {
          lock: 'vs-node-ctx-lock-tree',
          unlock: 'vs-node-ctx-unlock-tree',
        }
      )
    );
  return items;
}

/** A scene row's Lock all nodes / Unlock all nodes (none without nodes). */
export function sceneLockItems(
  t: TFunction,
  sceneId: string
): ContextMenuItem[] {
  const ids = sceneNodeIds(sceneContentRoot(sceneId));
  if (!ids.length) return [];
  return lockAllItems(
    ids,
    {
      lock: t('sceneGraph:context.lockAll'),
      unlock: t('sceneGraph:context.unlockAll'),
    },
    { lock: 'vs-scene-ctx-lock-all', unlock: 'vs-scene-ctx-unlock-all' }
  );
}

/** Lock / Unlock for several selected nodes. */
export function selectionLockItem(
  t: TFunction,
  ids: readonly string[]
): ContextMenuItem {
  return {
    kind: 'item',
    label: ids.every(nodeLockedNow)
      ? t('sceneGraph:context.unlock')
      : t('sceneGraph:context.lock'),
    className: 'vs-node-ctx-lock',
    onClick: () => toggleNodesLocked(ids),
  };
}
