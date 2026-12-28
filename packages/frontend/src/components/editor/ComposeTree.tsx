import { useMemo, useState, type CSSProperties } from 'react';
import { notifyError } from '../../lib/notify';
import { useListSelection } from '../../hooks/useListSelection';
import { useDeleteElement } from '../../hooks/useDeleteElement';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useEditorStore,
  type ComposeLayerRecord,
} from '../../store/editorStore';
import { api } from '../../api/client';
import { duplicateElements } from '../../mesh/duplicateElements';
import { compareByOrder, keyBetween } from '@fennsorenn/mesh';
import {
  commitLayerDelete,
  commitLayerDeleteKeepChildren,
  commitLayerPatch,
  commitLayerPath,
  commitComposeSceneCreate,
  commitLayersMove,
  commitLayersDelete,
} from '../../mesh/layerWrites';
import { commitLogicPaste } from '../../mesh/logicWrites';
import type { ComposeLayerKind } from '../../api/client';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { MenuButton } from '../MenuButton';
import { useLogicRecords, useTrackClips } from '../../mesh/hooks';
import './sceneGraph.css';
import { scrollToLayerSection } from './composeLayerSections';
import { arrangeMenu } from './composeArrange';
import {
  copyToClipboard,
  pasteFromClipboard,
  clipboardItems,
} from '../../clipboard';
import { createLayer, dropAssetIntoCompose } from './createKinds';
import {
  DND_ASSET,
  DND_CREATE_LAYER,
  DND_LOOK,
  dropZoneFromEvent,
  type DropZone,
} from './dnd';
import {
  applyLookToLayer,
  contentLookOf,
  elementFrameOf,
  drawnElementFrame,
  pickElementFrame,
  setElementFrame,
  takesFrameLook,
} from './elementFrame';
import { looksNow, themesNow, useLooks } from '../../mesh/looks';
import {
  canHaveFrame,
  findLook,
  fromLookFrame,
  lookFrameOf,
  looksForPicker,
} from '@vspark/shared/looks';
import { ExternalLink, Frame as FrameIcon, Trash2 } from 'lucide-react';
import { useFromLookLabel, useLookName } from '../looks/LookPicker';
import { HelpButton } from '../../help/HelpButton';
import { usePrompt, useChoose, useConfirm } from '../DialogProvider';
import { LAYER_KIND_ICON } from '../icons';
import { canSendTo3D, sendComposeLayerTo3D } from './composeSendTo3D';
import {
  composeLayersNow,
  useComposeLayers,
  useComposeScenes,
} from '../../mesh/compose';
import { useSceneNodes } from '../../mesh/nodes';
import {
  dissolveComposite,
  isCompositeRoot,
  owningCompositeId,
  partDeleteBlocked,
  refusePartMove,
} from '../../mesh/composites';
import { assetNow } from '../../mesh/assets';
import { useFold, useFoldSet } from '../../lib/folds';

// Monochrome SVG icons (stroke = currentColor) so the button `color` actually
// applies — unlike the coloured emoji they replace, which ignore CSS colour.
function LockIcon({ locked, size = 12 }: { locked: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      {locked ? (
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      ) : (
        <path d="M8 11V7a4 4 0 0 1 7.8-1.3" />
      )}
    </svg>
  );
}

function EyeIcon({ hidden, size = 13 }: { hidden: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
      {hidden && <line x1="3" y1="21" x2="21" y2="3" />}
    </svg>
  );
}

const addBtn: CSSProperties = {
  background: '#2563eb',
  border: 'none',
  color: '#fff',
  borderRadius: 4,
  padding: '2px 7px',
  cursor: 'pointer',
  fontSize: 11,
  fontWeight: 500,
};

function rowStyle(selected: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '4px 8px',
    margin: '1px 4px',
    fontSize: 12,
    color: selected ? '#fff' : '#ddd',
    background: selected ? '#1a3a6a' : 'transparent',
    borderRadius: 3,
    cursor: 'pointer',
    userSelect: 'none',
  };
}

// ---- Add-layer button -------------------------------------------------------

/** Routes the user to the bottom-dock Create palette (which shows layer kinds
 *  while the Compose tab is active) and flashes it as a hint, after making this
 *  compose scene the active one so the palette adds layers to it. */
function AddLayerButton({ composeSceneId }: { composeSceneId: string }) {
  const { t } = useTranslation('compose');
  const selectComposeScene = useEditorStore((s) => s.selectComposeScene);
  const flashBottomTab = useEditorStore((s) => s.flashBottomTab);
  return (
    <button
      className="vs-compose-add-layer sg-ib"
      style={{ fontSize: 16 }}
      title={t('tree.addLayerTitle')}
      aria-label={t('tree.addLayerTitle')}
      onClick={(e) => {
        e.stopPropagation();
        selectComposeScene(composeSceneId);
        flashBottomTab('create');
      }}
    >
      +
    </button>
  );
}

/** True if `candidateId` is `draggedId` itself or sits anywhere in its subtree
 *  — i.e. re-parenting `draggedId` under `candidateId` would create a cycle. */
