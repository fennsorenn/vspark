/**
 * The compose layer menu: one builder for the layer row's right-click menu in
 * the compose tree and the right-click menu on the preview canvas (COMP-8), so
 * the two can't drift apart.
 *
 * One layer: Rename…, Copy / Duplicate, the paste entries the clipboard
 * allows, Dissolve composite, Bring to front / Send to back, Group
 * selection / Ungroup, Frame ▸ and Remove frame, Lock / Lock 3D / Hide, Send to
 * 3D, Delete. Several selected (the layer among them): Copy N / Duplicate N,
 * Arrange ▸, Group selection / Ungroup, Lock / Lock 3D / Hide for all of
 * them, Delete N.
 *
 * The actions themselves are exported too: the tree row's lock, eye and trash
 * buttons and the compose keys (Ctrl+↑ / ↓ with or without Shift, Ctrl+G / Ctrl+Shift+G, F2)
 * run the same code.
 */
import type { TFunction } from 'i18next';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../../store/projectStore';
import { useSelectionStore } from '../../store/selectionStore';
import { useClipboardStore } from '../../store/clipboardStore';
import type { ComposeLayerRecord } from '../../api/client';
import type { ContextMenuItem } from './ContextMenu';
import { api } from '../../api/client';
import { notifyError } from '../../lib/notify';
import {
  copyToClipboard,
  pasteFromClipboard,
  clipboardItems,
} from '../../clipboard';
import { duplicateElements } from '../../mesh/duplicateElements';
import { commitLayerPath } from '../../mesh/layerWrites';
import { commitLogicPaste } from '../../mesh/logicWrites';
import { composeLayersNow } from '../../mesh/compose';
import { meshBatch } from '../../mesh/peer';
import { looksNow, themesNow } from '../../mesh/looks';
import {
  dissolveComposite,
  isCompositeRoot,
  owningCompositeId,
} from '../../mesh/composites';
import { useDeleteElement } from '../../hooks/useDeleteElement';
import { arrangeMenu } from './composeArrange';
import { canSendTo3D, sendComposeLayerTo3D } from './composeSendTo3D';
import { restackLayer, stackPlace } from './composeOrder';
import {
  canUngroupNow,
  groupBlockedNow,
  groupLayers,
  ungroupLayers,
} from './composeGroup';
import {
  contentLookOf,
  elementFrameOf,
  pickElementFrame,
  setElementFrame,
} from './elementFrame';
import {
  canHaveFrame,
  findLook,
  fromLookFrame,
  lookFrameOf,
  looksForPicker,
} from '@vspark/shared/looks';
import { useFromLookLabel, useLookName } from '../looks/LookPicker';
import { renameKey, startRename } from '../../store/renameStore';
import { setFoldOpen, updateFoldSet } from '../../lib/folds';
import { parentElementId } from '../../mesh/tree';
import { sceneRootOf } from '../../mesh/docs';

// ---- Tree folds (shared with ComposeTree) -----------------------------------

/** The fold of a compose scene's row in the tree (open by default). */
export const composeSceneFoldKey = (sceneId: string) =>
  `compose.scene:${sceneId}`;
/** The set of folded layers in the compose tree, per project. */
export const composeLayerFoldSet = (projectId: string | null | undefined) =>
  `compose.layers:${projectId ?? ''}`;

// ---- Actions ----------------------------------------------------------------

const layerById = (id: string) => composeLayersNow().find((l) => l.id === id);

/** Toggle `config.locked` / `config.locked3d` or `visible` on the layers, as
 *  one undo step. With several layers the result is the same for all: if
 *  every one already has the flag on, it goes off; otherwise on. Lock 3D
 *  only touches camera views. */
export function toggleLayerFlag(
  ids: readonly string[],
  flag: 'locked' | 'locked3d' | 'hidden'
): void {
  const layers = ids
    .map(layerById)
    .filter((l): l is ComposeLayerRecord => !!l)
    .filter((l) => flag !== 'locked3d' || l.kind === 'camera_view');
  if (!layers.length) return;
  const on = !layers.every((l) => flagOn(l, flag));
  meshBatch(() => {
    for (const l of layers) {
      if (flag === 'hidden') commitLayerPath(l.id, 'visible', !on);
      else commitLayerPath(l.id, `config.${flag}`, on);
    }
  });
}

