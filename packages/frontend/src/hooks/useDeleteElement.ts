import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../store/editorStore';
import { useConfirm, useChoose } from '../components/DialogProvider';
import { commitNodeDelete, commitNodeDeleteKeepChildren } from '../mesh/writes';
import {
  commitLayerDelete,
  commitLayerDeleteKeepChildren,
  commitLayersDelete,
  layersDeletePlan,
} from '../mesh/layerWrites';
import { composeLayersNow } from '../mesh/compose';
import { sceneNodesNow } from '../mesh/nodes';
import { partDeleteBlocked } from '../mesh/composites';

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
      const childrenOf = (pid: string) =>
        composeLayersNow().filter((l) => l.parentId === pid);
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
        await commitLayerDeleteKeepChildren(id, layer.parentId ?? null);
      }
    },
    [confirm, choose, t]
  );

  /** Several layers (a multi-selection): one question, one undo action
   *  (plan: dev-notes/plans/multi-select.md). One layer takes the single
   *  flow above. */
  const deleteComposeLayers = useCallback(
    async (ids: readonly string[]) => {
      if (ids.length === 1) return deleteComposeLayer(ids[0]!);
      const plan = layersDeletePlan(ids);
      if (plan.ids.length === 0) {
        // Only composite parts: say why nothing happens.
        partDeleteBlocked('compose_layer', ids[0]!);
        return;
      }
      if (plan.ids.length === 1) return deleteComposeLayer(plan.ids[0]!);
      const count = plan.ids.length;
      const skipped = plan.skippedParts
        ? '\n\n' +
          t('compose:tree.multi.skippedParts', { count: plan.skippedParts })
        : '';
      if (plan.withChildren === 0) {
        if (
          !(await confirm({
            title: t('compose:tree.multi.deleteTitle', { count }),
            message: t('compose:tree.multi.deleteConfirm', { count }) + skipped,
            confirmLabel: t('common:actions.delete'),
            danger: true,
          }))
        )
          return;
        await commitLayersDelete(plan.ids, false);
        return;
      }
      const choice = await choose({
        title: t('compose:tree.multi.deleteTitle', { count }),
        message:
          t('compose:tree.multi.branchMsg', { count: plan.withChildren }) +
          skipped,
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
      await commitLayersDelete(plan.ids, choice === 'without');
    },
    [confirm, choose, deleteComposeLayer, t]
  );

  const deleteSceneNode = useCallback(
    async (id: string) => {
      const node = sceneNodesNow().find((n) => n.id === id);
      if (!node) return;
      if (partDeleteBlocked('scene_node', id)) return;
      const childrenOf = (pid: string) =>
        sceneNodesNow().filter((n) => n.parentId === pid);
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
          await commitNodeDeleteKeepChildren(id, node.parentId ?? null);
        }
      } catch (e: unknown) {
        alert(
          e instanceof Error ? e.message : t('sceneGraph:nodes.failDelete')
        );
      }
    },
    [confirm, choose, t]
  );

  /** Delete whichever element is currently selected (compose layer takes
   *  precedence over a scene node, matching the copy/paste precedence). Returns
   *  true if something was targeted. */
  const deleteSelected = useCallback(async (): Promise<boolean> => {
    const state = useEditorStore.getState();
    if (state.selectedComposeLayerId) {
      const many = state.selections.compose_layer?.ids ?? [];
      await (many.length > 1
        ? deleteComposeLayers(many)
        : deleteComposeLayer(state.selectedComposeLayerId));
      return true;
    }
    if (state.selectedNodeId) {
      await deleteSceneNode(state.selectedNodeId);
      return true;
    }
    return false;
  }, [deleteComposeLayer, deleteComposeLayers, deleteSceneNode]);

  return {
    deleteComposeLayer,
    deleteComposeLayers,
    deleteSceneNode,
    deleteSelected,
  };
}
