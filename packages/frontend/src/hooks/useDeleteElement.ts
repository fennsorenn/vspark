import { useCallback } from 'react';
import { notifyError } from '../lib/notify';
import { useTranslation } from 'react-i18next';
import { useSelectionStore } from '../store/selectionStore';
import { type LeftDockTab } from '../store/layoutStore';
import { hasOwnClipboardKeys } from '../clipboard';
import { useConfirm, useChoose } from '../components/DialogProvider';
import { commitNodeDelete, commitNodeDeleteKeepChildren } from '../mesh/writes';
import {
  commitLayerDelete,
  commitLayerDeleteKeepChildren,
} from '../mesh/layerWrites';
import { commitElementsDelete, elementsDeletePlan } from '../mesh/elementBatch';
import { composeLayersNow } from '../mesh/compose';
import { sceneNodesNow } from '../mesh/nodes';
import { partDeleteBlocked } from '../mesh/composites';
import { childrenIn, parentElementId } from '../mesh/tree';

/** Whether the editor-wide Delete key deletes the selected scene element or
 *  layer: only while the Stage or Compose view shows, and not from inside a
 *  canvas that handles its own keys. The Logic canvas and the Actions tab
 *  delete their own items; the selection behind them stays. */
export function deleteKeyDeletesElement(
  leftTab: LeftDockTab,
  target: EventTarget | null
): boolean {
  return (
    (leftTab === 'scene' || leftTab === 'compose') &&
    !hasOwnClipboardKeys(target)
  );
}

/** Whether the Properties panel shows a selected behavior in place of the
 *  selected node (UX bundle B14): then the editor-wide element keys
 *  (Delete, Ctrl+C / D / V) leave the node alone, since nothing on screen
 *  shows it any more. Several selected nodes keep the multi-selection panel,
 *  so the keys still act on them. */
export function behaviorPanelHidesNode(state: {
  leftTab: LeftDockTab;
  selectedBehaviorId: string | null;
  selectedNodeId: string | null;
  selections: { scene_node?: { ids: readonly string[] } };
}): boolean {
  if (state.leftTab !== 'scene' || !state.selectedBehaviorId) return false;
  const ids = state.selections.scene_node?.ids;
  const multi =
    !!ids && ids.length > 1 && ids.includes(state.selectedNodeId ?? '');
  return !multi;
}

/**
 * Shared "delete this element" flow used by the scene tree, the compose tree and
 * the global Delete-key handler. A leaf is a simple confirm; an element with
 * nested children offers delete-with / delete-without (reparent) / cancel so
 * content is never silently abandoned. Reads store state fresh on each call, so
 * it works from a plain keydown callback as well as from a tree row.
 */
