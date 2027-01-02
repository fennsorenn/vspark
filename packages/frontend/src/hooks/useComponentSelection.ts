/**
 * Several selected behaviors, or several selected camera effects
 * (multi-select step 9, plan: dev-notes/plans/multi-select.md): the shared
 * click and menu behaviour of their rows in the scene tree.
 *
 * Behaviors and effects are separate selection kinds; one selection may span
 * several nodes (user decision 2026-12-19). A plain click keeps its current
 * meaning (open the item's settings); Ctrl/Shift select. The menu on a
 * selected row acts on all of them: copy (the clipboard holds several),
 * enable / disable, remove (asks once for several; one undo step).
 */
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useListSelection, type ListSelectionApi } from './useListSelection';
import { useSelectionStore } from '../store/selectionStore';
import { useClipboardStore } from '../store/clipboardStore';
import { type Behavior } from '../store/editorTypes';
import type { CameraEffectRecord } from '../api/client';
import { useAllBehaviors } from '../mesh/behaviorReads';
import { useAllCameraEffects } from '../mesh/effectReads';
import {
  commitBehaviorCreate,
  commitBehaviorDelete,
  commitBehaviorPatch,
} from '../mesh/behaviorWrites';
import {
  commitEffectCreate,
  commitEffectDelete,
  commitEffectPatch,
} from '../mesh/effectWrites';
import { meshBatch } from '../mesh/peer';
import { useConfirm } from '../components/DialogProvider';
import {
  clipboardItems,
  clipboardOf,
  copyToClipboard,
  type ClipboardContent,
} from '../clipboard';
import type { ContextMenuItem } from '../components/editor/ContextMenu';
import { parentIdOf } from '../mesh/tree';

export type ComponentKind = 'behavior' | 'camera_effect';
type Item = Behavior | CameraEffectRecord;

/** The behaviors on the clipboard, pasted onto `nodeId` — one undo step. */
export function pasteBehaviors(
  nodeId: string,
  clip: ClipboardContent | null
): Promise<unknown[]> {
  const items = clipboardItems(clip, 'node-component');
  return Promise.all(
    meshBatch(() =>
      items.map((p) =>
        commitBehaviorCreate(nodeId, {
          kind: p.component.kind,
          enabled: p.component.enabled,
          config: { ...p.component.config },
        })
      )
    )
  );
}

/** The effects on the clipboard whose kind `present` doesn't have yet (a
 *  camera has each effect once), pasted onto `nodeId` — one undo step. */
export function pasteEffects(
  nodeId: string,
  clip: ClipboardContent | null,
  present: readonly string[]
): Promise<unknown[]> {
  const seen = new Set(present);
  const items = clipboardItems(clip, 'camera-effect').filter((p) => {
    if (seen.has(p.effect.kind)) return false;
    seen.add(p.effect.kind);
    return true;
  });
  return Promise.all(
    meshBatch(() =>
      items.map((p) =>
        commitEffectCreate(nodeId, {
          kind: p.effect.kind,
          enabled: p.effect.enabled,
          config: { ...p.effect.config },
        })
      )
    )
  );
}

export interface ComponentSelectionApi {
  sel: ListSelectionApi;
  /** A row click: plain runs `open` (the row's usual click), Ctrl/Shift
   *  select. */
  onRowClick: (e: React.MouseEvent, id: string, open: () => void) => void;
  /** Before a row's menu opens: select it unless it is already selected. */
  onRowMenu: (id: string) => void;
  menuFor: (id: string) => ContextMenuItem[];
  /** A key on a focused row: Delete removes it (or the selection it is in),
   *  Esc clears the selection. Handled keys don't reach the editor's own
   *  Delete (which would delete the node). */
  onRowKeyDown: (e: React.KeyboardEvent, id: string) => void;
}