function flagOn(
  l: ComposeLayerRecord,
  flag: 'locked' | 'locked3d' | 'hidden'
): boolean {
  return flag === 'hidden' ? !l.visible : l.config[flag] === true;
}

/** Rename the layer in place, in its tree row: unfold its compose scene and
 *  every group around it first, so the row is there to edit. */
export function startLayerRename(layerId: string): void {
  const layer = layerById(layerId);
  if (!layer) return;
  const sceneId = sceneRootOf('compose_layer', layerId);
  setFoldOpen(composeSceneFoldKey(sceneId), true, true);
  const ancestors = new Set<string>();
  const byId = new Map(composeLayersNow().map((l) => [l.id, l]));
  let cur = byId.get(parentElementId(layer) ?? '');
  while (cur && !ancestors.has(cur.id)) {
    ancestors.add(cur.id);
    cur = byId.get(parentElementId(cur) ?? '');
  }
  if (ancestors.size)
    updateFoldSet(
      composeLayerFoldSet(useProjectStore.getState().projectId),
      (s) => {
        for (const id of ancestors) s.delete(id);
        return s;
      }
    );
  startRename(renameKey.layer(layerId));
}

/** Copy one or several layers to the clipboard as one preset. */
export async function copyLayers(
  ids: readonly string[],
  t: TFunction
): Promise<void> {
  try {
    const preset = await api.serializePreset(
      'compose_layer',
      ids.length === 1 ? ids[0]! : ids,
      true
    );
    await copyToClipboard(
      { kind: 'compose-layer', preset: preset as never },
      useClipboardStore.getState().setClipboard
    );
  } catch (e) {
    notifyError(t('compose:tree.errors.copyFailed'), e);
  }
}

/** Paste the copied layer(s) as children of `layer`. */
export async function pasteLayerAsChild(
  layer: ComposeLayerRecord,
  t: TFunction
): Promise<void> {
  const { projectId, activeSceneId } = useProjectStore.getState();
  const { clipboardPayload } = useClipboardStore.getState();
  if (!projectId || !activeSceneId) return;
  const payload = await pasteFromClipboard(clipboardPayload);
  if (!payload || payload.kind !== 'compose-layer') return;
  try {
    await api.instantiatePreset(
      payload.preset,
      projectId,
      activeSceneId, // required by the route but unused for layer roots
      sceneRootOf('compose_layer', layer.id),
      layer.id // parent the new layers under this one
    );
    // The pasted layers arrive through the mesh (deserialize writes through it).
  } catch (e) {
    notifyError(t('compose:tree.errors.pasteFailed'), e);
  }
}

/** Paste the copied logic graphs onto `layer`. */
export async function pasteLogicAtLayer(
  layer: ComposeLayerRecord,
  t: TFunction
): Promise<void> {
  const payload = await pasteFromClipboard(
    useClipboardStore.getState().clipboardPayload
  );
  const items = clipboardItems(payload, 'graph');
  if (items.length === 0) return;
  try {
    await commitLogicPaste({ kind: 'compose_layer', id: layer.id }, items);
  } catch (e) {
    notifyError(t('compose:tree.errors.pasteGraphFailed'), e);
  }
}

// ---- The menu ---------------------------------------------------------------

/** Lock / Lock 3D / Hide entries for `layers`, labelled by what a click does
 *  (Lock or Unlock, Hide or Show). */