export function useDeleteElement() {
  const { t } = useTranslation(['compose', 'sceneGraph', 'common']);
  const confirm = useConfirm();
  const choose = useChoose();

  const deleteComposeLayer = useCallback(
    async (id: string) => {
      const layer = composeLayersNow().find((l) => l.id === id);
      if (!layer) return;
      // A composite's part goes only with the composite — say so before
      // asking to confirm.
      if (partDeleteBlocked('compose_layer', id)) return;
      const childrenOf = (pid: string) => childrenIn(composeLayersNow(), pid);
      const directChildren = childrenOf(id);

      if (directChildren.length === 0) {
        if (
          !(await confirm({
            message: t('compose:tree.deleteLayerConfirm', { name: layer.name }),
            danger: true,
          }))
        )
          return;
        await commitLayerDelete(id);
        return;
      }

      const choice = await choose({
        title: t('compose:tree.deleteBranchTitle', { name: layer.name }),
        message: t('compose:tree.deleteBranchMsg', {
          count: directChildren.length,
        }),
        choices: [
          {
            value: 'with',
            label: t('compose:tree.deleteWithChildren'),
            danger: true,
          },
          { value: 'without', label: t('compose:tree.deleteKeepChildren') },
        ],
      });
      if (!choice) return;

      if (choice === 'with') {
        // Subtree removed explicitly, children before parents, as one action.
        await commitLayerDelete(id);
      } else {
        await commitLayerDeleteKeepChildren(id, parentElementId(layer));
      }
    },
    [confirm, choose, t]
  );

  /** Several nodes or layers (a multi-selection): one question, one undo
   *  action (plan: dev-notes/plans/multi-select.md). One element takes the
   *  single flow (`single`). */
  const deleteMany = useCallback(
    async (
      rtype: 'compose_layer' | 'scene_node',
      ids: readonly string[],
      single: (id: string) => Promise<void>
    ) => {
      if (ids.length === 1) return single(ids[0]!);
      const plan = elementsDeletePlan(rtype, ids);
      if (plan.ids.length === 0) {
        // Only composite parts: say why nothing happens.
        partDeleteBlocked(rtype, ids[0]!);
        return;
      }
      if (plan.ids.length === 1) return single(plan.ids[0]!);
      const ns =
        rtype === 'compose_layer'
          ? 'compose:tree.multi'
          : 'sceneGraph:nodes.multi';
      const count = plan.ids.length;
      const skipped = plan.skippedParts
        ? '\n\n' + t(`${ns}.skippedParts`, { count: plan.skippedParts })
        : '';
      const withLabel =
        rtype === 'compose_layer'
          ? t('compose:tree.deleteWithChildren')
          : t('sceneGraph:nodes.deleteWithChildren');
      const keepLabel =
        rtype === 'compose_layer'
          ? t('compose:tree.deleteKeepChildren')
          : t('sceneGraph:nodes.deleteKeepChildren');
      try {
        if (plan.withChildren === 0) {
          if (
            !(await confirm({
              title: t(`${ns}.deleteTitle`, { count }),
              message: t(`${ns}.deleteConfirm`, { count }) + skipped,
              confirmLabel: t('common:actions.delete'),
              danger: true,
            }))
          )
            return;
          await commitElementsDelete(rtype, plan.ids, false);
          return;
        }
        const choice = await choose({
          title: t(`${ns}.deleteTitle`, { count }),
          message: t(`${ns}.branchMsg`, { count: plan.withChildren }) + skipped,
          choices: [
            { value: 'with', label: withLabel, danger: true },
            { value: 'without', label: keepLabel },
          ],
        });
        if (!choice) return;
        await commitElementsDelete(rtype, plan.ids, choice === 'without');
      } catch (e: unknown) {
        notifyError(t(`${ns}.failDelete`), e);
      }
    },
    [confirm, choose, t]
  );

  const deleteComposeLayers = useCallback(
    (ids: readonly string[]) =>
      deleteMany('compose_layer', ids, deleteComposeLayer),
    [deleteMany, deleteComposeLayer]
  );

  const deleteSceneNode = useCallback(
    async (id: string) => {
      const node = sceneNodesNow().find((n) => n.id === id);
      if (!node) return;
      if (partDeleteBlocked('scene_node', id)) return;
      const childrenOf = (pid: string) => childrenIn(sceneNodesNow(), pid);
      const directChildren = childrenOf(id);

      try {
        if (directChildren.length === 0) {
          if (
            !(await confirm({
              message: t('sceneGraph:nodes.confirmDelete', { name: node.name }),
              confirmLabel: t('common:actions.delete'),
              danger: true,
            }))
          )
            return;
          await commitNodeDelete(id);
          return;
        }

        const choice = await choose({
          title: t('sceneGraph:nodes.deleteBranchTitle', { name: node.name }),
          message: t('sceneGraph:nodes.deleteBranchMsg', {
            count: directChildren.length,
          }),
          choices: [
            {
              value: 'with',
              label: t('sceneGraph:nodes.deleteWithChildren'),
              danger: true,
            },
            {
              value: 'without',
              label: t('sceneGraph:nodes.deleteKeepChildren'),
            },
          ],
        });
        if (!choice) return;

        if (choice === 'with') {
          // Removes the subtree explicitly (deepest first) as one undo action —
          // see mesh/writes.ts on why the FK cascade alone isn't enough.
          await commitNodeDelete(id);
        } else {
          // Detach the children onto this node's parent, then remove it — also
          // one undo action, so the reparents don't unwind separately.
          await commitNodeDeleteKeepChildren(id, parentElementId(node));
        }
      } catch (e: unknown) {
        notifyError(t('sceneGraph:nodes.failDelete'), e);
      }
    },
    [confirm, choose, t]
  );

  const deleteSceneNodes = useCallback(
    (ids: readonly string[]) => deleteMany('scene_node', ids, deleteSceneNode),
    [deleteMany, deleteSceneNode]
  );

  /** Delete whichever element is currently selected (compose layer takes
   *  precedence over a scene node, matching the copy/paste precedence). Returns
   *  true if something was targeted. */
  const deleteSelected = useCallback(async (): Promise<boolean> => {
    const state = useSelectionStore.getState();
    if (state.selectedComposeLayerId) {
      const many = state.selections.compose_layer?.ids ?? [];
      await (many.length > 1
        ? deleteComposeLayers(many)
        : deleteComposeLayer(state.selectedComposeLayerId));
      return true;
    }
    if (state.selectedNodeId) {
      const many = state.selections.scene_node?.ids ?? [];
      await (many.length > 1
        ? deleteSceneNodes(many)
        : deleteSceneNode(state.selectedNodeId));
      return true;
    }
    return false;
  }, [
    deleteComposeLayer,
    deleteComposeLayers,
    deleteSceneNode,
    deleteSceneNodes,
  ]);

  return {
    deleteComposeLayer,
    deleteComposeLayers,
    deleteSceneNode,
    deleteSceneNodes,
    deleteSelected,
  };
}