export function useComponentSelection(
  kind: ComponentKind,
  order: readonly string[]
): ComponentSelectionApi {
  const { t } = useTranslation('sceneGraph');
  const ns = kind === 'behavior' ? 'behaviors' : 'effects';
  const sel = useListSelection(kind, order);
  const behaviors = useAllBehaviors();
  const effects = useAllCameraEffects();
  const all = useMemo(
    () =>
      new Map<string, Item>(
        (kind === 'behavior' ? behaviors : effects).map((x) => [x.id, x])
      ),
    [kind, behaviors, effects]
  );
  const confirm = useConfirm();
  const setClipboard = useClipboardStore((s) => s.setClipboard);
  const pruneSelection = useSelectionStore((s) => s.pruneSelection);
  // Rows live under several nodes; drop only items that are gone.
  useEffect(() => {
    pruneSelection(kind, (id) => all.has(id));
  }, [kind, all, pruneSelection]);

  const itemsFor = (id: string): Item[] =>
    (sel.isSelected(id) ? sel.ids : [id])
      .map((x) => all.get(x))
      .filter((x): x is Item => !!x);

  const copy = (list: Item[]) =>
    void copyToClipboard(
      clipboardOf(
        list.map((x) => {
          const body = { kind: x.kind, enabled: x.enabled, config: x.config };
          return kind === 'behavior'
            ? { kind: 'node-component' as const, component: body }
            : { kind: 'camera-effect' as const, effect: body };
        })
      ),
      setClipboard
    );
  const setEnabled = (list: Item[], enabled: boolean) =>
    meshBatch(() => {
      for (const x of list)
        if (x.enabled !== enabled)
          (kind === 'behavior' ? commitBehaviorPatch : commitEffectPatch)(
            x.id,
            { enabled }
          );
    });
  const remove = async (list: Item[]) => {
    if (list.length === 0) return;
    if (list.length > 1) {
      const ok = await confirm({
        message: t(`${ns}.selection.confirmMany`, { count: list.length }),
        confirmLabel: t('common:actions.delete'),
        danger: true,
      });
      if (!ok) return;
    }
    // Close the settings of what goes.
    const st = useSelectionStore.getState();
    if (kind === 'behavior') {
      if (list.some((x) => x.id === st.selectedBehaviorId))
        st.selectBehavior(null);
    } else if (
      st.selectedEffect &&
      list.some(
        (x) =>
          parentIdOf(x) === st.selectedEffect!.nodeId &&
          x.kind === st.selectedEffect!.kind
      )
    )
      st.clearSelectedEffect();
    sel.clear();
    const del = kind === 'behavior' ? commitBehaviorDelete : commitEffectDelete;
    await Promise.all(meshBatch(() => list.map((x) => del(x.id))));
  };

  return {
    sel,
    onRowClick: (e, id, open) => {
      sel.onItemClick(e, id);
      if (!(e.ctrlKey || e.metaKey || e.shiftKey)) open();
    },
    onRowMenu: (id) => sel.ensureSelected(id),
    onRowKeyDown: (e, id) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        void remove(itemsFor(id));
      } else if (e.key === 'Escape' && sel.ids.length) {
        e.stopPropagation();
        sel.clear();
      }
    },
    menuFor: (id) => {
      const list = itemsFor(id);
      const n = list.length;
      if (n === 0) return [];
      if (n === 1) {
        const x = list[0]!;
        return [
          {
            kind: 'item',
            label: t(`${ns}.ctxCopy`),
            onClick: () => copy(list),
          },
          {
            kind: 'item',
            label: x.enabled ? t(`${ns}.disable`) : t(`${ns}.enable`),
            onClick: () => setEnabled(list, !x.enabled),
          },
          { kind: 'divider' },
          {
            kind: 'item',
            label: t(`${ns}.ctxRemove`),
            danger: true,
            onClick: () => void remove(list),
          },
        ];
      }
      const out: ContextMenuItem[] = [
        {
          kind: 'item',
          label: t(`${ns}.selection.copyN`, { count: n }),
          onClick: () => copy(list),
        },
      ];
      if (list.some((x) => !x.enabled))
        out.push({
          kind: 'item',
          label: t(`${ns}.selection.enableN`, { count: n }),
          onClick: () => setEnabled(list, true),
        });
      if (list.some((x) => x.enabled))
        out.push({
          kind: 'item',
          label: t(`${ns}.selection.disableN`, { count: n }),
          onClick: () => setEnabled(list, false),
        });
      out.push(
        { kind: 'divider' },
        {
          kind: 'item',
          label: t(`${ns}.selection.removeN`, { count: n }),
          danger: true,
          onClick: () => void remove(list),
        }
      );
      return out;
    },
  };
}