function isSelfOrDescendant(
  layers: ComposeLayerRecord[],
  draggedId: string,
  candidateId: string | null
): boolean {
  let cur: string | null = candidateId;
  const byId = new Map(layers.map((l) => [l.id, l]));
  const seen = new Set<string>();
  while (cur) {
    if (cur === draggedId) return true;
    if (seen.has(cur)) break; // dangling/cyclic data — bail
    seen.add(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return false;
}

/** Move `draggedId` to `newParentId` and slot it into `index` among that
 *  parent's display-ordered siblings.
 *
 *  The tree lists front-first (descending orderKey) while the stack paints
 *  back-to-front, so the neighbours around the drop index are swapped when
 *  computing the key: the layer ABOVE in the tree is the one AFTER in paint
 *  order.
 *
 *  Writes one key — not a renumbering of the group. That is the whole point of
 *  fractional ordering: a move touches a single row, so concurrent moves by two
 *  peers commute instead of LWW-merging two full renumberings into a stack
 *  neither asked for. */
function moveComposeLayer(
  orderedSiblings: ComposeLayerRecord[],
  draggedId: string,
  newParentId: string | null,
  index: number
) {
  const dragged = composeLayersNow().find((l) => l.id === draggedId);
  if (!dragged) return;

  const rest = orderedSiblings.filter((l) => l.id !== draggedId);
  const clamped = Math.max(0, Math.min(index, rest.length));
  // rest is front-first; the neighbour below the slot in the tree is the one
  // BEFORE it in paint order, and vice versa.
  const above = rest[clamped - 1] ?? null; // nearer the front
  const below = rest[clamped] ?? null; // nearer the back
  const orderKey = keyBetween(below?.orderKey ?? null, above?.orderKey ?? null);

  const patch: Partial<ComposeLayerRecord> = { orderKey };
  if ((dragged.parentId ?? null) !== newParentId) patch.parentId = newParentId;
  commitLayerPatch(draggedId, patch);
}

/** Copy (or, with `copy=false`, move) a layer subtree into `targetSceneId`
 *  under `parentId`, via the preset serialise → instantiate path. Used for
 *  Ctrl/⌘ copy-drops and for cross-compose-scene drags (same-scene plain moves
 *  use the cheaper in-place `moveComposeLayer`). Re-homes the whole subtree
 *  (nested layers, attached graphs/clips) and refreshes the project's layers. */
async function transferComposeLayer(
  dragged: string | readonly string[],
  targetSceneId: string,
  parentId: string | null,
  copy: boolean,
  projectId: string,
  activeSceneId: string,
  errHeadline: string
) {
  // Several layers (a multi-selection) travel as one preset with a
  // top-level entry each (multi-select step 5).
  let ids = typeof dragged === 'string' ? [dragged] : [...dragged];
  // A move re-creates the subtree elsewhere and deletes the original — not
  // for a composite's part, which stays where it is.
  if (!copy) {
    const parts = ids.filter((id) => owningCompositeId('compose_layer', id));
    if (parts.length) refusePartMove('compose_layer', parts[0]!);
    ids = ids.filter((id) => !parts.includes(id));
    if (ids.length === 0) return;
  }
  try {
    const preset = await api.serializePreset(
      'compose_layer',
      ids.length > 1 ? ids : ids[0]!,
      true
    );
    await api.instantiatePreset(
      preset as never,
      projectId,
      activeSceneId, // required by the route but unused for layer roots
      targetSceneId,
      parentId
    );
    if (!copy)
      await (ids.length > 1
        ? commitLayersDelete(ids, false)
        : commitLayerDelete(ids[0]!));
    // The instantiated layers arrive through the mesh (deserialize writes
    // through it), like any other write.
  } catch (e) {
    notifyError(errHeadline, e);
  }
}

/** A drag of several selected layers: JSON of their ids (front-first), set
 *  beside `text/compose-layer` (the row under the pointer). */
const DND_LAYERS = 'text/compose-layers';

/** The dragged layers of a multi-layer drag, or null for a single one. */
function draggedLayers(e: React.DragEvent): string[] | null {
  try {
    const ids = JSON.parse(e.dataTransfer.getData(DND_LAYERS)) as unknown;
    return Array.isArray(ids) && ids.length > 1
      ? ids.filter((x): x is string => typeof x === 'string')
      : null;
  } catch {
    return null;
  }
}

/** A scene's layers as the tree lists them: depth-first, front-first. The
 *  children of a folded layer aren't listed, so Shift ranges and Ctrl+A skip
 *  them, as on Stage. */
function visualOrder(
  layersByParent: Map<string | null, ComposeLayerRecord[]>,
  folded: ReadonlySet<string> = new Set()
): string[] {
  const out: string[] = [];
  const walk = (pid: string | null) => {
    for (const l of (layersByParent.get(pid) ?? [])
      .slice()
      .sort((a, b) => compareByOrder(b, a))) {
      out.push(l.id);
      if (!folded.has(l.id)) walk(l.id);
    }
  };
  walk(null);
  return out;
}

// ---- Clips and logic links on the selected row ------------------------------

/** "1 clip · no logic" on its own line under the selected row's kind line:
 *  each a link that scrolls Properties to the layer's Clips or Logic section
 *  (TREE-15). The line wraps instead of clipping, so both links stay visible
 *  and clickable in the narrow (240px) dock — the kind line above it
 *  ellipsizes and would hide them. */
function LayerLinks({ layerId }: { layerId: string }) {
  const { t } = useTranslation('compose');
  const clips = useTrackClips().filter((c) => c.ownerLayerId === layerId);
  const logic = Object.values(useLogicRecords()).filter(
    (g) => g.ownerKind === 'compose_layer' && g.ownerId === layerId
  );
  const link = (
    className: string,
    label: string,
    section: 'clips' | 'logic'
  ) => (
    <button
      type="button"
      className={`${className} cl-link`}
      title={t('tree.openInProperties')}
      onClick={(e) => {
        e.stopPropagation();
        scrollToLayerSection(section);
      }}
    >
      {label}
    </button>
  );
  return (
    <span
      className="cl-links-line"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        columnGap: 4,
        fontSize: 11,
        color: '#b8cdea',
      }}
    >
      {link(
        'vs-layer-clips-link',
        t('tree.clipCount', { count: clips.length }),
        'clips'
      )}
      <span aria-hidden="true">·</span>
      {link(
        'vs-layer-logic-link',
        t('tree.logicCount', { count: logic.length }),
        'logic'
      )}
    </span>
  );
}

// ---- Layer row (recursive for parentId nesting) -----------------------------