function flagItems(
  t: TFunction,
  layers: readonly ComposeLayerRecord[]
): ContextMenuItem[] {
  const ids = layers.map((l) => l.id);
  const all = (flag: 'locked' | 'locked3d' | 'hidden') =>
    layers
      .filter((l) => flag !== 'locked3d' || l.kind === 'camera_view')
      .every((l) => flagOn(l, flag));
  const items: ContextMenuItem[] = [
    {
      kind: 'item',
      label: all('locked') ? t('tree.ctx.unlock') : t('tree.ctx.lock'),
      className: 'vs-layer-menu-lock',
      onClick: () => toggleLayerFlag(ids, 'locked'),
    },
  ];
  if (layers.some((l) => l.kind === 'camera_view'))
    items.push({
      kind: 'item',
      label: all('locked3d') ? t('tree.ctx.unlock3d') : t('tree.ctx.lock3d'),
      className: 'vs-layer-menu-lock3d',
      onClick: () => toggleLayerFlag(ids, 'locked3d'),
    });
  items.push({
    kind: 'item',
    label: all('hidden') ? t('tree.ctx.show') : t('tree.ctx.hide'),
    className: 'vs-layer-menu-hide',
    onClick: () => toggleLayerFlag(ids, 'hidden'),
  });
  return items;
}

/** Group selection (disabled with the reason when it can't) and, when a
 *  group is among `ids`, Ungroup. */
function groupItems(t: TFunction, ids: readonly string[]): ContextMenuItem[] {
  const blocked = groupBlockedNow(ids);
  const items: ContextMenuItem[] = [
    {
      kind: 'item',
      label: t('tree.ctx.group'),
      shortcut: t('common:shortcuts.group'),
      className: 'vs-layer-menu-group',
      disabled: blocked !== 'none',
      title:
        blocked === 'none' || blocked === 'empty'
          ? undefined
          : t(`tree.ctx.groupBlocked.${blocked}`),
      onClick: () => void groupLayers(ids),
    },
  ];
  if (ids.some(canUngroupNow))
    items.push({
      kind: 'item',
      label: t('tree.ctx.ungroup'),
      shortcut: t('common:shortcuts.ungroup'),
      className: 'vs-layer-menu-ungroup',
      onClick: () => void ungroupLayers(ids),
    });
  return items;
}

/** The menu builder: `menuFor(layerId)` gives the items for a right-click on
 *  that layer — the selection's menu when several layers are selected and it
 *  is one of them. Reads the store and the documents when called. */
