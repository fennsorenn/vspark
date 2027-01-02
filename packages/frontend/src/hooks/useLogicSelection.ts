/**
 * Several selected logic graphs (multi-select step 9, plan:
 * dev-notes/plans/multi-select.md): the shared click and menu behaviour of
 * the graph rows in the trees (LogicSection) and in the Graphs tab.
 *
 * One selection kind, `logic`, for all graphs owned by a node, a layer or the
 * project — it may span owners. Graphs owned by an action or a behavior are
 * not selectable (they come and go with their owner). A plain click keeps
 * opening the graph; Ctrl/Shift select. The menu on a selected row acts on
 * all of them: copy (the clipboard holds several), enable / disable, delete
 * (asks once; one undo step). A single graph's menu also offers Rename…,
 * which edits the name in its row.
 */
import { useEffect } from 'react';
import { notifyError } from '../lib/notify';
import { useTranslation } from 'react-i18next';
import { useListSelection, type ListSelectionApi } from './useListSelection';
import { useSelectionStore } from '../store/selectionStore';
import { useLogicViewStore } from '../store/logicViewStore';
import { useClipboardStore } from '../store/clipboardStore';
import { useLogicRecords } from '../mesh/logicReads';
import { commitLogicDelete, commitLogicPatch } from '../mesh/logicWrites';
import { meshBatch } from '../mesh/peer';
import { useConfirm } from '../components/DialogProvider';
import { renameKey, startRename } from '../store/renameStore';
import { clipboardOf, copyToClipboard, type OwnerKind } from '../clipboard';
import type { LogicRecord } from '../api/client';
import type { ContextMenuItem } from '../components/editor/ContextMenu';
import { parentOf } from '../mesh/tree';

/** Owners whose graphs can be selected (and deleted) on their own. */
const OWN: ReadonlySet<string> = new Set([
  'scene_node',
  'compose_layer',
  'project',
]);

export const selectableGraph = (g: LogicRecord) =>
  OWN.has(parentOf(g)?.rtype ?? '');

export interface LogicSelectionApi {
  sel: ListSelectionApi;
  /** A row click: plain opens the graph (`open`), Ctrl/Shift select. */
  onRowClick: (e: React.MouseEvent, id: string, open: () => void) => void;
  /** Before a row's menu opens: select it unless it is already selected. */
  onRowMenu: (id: string) => void;
  /** The menu for a row: for several, the bulk entries; for one, the usual
   *  ones (Copy, Rename…) followed by `single`. */
  menuFor: (id: string, single?: ContextMenuItem[]) => ContextMenuItem[];
  /** Delete the selected graphs (the Delete key). */
  deleteSelected: () => void;
}

export function useLogicSelection(order: readonly string[]): LogicSelectionApi {
  const { t } = useTranslation('signalGraph');
  const sel = useListSelection('logic', order);
  const all = useLogicRecords();
  const confirm = useConfirm();
  const setClipboard = useClipboardStore((s) => s.setClipboard);
  const pruneSelection = useSelectionStore((s) => s.pruneSelection);
  // Rows live in several lists (one per owner); drop only graphs that are gone.
  useEffect(() => {
    pruneSelection('logic', (id) => !!all[id] && selectableGraph(all[id]!));
  }, [all, pruneSelection]);

  const graphsFor = (id: string): LogicRecord[] =>
    (sel.isSelected(id) ? sel.ids : [id])
      .map((x) => all[x])
      .filter((g): g is LogicRecord => !!g && selectableGraph(g));

  const copy = (list: LogicRecord[]) =>
    void copyToClipboard(
      clipboardOf(
        list.map((g) => ({
          kind: 'graph' as const,
          name: g.name,
          descriptor: g.descriptor,
          sourceOwnerKind: parentOf(g)!.rtype as OwnerKind,
        }))
      ),
      setClipboard
    );
  const setEnabled = (list: LogicRecord[], enabled: boolean) =>
    meshBatch(() => {
      for (const g of list)
        if (g.enabled !== enabled) commitLogicPatch(g.id, { enabled });
    });
  const remove = async (list: LogicRecord[]) => {
    if (list.length === 0) return;
    const ok = await confirm({
      message:
        list.length === 1
          ? t('logic.confirmDelete', { name: list[0]!.name })
          : t('logic.selection.confirmMany', { count: list.length }),
      confirmLabel: t('common:actions.delete'),
      danger: true,
    });
    if (!ok) return;
    const ids = list.map((g) => g.id);
    const st = useLogicViewStore.getState();
    if (st.activeLogicId && ids.includes(st.activeLogicId))
      st.setActiveLogic(null);
    sel.clear();
    try {
      await Promise.all(meshBatch(() => ids.map(commitLogicDelete)));
    } catch (e) {
      notifyError(t('logic.failDelete'), e);
    }
  };

  return {
    sel,
    onRowClick: (e, id, open) => {
      sel.onItemClick(e, id);
      if (!(e.ctrlKey || e.metaKey || e.shiftKey)) open();
    },
    onRowMenu: (id) => sel.ensureSelected(id),
    menuFor: (id, single = []) => {
      const list = graphsFor(id);
      const n = list.length;
      if (n <= 1) {
        const g = list[0];
        if (!g) return [];
        return [
          {
            kind: 'item',
            label: t('logic.ctxCopy'),
            onClick: () => copy(list),
          },
          {
            kind: 'item',
            label: t('sceneGraph:logic.ctxRename'),
            shortcut: t('common:shortcuts.rename'),
            onClick: () => startRename(renameKey.logic(g.id)),
          },
          ...single,
          {
            kind: 'item',
            label: g.enabled ? t('logic.disable') : t('logic.enable'),
            onClick: () => setEnabled(list, !g.enabled),
          },
          { kind: 'divider' },
          {
            kind: 'item',
            label: t('logic.ctxDelete'),
            danger: true,
            onClick: () => void remove(list),
          },
        ];
      }
      const out: ContextMenuItem[] = [
        {
          kind: 'item',
          label: t('logic.selection.copyN', { count: n }),
          onClick: () => copy(list),
        },
      ];
      if (list.some((g) => !g.enabled))
        out.push({
          kind: 'item',
          label: t('logic.selection.enableN', { count: n }),
          onClick: () => setEnabled(list, true),
        });
      if (list.some((g) => g.enabled))
        out.push({
          kind: 'item',
          label: t('logic.selection.disableN', { count: n }),
          onClick: () => setEnabled(list, false),
        });
      out.push(
        { kind: 'divider' },
        {
          kind: 'item',
          label: t('logic.selection.deleteN', { count: n }),
          danger: true,
          onClick: () => void remove(list),
        }
      );
      return out;
    },
    deleteSelected: () =>
      void remove(
        sel.ids
          .map((x) => all[x])
          .filter((g): g is LogicRecord => !!g && selectableGraph(g))
      ),
  };
}