function LayerRow({
  layer,
  layersByParent,
  depth,
  order,
  folded,
  setFolded,
}: {
  layer: ComposeLayerRecord;
  layersByParent: Map<string | null, ComposeLayerRecord[]>;
  depth: number;
  /** The scene's rows in visual order (Shift ranges). */
  order: string[];
  /** Layers whose children are folded away. */
  folded: ReadonlySet<string>;
  setFolded: (id: string, folded: boolean) => void;
}) {
  const { t } = useTranslation('compose');
  const { t: tk } = useTranslation('kinds');
  const nodes = useSceneNodes();
  const selectedComposeLayerId = useEditorStore(
    (s) => s.selectedComposeLayerId
  );
  const selectComposeLayer = useEditorStore((s) => s.selectComposeLayer);
  const selectNode = useEditorStore((s) => s.selectNode);
  const lookName = useLookName();
  const fromLookLabel = useFromLookLabel();
  const { t: tl } = useTranslation('looks');
  const looks = useLooks();
  const drawn = drawnElementFrame(layer, looks);
  const frame = drawn?.frame;
  const frameLook = drawn?.look;
  const [dropPos, setDropPos] = useState<DropZone | null>(null);

  // Siblings in display order (front-first), used for drag-reorder.
  const siblings = (layersByParent.get(layer.parentId ?? null) ?? [])
    .slice()
    .sort((a, b) => compareByOrder(b, a));

  const sel = useListSelection('compose_layer', order);
  const primary = selectedComposeLayerId === layer.id;
  const selected = primary || sel.isSelected(layer.id);
  /** Several layers selected, this one among them: actions cover them all. */
  const many = selected && sel.ids.length > 1;
  const { deleteComposeLayers } = useDeleteElement();
  const children = layersByParent.get(layer.id) ?? [];
  // Every layer in this compose scene (flattened from the parent buckets) —
  // used for the cycle guard when re-parenting via drag.
  const allSceneLayers = [...layersByParent.values()].flat();
  const composeScenes = useComposeScenes();
  const cam =
    layer.kind === 'camera_view' && layer.cameraNodeId
      ? nodes.find((n) => n.id === layer.cameraNodeId)
      : null;
  const includedScene =
    layer.kind === 'scene_include' &&
    typeof layer.config.includeSceneId === 'string'
      ? composeScenes.find((s) => s.id === layer.config.includeSceneId)
      : null;
  const isFolded = children.length > 0 && folded.has(layer.id);
  // The row's second line: the kind, then its camera, included scene or
  // child count (TREE-13).
  const kindLine = [
    tk(`layer.${layer.kind}`, { defaultValue: layer.kind }),
    cam?.name,
    includedScene?.name,
    children.length > 0
      ? t('tree.layerCount', { count: children.length })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const choose = useChoose();
  const confirm = useConfirm();
  const handleDelete = async () => {
    if (partDeleteBlocked('compose_layer', layer.id)) return;
    const directChildren = layersByParent.get(layer.id) ?? [];

    // Leaf layer: a simple confirm.
    if (directChildren.length === 0) {
      if (
        !(await confirm({
          message: t('tree.deleteLayerConfirm', { name: layer.name }),
          danger: true,
        }))
      )
        return;
      await commitLayerDelete(layer.id);
      return;
    }

    // Has children: offer delete-with / delete-without / cancel so nested
    // content isn't left abandoned.
    const choice = await choose({
      title: t('tree.deleteBranchTitle', { name: layer.name }),
      message: t('tree.deleteBranchMsg', { count: directChildren.length }),
      choices: [
        { value: 'with', label: t('tree.deleteWithChildren'), danger: true },
        { value: 'without', label: t('tree.deleteKeepChildren') },
      ],
    });
    if (!choice) return; // cancel / dismiss

    if (choice === 'with') {
      // Removes the subtree explicitly, children before parents, as ONE undo
      // action — see mesh/writes.ts on why the FK cascade alone isn't enough.
      await commitLayerDelete(layer.id);
    } else {
      // Keep children: detach them onto this layer's parent, then delete —
      // also one action, so the reparents don't unwind separately.
      await commitLayerDeleteKeepChildren(layer.id, layer.parentId ?? null);
    }
  };

  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
  const setClipboard = useEditorStore((s) => s.setClipboard);
  const projectId = useEditorStore((s) => s.projectId);
  const activeSceneId = useEditorStore((s) => s.activeSceneId);

  const handleCopyLayer = async () => {
    try {
      const preset = await api.serializePreset('compose_layer', layer.id, true);
      await copyToClipboard(
        { kind: 'compose-layer', preset: preset as never },
        setClipboard
      );
    } catch (e) {
      notifyError(t('tree.errors.copyFailed'), e);
    }
  };

  /** Several layers to the clipboard as one preset (multi-select step 5). */
  const handleCopyLayers = async (ids: readonly string[]) => {
    try {
      const preset = await api.serializePreset('compose_layer', ids, true);
      await copyToClipboard(
        { kind: 'compose-layer', preset: preset as never },
        setClipboard
      );
    } catch (e) {
      notifyError(t('tree.errors.copyFailed'), e);
    }
  };

  const handlePasteLayer = async () => {
    if (!projectId || !activeSceneId) return;
    const payload = await pasteFromClipboard(clipboardPayload);
    if (!payload || payload.kind !== 'compose-layer') return;
    // Layer paste: the destination root_compose_scene_id is the same
    // compose scene that owns the row we right-clicked (the layer's
    // rootComposeSceneId); the new parent is the right-clicked layer.
    const targetSceneId =
      layer.rootComposeSceneId ??
      layer.id; /* layer is itself a compose_scene */
    try {
      await api.instantiatePreset(
        payload.preset,
        projectId,
        activeSceneId, // rootSceneNodeId required by the route but unused for layer roots
        targetSceneId,
        layer.id // parent the new layer under the right-clicked one
      );
      // The pasted layers arrive through the mesh (deserialize writes through it).
    } catch (e) {
      notifyError(t('tree.errors.pasteFailed'), e);
    }
  };

  const handlePasteLogicAtLayer = async () => {
    const payload = await pasteFromClipboard(clipboardPayload);
    const items = clipboardItems(payload, 'graph');
    if (items.length === 0) return;
    try {
      await commitLogicPaste({ kind: 'compose_layer', id: layer.id }, items);
    } catch (e) {
      notifyError(t('tree.errors.pasteGraphFailed'), e);
    }
  };

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    sel.ensureSelected(layer.id);
    setCtxMenu({ x: e.clientX, y: e.clientY });
  };
  const buildContextMenuItems = (): ContextMenuItem[] => {
    // Several selected: only what acts on all of them (user decision
    // 2026-12-17); single-layer entries are hidden.
    const current = useEditorStore.getState().selections.compose_layer?.ids;
    if (current && current.length > 1 && current.includes(layer.id))
      return [
        {
          kind: 'item',
          label: t('tree.multi.ctxCopy', { count: current.length }),
          shortcut: t('common:shortcuts.copy'),
          onClick: () => void handleCopyLayers(current),
        },
        {
          kind: 'item',
          label: t('tree.multi.ctxDuplicate', { count: current.length }),
          shortcut: t('common:shortcuts.duplicate'),
          onClick: () => void duplicateElements('compose_layer', current),
        },
        arrangeMenu(t, current),
        { kind: 'divider' },
        {
          kind: 'item',
          label: t('tree.multi.ctxDelete', { count: current.length }),
          shortcut: t('common:shortcuts.delete'),
          onClick: () => void deleteComposeLayers(current),
          danger: true,
        },
      ];
    const canPasteLayer = clipboardPayload?.kind === 'compose-layer';
    const canPasteLogic = clipboardItems(clipboardPayload, 'graph').length > 0;
    const items: ContextMenuItem[] = [
      {
        kind: 'item',
        label: t('tree.ctx.copyLayer'),
        shortcut: t('common:shortcuts.copy'),
        onClick: () => void handleCopyLayer(),
      },
      {
        kind: 'item',
        label: t('tree.ctx.duplicateLayer'),
        shortcut: t('common:shortcuts.duplicate'),
        onClick: () => void duplicateElements('compose_layer', [layer.id]),
      },
    ];
    if (canPasteLayer) {
      items.push({
        kind: 'item',
        label: t('tree.ctx.pasteLayerAsChild'),
        onClick: () => void handlePasteLayer(),
      });
    }
    if (canPasteLogic) {
      items.push({
        kind: 'item',
        label: t('tree.ctx.pasteLogicHere'),
        onClick: () => void handlePasteLogicAtLayer(),
      });
    }
    if (isCompositeRoot('compose_layer', layer.id)) {
      items.push({
        kind: 'item',
        label: t('composites:dissolve'),
        onClick: () => dissolveComposite('compose_layer', layer.id),
      });
    }
    if (canHaveFrame(layer.kind)) {
      const current = elementFrameOf(layer);
      const looks = looksNow();
      const frameItems: ContextMenuItem[] = looksForPicker(
        'frame',
        looks,
        themesNow()
      ).flatMap((g) =>
        g.looks.map((l) => ({
          kind: 'item' as const,
          label: (current?.id === l.id ? '✓ ' : '') + lookName(l),
          onClick: () => pickElementFrame(layer, l.id, looks),
        }))
      );
      frameItems.unshift({
        kind: 'item',
        label:
          (current?.fromLook ? '✓ ' : '') +
          fromLookLabel(
            lookFrameOf(findLook(contentLookOf(layer)?.id, looks), looks)
          ),
        onClick: () => setElementFrame(layer.id, fromLookFrame()),
      });
      items.push({
        kind: 'submenu',
        label: t('tree.ctx.frame'),
        items: frameItems,
      });
      if (current)
        items.push({
          kind: 'item',
          label: t('tree.ctx.removeFrame'),
          onClick: () => setElementFrame(layer.id, null),
        });
    }
    if (canSendTo3D(layer) && !owningCompositeId('compose_layer', layer.id)) {
      items.push({
        kind: 'item',
        label: t('tree.ctx.sendTo3d'),
        onClick: () => void sendComposeLayerTo3D(layer),
      });
    }
    items.push(
      { kind: 'divider' },
      {
        kind: 'item',
        label: t('tree.ctx.delete'),
        shortcut: t('common:shortcuts.delete'),
        onClick: () => void handleDelete(),
        danger: true,
      }
    );
    return items;
  };

  const handleToggleVisible = () => {
    commitLayerPath(layer.id, 'visible', !layer.visible);
  };

  const locked = layer.config.locked === true;
  const locked3d = layer.config.locked3d === true;

  const toggleLock = (key: 'locked' | 'locked3d') => {
    commitLayerPath(layer.id, `config.${key}`, !layer.config[key]);
  };

  return (
    <div>
      <div
        draggable
        onContextMenu={handleContextMenu}
        onDragStart={(e) => {
          e.stopPropagation();
          // Allow copy so Ctrl/⌘ over a drop target shows the copy affordance.
          e.dataTransfer.effectAllowed = 'copyMove';
          e.dataTransfer.setData('text/compose-layer', layer.id);
          // A selected row drags the selection: a plain drop moves it
          // within the scene, Ctrl or another scene copies / re-homes it.
          if (many) e.dataTransfer.setData(DND_LAYERS, JSON.stringify(sel.ids));
          else sel.ensureSelected(layer.id);
        }}
        onDragOver={(e) => {
          // A look chip from the Looks dock: onto a layer that takes it.
          if (e.dataTransfer.types.includes(DND_LOOK)) {
            if (!takesFrameLook(layer.kind)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
            setDropPos('inside');
            return;
          }
          const isMove = e.dataTransfer.types.includes('text/compose-layer');
          const isCreate =
            e.dataTransfer.types.includes(DND_CREATE_LAYER) ||
            e.dataTransfer.types.includes(DND_ASSET);
          if (!isMove && !isCreate) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect =
            isCreate || e.ctrlKey || e.metaKey ? 'copy' : 'move';
          // Top/bottom edge → place as sibling (before/after); middle → nest
          // as a child of this layer. Consistent with the stage tree.
          setDropPos(dropZoneFromEvent(e));
        }}
        onDragLeave={() => setDropPos(null)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          // Read the zone from the drop itself: the hover state can already be
          // cleared by a dragleave from a child element of the row, which made
          // some drops silently do nothing.
          const zone = dropZoneFromEvent(e);
          const copy = e.ctrlKey || e.metaKey;
          setDropPos(null);

          const lookId = e.dataTransfer.getData(DND_LOOK);
          if (lookId) {
            if (applyLookToLayer(layer, lookId, looksNow()))
              selectComposeLayer(layer.id);
            return;
          }

          // Dropping into a folded group unfolds it, so the result shows.
          if (zone === 'inside' && isFolded) setFolded(layer.id, false);

          // An asset from the bottom drawer: onto a matching layer replaces
          // its asset (Shift adds a new layer instead); otherwise a new layer.
          const assetId = e.dataTransfer.getData(DND_ASSET);
          if (assetId) {
            const asset = assetNow(assetId);
            if (!asset) return;
            void dropAssetIntoCompose(
              asset,
              layer.rootComposeSceneId ?? layer.id,
              zone === 'inside'
                ? { onto: layer, add: e.shiftKey, noFrame: e.altKey }
                : { parentId: layer.parentId ?? null, noFrame: e.altKey }
            );
            return;
          }

          // Create-from-palette tile: nest as child (inside) or add to the
          // target's sibling group (before/after).
          const createData = e.dataTransfer.getData(DND_CREATE_LAYER);
          if (createData) {
            try {
              const { kind } = JSON.parse(createData) as {
                kind: ComposeLayerKind;
              };
              const sceneId = layer.rootComposeSceneId ?? layer.id;
              void createLayer(
                sceneId,
                kind,
                zone === 'inside' ? layer.id : (layer.parentId ?? null),
                { noFrame: e.altKey }
              );
            } catch {
              /* malformed payload — ignore */
            }
            return;
          }

          // Move (or copy) an existing layer.
          const draggedId = e.dataTransfer.getData('text/compose-layer');
          if (!draggedId || draggedId === layer.id) return;
          const targetParentId =
            zone === 'inside' ? layer.id : (layer.parentId ?? null);
          // Several layers, moved within this scene: one undo action.
          const several = draggedLayers(e);
          const sceneOf = layer.rootComposeSceneId ?? layer.id;
          if (
            several &&
            !copy &&
            several.every(
              (id) =>
                composeLayersNow().find((l) => l.id === id)
                  ?.rootComposeSceneId === sceneOf
            )
          ) {
            if (several.includes(layer.id)) return;
            if (zone === 'inside') {
              commitLayersMove(several, layer.id, 0);
              return;
            }
            const rest = siblings.filter((l) => !several.includes(l.id));
            const at = rest.findIndex((l) => l.id === layer.id);
            commitLayersMove(
              several,
              targetParentId,
              (at < 0 ? rest.length : at) + (zone === 'after' ? 1 : 0)
            );
            return;
          }
          if (
            !copy &&
            isSelfOrDescendant(allSceneLayers, draggedId, targetParentId)
          )
            return;

          const dragged = composeLayersNow().find((l) => l.id === draggedId);
          const targetSceneId = layer.rootComposeSceneId ?? layer.id;
          const sameScene = dragged?.rootComposeSceneId === targetSceneId;

          // Cross-scene drag, or a Ctrl/⌘ copy → preset-based transfer (of
          // the whole selection when a selected row was dragged).
          if (copy || !sameScene || several) {
            if (!projectId || !activeSceneId) return;
            void transferComposeLayer(
              several ?? draggedId,
              targetSceneId,
              targetParentId,
              copy,
              projectId,
              activeSceneId,
              t('tree.errors.transferFailed')
            );
            return;
          }

          // Same-scene plain move → fast in-place reorder/reparent.
          if (zone === 'inside') {
            const childOrder = (layersByParent.get(layer.id) ?? [])
              .slice()
              .sort((a, b) => compareByOrder(b, a));
            moveComposeLayer(childOrder, draggedId, layer.id, 0);
          } else {
            const newParentId = layer.parentId ?? null;
            const order = siblings
              .map((l) => l.id)
              .filter((id) => id !== draggedId);
            let idx = order.indexOf(layer.id);
            if (idx < 0) idx = order.length;
            if (zone === 'after') idx += 1;
            moveComposeLayer(siblings, draggedId, newParentId, idx);
          }
        }}
        className="vs-layer-row sg-row"
        data-attach-kind="compose_layer"
        data-attach-id={layer.id}
        data-attach-name={layer.name}
        style={{
          ...rowStyle(selected || dropPos === 'inside'),
          paddingLeft: 8 + depth * 14,
          borderTop:
            dropPos === 'before'
              ? '2px solid #4a9eff'
              : '2px solid transparent',
          borderBottom:
            dropPos === 'after' ? '2px solid #4a9eff' : '2px solid transparent',
          outline: dropPos === 'inside' ? '1px solid #4a9eff' : 'none',
        }}
        aria-selected={selected}
        onClick={(e) => {
          sel.onItemClick(e, layer.id);
          selectNode(null);
        }}
      >
        {/* Fold arrow for a layer with children (spacer otherwise). */}
        <button
          type="button"
          className="vs-layer-collapse"
          aria-label={isFolded ? t('tree.unfoldTitle') : t('tree.foldTitle')}
          aria-expanded={!isFolded}
          title={isFolded ? t('tree.unfoldTitle') : t('tree.foldTitle')}
          tabIndex={children.length > 0 ? 0 : -1}
          style={{
            width: 14,
            flexShrink: 0,
            padding: 0,
            border: 0,
            background: 'none',
            color: '#666',
            fontSize: 9,
            cursor: 'pointer',
            visibility: children.length > 0 ? 'visible' : 'hidden',
          }}
          onClick={(e) => {
            e.stopPropagation();
            setFolded(layer.id, !isFolded);
          }}
        >
          {isFolded ? '▶' : '▼'}
        </button>
        <span
          style={{
            width: 14,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            color: '#bbb',
          }}
        >
          {(() => {
            const Ico = LAYER_KIND_ICON[layer.kind];
            return Ico ? <Ico size={13} /> : null;
          })()}
        </span>
        {/* Two lines: the name, then the kind (with its camera, included
            scene or child count) — and, on the selected row, a third line
            linking to its clips and logic in Properties. */}
        <span
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            lineHeight: 1.3,
          }}
        >
          <span
            className="vs-layer-name-label"
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              opacity: layer.visible ? 1 : 0.5,
            }}
          >
            {layer.name}
          </span>
          <span
            className="cl-kind-line"
            style={{
              fontSize: 11,
              color: selected ? '#b8cdea' : '#808080',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {kindLine}
          </span>
          {primary && !many && <LayerLinks layerId={layer.id} />}
        </span>
        {frame && (
          <span
            className="vs-layer-frame-marker"
            title={t('tree.framed', {
              look: frameLook ? lookName(frameLook) : tl('picker.custom'),
            })}
            style={{ color: '#8ab', display: 'inline-flex', flexShrink: 0 }}
          >
            <FrameIcon size={11} />
          </span>
        )}
        {/* The 3D lock stays a visible button (gold when locked). */}
        {layer.kind === 'camera_view' && (
          <button
            className="vs-layer-lock3d"
            title={
              locked3d
                ? t('tree.lock3dTitle_locked')
                : t('tree.lock3dTitle_unlocked')
            }
            aria-pressed={locked3d}
            style={{
              background: 'none',
              border: `1px solid ${locked3d ? '#5a4a20' : '#3a3a3a'}`,
              borderRadius: 3,
              // Active lock = gold; inactive = grey.
              color: locked3d ? '#e0a838' : '#888',
              cursor: 'pointer',
              fontSize: 9,
              fontWeight: 700,
              padding: '1px 3px',
              display: 'inline-flex',
              alignItems: 'center',
              flexShrink: 0,
              gap: 1,
            }}
            onClick={(e) => {
              e.stopPropagation();
              toggleLock('locked3d');
            }}
          >
            <LockIcon locked={locked3d} size={11} />
            3D
          </button>
        )}
        {/* Lock, eye and trash show on hover, focus or selection
            (sceneGraph.css). When idle, a locked layer keeps a grey lock
            and a hidden layer its red crossed eye (decision 5). */}
        <button
          className={`vs-layer-lock sg-ib sg-reveal${
            locked ? ' sg-on cl-locked' : ''
          }`}
          title={
            locked ? t('tree.lockTitle_locked') : t('tree.lockTitle_unlocked')
          }
          aria-label={
            locked ? t('tree.lockTitle_locked') : t('tree.lockTitle_unlocked')
          }
          aria-pressed={locked}
          onClick={(e) => {
            e.stopPropagation();
            toggleLock('locked');
          }}
        >
          <LockIcon locked={locked} size={13} />
        </button>
        <button
          className={`vs-layer-visibility sg-ib sg-reveal${
            layer.visible ? '' : ' sg-on cl-hidden'
          }`}
          title={layer.visible ? t('tree.hideTitle') : t('tree.showTitle')}
          aria-label={layer.visible ? t('tree.hideTitle') : t('tree.showTitle')}
          onClick={(e) => {
            e.stopPropagation();
            handleToggleVisible();
          }}
        >
          <EyeIcon hidden={!layer.visible} size={14} />
        </button>
        <button
          className="vs-layer-delete sg-ib sg-reveal"
          title={t('tree.deleteLayerTitle')}
          aria-label={t('tree.deleteLayerTitle')}
          onClick={(e) => {
            e.stopPropagation();
            handleDelete();
          }}
        >
          <Trash2 size={14} />
        </button>
      </div>
      {!isFolded &&
        children
          .slice()
          .sort((a, b) => compareByOrder(b, a))
          .map((child) => (
            <LayerRow
              key={child.id}
              layer={child}
              layersByParent={layersByParent}
              depth={depth + 1}
              order={order}
              folded={folded}
              setFolded={setFolded}
            />
          ))}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={buildContextMenuItems()}
        />
      )}
    </div>
  );
}