export function useComposeLayerMenu(): (layerId: string) => ContextMenuItem[] {
  const { t } = useTranslation('compose');
  const lookName = useLookName();
  const fromLookLabel = useFromLookLabel();
  const { deleteComposeLayer, deleteComposeLayers } = useDeleteElement();

  return useCallback(
    (layerId: string): ContextMenuItem[] => {
      const all = composeLayersNow();
      const layer = all.find((l) => l.id === layerId);
      if (!layer) return [];
      const state = useSelectionStore.getState();
      const stateClipboard = useClipboardStore.getState();

      // Several selected: only what acts on all of them (user decision
      // 2026-12-17), plus Arrange and the lock / hide toggles (decision 38).
      const current = state.selections.compose_layer?.ids;
      if (current && current.length > 1 && current.includes(layer.id)) {
        const selected = current
          .map((id) => all.find((l) => l.id === id))
          .filter((l): l is ComposeLayerRecord => !!l);
        return [
          {
            kind: 'item',
            label: t('tree.multi.ctxCopy', { count: current.length }),
            shortcut: t('common:shortcuts.copy'),
            onClick: () => void copyLayers(current, t),
          },
          {
            kind: 'item',
            label: t('tree.multi.ctxDuplicate', { count: current.length }),
            shortcut: t('common:shortcuts.duplicate'),
            onClick: () => void duplicateElements('compose_layer', current),
          },
          arrangeMenu(t, current),
          ...groupItems(t, current),
          { kind: 'divider' },
          ...flagItems(t, selected),
          { kind: 'divider' },
          {
            kind: 'item',
            label: t('tree.multi.ctxDelete', { count: current.length }),
            shortcut: t('common:shortcuts.delete'),
            className: 'vs-layer-menu-delete',
            onClick: () => void deleteComposeLayers(current),
            danger: true,
          },
        ];
      }

      const clipboard = stateClipboard.clipboardPayload;
      const items: ContextMenuItem[] = [
        {
          kind: 'item',
          label: t('tree.ctx.rename'),
          shortcut: t('common:shortcuts.rename'),
          className: 'vs-layer-menu-rename',
          onClick: () => startLayerRename(layer.id),
        },
        {
          kind: 'item',
          label: t('tree.ctx.copyLayer'),
          shortcut: t('common:shortcuts.copy'),
          onClick: () => void copyLayers([layer.id], t),
        },
        {
          kind: 'item',
          label: t('tree.ctx.duplicateLayer'),
          shortcut: t('common:shortcuts.duplicate'),
          onClick: () => void duplicateElements('compose_layer', [layer.id]),
        },
      ];
      if (clipboard?.kind === 'compose-layer')
        items.push({
          kind: 'item',
          label: t('tree.ctx.pasteLayerAsChild'),
          onClick: () => void pasteLayerAsChild(layer, t),
        });
      if (clipboardItems(clipboard, 'graph').length > 0)
        items.push({
          kind: 'item',
          label: t('tree.ctx.pasteLogicHere'),
          onClick: () => void pasteLogicAtLayer(layer, t),
        });
      if (isCompositeRoot('compose_layer', layer.id))
        items.push({
          kind: 'item',
          label: t('composites:dissolve'),
          onClick: () => dissolveComposite('compose_layer', layer.id),
        });

      const place = stackPlace(layer, all);
      items.push(
        { kind: 'divider' },
        {
          kind: 'item',
          label: t('tree.ctx.bringToFront'),
          shortcut: t('common:shortcuts.bringToFront'),
          className: 'vs-layer-menu-front',
          disabled: place.atFront,
          onClick: () => void restackLayer(layer.id, 'front'),
        },
        {
          kind: 'item',
          label: t('tree.ctx.bringForward'),
          shortcut: t('common:shortcuts.bringForward'),
          className: 'vs-layer-menu-forward',
          disabled: place.atFront,
          onClick: () => void restackLayer(layer.id, 'forward'),
        },
        {
          kind: 'item',
          label: t('tree.ctx.sendBackward'),
          shortcut: t('common:shortcuts.sendBackward'),
          className: 'vs-layer-menu-backward',
          disabled: place.atBack,
          onClick: () => void restackLayer(layer.id, 'backward'),
        },
        {
          kind: 'item',
          label: t('tree.ctx.sendToBack'),
          shortcut: t('common:shortcuts.sendToBack'),
          className: 'vs-layer-menu-back',
          disabled: place.atBack,
          onClick: () => void restackLayer(layer.id, 'back'),
        },
        ...groupItems(t, [layer.id])
      );

      if (canHaveFrame(layer.kind)) {
        const frame = elementFrameOf(layer);
        const looks = looksNow();
        const frameItems: ContextMenuItem[] = looksForPicker(
          'frame',
          looks,
          themesNow()
        ).flatMap((g) =>
          g.looks.map((l) => ({
            kind: 'item' as const,
            label: (frame?.id === l.id ? '✓ ' : '') + lookName(l),
            onClick: () => pickElementFrame(layer, l.id, looks),
          }))
        );
        frameItems.unshift({
          kind: 'item',
          label:
            (frame?.fromLook ? '✓ ' : '') +
            fromLookLabel(
              lookFrameOf(findLook(contentLookOf(layer)?.id, looks), looks)
            ),
          onClick: () => setElementFrame(layer.id, fromLookFrame()),
        });
        items.push(
          { kind: 'divider' },
          { kind: 'submenu', label: t('tree.ctx.frame'), items: frameItems }
        );
        if (frame)
          items.push({
            kind: 'item',
            label: t('tree.ctx.removeFrame'),
            onClick: () => setElementFrame(layer.id, null),
          });
      }

      items.push({ kind: 'divider' }, ...flagItems(t, [layer]));
      if (canSendTo3D(layer) && !owningCompositeId('compose_layer', layer.id))
        items.push({
          kind: 'item',
          label: t('tree.ctx.sendTo3d'),
          onClick: () => void sendComposeLayerTo3D(layer),
        });
      items.push(
        { kind: 'divider' },
        {
          kind: 'item',
          label: t('tree.ctx.delete'),
          shortcut: t('common:shortcuts.delete'),
          className: 'vs-layer-menu-delete',
          onClick: () => void deleteComposeLayer(layer.id),
          danger: true,
        }
      );
      return items;
    },
    [t, lookName, fromLookLabel, deleteComposeLayer, deleteComposeLayers]
  );
}
