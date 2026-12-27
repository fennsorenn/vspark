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
 * (asks once; one undo step). A single graph's menu also offers Rename….
 */
import { useEffect } from 'react';
import { notifyError } from '../lib/notify';
import { useTranslation } from 'react-i18next';
import { useListSelection, type ListSelectionApi } from './useListSelection';
import { useEditorStore } from '../store/editorStore';
import { useLogicRecords } from '../mesh/hooks';
import { commitLogicDelete, commitLogicPatch } from '../mesh/logicWrites';
import { meshBatch } from '../mesh/peer';
import { useConfirm, usePrompt } from '../components/DialogProvider';
import { clipboardOf, copyToClipboard, type OwnerKind } from '../clipboard';
import type { LogicRecord } from '../api/client';
import type { ContextMenuItem } from '../components/editor/ContextMenu';

/** Owners whose graphs can be selected (and deleted) on their own. */
const OWN: ReadonlySet<string> = new Set([
  'scene_node',
  'compose_layer',
  'project',
]);

export const selectableGraph = (g: Pick<LogicRecord, 'ownerKind'>) =>
  OWN.has(g.ownerKind);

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
  const prompt = usePrompt();
  const setClipboard = useEditorStore((s) => s.setClipboard);
  const pruneSelection = useEditorStore((s) => s.pruneSelection);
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
          sourceOwnerKind: g.ownerKind as OwnerKind,
        }))
      ),
      setClipboard
    );
  const setEnabled = (list: LogicRecord[], enabled: boolean) =>
    meshBatch(() => {
      for (const g of list)
        if (g.enabled !== enabled) commitLogicPatch(g.id, { enabled });
    });
  const rename = async (g: LogicRecord) => {
    const name = await prompt({
      title: t('sceneGraph:logic.promptRename'),
      defaultValue: g.name,
      confirmLabel: t('common:actions.rename'),
    });
    if (!name?.trim() || name.trim() === g.name) return;
    commitLogicPatch(g.id, { name: name.trim() });
  };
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
    const st = useEditorStore.getState();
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
            onClick: () => void rename(g),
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