// ---- Compose-scene root -----------------------------------------------------

function ComposeSceneRoot({
  scene,
  projectId,
}: {
  scene: ComposeLayerRecord;
  projectId?: string;
}) {
  const { t } = useTranslation('compose');
  const activeComposeSceneId = useEditorStore((s) => s.activeComposeSceneId);
  const selectComposeScene = useEditorStore((s) => s.selectComposeScene);
  const selectComposeLayer = useEditorStore((s) => s.selectComposeLayer);
  const selectNode = useEditorStore((s) => s.selectNode);
  const composeLayers = useComposeLayers();
  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
  const activeSceneId = useEditorStore((s) => s.activeSceneId);
  // Remembered per compose scene (lib/folds.ts).
  const [open, setOpen] = useFold(`compose.scene:${scene.id}`, true);
  const collapsed = !open;
  const setCollapsed = (next: boolean | ((c: boolean) => boolean)) =>
    setOpen((o) => !(typeof next === 'function' ? next(!o) : next));
  // Folded layers, remembered per project (lib/folds.ts); groups start open.
  const [folded, setFoldedSet] = useFoldSet(
    `compose.layers:${projectId ?? ''}`
  );
  const setFolded = (id: string, fold: boolean) =>
    setFoldedSet((s) => {
      const n = new Set(s);
      if (fold) n.add(id);
      else n.delete(id);
      return n;
    });
  const [rootDropActive, setRootDropActive] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  const isActive = scene.id === activeComposeSceneId;
  const sceneLayers = composeLayers.filter(
    (l) => l.rootComposeSceneId === scene.id
  );
  const sceneLayerIds = new Set(sceneLayers.map((l) => l.id));
  const layersByParent = new Map<string | null, ComposeLayerRecord[]>();
  for (const l of sceneLayers) {
    // Treat a layer as a root if it has no parent OR its parent isn't part of
    // this scene (dangling/cross-scene parent), so it can never be orphaned out
    // of the tree and rendered invisibly.
    const key = l.parentId && sceneLayerIds.has(l.parentId) ? l.parentId : null;
    if (!layersByParent.has(key)) layersByParent.set(key, []);
    layersByParent.get(key)!.push(l);
  }
  const roots = (layersByParent.get(null) ?? [])
    .slice()
    .sort((a, b) => compareByOrder(b, a));
  const orderKey = visualOrder(layersByParent, folded).join('\n');
  const order = useMemo(
    () => (orderKey ? orderKey.split('\n') : []),
    [orderKey]
  );
  const sceneSel = useListSelection('compose_layer', order);

  const confirm = useConfirm();
  const handleDeleteScene = async () => {
    const ok = await confirm({
      message: t('tree.deleteSceneConfirm', {
        name: scene.name,
        count: sceneLayers.filter((l) => l.id !== scene.id).length,
      }),
      confirmLabel: t('tree.deleteSceneTitle'),
      danger: true,
    });
    if (!ok) return;
    // A compose scene is itself a compose_layer row, so this is a subtree
    // delete: its layers are removed explicitly and come back on one undo.
    await commitLayerDelete(scene.id);
  };

  // Drop a layer at this compose scene's top level (parentId = null). A
  // same-scene plain move reorders to the front of the root list; a cross-scene
  // drag or a Ctrl/⌘ copy re-homes the subtree via the preset transfer path.
  const dropAtRoot = (
    draggedId: string,
    copy: boolean,
    several: string[] | null = null
  ) => {
    const sameScene = sceneLayerIds.has(draggedId);
    if (!copy && sameScene && !several) {
      moveComposeLayer(roots, draggedId, null, 0);
      return;
    }
    if (!projectId || !activeSceneId) return;
    void transferComposeLayer(
      several ?? draggedId,
      scene.id,
      null,
      copy,
      projectId,
      activeSceneId,
      t('tree.errors.transferFailed')
    );
  };

  // Paste a copied layer preset at this compose scene's top level.
  const handlePasteLayerAtRoot = async () => {
    if (!projectId || !activeSceneId) return;
    const payload = await pasteFromClipboard(clipboardPayload);
    if (!payload || payload.kind !== 'compose-layer') return;
    try {
      await api.instantiatePreset(
        payload.preset,
        projectId,
        activeSceneId, // required by the route but unused for layer roots
        scene.id,
        null // parentId null → top-level layer of this compose scene
      );
    } catch (e) {
      notifyError(t('tree.errors.pasteFailed'), e);
    }
  };

  const handleDuplicateScene = async () => {
    try {
      await api.duplicateComposeScene(
        scene.id,
        t('tree.duplicateName', { name: scene.name })
      );
      // The copy arrives through the mesh like any other compose scene.
    } catch (e) {
      notifyError(t('tree.errors.duplicateFailed'), e);
    }
  };

  const handlePasteLogicAtScene = async () => {
    const payload = await pasteFromClipboard(clipboardPayload);
    const items = clipboardItems(payload, 'graph');
    if (items.length === 0) return;
    try {
      await commitLogicPaste({ kind: 'compose_layer', id: scene.id }, items);
    } catch (e) {
      notifyError(t('tree.errors.pasteGraphFailed'), e);
    }
  };

  const buildSceneMenuItems = (): ContextMenuItem[] => {
    const canPasteLayer = clipboardPayload?.kind === 'compose-layer';
    const canPasteLogic = clipboardItems(clipboardPayload, 'graph').length > 0;
    const items: ContextMenuItem[] = [];
    if (canPasteLayer) {
      items.push({
        kind: 'item',
        label: t('tree.ctx.pasteLayerAtRoot'),
        onClick: () => void handlePasteLayerAtRoot(),
      });
    }
    if (canPasteLogic) {
      items.push({
        kind: 'item',
        label: t('tree.ctx.pasteLogicHere'),
        onClick: () => void handlePasteLogicAtScene(),
      });
    }
    if (items.length === 0) {
      items.push({
        kind: 'item',
        label: t('tree.ctx.nothingToPaste'),
        onClick: () => {},
        disabled: true,
      });
    }
    items.push(
      { kind: 'divider' },
      {
        kind: 'item',
        label: t('tree.ctx.duplicateScene'),
        onClick: () => void handleDuplicateScene(),
      },
      {
        kind: 'item',
        label: t('tree.ctx.deleteScene'),
        onClick: () => void handleDeleteScene(),
        danger: true,
      }
    );
    return items;
  };

  return (
    <div
      onDragOver={(e) => {
        const isCreate =
          e.dataTransfer.types.includes(DND_CREATE_LAYER) ||
          e.dataTransfer.types.includes(DND_ASSET);
        const isMove = e.dataTransfer.types.includes('text/compose-layer');
        if (!isCreate && !isMove) return;
        e.preventDefault();
        e.dataTransfer.dropEffect =
          isCreate || e.ctrlKey || e.metaKey ? 'copy' : 'move';
        setRootDropActive(true);
      }}
      onDragLeave={() => setRootDropActive(false)}
      onDrop={(e) => {
        setRootDropActive(false);
        // A drop that bubbles here (rather than being handled by a LayerRow)
        // targets the scene's top level.
        const assetId = e.dataTransfer.getData(DND_ASSET);
        if (assetId) {
          e.preventDefault();
          e.stopPropagation();
          const asset = assetNow(assetId);
          if (asset)
            void dropAssetIntoCompose(asset, scene.id, { noFrame: e.altKey });
          return;
        }
        const createData = e.dataTransfer.getData(DND_CREATE_LAYER);
        if (createData) {
          e.preventDefault();
          e.stopPropagation();
          try {
            const { kind } = JSON.parse(createData) as {
              kind: ComposeLayerKind;
            };
            void createLayer(scene.id, kind, null, { noFrame: e.altKey });
          } catch {
            /* malformed payload — ignore */
          }
          return;
        }
        const draggedId = e.dataTransfer.getData('text/compose-layer');
        if (draggedId) {
          e.preventDefault();
          e.stopPropagation();
          const several = draggedLayers(e);
          const copy = e.ctrlKey || e.metaKey;
          if (several && !copy && several.every((id) => sceneLayerIds.has(id)))
            commitLayersMove(several, null, 0);
          else dropAtRoot(draggedId, copy, several);
        }
      }}
      tabIndex={-1}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('input, textarea, [contenteditable="true"]')) return;
        if (e.key === 'Escape' && sceneSel.ids.length) {
          e.stopPropagation();
          sceneSel.clear();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          sceneSel.selectAll();
          selectNode(null);
        }
      }}
      style={{
        outline: rootDropActive ? '1px solid #7a5af0' : 'none',
        borderRadius: 4,
      }}
    >
      <div
        className="vs-compose-scene-row"
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '5px 8px',
          cursor: 'pointer',
          background: isActive ? '#1c1c28' : 'transparent',
          borderRadius: 4,
          margin: '1px 4px',
          fontSize: 13,
          color: isActive ? '#e0e0e0' : '#999',
          userSelect: 'none',
          gap: 2,
          borderLeft: isActive ? '2px solid #7a5af0' : '2px solid transparent',
        }}
        onClick={() => {
          // Select this compose scene like a stage scene: make it active and
          // clear any layer / 3D-node selection so the scene itself is the
          // focused target (and the right-click paste lands at its top level).
          selectComposeScene(scene.id);
          selectComposeLayer(null);
          selectNode(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          selectComposeScene(scene.id);
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <span
          className="vs-compose-scene-collapse"
          style={{
            width: 16,
            flexShrink: 0,
            color: '#555',
            fontSize: 10,
            textAlign: 'center',
            visibility: roots.length > 0 ? 'visible' : 'hidden',
          }}
          onClick={(e) => {
            e.stopPropagation();
            setCollapsed((v) => !v);
          }}
        >
          {collapsed ? '▶' : '▼'}
        </span>
        <span
          style={{
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            color: '#bbb',
          }}
        >
          {(() => {
            const Ico = LAYER_KIND_ICON.compose_scene;
            return <Ico size={14} />;
          })()}
        </span>
        <span
          style={{
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: 600,
            marginLeft: 4,
          }}
        >
          {scene.name}
        </span>
        <AddLayerButton composeSceneId={scene.id} />
        {projectId && (
          <a
            className="sg-ib"
            href={`/viewer/${projectId}/compose/${scene.id}`}
            target="_blank"
            rel="noreferrer"
            title={t('tree.openBroadcastViewer')}
            aria-label={t('tree.openBroadcastViewer')}
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink size={12} />
          </a>
        )}
        {/* More: Delete scene. The right-click menu keeps everything else
            (decision 30). */}
        <MenuButton
          className="vs-compose-scene-more"
          label={t('tree.more')}
          style={{ marginLeft: 2 }}
          items={() => [
            {
              kind: 'item',
              label: (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Trash2 size={13} />
                  {t('tree.ctx.deleteScene')}
                </span>
              ),
              danger: true,
              className: 'vs-compose-scene-delete',
              onClick: () => void handleDeleteScene(),
            },
          ]}
        />
      </div>
      {!collapsed &&
        (roots.length === 0 ? (
          <div
            style={{
              color: '#444',
              fontSize: 11,
              padding: '4px 0 4px 30px',
              fontStyle: 'italic',
            }}
          >
            {t('tree.noLayers')}
          </div>
        ) : (
          roots.map((l) => (
            <LayerRow
              key={l.id}
              layer={l}
              layersByParent={layersByParent}
              depth={1}
              order={order}
              folded={folded}
              setFolded={setFolded}
            />
          ))
        ))}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={buildSceneMenuItems()}
        />
      )}
    </div>
  );
}

// ---- Main -------------------------------------------------------------------

export function ComposeTree() {
  const { t } = useTranslation('compose');
  const prompt = usePrompt();
  const { projectId } = useParams<{ projectId: string }>();
  const composeScenes = useComposeScenes();
  const selectComposeScene = useEditorStore((s) => s.selectComposeScene);

  const handleNewComposeScene = async () => {
    if (!projectId) return;
    const name = await prompt({
      title: t('tree.promptName'),
      defaultValue: t('tree.promptDefault'),
      confirmLabel: t('common:actions.create'),
    });
    if (!name?.trim()) return;
    try {
      selectComposeScene(await commitComposeSceneCreate(name.trim()));
    } catch (e) {
      notifyError(t('tree.errors.createFailed'), e);
    }
  };

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          borderBottom: '1px solid #1e1e1e',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: '#666',
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <span>{t('tree.header')}</span>
          <HelpButton
            topic="compose"
            anchor="overview"
            tip={t('help.compose')}
            size={12}
          />
        </span>
        <button
          className="vs-compose-new-scene"
          style={addBtn}
          onClick={handleNewComposeScene}
          title={t('tree.newSceneTitle')}
        >
          {t('tree.newScene')}
        </button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 0' }}>
        {composeScenes.length === 0 ? (
          <div
            style={{
              color: '#555',
              fontSize: 12,
              padding: 16,
              textAlign: 'center',
              lineHeight: 1.5,
            }}
          >
            {t('tree.emptyScenes')}
            <br />
            {t('tree.emptyScenesCta')}
          </div>
        ) : (
          composeScenes.map((scene) => (
            <ComposeSceneRoot
              key={scene.id}
              scene={scene}
              projectId={projectId}
            />
          ))
        )}
      </div>
    </div>
  );
}
