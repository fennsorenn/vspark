import { isDeleteKey } from '../../lib/keys';
import { useState, useRef, useEffect, useMemo } from 'react';
import { notifyError } from '../../lib/notify';
import {
  commitBehaviorCreate,
  commitBehaviorPatch,
} from '../../mesh/behaviorWrites';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BehaviorStatusDots, behaviorLiveStatus } from './BehaviorStatus';
import { commitEffectCreate, commitEffectPatch } from '../../mesh/effectWrites';
import { commitClipCreate } from '../../mesh/clipWrites';
import {
  commitLogicCreate,
  commitLogicPaste,
  commitLogicPatch,
  commitLogicPath,
} from '../../mesh/logicWrites';
import { useProjectStore } from '../../store/projectStore';
import { useSelectionStore } from '../../store/selectionStore';
import { useLogicViewStore } from '../../store/logicViewStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useViewportStore } from '../../store/viewportStore';
import { useCatalogStore } from '../../store/catalogStore';
import { useClipboardStore } from '../../store/clipboardStore';
import { api } from '../../api/client';
import type { StageObject, Behavior } from '../../store/editorTypes';
import { newBehaviorId } from '../../store/editorTypes';
import { CAMERA_EFFECT_KINDS } from '@vspark/shared/cameraEffects';
import {
  commitNodeDelete,
  commitNodeDeleteKeepChildren,
  commitNodePatch,
  commitSceneCreate,
  commitSceneDelete,
} from '../../mesh/writes';
import { ComposeTree } from './ComposeTree';
import { LogicRowName, NodeRowName, SceneRowName } from './RowNames';
import {
  stageNodeFoldSet,
  stageSceneFoldSet,
  startNodeRename,
} from './nodeRename';
import {
  renameKey,
  startRename,
  useRenameStore,
} from '../../store/renameStore';
import { moveIntoTargets } from './moveIntoTargets';
import { ActionsPanel } from './actions/ActionsPanel';
import { ClipsSection } from './ClipsSection';
import { LogicSection } from './LogicSection';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { useShareWithItem } from './useShareWith';
import { HelpButton } from '../../help/HelpButton';
import { Switch } from '../Switch';
import { MenuButton } from '../MenuButton';
import { BoneBodyMap, boneLabel, useBoneLookup } from './BoneBodyMap';
import './sceneGraph.css';
import { useConnectionsStore } from '../../store/connectionsStore';
import { isWritableRemoteNode as isWritableRemote } from '../../sync/remoteEdit';
import { getCollabScenes } from '../../api/client';
import { useConfirm, usePrompt, useChoose } from '../DialogProvider';
import {
  copyToClipboard,
  pasteFromClipboard,
  clipboardItems,
} from '../../clipboard';
import {
  NODE_KIND_DEFS,
  createSceneNode,
  nextNodeName,
  behaviorCompatibleWith,
  type NodeKindDef,
} from './createKinds';
import {
  handleSceneNodeDrop,
  dropZoneFromEvent,
  hasCreatePayload,
  type DropZone,
} from './dnd';
import {
  NODE_KIND_ICON,
  NODE_KIND_FALLBACK,
  BEHAVIOR_ICON,
  BEHAVIOR_FALLBACK,
  CAMERA_EFFECT_ICON,
  CAMERA_EFFECT_FALLBACK,
} from '../icons';
import {
  Antenna,
  Link2,
  Settings2,
  Sparkle,
  Hexagon,
  Trash2,
  Eye,
  EyeOff,
  Clapperboard,
  MoreHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { useLoadErrorStore } from '../../store/loadErrorStore';
import {
  dissolveComposite,
  isCompositeRoot,
  owningCompositeId,
  partDeleteBlocked,
  refusePartMove,
} from '../../mesh/composites';
import { CompositeTag } from './composites/CompositeTag';
import { selectModeOf } from '../../store/listSelection';
import { commitElementsDelete, commitNodesMove } from '../../mesh/elementBatch';
import { duplicateElements } from '../../mesh/duplicateElements';
import { useDeleteElement } from '../../hooks/useDeleteElement';

/** Inline scene-node kind icon (lucide), replacing the old emoji map. */
function KindIcon({ kind, size = 14 }: { kind: string; size?: number }) {
  const Ico = NODE_KIND_ICON[kind] ?? NODE_KIND_FALLBACK;
  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
    >
      <Ico size={size} />
    </span>
  );
}

/** Inline behavior kind icon (lucide), keyed by behavior kind. */
function BehaviorIcon({ kind, size = 14 }: { kind?: string; size?: number }) {
  const Ico = (kind && BEHAVIOR_ICON[kind]) || BEHAVIOR_FALLBACK;
  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
    >
      <Ico size={size} />
    </span>
  );
}

/** One merged box holding a node's (or scene's) behaviors, camera effects,
 *  clips and logic as a single continuous list with a shared empty state and a
 *  single "+ Add" menu. The sub-sections render flat (rows only); this owns the
 *  chrome so it reads as one section instead of four. */
function MergedSections({
  nodeId,
  isCamera,
  include,
}: {
  nodeId: string;
  isCamera: boolean;
  /** Which groups to include — scenes only have clips + logic. */
  include: { behaviors: boolean; effects: boolean };
}) {
  const { t } = useTranslation('sceneGraph');
  const nodeBehaviors = useNodeBehaviors(nodeId);
  const nodeEffects = useCameraEffects(nodeId);
  const trackClips = useTrackClips();
  const behaviorKinds = useCatalogStore((s) => s.behaviorKinds);
  const nodeKind = useSceneNode(nodeId)?.kind ?? '';
  const selectTrackClip = useSelectionStore((s) => s.selectTrackClip);
  const clipboardPayload = useClipboardStore((s) => s.clipboardPayload);
  const setBottomTab = useLayoutStore((s) => s.setBottomTab);

  const [logicCount, setLogicCount] = useState(0);
  const [logicAddSignal, setLogicAddSignal] = useState(0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const behaviors = include.behaviors
    ? nodeBehaviors.filter(
        (c) => !CAMERA_EFFECT_KINDS.some((k) => k.kind === c.kind)
      )
    : [];
  const effects = include.effects && isCamera ? nodeEffects : [];
  const clips = trackClips.filter((c) => c.ownerNodeId === nodeId);
  const total = behaviors.length + effects.length + clips.length + logicCount;

  const addBehaviorKind = async (ct: (typeof behaviorKinds)[number]) => {
    const comp = {
      id: newBehaviorId(),
      nodeId,
      kind: ct.kind,
      enabled: true,
      config: { ...ct.defaultConfig },
    };
    await commitBehaviorCreate(nodeId, comp);
  };
  const addEffectKind = async (ek: (typeof CAMERA_EFFECT_KINDS)[number]) => {
    if (effects.some((e) => e.kind === ek.kind)) return;
    const effect = {
      id: newBehaviorId(),
      nodeId,
      kind: ek.kind,
      enabled: true,
      config: { ...ek.defaultConfig },
    };
    await commitEffectCreate(nodeId, effect);
  };
  const addClip = async () => {
    try {
      const clip = await commitClipCreate(
        { kind: 'scene_node', id: nodeId },
        { name: 'Clip', duration: 2 }
      );
      selectTrackClip(clip.id);
      setBottomTab('clips');
    } catch {
      /* non-fatal */
    }
  };

  const buildAddItems = (): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];
    if (include.behaviors) {
      const compatible = behaviorKinds.filter((ct) =>
        behaviorCompatibleWith(ct.applicableTo, nodeKind)
      );
      if (compatible.length)
        items.push({
          kind: 'submenu',
          label: t('sections.behaviors'),
          items: compatible.map((ct) => ({
            kind: 'item',
            label: t(`kinds:behavior.${ct.kind}.label`, {
              defaultValue: ct.label,
            }),
            onClick: () => void addBehaviorKind(ct),
          })),
        });
    }
    if (include.effects && isCamera) {
      const avail = CAMERA_EFFECT_KINDS.filter(
        (ek) => !effects.some((e) => e.kind === ek.kind)
      );
      items.push({
        kind: 'submenu',
        label: t('sections.effects'),
        items: avail.map((ek) => ({
          kind: 'item',
          label: t(`kinds:effect.${ek.kind}.label`, {
            defaultValue: ek.label,
          }),
          onClick: () => void addEffectKind(ek),
        })),
      });
    }
    // Copied behaviors / effects (the flat tree has no paste buttons).
    const copiedBehaviors = include.behaviors
      ? clipboardItems(clipboardPayload, 'node-component').length
      : 0;
    if (copiedBehaviors)
      items.push({
        kind: 'item',
        label: t('sections.pasteBehaviors', { count: copiedBehaviors }),
        onClick: () => void pasteBehaviors(nodeId, clipboardPayload),
      });
    const copiedEffects =
      include.effects && isCamera
        ? clipboardItems(clipboardPayload, 'camera-effect').length
        : 0;
    if (copiedEffects)
      items.push({
        kind: 'item',
        label: t('sections.pasteEffects', { count: copiedEffects }),
        onClick: () =>
          void pasteEffects(
            nodeId,
            clipboardPayload,
            effects.map((e) => e.kind)
          ),
      });
    items.push(
      {
        kind: 'item',
        label: t('sections.addClip'),
        onClick: () => void addClip(),
      },
      {
        kind: 'item',
        label: t('sections.addLogic'),
        onClick: () => setLogicAddSignal((n) => n + 1),
      }
    );
    return items;
  };

  return (
    <div
      style={{
        marginLeft: 28,
        marginRight: 4,
        marginBottom: 4,
        background: '#111',
        borderRadius: 4,
        border: '1px solid #222',
        overflow: 'hidden',
      }}
    >
      {total === 0 && (
        <div
          style={{
            padding: '5px 10px',
            fontSize: 11,
            color: '#444',
            fontStyle: 'italic',
          }}
        >
          {t('sections.empty')}
        </div>
      )}
      {include.behaviors && <BehaviorsSection nodeId={nodeId} flat />}
      {include.effects && isCamera && (
        <CameraEffectsSection nodeId={nodeId} flat />
      )}
      <ClipsSection owner={{ kind: 'node', id: nodeId }} flat />
      <LogicSection
        owner={{ kind: 'node', id: nodeId }}
        flat
        addSignal={logicAddSignal}
        onCount={setLogicCount}
      />
      <div style={{ padding: '4px 6px' }}>
        <button
          className="vs-merged-add"
          onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}
          style={{
            background: 'none',
            border: '1px dashed #2a2a2a',
            borderRadius: 4,
            color: '#888',
            cursor: 'pointer',
            fontSize: 11,
            padding: '3px 8px',
            width: '100%',
            textAlign: 'left',
          }}
        >
          {t('sections.add')}
        </button>
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={buildAddItems()}
        />
      )}
    </div>
  );
}

// Node kinds the user can add. Sourced from the shared registry so the scene
// tree, compose tree, and bottom-dock Create palette stay in lockstep.
const NODE_TYPES = NODE_KIND_DEFS;
/** How long a node drag has to stay over an avatar row before its body map
 *  opens (so a drag that only crosses the row leaves the tree still). */
const BODY_MAP_OPEN_DELAY_MS = 300;

// ---------- Context menu ----------
interface CtxMenu {
  nodeId: string;
  x: number;
  y: number;
}

/** Icon + name, for the node-kind and node lists in the tree menus. */
function KindLabel({ kind, name }: { kind: string; name: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <KindIcon kind={kind} size={13} />
      {name}
    </span>
  );
}

/** Right-click menu for a *scene* root row: add a top-level node, paste, and
 *  share the whole scene with connected peers (the backend treats a scene
 *  share as a grant on the scene node + its subtree, same as an object). */
function SceneContextMenu({
  sceneId,
  x,
  y,
  onClose,
  onRename,
  onAddNode,
  onPasteNode,
  onPasteLogic,
  canPasteNode,
  canPasteLogic,
}: {
  sceneId: string;
  x: number;
  y: number;
  onClose: () => void;
  onRename: () => void;
  onAddNode: (type: (typeof NODE_TYPES)[number]) => void;
  onPasteNode: () => void;
  onPasteLogic: () => void;
  canPasteNode: boolean;
  canPasteLogic: boolean;
}) {
  const { t } = useTranslation(['sceneGraph', 'common']);
  const mpEnabled = useConnectionsStore((s) => s.enabled);
  const shareItem = useShareWithItem(sceneId, 'scene', mpEnabled);

  const items: ContextMenuItem[] = [
    {
      kind: 'item',
      className: 'vs-scene-rename',
      label: t('context.renameScene'),
      shortcut: t('common:shortcuts.rename'),
      onClick: onRename,
    },
    // Add node submenu — create a node at the scene's top level.
    {
      kind: 'submenu',
      label: t('context.addNode'),
      items: NODE_TYPES.map((def) => ({
        kind: 'item',
        label: (
          <KindLabel
            kind={def.kind}
            name={t(`kinds:node.${def.i18nKey}`, { defaultValue: def.label })}
          />
        ),
        onClick: () => onAddNode(def),
      })),
    },
  ];
  if (canPasteNode)
    items.push({
      kind: 'item',
      label: t('context.pasteNodeAtRoot'),
      onClick: onPasteNode,
    });
  if (canPasteLogic)
    items.push({
      kind: 'item',
      label: t('context.pasteLogicHere'),
      onClick: onPasteLogic,
    });
  const lockAll = sceneLockItems(t, sceneId);
  if (lockAll.length) items.push({ kind: 'divider' }, ...lockAll);
  items.push({ kind: 'divider' });
  items.push(
    mpEnabled
      ? shareItem
      : {
          kind: 'item',
          label: t('context.shareDisabled'),
          disabled: true,
          onClick: () => {},
        }
  );

  return (
    <ContextMenu
      x={x}
      y={y}
      onClose={onClose}
      items={items}
      className="vs-scene-ctx-menu"
    />
  );
}

/** Scene-tree right-click menu for one node. Built on the generic
 *  ContextMenu (./ContextMenu.tsx), so it shares its keyboard handling and
 *  edge clamping; named apart from it so the two don't collide. */
function SceneNodeContextMenu({
  menu,
  nodes,
  onClose,
  onAddChild,
  onReparent,
  onUnparent,
  onDelete,
  onCopy,
  onPasteNode,
  onPasteOntoBone,
  onPasteLogic,
  canPasteNode,
  canPasteOntoBone,
  canPasteLogic,
  componentsOpen,
  onToggleComponents,
}: {
  menu: CtxMenu;
  nodes: StageObject[];
  onClose: () => void;
  onAddChild: (parentId: string, type: (typeof NODE_TYPES)[number]) => void;
  onReparent: (nodeId: string, newParentId: string) => void;
  onUnparent: (nodeId: string) => void;
  onDelete: (nodeId: string) => void;
  onCopy: (nodeId: string) => void;
  onPasteNode: (parentNodeId: string) => void;
  /** Opens the avatar's body map to pick the bone to paste onto. */
  onPasteOntoBone: (avatarId: string) => void;
  onPasteLogic: (nodeId: string) => void;
  canPasteNode: boolean;
  /** The node is an avatar or model with bones (and a node is copied). */
  canPasteOntoBone: boolean;
  canPasteLogic: boolean;
  /** The section under the node's row (behaviors, effects, clips, logic) is
   *  open. */
  componentsOpen: boolean;
  onToggleComponents: (nodeId: string) => void;
}) {
  const { t } = useTranslation(['sceneGraph', 'common']);
  const node = nodes.find((n) => n.id === menu.nodeId)!;
  const projectId = useProjectStore((s) => s.projectId);
  const previewEffectsCamera = useViewportStore((s) => s.previewEffectsCamera);
  const setPreviewEffectsCamera = useViewportStore(
    (s) => s.setPreviewEffectsCamera
  );
  const moveTargets = useMemo(
    () => moveIntoTargets(nodes, menu.nodeId),
    [nodes, menu.nodeId]
  );

  // Sharing is offered only when multiplayer is on and this is a local,
  // shareable node (not a projected remote object).
  const mpEnabled = useConnectionsStore((s) => s.enabled);
  const canShare = mpEnabled && !node.remote && node.kind !== 'remote_object';
  const shareItem = useShareWithItem(menu.nodeId, 'object', canShare);
  const id = menu.nodeId;

  const items: ContextMenuItem[] = [
    {
      kind: 'item',
      className: 'vs-node-ctx-rename',
      label: t('context.renameNode'),
      shortcut: t('common:shortcuts.rename'),
      onClick: () => startNodeRename(id),
    },
    {
      kind: 'submenu',
      label: t('context.addChild'),
      items: NODE_TYPES.map((def) => ({
        kind: 'item',
        label: (
          <KindLabel
            kind={def.kind}
            name={t(`kinds:node.${def.i18nKey}`, { defaultValue: def.label })}
          />
        ),
        onClick: () => onAddChild(id, def),
      })),
    },
    {
      kind: 'submenu',
      label: (
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {t('context.moveInto')}
          <HelpButton
            topic="scene"
            anchor="hierarchy"
            tip={t('help.hierarchy')}
            size={11}
          />
        </span>
      ),
      items:
        moveTargets.length === 0
          ? [
              {
                kind: 'item',
                label: t('context.moveIntoNone'),
                disabled: true,
                onClick: () => {},
              },
            ]
          : moveTargets.map(({ node: n, path }) => ({
              kind: 'item',
              label: (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <KindIcon kind={n.kind} size={13} />
                  <span>
                    {path.length > 0 && (
                      <span style={{ color: '#777' }}>
                        {path.join(' / ')} /{' '}
                      </span>
                    )}
                    {n.name}
                  </span>
                </span>
              ),
              onClick: () => onReparent(id, n.id),
            })),
    },
  ];
  // The row's section and a camera's actions (they were row buttons).
  items.push({ kind: 'divider' });
  items.push({
    kind: 'item',
    className: 'vs-node-ctx-components',
    label: componentsOpen ? t('components.hide') : t('components.show'),
    onClick: () => onToggleComponents(id),
  });
  if (node.kind === 'camera') {
    items.push({
      kind: 'item',
      className: 'vs-node-ctx-preview-effects',
      label:
        previewEffectsCamera === id
          ? t('camera.previewDisable')
          : t('camera.previewEnable'),
      onClick: () => setPreviewEffectsCamera(id),
    });
    if (projectId)
      items.push({
        kind: 'item',
        className: 'vs-node-ctx-open-viewer',
        label: t('camera.openViewer'),
        onClick: () =>
          void window.open(
            `/viewer/${projectId}/${id}`,
            '_blank',
            'noreferrer'
          ),
      });
  }
  if (canShare) items.push(shareItem);
  if (node.parentId)
    items.push({
      kind: 'item',
      label: t('context.unparent'),
      onClick: () => onUnparent(id),
    });
  if (isCompositeRoot('scene_node', id))
    items.push({
      kind: 'item',
      className: 'vs-node-ctx-dissolve',
      label: t('composites:dissolve'),
      onClick: () => dissolveComposite('scene_node', id),
    });
  items.push(
    { kind: 'divider' },
    {
      kind: 'item',
      label: t('context.copyNode'),
      shortcut: t('common:shortcuts.copy'),
      onClick: () => onCopy(id),
    },
    {
      kind: 'item',
      className: 'vs-node-ctx-duplicate',
      label: t('context.duplicateNode'),
      shortcut: t('common:shortcuts.duplicate'),
      onClick: () => void duplicateElements('scene_node', [id]),
    }
  );
  if (canPasteNode)
    items.push({
      kind: 'item',
      label: t('context.pasteNodeAsChild'),
      onClick: () => onPasteNode(id),
    });
  if (canPasteNode && canPasteOntoBone)
    items.push({
      kind: 'item',
      className: 'vs-node-ctx-paste-bone',
      label: t('context.pasteOntoBone'),
      onClick: () => onPasteOntoBone(id),
    });
  if (canPasteLogic)
    items.push({
      kind: 'item',
      label: t('context.pasteLogicHere'),
      onClick: () => onPasteLogic(id),
    });
  items.push({ kind: 'divider' }, ...nodeLockItems(t, id));
  items.push(
    { kind: 'divider' },
    {
      kind: 'item',
      danger: true,
      className: 'vs-node-ctx-delete',
      label: t('context.delete'),
      shortcut: t('common:shortcuts.delete'),
      onClick: () => onDelete(id),
    }
  );

  return (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      onClose={onClose}
      items={items}
      className="vs-node-ctx-menu"
    />
  );
}

// ---------- Inline components section ----------
function BehaviorsSection({
  nodeId,
  flat = false,
}: {
  nodeId: string;
  flat?: boolean;
}) {
  const { t } = useTranslation('sceneGraph');
  /** Open context menu state. Null when no menu is currently up. */
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    comp: Behavior;
  } | null>(null);
  const nodeBehaviors = useNodeBehaviors(nodeId);
  const nodeKind = useSceneNode(nodeId)?.kind ?? '';
  const selectedBehaviorId = useSelectionStore((s) => s.selectedBehaviorId);
  const selectBehavior = useSelectionStore((s) => s.selectBehavior);
  const receiverStatus = useTrackingStatuses();
  const behaviorKinds = useCatalogStore((s) => s.behaviorKinds);
  const clipboardPayload = useClipboardStore((s) => s.clipboardPayload);
  const canPasteBehavior =
    clipboardItems(clipboardPayload, 'node-component').length > 0;
  const components = nodeBehaviors.filter(
    (c) => !CAMERA_EFFECT_KINDS.some((k) => k.kind === c.kind)
  );
  // Several behaviors, also across nodes (multi-select step 9).
  const behaviorOrder = useMemo(
    () => components.map((c) => c.id),
    [components]
  );
  const behaviorSel = useComponentSelection('behavior', behaviorOrder);

  const handlePasteBehavior = async () =>
    void pasteBehaviors(nodeId, await pasteFromClipboard(clipboardPayload));
  const [showAddMenu, setShowAddMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showAddMenu) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node))
        setShowAddMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showAddMenu]);

  const handleAdd = async (ct: (typeof behaviorKinds)[number]) => {
    setShowAddMenu(false);
    const comp: Behavior = {
      id: newBehaviorId(),
      nodeId,
      kind: ct.kind,
      enabled: true,
      config: { ...ct.defaultConfig },
    };
    await commitBehaviorCreate(nodeId, comp);
  };

  const handleToggleEnabled = async (comp: Behavior) => {
    const next = !comp.enabled;
    commitBehaviorPatch(comp.id, { enabled: next });
  };

  return (
    <div
      style={
        flat
          ? { overflow: 'hidden' }
          : {
              marginLeft: 28,
              marginRight: 4,
              marginBottom: 4,
              background: '#111',
              borderRadius: 4,
              border: '1px solid #222',
              overflow: 'hidden',
            }
      }
    >
      {!flat && components.length === 0 && (
        <div
          style={{
            padding: '4px 10px',
            fontSize: 11,
            color: '#444',
            fontStyle: 'italic',
          }}
        >
          {t('behaviors.empty')}
        </div>
      )}
      {components.map((comp) => {
        const ct = behaviorKinds.find((c) => c.kind === comp.kind);
        const isSelected = selectedBehaviorId === comp.id;
        const live = behaviorLiveStatus(comp, receiverStatus[comp.id]);
        return (
          <div
            key={comp.id}
            className="vs-behavior-row"
            aria-selected={behaviorSel.sel.isSelected(comp.id)}
            style={{
              outline: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 8px',
              borderBottom: '1px solid #1a1a1a',
              fontSize: 12,
              cursor: 'pointer',
              background: isSelected
                ? '#1a3a5a'
                : behaviorSel.sel.isSelected(comp.id)
                  ? '#1c2a36'
                  : 'transparent',
            }}
            onClick={(e) =>
              behaviorSel.onRowClick(e, comp.id, () =>
                selectBehavior(isSelected ? null : comp.id)
              )
            }
            // Focusable, so Delete / Esc act on the row (not the node).
            tabIndex={-1}
            onKeyDown={(e) => behaviorSel.onRowKeyDown(e, comp.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              behaviorSel.onRowMenu(comp.id);
              setCtxMenu({ x: e.clientX, y: e.clientY, comp });
            }}
          >
            <BehaviorIcon kind={comp.kind} size={14} />
            <span
              style={{
                flex: 1,
                color: comp.enabled ? (isSelected ? '#fff' : '#ccc') : '#555',
              }}
            >
              {t(`kinds:behavior.${comp.kind}.label`, {
                defaultValue: ct?.label ?? comp.kind,
              })}
            </span>
            <BehaviorStatusDots live={live} />
            <Switch
              className="vs-behavior-enable"
              checked={comp.enabled}
              onChange={() => handleToggleEnabled(comp)}
              aria-label={
                comp.enabled ? t('behaviors.disable') : t('behaviors.enable')
              }
              title={
                comp.enabled ? t('behaviors.disable') : t('behaviors.enable')
              }
              style={{ display: 'inline-flex', marginLeft: 2 }}
            />
          </div>
        );
      })}

      {/* Add / paste component buttons */}
      {!flat && (
        <div
          style={{
            position: 'relative',
            padding: '3px 6px',
            display: 'flex',
            gap: 6,
          }}
        >
          <button
            style={{
              background: 'none',
              border: '1px dashed #2a2a2a',
              borderRadius: 4,
              color: '#555',
              cursor: 'pointer',
              fontSize: 11,
              padding: '2px 8px',
              flex: 1,
              textAlign: 'left',
            }}
            onClick={() => setShowAddMenu((v) => !v)}
          >
            {t('behaviors.addButton')}
          </button>
          {canPasteBehavior && (
            <button
              title={t('behaviors.pasteTitle')}
              onClick={handlePasteBehavior}
              style={{
                background: 'none',
                border: '1px dashed #3a5a4a',
                borderRadius: 4,
                color: '#9bc090',
                cursor: 'pointer',
                fontSize: 11,
                padding: '2px 8px',
              }}
            >
              {t('behaviors.pasteButton')}
            </button>
          )}
          {showAddMenu && (
            <div
              ref={menuRef}
              style={{
                position: 'absolute',
                left: 6,
                bottom: '100%',
                marginBottom: 2,
                background: '#1e1e1e',
                border: '1px solid #3a3a3a',
                borderRadius: 6,
                minWidth: 200,
                zIndex: 1000,
                boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
                overflow: 'hidden',
              }}
            >
              {(() => {
                // Show components compatible with this node's kind first, then a
                // separated "Other" group for the rest (still addable).
                const item = (
                  ct: (typeof behaviorKinds)[number],
                  dimmed: boolean
                ) => (
                  <div
                    key={ct.kind}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 12px',
                      cursor: 'pointer',
                      fontSize: 12,
                      color: '#e0e0e0',
                      opacity: dimmed ? 0.5 : 1,
                    }}
                    onMouseEnter={(e) =>
                      ((e.currentTarget as HTMLDivElement).style.background =
                        '#2a2a2a')
                    }
                    onMouseLeave={(e) =>
                      ((e.currentTarget as HTMLDivElement).style.background =
                        'transparent')
                    }
                    onClick={() => handleAdd(ct)}
                  >
                    <BehaviorIcon kind={ct.kind} size={16} />
                    <div>
                      <div style={{ fontWeight: 500 }}>
                        {t(`kinds:behavior.${ct.kind}.label`, {
                          defaultValue: ct.label,
                        })}
                      </div>
                      <div
                        style={{ fontSize: 10, color: '#666', marginTop: 1 }}
                      >
                        {t(`kinds:behavior.${ct.kind}.description`, {
                          defaultValue: ct.description,
                        })}
                      </div>
                    </div>
                  </div>
                );
                const compatible = behaviorKinds.filter((ct) =>
                  behaviorCompatibleWith(ct.applicableTo, nodeKind)
                );
                const incompatible = behaviorKinds.filter(
                  (ct) => !behaviorCompatibleWith(ct.applicableTo, nodeKind)
                );
                return (
                  <>
                    {compatible.map((ct) => item(ct, false))}
                    {incompatible.length > 0 && (
                      <div
                        style={{
                          padding: '4px 12px',
                          fontSize: 9,
                          color: '#555',
                          textTransform: 'uppercase',
                          letterSpacing: 0.5,
                          borderTop: '1px solid #2a2a2a',
                        }}
                      >
                        {t('behaviors.other')}
                      </div>
                    )}
                    {incompatible.map((ct) => item(ct, true))}
                  </>
                );
              })()}
            </div>
          )}
        </div>
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={behaviorSel.menuFor(ctxMenu.comp.id)}
        />
      )}
    </div>
  );
}

// ---------- Inline camera effects section ----------
function CameraEffectsSection({
  nodeId,
  flat = false,
}: {
  nodeId: string;
  flat?: boolean;
}) {
  const { t } = useTranslation('sceneGraph');
  const effects = useCameraEffects(nodeId);
  const selectedEffect = useSelectionStore((s) => s.selectedEffect);
  const selectEffect = useSelectionStore((s) => s.selectEffect);
  const clearSelectedEffect = useSelectionStore((s) => s.clearSelectedEffect);
  const clipboardPayload = useClipboardStore((s) => s.clipboardPayload);
  const canPasteEffect =
    clipboardItems(clipboardPayload, 'camera-effect').length > 0;
  // Several effects, also across cameras (multi-select step 9).
  const effectOrder = useMemo(() => effects.map((e) => e.id), [effects]);
  const effectSel = useComponentSelection('camera_effect', effectOrder);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    effect: import('../../api/client').CameraEffectRecord;
  } | null>(null);

  const handlePasteEffect = async () =>
    void pasteEffects(
      nodeId,
      await pasteFromClipboard(clipboardPayload),
      effects.map((e) => e.kind)
    );
  const [showAddMenu, setShowAddMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showAddMenu) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node))
        setShowAddMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showAddMenu]);

  const handleAdd = async (ek: (typeof CAMERA_EFFECT_KINDS)[number]) => {
    setShowAddMenu(false);
    if (effects.some((e) => e.kind === ek.kind)) return;
    const effect = {
      id: newBehaviorId(),
      nodeId,
      kind: ek.kind,
      enabled: true,
      config: { ...ek.defaultConfig },
    };
    await commitEffectCreate(nodeId, effect);
  };

  const handleToggleEnabled = async (
    effect: import('../../api/client').CameraEffectRecord
  ) => {
    const next = !effect.enabled;
    commitEffectPatch(effect.id, { enabled: next });
  };

  return (
    <div
      style={
        flat
          ? { overflow: 'hidden' }
          : {
              marginLeft: 28,
              marginRight: 4,
              marginBottom: 4,
              background: '#0e0e18',
              borderRadius: 4,
              border: '1px solid #1e1e2e',
              overflow: 'hidden',
            }
      }
    >
      {!flat && (
        <div
          style={{
            padding: '3px 8px',
            fontSize: 10,
            color: '#556',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            borderBottom: '1px solid #1a1a2a',
          }}
        >
          {t('effects.header')}
        </div>
      )}
      {!flat && effects.length === 0 && (
        <div
          style={{
            padding: '4px 10px',
            fontSize: 11,
            color: '#444',
            fontStyle: 'italic',
          }}
        >
          {t('effects.empty')}
        </div>
      )}
      {effects.map((effect) => {
        const ek = CAMERA_EFFECT_KINDS.find((k) => k.kind === effect.kind);
        const isSelected =
          selectedEffect?.nodeId === nodeId &&
          selectedEffect.kind === effect.kind;
        return (
          <div
            key={effect.id}
            className="vs-effect-row"
            aria-selected={effectSel.sel.isSelected(effect.id)}
            style={{
              outline: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 8px',
              borderBottom: '1px solid #1a1a2a',
              fontSize: 12,
              cursor: 'pointer',
              background: isSelected
                ? '#1a3a5a'
                : effectSel.sel.isSelected(effect.id)
                  ? '#1c2a36'
                  : 'transparent',
            }}
            onClick={(e) =>
              effectSel.onRowClick(e, effect.id, () =>
                isSelected
                  ? clearSelectedEffect()
                  : selectEffect(nodeId, effect.kind)
              )
            }
            // Focusable, so Delete / Esc act on the row (not the node).
            tabIndex={-1}
            onKeyDown={(e) => effectSel.onRowKeyDown(e, effect.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              effectSel.onRowMenu(effect.id);
              setCtxMenu({ x: e.clientX, y: e.clientY, effect });
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                flexShrink: 0,
              }}
            >
              {(() => {
                const I =
                  CAMERA_EFFECT_ICON[effect.kind] ?? CAMERA_EFFECT_FALLBACK;
                return <I size={13} />;
              })()}
            </span>
            <span
              style={{
                flex: 1,
                color: effect.enabled ? (isSelected ? '#fff' : '#ccc') : '#555',
              }}
            >
              {ek
                ? t(`kinds:effect.${ek.kind}.label`, { defaultValue: ek.label })
                : effect.kind}
            </span>
            <Switch
              className="vs-effect-enable"
              checked={effect.enabled}
              onChange={() => handleToggleEnabled(effect)}
              aria-label={
                effect.enabled ? t('effects.disable') : t('effects.enable')
              }
              title={
                effect.enabled ? t('effects.disable') : t('effects.enable')
              }
              style={{ display: 'inline-flex', marginLeft: 2 }}
            />
          </div>
        );
      })}
      {!flat && (
        <div
          style={{
            position: 'relative',
            padding: '3px 6px',
            display: 'flex',
            gap: 6,
          }}
        >
          <button
            style={{
              background: 'none',
              border: '1px dashed #1e1e2e',
              borderRadius: 4,
              color: '#555',
              cursor: 'pointer',
              fontSize: 11,
              padding: '2px 8px',
              flex: 1,
              textAlign: 'left',
            }}
            onClick={() => setShowAddMenu((v) => !v)}
          >
            {t('effects.addButton')}
          </button>
          {canPasteEffect && (
            <button
              title={t('effects.pasteTitle')}
              onClick={handlePasteEffect}
              style={{
                background: 'none',
                border: '1px dashed #3a5a4a',
                borderRadius: 4,
                color: '#9bc090',
                cursor: 'pointer',
                fontSize: 11,
                padding: '2px 8px',
              }}
            >
              {t('effects.pasteButton')}
            </button>
          )}
          {showAddMenu && (
            <div
              ref={menuRef}
              style={{
                position: 'absolute',
                left: 6,
                bottom: '100%',
                marginBottom: 2,
                background: '#1e1e1e',
                border: '1px solid #3a3a3a',
                borderRadius: 6,
                minWidth: 180,
                zIndex: 1000,
                boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
                overflow: 'hidden',
              }}
            >
              {CAMERA_EFFECT_KINDS.map((ek) => {
                const alreadyAdded = effects.some((e) => e.kind === ek.kind);
                return (
                  <div
                    key={ek.kind}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 12px',
                      cursor: alreadyAdded ? 'default' : 'pointer',
                      fontSize: 12,
                      color: alreadyAdded ? '#444' : '#e0e0e0',
                    }}
                    onMouseEnter={(e) => {
                      if (!alreadyAdded)
                        (e.currentTarget as HTMLDivElement).style.background =
                          '#2a2a2a';
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLDivElement).style.background =
                        'transparent';
                    }}
                    onClick={() => {
                      if (!alreadyAdded) handleAdd(ek);
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {(() => {
                        const I =
                          CAMERA_EFFECT_ICON[ek.kind] ?? CAMERA_EFFECT_FALLBACK;
                        return <I size={15} />;
                      })()}
                    </span>
                    <div>
                      <div style={{ fontWeight: 500 }}>
                        {t(`kinds:effect.${ek.kind}.label`, {
                          defaultValue: ek.label,
                        })}
                      </div>
                      <div
                        style={{ fontSize: 10, color: '#666', marginTop: 1 }}
                      >
                        {t(`kinds:effect.${ek.kind}.description`, {
                          defaultValue: ek.description,
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={effectSel.menuFor(ctxMenu.effect.id)}
        />
      )}
    </div>
  );
}

// ---------- Graph list panel ----------
import type { GraphDescriptor } from '@vspark/shared/signal';
import type { LogicRecord, ScopedLogicRecord } from '../../api/client';
import { useLogicSelection } from '../../hooks/useLogicSelection';
import {
  pasteBehaviors,
  pasteEffects,
  useComponentSelection,
} from '../../hooks/useComponentSelection';
import {
  useAllBehaviors,
  useNodeBehaviors,
  useTrackingStatuses,
} from '../../mesh/behaviorReads';
import { useAllCameraEffects, useCameraEffects } from '../../mesh/effectReads';
import { useLogicRecords } from '../../mesh/logicReads';
import { useOwnedCounts } from '../../mesh/ownedCounts';
import { useTrackClips } from '../../mesh/clipReads';
import { OwnedBadges, OwnedLinks } from './OwnedBadges';
import { LockIcon } from './LockIcon';
import {
  isNodeLocked,
  nodeLockItems,
  sceneLockItems,
  selectionLockItem,
  toggleNodesLocked,
} from './nodeLock';
import {
  sceneContentRoot,
  sceneIdsForContentRoot,
  useSceneContentRoot,
  useSceneNode,
  useSceneNodes,
  useScenes,
} from '../../mesh/nodes';
import { useShares } from '../../mesh/shares';
import { commitActionPatch, useProjectActions } from '../../mesh/actions';
import { ACTION_KIND } from '@vspark/shared/actions';
import { kindKey } from './actions/kindKeys';
import { actionTitleKey } from './actions/modelKeys';
import { useFold, useFoldSet } from '../../lib/folds';

function LogicListPanel() {
  const { t } = useTranslation('sceneGraph');
  const { projectId } = useParams<{ projectId: string }>();
  const prompt = usePrompt();
  const { activeLogicId, setActiveLogic } = useLogicViewStore();
  const [behaviorLogic, setBehaviorLogic] = useState<GraphDescriptor[]>([]);
  const [scopedLogicOpen, setScopedLogicOpen] = useFold('logic.scoped', true);
  const [actionLogicOpen, setActionLogicOpen] = useFold('logic.actions', true);
  const [behaviorLogicOpen, setBehaviorLogicOpen] = useFold(
    'logic.behaviors',
    false
  );
  const clipboardPayload = useClipboardStore((s) => s.clipboardPayload);
  const canPasteLogic = clipboardItems(clipboardPayload, 'graph').length > 0;
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    graph: LogicRecord;
  } | null>(null);

  // Graph documents come from the mesh replica. This panel used to re-poll all
  // three lists every 3 seconds, which is why another tab's rename showed up
  // late and two people editing one graph overwrote each other silently.
  const storeLogic = useLogicRecords();
  const storeBehaviors = useAllBehaviors();

  const projectLogic = useMemo(
    () =>
      Object.values(storeLogic)
        .filter((g) => g.ownerKind === 'project' && g.ownerId === projectId)
        .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')),
    [storeLogic, projectId]
  );

  // The scoped list shows each graph's OWNER name, a join the store cannot do:
  // it is project-wide, while only the open scene's nodes are loaded. So the
  // join alone is fetched (and re-fetched when the mesh reports an owned graph
  // we have no name for); every doc field still comes from the store, so
  // renames and enable-toggles are live between fetches. A graph whose owner
  // lives in another project never appears in the response — `tried` keeps that
  // from re-firing the fetch on every store change.
  const [ownerNames, setOwnerNames] = useState<
    Record<string, { ownerName: string; ownerNodeKind?: string }>
  >({});
  const triedOwnerNames = useRef(new Set<string>());
  const ownedLogic = useMemo(
    () =>
      Object.values(storeLogic).filter(
        (g) => g.ownerKind === 'scene_node' || g.ownerKind === 'compose_layer'
      ),
    [storeLogic]
  );
  // Action graphs get their own section, so one opened from the Actions panel
  // shows as selected. Their owner is in the replica (no join needed).
  const projectActions = useProjectActions(projectId);
  const { t: tActions } = useTranslation('actions');
  useEffect(() => {
    if (!projectId) return;
    const unknown = ownedLogic.filter(
      (g) => !ownerNames[g.id] && !triedOwnerNames.current.has(g.id)
    );
    if (unknown.length === 0) return;
    for (const g of unknown) triedOwnerNames.current.add(g.id);
    api
      .getProjectScopedLogic(projectId)
      .then((rows) =>
        setOwnerNames((prev) => ({
          ...prev,
          ...Object.fromEntries(
            rows.map((r) => [
              r.id,
              { ownerName: r.ownerName, ownerNodeKind: r.ownerNodeKind },
            ])
          ),
        }))
      )
      .catch(() => {});
  }, [ownedLogic, ownerNames, projectId]);
  const scopedLogic: ScopedLogicRecord[] = useMemo(
    () =>
      ownedLogic
        .filter((g) => ownerNames[g.id])
        .map((g) => ({ ...g, ...ownerNames[g.id] }))
        .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')),
    [ownedLogic, ownerNames]
  );
  // One entry per action that has a graph, in the Actions list's order:
  // grouped by kind, then by creation (useProjectActions sorts by creation).
  const actionLogic = useMemo(() => {
    const graphs = new Map(
      Object.values(storeLogic)
        .filter((g) => g.ownerKind === 'action')
        .map((g) => [g.ownerId, g])
    );
    // Trigger → steps actions first, in creation order; other kinds after.
    return projectActions
      .filter((a) => graphs.has(a.id))
      .map((a) => ({ action: a, graph: graphs.get(a.id)! }))
      .sort(
        (x, y) =>
          Number(x.action.kind !== ACTION_KIND) -
          Number(y.action.kind !== ACTION_KIND)
      );
  }, [storeLogic, projectActions]);

  // Several graphs (multi-select step 9): project and node/layer graphs, in
  // the order shown.
  const logicOrder = useMemo(
    () => [...projectLogic.map((g) => g.id), ...scopedLogic.map((g) => g.id)],
    [projectLogic, scopedLogic]
  );
  const logicSel = useLogicSelection(logicOrder);
  const pickedStyle = (id: string): React.CSSProperties =>
    logicSel.sel.isSelected(id) && id !== activeLogicId
      ? { background: '#1c2a36' }
      : {};

  const handleToggleScopedEnabled = (g: ScopedLogicRecord) => {
    commitLogicPatch(g.id, { enabled: !g.enabled });
  };

  // The graphs the behavior managers are RUNNING (each a behavior's stored,
  // editable graph — a logic document — or its template while none is stored).
  // The list is fetched from the managers; it changes only when a behavior or
  // a graph document does, which is the trigger here — a timer would only
  // re-fetch the same answer. Opening one edits the stored document.
  useEffect(() => {
    api
      .getSignalGraphs()
      .then(setBehaviorLogic)
      .catch(() => {});
  }, [storeBehaviors, storeLogic]);

  const rowStyle = (active: boolean): React.CSSProperties => ({
    padding: '7px 12px',
    fontSize: 12,
    color: active ? '#fff' : '#bbb',
    background: active ? '#1e3a5f' : 'transparent',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    userSelect: 'none',
    borderLeft: active ? '2px solid #4a90d9' : '2px solid transparent',
  });

  const handleCreate = async () => {
    if (!projectId) return;
    const name = await prompt({
      title: t('logic.promptName'),
      defaultValue: t('logic.promptDefault'),
      confirmLabel: t('common:actions.create'),
    });
    if (!name?.trim()) return;
    try {
      const created = await commitLogicCreate(
        { kind: 'project', id: projectId },
        name.trim()
      );
      setActiveLogic(created.id);
    } catch (e) {
      notifyError(t('logic.failCreate'), e);
    }
  };

  const handleToggleEnabled = (g: LogicRecord) => {
    commitLogicPath(g.id, 'enabled', !g.enabled);
  };

  const handlePaste = async () => {
    if (!projectId) return;
    const payload = await pasteFromClipboard(clipboardPayload);
    const items = clipboardItems(payload, 'graph');
    if (items.length === 0) return;
    try {
      // Name and descriptor land in one committed write, so a paste is a single
      // undoable action rather than the create + PUT pair it used to be.
      const created = await commitLogicPaste(
        { kind: 'project', id: projectId },
        items
      );
      if (created.length === 1) setActiveLogic(created[0]!.id);
    } catch (e) {
      notifyError(t('logic.failPaste'), e);
    }
  };

  return (
    <div
      className="vs-logic-list"
      tabIndex={-1}
      style={{ flex: 1, overflowY: 'auto', padding: '4px 0', outline: 'none' }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest('input, select, textarea'))
          return;
        const ids = logicSel.sel.ids;
        if (e.key === 'Escape' && ids.length) {
          e.stopPropagation();
          logicSel.sel.clear();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          logicSel.sel.selectAll();
        } else if (isDeleteKey(e) && ids.length) {
          // The graphs, not the selected scene element.
          e.preventDefault();
          e.stopPropagation();
          logicSel.deleteSelected();
        }
      }}
    >
      {logicSel.sel.ids.length > 1 && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '2px 12px 4px',
            fontSize: 11,
            color: '#8ab',
          }}
        >
          {t('common:selection.count', { count: logicSel.sel.ids.length })}
          <HelpButton
            topic="logic"
            anchor="select-several"
            tip={t('logic.selectSeveral')}
            size={12}
          />
        </div>
      )}
      {/* Standalone (project) graphs */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px 4px',
          fontSize: 10,
          fontWeight: 700,
          color: '#666',
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        }}
      >
        <span>{t('logic.globalLogic')}</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {canPasteLogic && (
            <button
              title={t('logic.pasteTitle')}
              onClick={handlePaste}
              style={{
                background: 'none',
                border: '1px dashed #3a5a4a',
                color: '#9bc090',
                borderRadius: 4,
                padding: '1px 6px',
                cursor: 'pointer',
                fontSize: 11,
              }}
            >
              ⧉
            </button>
          )}
          <button
            title={t('logic.newTitle')}
            onClick={handleCreate}
            style={{
              background: '#2563eb',
              border: 'none',
              color: '#fff',
              borderRadius: 4,
              padding: '2px 7px',
              cursor: 'pointer',
              fontSize: 11,
              fontWeight: 500,
            }}
          >
            +
          </button>
        </div>
      </div>
      {projectLogic.length === 0 ? (
        <div
          style={{
            color: '#444',
            fontSize: 11,
            padding: '4px 12px 8px',
            fontStyle: 'italic',
          }}
        >
          {t('logic.noProjectGraphs')}
        </div>
      ) : (
        projectLogic.map((g) => {
          const active = g.id === activeLogicId;
          return (
            <div
              key={g.id}
              className="vs-logic-row"
              aria-selected={logicSel.sel.isSelected(g.id)}
              style={{ ...rowStyle(active), ...pickedStyle(g.id) }}
              onClick={(e) =>
                logicSel.onRowClick(e, g.id, () =>
                  setActiveLogic(active ? null : g.id)
                )
              }
              onContextMenu={(e) => {
                e.preventDefault();
                logicSel.onRowMenu(g.id);
                setCtxMenu({ x: e.clientX, y: e.clientY, graph: g });
              }}
            >
              <span
                style={{
                  opacity: g.enabled ? 0.9 : 0.35,
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <Hexagon size={13} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <LogicRowName
                  id={g.id}
                  name={g.name}
                  open={active}
                  style={{
                    fontWeight: 500,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                />
                <div style={{ fontSize: 10, color: '#555', marginTop: 1 }}>
                  {t('logic.nodes', { count: g.descriptor.nodes.length })}{' '}
                  {g.enabled ? '' : t('logic.disabled')}
                </div>
              </div>
              <button
                title={g.enabled ? t('logic.disable') : t('logic.enable')}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleEnabled(g);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: g.enabled ? '#4a9' : '#555',
                  fontSize: 13,
                  padding: '0 2px',
                  lineHeight: 1,
                }}
              >
                {g.enabled ? '●' : '○'}
              </button>
            </div>
          );
        })
      )}

      {/* Scoped graphs (scene-node / compose-layer owned). Listed here too —
          in addition to the inline lists in the scene/compose trees — so the
          Graphs tab can show the active scoped graph as selected and let the
          user switch between scoped graphs without leaving this tab. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 10px 4px',
          fontSize: 10,
          fontWeight: 700,
          color: '#666',
          textTransform: 'uppercase',
          letterSpacing: 0.5,
          cursor: 'pointer',
          userSelect: 'none',
        }}
        onClick={() => setScopedLogicOpen((v) => !v)}
      >
        <span style={{ color: '#555' }}>{scopedLogicOpen ? '▼' : '▶'}</span>
        <span>{t('logic.scopedLogic')}</span>
        <span style={{ color: '#444', fontWeight: 400 }}>
          ({scopedLogic.length})
        </span>
      </div>
      {scopedLogicOpen &&
        (scopedLogic.length === 0 ? (
          <div
            style={{
              color: '#444',
              fontSize: 11,
              padding: '4px 12px',
              fontStyle: 'italic',
            }}
          >
            {t('logic.noScopedGraphs')}
          </div>
        ) : (
          scopedLogic.map((g) => {
            const active = g.id === activeLogicId;
            return (
              <div
                key={g.id}
                className="vs-logic-row"
                aria-selected={logicSel.sel.isSelected(g.id)}
                style={{ ...rowStyle(active), ...pickedStyle(g.id) }}
                onClick={(e) =>
                  logicSel.onRowClick(e, g.id, () =>
                    setActiveLogic(active ? null : g.id)
                  )
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  logicSel.onRowMenu(g.id);
                  setCtxMenu({ x: e.clientX, y: e.clientY, graph: g });
                }}
              >
                <span style={{ opacity: g.enabled ? 0.9 : 0.35 }}>⊕</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <LogicRowName
                    id={g.id}
                    name={g.name}
                    open={active}
                    style={{
                      fontWeight: 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  />
                  <div
                    style={{
                      fontSize: 10,
                      color: '#555',
                      marginTop: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {g.ownerName} ·{' '}
                    {g.ownerKind === 'compose_layer'
                      ? t('logic.layer')
                      : t('logic.node')}
                    {g.enabled ? '' : ' ' + t('logic.disabled')}
                  </div>
                </div>
                <button
                  title={g.enabled ? t('logic.disable') : t('logic.enable')}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleScopedEnabled(g);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: g.enabled ? '#4a9' : '#555',
                    fontSize: 13,
                    padding: '0 2px',
                    lineHeight: 1,
                  }}
                >
                  {g.enabled ? '●' : '○'}
                </button>
              </div>
            );
          })
        ))}

      {/* Action graphs (each owned by an action on the Actions tab). */}
      <div
        className="vs-logic-action-section"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 10px 4px',
          fontSize: 10,
          fontWeight: 700,
          color: '#666',
          textTransform: 'uppercase',
          letterSpacing: 0.5,
          cursor: 'pointer',
          userSelect: 'none',
        }}
        onClick={() => setActionLogicOpen((v) => !v)}
      >
        <span style={{ color: '#555' }}>{actionLogicOpen ? '▼' : '▶'}</span>
        <span>{t('logic.actionLogic')}</span>
        <span style={{ color: '#444', fontWeight: 400 }}>
          ({actionLogic.length})
        </span>
      </div>
      {actionLogicOpen &&
        (actionLogic.length === 0 ? (
          <div
            style={{
              color: '#444',
              fontSize: 11,
              padding: '4px 12px',
              fontStyle: 'italic',
            }}
          >
            {t('logic.noActionGraphs')}
          </div>
        ) : (
          actionLogic.map(({ action, graph: g }) => {
            const active = g.id === activeLogicId;
            // The action's own switch decides whether its graph runs.
            const on = action.enabled && g.enabled;
            return (
              <div
                key={g.id}
                className="vs-logic-action-row"
                style={rowStyle(active)}
                onClick={() => setActiveLogic(active ? null : g.id)}
              >
                <span style={{ opacity: on ? 0.9 : 0.35 }}>⚡</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {action.name}
                  </div>
                  <div
                    style={{
                      fontSize: 10,
                      color: '#555',
                      marginTop: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tActions(
                      actionTitleKey(action) ?? kindKey(action.kind, 'label')
                    )}
                    {on ? '' : ' ' + t('logic.disabled')}
                  </div>
                </div>
                <button
                  className="vs-logic-action-enable"
                  title={on ? t('logic.disable') : t('logic.enable')}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!g.enabled) commitLogicPatch(g.id, { enabled: true });
                    commitActionPatch(action.id, { enabled: !on });
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: on ? '#4a9' : '#555',
                    fontSize: 13,
                    padding: '0 2px',
                    lineHeight: 1,
                  }}
                >
                  {on ? '●' : '○'}
                </button>
              </div>
            );
          })
        ))}

      {/* Behavior-owned graphs (read-only) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 10px 4px',
          fontSize: 10,
          fontWeight: 700,
          color: '#666',
          textTransform: 'uppercase',
          letterSpacing: 0.5,
          cursor: 'pointer',
          userSelect: 'none',
        }}
        onClick={() => setBehaviorLogicOpen((v) => !v)}
      >
        <span style={{ color: '#555' }}>{behaviorLogicOpen ? '▼' : '▶'}</span>
        <span>{t('logic.behaviorLogic')}</span>
        <span style={{ color: '#444', fontWeight: 400 }}>
          ({behaviorLogic.length})
        </span>
      </div>
      {behaviorLogicOpen &&
        (behaviorLogic.length === 0 ? (
          <div
            style={{
              color: '#444',
              fontSize: 11,
              padding: '4px 12px',
              fontStyle: 'italic',
            }}
          >
            {t('logic.noBehaviorGraphs')}
          </div>
        ) : (
          behaviorLogic.map((g) => (
            <div
              key={g.id}
              style={rowStyle(g.id === activeLogicId)}
              onClick={() =>
                setActiveLogic(g.id === activeLogicId ? null : g.id)
              }
            >
              <span
                style={{
                  opacity: 0.6,
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <Hexagon size={13} />
              </span>
              <div>
                <div style={{ fontWeight: 500 }}>{g.label}</div>
                <div style={{ fontSize: 10, color: '#555', marginTop: 1 }}>
                  {t('logic.nodes', { count: g.nodes.length })}
                </div>
              </div>
            </div>
          ))
        ))}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={logicSel.menuFor(ctxMenu.graph.id)}
        />
      )}
    </div>
  );
}

// ---------- Main SceneGraph ----------
export function SceneGraph() {
  const { t } = useTranslation('sceneGraph');
  // Models / animations that failed to load in the viewport, by node id.
  const loadErrors = useLoadErrorStore((s) => s.errors);
  const { projectId } = useParams<{ projectId: string }>();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const choose = useChoose();
  // Collab-scene chain badge: the scenes we share (blue, from the server's
  // author records) and the scenes we mount (from their mount documents and
  // the share each goes through).
  const sharingScenes = useConnectionsStore((s) => s.sharingScenes);
  const setSharingScenes = useConnectionsStore((s) => s.setSharingScenes);
  useEffect(() => {
    void getCollabScenes()
      .then(setSharingScenes)
      .catch(() => {});
  }, [setSharingScenes]);
  const shares = useShares();
  const behaviors = useAllBehaviors();
  const allEffects = useAllCameraEffects();
  const { activeSceneId } = useProjectStore();
  const { selectedNodeId, selectNode, sceneSelected, setSceneSelected } =
    useSelectionStore();
  const { previewEffectsCamera, setPreviewEffectsCamera } = useViewportStore();
  const scenes = useScenes();
  // The scene root the active scene's nodes hang off: for a mounted scene,
  // the shared scene's root (mesh/nodes.ts). Compare nodes' rootSceneNodeId
  // with it, not with the scene id.
  const activeRoot = useSceneContentRoot(activeSceneId);
  /** The scene (of the list) showing content root `rootId`: the active one
   *  if it does, else the first. */
  const sceneIdOf = (rootId: string): string =>
    activeSceneId && activeRoot === rootId
      ? activeSceneId
      : (sceneIdsForContentRoot(scenes, rootId)[0] ?? rootId);
  // Documents only: spawned copies are expanded by the renderers
  // (mesh/spawns.ts), never listed here.
  const nodes = useSceneNodes();
  // Multi-selection (plan: dev-notes/plans/multi-select.md): the selected
  // nodes, the rows' visual order (read from the tree as rendered, so
  // collapsed branches are left out), and the nodes a drag carries.
  const selectedNodeIds = useSelectionStore(
    (s) => s.selections.scene_node?.ids
  );
  const renameTarget = useRenameStore((s) => s.target);
  // Clip and logic counts per node, for the icons on the rows.
  const ownedCounts = useOwnedCounts('scene_node');
  const treeRef = useRef<HTMLDivElement>(null);
  const rowOrder = () =>
    Array.from(
      treeRef.current?.querySelectorAll<HTMLElement>('.vs-node-row') ?? []
    )
      .map((el) => el.dataset.attachId ?? '')
      .filter(Boolean);
  const dragMany = useRef<string[] | null>(null);
  const { deleteSceneNodes } = useDeleteElement();

  const dockTab = useLayoutStore((s) => s.leftTab);
  const setDockTab = useLayoutStore((s) => s.setLeftTab);
  const setActiveScene = useProjectStore((s) => s.setActiveScene);
  const flashBottomTab = useLayoutStore((s) => s.flashBottomTab);
  const requestFocusName = useLayoutStore((s) => s.requestFocusName);
  const clipboardPayload = useClipboardStore((s) => s.clipboardPayload);
  const setClipboard = useClipboardStore((s) => s.setClipboard);
  const canPasteSceneNodeClipboard = clipboardPayload?.kind === 'scene-node';
  const canPasteLogicClipboard =
    clipboardItems(clipboardPayload, 'graph').length > 0;
  // Folds, remembered per project (lib/folds.ts): collapsed scene roots
  // (scene ids), collapsed nodes and the nodes whose components are shown.
  const [collapsedScenes, setCollapsedScenes] = useFoldSet(
    stageSceneFoldSet(projectId)
  );
  const [collapsedNodes, setCollapsedNodes] = useFoldSet(
    stageNodeFoldSet(projectId)
  );
  const [expandedBehaviors, setExpandedBehaviors] = useFoldSet(
    `sceneGraph.components:${projectId ?? ''}`
  );
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null);
  const [sceneCtxMenu, setSceneCtxMenu] = useState<{
    sceneId: string;
    x: number;
    y: number;
  } | null>(null);
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);
  // The body map open under an avatar row: while a node is dragged over the
  // row (`drop`), or from the row's "Paste onto bone…" (`paste`).
  const [bodyMap, setBodyMap] = useState<{
    nodeId: string;
    mode: 'drop' | 'paste';
  } | null>(null);
  // A drag that only passes over an avatar row doesn't open its map: the
  // row has to hold the drag for a moment (`since`, ms).
  const bodyMapPending = useRef<{ nodeId: string; since: number } | null>(null);
  const [dragOverNodeId, setDragOverNodeId] = useState<string | null>(null);
  // Which band of the hovered row the drag is over: `before`/`after` place the
  // dragged node as a *sibling* at that position, `inside` nests it as a child.
  const [dragOverZone, setDragOverZone] = useState<DropZone | null>(null);

  // An avatar's or model's bones: the loaded rig's (VRM or not), else the
  // humanoid names a VRM asset recorded at upload (so the map works before
  // the viewport loads it).
  const bonesOf = useBoneLookup();

  const sceneNodes = nodes.filter((n) => n.rootSceneNodeId === activeRoot);

  const toggleCollapse = (id: string) =>
    setCollapsedNodes((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  /** Open a node row's menu at (x, y): right-click, or its ⋯ button. A row
   *  outside the selection becomes the selection first. */
  const openNodeMenu = (node: StageObject, x: number, y: number) => {
    const sel = useSelectionStore.getState().selections.scene_node?.ids;
    if (!sel?.includes(node.id))
      useSelectionStore.getState().select('scene_node', node.id, 'replace');
    setCtxMenu({ nodeId: node.id, x, y });
  };

  /** Select the node and open the section under its row (its behaviors,
   *  effects, clips and logic): the clip / logic icons and links. */
  const openComponents = (node: StageObject) => {
    if (node.rootSceneNodeId !== activeRoot)
      setActiveScene(sceneIdOf(node.rootSceneNodeId));
    useSelectionStore.getState().select('scene_node', node.id, 'replace');
    setSceneSelected(false);
    setExpandedBehaviors((s) => new Set(s).add(node.id));
  };

  const toggleBehaviors = (id: string) =>
    setExpandedBehaviors((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const toggleSceneCollapse = (id: string) =>
    setCollapsedScenes((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const handleNewScene = async () => {
    if (!projectId) return;
    const name = await prompt({
      title: t('scenes.promptName'),
      defaultValue: t('scenes.promptDefault'),
      confirmLabel: t('common:actions.create'),
    });
    if (!name?.trim()) return;
    try {
      setActiveScene(await commitSceneCreate(name.trim()));
    } catch (e: unknown) {
      notifyError(t('scenes.failCreate'), e);
    }
  };

  const handleDeleteScene = async (scene: (typeof scenes)[number]) => {
    // A scene mounted from its author is only removed from this project:
    // the mount goes, the author keeps the scene.
    const mounted = scene.mount;
    if (
      !(await confirm({
        message: mounted
          ? t('scenes.confirmRemoveMounted', {
              name: scene.name,
              author:
                useConnectionsStore.getState().nameById[mounted.home] ??
                mounted.home.slice(0, 8),
            })
          : t('scenes.confirmDelete', { name: scene.name }),
        confirmLabel: mounted
          ? t('scenes.removeMounted')
          : t('common:actions.delete'),
        danger: true,
      }))
    )
      return;
    try {
      // A refusal is already reported by commitSceneDelete (as a toast).
      await commitSceneDelete(scene.id);
    } catch (e: unknown) {
      notifyError(t('scenes.failDelete'), e);
    }
  };

  const handleAdd = async (
    type: NodeKindDef,
    parentId: string | null = null,
    sceneId: string | null = activeSceneId
  ) => {
    if (!sceneId) return;
    // Create with a deduplicated default name, then select + focus the name
    // field so the user can rename inline instead of being prompted up front.
    const name = nextNodeName(type, sceneId);
    try {
      const node = await createSceneNode(sceneId, type, parentId, name);
      if (parentId)
        setCollapsedNodes((s) => {
          const n = new Set(s);
          n.delete(parentId);
          return n;
        });
      selectNode(node.id);
      setSceneSelected(false);
      requestFocusName();
    } catch (e: unknown) {
      notifyError(t('nodes.failCreate'), e);
    }
  };

  const handleDelete = async (nodeId: string) => {
    const node = sceneNodes.find((n) => n.id === nodeId);
    if (!node) return;
    // A composite's part goes only with the composite.
    if (partDeleteBlocked('scene_node', nodeId)) return;
    const directChildren = sceneNodes.filter((n) => n.parentId === nodeId);

    try {
      if (directChildren.length === 0) {
        if (
          !(await confirm({
            message: t('nodes.confirmDelete', { name: node.name }),
            confirmLabel: t('common:actions.delete'),
            danger: true,
          }))
        )
          return;
        await commitNodeDelete(nodeId);
        return;
      }

      // Has children: with / without / cancel so nested nodes aren't left
      // abandoned (the DB cascade deletes them, but a "keep" option reparents
      // them onto this node's parent first).
      const choice = await choose({
        title: t('nodes.deleteBranchTitle', { name: node.name }),
        message: t('nodes.deleteBranchMsg', { count: directChildren.length }),
        choices: [
          { value: 'with', label: t('nodes.deleteWithChildren'), danger: true },
          { value: 'without', label: t('nodes.deleteKeepChildren') },
        ],
      });
      if (!choice) return;

      if (choice === 'with') {
        // Removes the subtree explicitly (deepest first) as ONE undo action —
        // see mesh/writes.ts on why the FK cascade alone isn't enough.
        await commitNodeDelete(nodeId);
      } else {
        // Keep children: detach them onto this node's parent, then delete —
        // also one action, so the reparents don't unwind separately.
        await commitNodeDeleteKeepChildren(nodeId, node.parentId ?? null);
      }
    } catch (e: unknown) {
      notifyError(t('nodes.failDelete'), e);
    }
  };

  // ── copy / paste (scene node, bone, scoped graph) ──────────────────────
  //
  // Copy serialises the whole subtree as a preset payload — same code path
  // as the existing Save-Preset feature, so any cross-project portability
  // (asset rematching, internal id substitution, attached graph + clip
  // round-trip) carries through. Paste calls instantiatePreset with the
  // right parentId / boneAttachment combo, then refreshes the local scene
  // node list. Errors surface as a toast so silent failures don't get
  // swallowed.
  const handleCopyNode = async (nodeId: string) => {
    try {
      const preset = await api.serializePreset('scene_node', nodeId, true);
      await copyToClipboard(
        { kind: 'scene-node', preset: preset as never },
        setClipboard
      );
    } catch (e) {
      notifyError(t('nodes.failCopy'), e);
    }
  };

  /** Several nodes to the clipboard as one preset (multi-select step 5). */
  const handleCopyNodes = async (ids: readonly string[]) => {
    try {
      const preset = await api.serializePreset('scene_node', ids, true);
      await copyToClipboard(
        { kind: 'scene-node', preset: preset as never },
        setClipboard
      );
    } catch (e) {
      notifyError(t('nodes.failCopy'), e);
    }
  };

  const handlePasteNodeAsChild = async (
    parentNodeId: string | null,
    bone: string | null = null,
    sceneId: string | null = activeSceneId
  ) => {
    if (!sceneId || !projectId) return;
    const payload = await pasteFromClipboard(clipboardPayload);
    if (!payload || payload.kind !== 'scene-node') return;
    try {
      await api.instantiatePreset(
        payload.preset,
        projectId,
        sceneId,
        null,
        parentNodeId,
        bone
      );
    } catch (e) {
      notifyError(t('nodes.failPaste'), e);
    }
  };

  const handlePasteLogicAtNode = async (nodeId: string) => {
    const payload = await pasteFromClipboard(clipboardPayload);
    const items = clipboardItems(payload, 'graph');
    if (items.length === 0) return;
    try {
      await commitLogicPaste({ kind: 'scene_node', id: nodeId }, items);
    } catch (e) {
      notifyError(t('logic.failPaste'), e);
    }
  };

  const handleReparent = async (
    nodeId: string,
    newParentId: string | null,
    newBoneAttachment?: string | null
  ) => {
    try {
      const patch: Partial<StageObject> = { parentId: newParentId };
      if (newBoneAttachment !== undefined)
        patch.boneAttachment = newBoneAttachment;
      // One op, so a drag is a single undo step even when it also moves the
      // bone attachment. Containment is a plain field here — no server-side
      // effects — which is why reparent can go through the mesh while create
      // and delete still can't (see mesh/writes.ts).
      commitNodePatch(nodeId, patch);
      if (newParentId)
        setCollapsedNodes((s) => {
          const n = new Set(s);
          n.delete(newParentId);
          return n;
        });
    } catch (e: unknown) {
      notifyError(t('nodes.failMove'), e);
    }
  };

  // Drag handlers
  const handleDragStart = (e: React.DragEvent, nodeId: string) => {
    e.stopPropagation();
    setDragNodeId(nodeId);
    // A selected row drags the selection (a plain drop moves it within the
    // scene; Ctrl or another scene copies / re-homes it); any other row is
    // selected alone first.
    const sel = useSelectionStore.getState().selections.scene_node?.ids ?? [];
    if (sel.length > 1 && sel.includes(nodeId)) dragMany.current = sel;
    else {
      dragMany.current = null;
      if (!sel.includes(nodeId))
        useSelectionStore.getState().select('scene_node', nodeId, 'replace');
    }
    // Allow both so the cursor can switch to a copy affordance when Ctrl/⌘
    // is held over a drop target (see the row/scene onDragOver handlers).
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  /** True if `candidateParentId` is `draggedId` itself or sits in its subtree —
   *  re-parenting under it would create a cycle. */
  const isSelfOrDescendant = (
    draggedId: string,
    candidateParentId: string | null
  ): boolean => {
    let cur: string | null = candidateParentId;
    const seen = new Set<string>();
    while (cur) {
      if (cur === draggedId) return true;
      if (seen.has(cur)) break;
      seen.add(cur);
      cur = nodes.find((n) => n.id === cur)?.parentId ?? null;
    }
    return false;
  };

  /** Resolve a dropped node into its target slot. Same-scene plain drops use
   *  the fast in-place reparent (ids preserved). A drop into a *different*
   *  scene, or any drop with Ctrl/⌘ held (`copy`), goes through the preset
   *  serialise → instantiate path: this re-homes the whole subtree (behaviors,
   *  graphs, clips) under the target scene. A cross-scene *move* additionally
   *  deletes the original; a copy keeps it. */
  const dropNode = async (
    draggedId: string,
    targetSceneId: string,
    parentId: string | null,
    bone: string | null,
    copy: boolean
  ) => {
    const dragged = nodes.find((n) => n.id === draggedId);
    if (!dragged) return;
    // Callers pass a scene id or a node's rootSceneNodeId: either resolves to
    // the scene root the nodes hang off.
    const targetRoot = sceneContentRoot(targetSceneId);
    // Several selected nodes, moved within their scene: one undo action.
    const many = dragMany.current;
    dragMany.current = null;
    if (
      many &&
      !copy &&
      many.every(
        (id) => nodes.find((n) => n.id === id)?.rootSceneNodeId === targetRoot
      )
    ) {
      if (many.includes(parentId ?? '')) return;
      if (commitNodesMove(many, parentId, bone).length && parentId)
        setCollapsedNodes((s) => {
          const n = new Set(s);
          n.delete(parentId);
          return n;
        });
      return;
    }
    // Never drop a node into itself or its own subtree.
    if (isSelfOrDescendant(draggedId, parentId)) return;
    const sameScene = dragged.rootSceneNodeId === targetRoot;

    if (!copy && sameScene) {
      await handleReparent(draggedId, parentId, bone);
      return;
    }

    if (!projectId) return;
    // Several selected nodes copied, or moved to another scene: one preset
    // with a top-level entry each (multi-select step 5).
    let ids = many ?? [draggedId];
    if (many && !copy) {
      const parts = ids.filter((id) => owningCompositeId('scene_node', id));
      if (parts.length) refusePartMove('scene_node', parts[0]!);
      ids = ids.filter((id) => !parts.includes(id));
      if (ids.length === 0) return;
    }
    try {
      const preset = await api.serializePreset(
        'scene_node',
        ids.length > 1 ? ids : ids[0]!,
        true
      );
      const { rootId, rootIds } = await api.instantiatePreset(
        preset,
        projectId,
        targetRoot,
        null,
        parentId,
        bone
      );
      // The instantiated subtree (and the removal, for a move) arrives through
      // the mesh: the routes write through it.
      if (!copy)
        await (ids.length > 1
          ? commitElementsDelete('scene_node', ids, false)
          : api.deleteNode(ids[0]!));
      setActiveScene(sceneIdOf(targetRoot));
      if (rootIds && rootIds.length > 1)
        useSelectionStore.getState().setSelection('scene_node', rootIds);
      else selectNode(rootId);
      setSceneSelected(false);
    } catch (err) {
      notifyError(t('nodes.failMove'), err);
    }
  };

  /** Released over a dot of an avatar's body map: attach the dragged node
   *  (or the dragged selection) to that bone; Ctrl/⌘ attaches a copy. */
  const handleDropOnBone = async (
    e: React.DragEvent,
    parentNodeId: string,
    boneName: string
  ) => {
    setBodyMap(null);
    bodyMapPending.current = null;
    setDragOverNodeId(null);
    setDragOverZone(null);
    if (!dragNodeId || dragNodeId === parentNodeId) return;
    const parent = nodes.find((n) => n.id === parentNodeId);
    await dropNode(
      dragNodeId,
      parent?.rootSceneNodeId ?? activeSceneId!,
      parentNodeId,
      boneName,
      e.ctrlKey || e.metaKey
    );
    setDragNodeId(null);
  };

  const handleDropOnNode = async (e: React.DragEvent, targetNodeId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const zone = dragOverZone ?? 'inside';
    const copy = e.ctrlKey || e.metaKey;
    setDragOverNodeId(null);
    setDragOverZone(null);
    const target = nodes.find((n) => n.id === targetNodeId);
    const targetSceneId = target?.rootSceneNodeId ?? activeSceneId;
    // `inside` nests under the target; `before`/`after` make a sibling at the
    // target's level (the stage tree has no persisted sibling order, so both
    // edges resolve to "join the target's parent group"). Bone-attached
    // siblings keep the attachment so the node lands in the same group.
    const dropParentId =
      zone === 'inside' ? targetNodeId : (target?.parentId ?? null);
    const dropBone =
      zone === 'inside' ? null : (target?.boneAttachment ?? null);

    // Drag-create from the bottom dock: add the new node/asset at the resolved
    // position (in the target's scene).
    if (await handleSceneNodeDrop(e, targetSceneId, dropParentId)) {
      if (dropParentId)
        setCollapsedNodes((s) => {
          const n = new Set(s);
          n.delete(dropParentId);
          return n;
        });
      return;
    }
    if (!dragNodeId || dragNodeId === targetNodeId || !targetSceneId) return;
    await dropNode(dragNodeId, targetSceneId, dropParentId, dropBone, copy);
    setDragNodeId(null);
  };

  /** Drop onto a scene's own area (header row / empty list / padding) → place
   *  at that scene's top level. Routes cross-scene moves + Ctrl-copies through
   *  `dropNode`. */
  const handleDropOnSceneRoot = async (e: React.DragEvent, sceneId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverNodeId(null);
    setDragOverZone(null);
    // Drag-create from the bottom dock: add at this scene's root.
    if (await handleSceneNodeDrop(e, sceneId, null)) return;
    if (!dragNodeId) return;
    await dropNode(dragNodeId, sceneId, null, null, e.ctrlKey || e.metaKey);
    setDragNodeId(null);
  };

  const handleDropOnRoot = async (e: React.DragEvent) => {
    e.preventDefault();
    if (!activeSceneId) return;
    // Drag-create from the bottom dock: add at the active scene's root.
    if (await handleSceneNodeDrop(e, activeSceneId, null)) return;
    if (!dragNodeId) return;
    await dropNode(
      dragNodeId,
      activeSceneId,
      null,
      null,
      e.ctrlKey || e.metaKey
    );
    setDragNodeId(null);
  };

  /** A node drag is over `node`'s row. Over an avatar or model with bones,
   *  held for a moment, its body map opens under the row; over any other
   *  row, an open drop map closes. Called on every dragover (cheap: state
   *  changes only when the target changes). */
  const trackBodyMapDrag = (node: StageObject, hasBones: boolean) => {
    const canOpen =
      hasBones &&
      !!dragNodeId &&
      dragNodeId !== node.id &&
      !isSelfOrDescendant(dragNodeId, node.id);
    if (!canOpen) {
      bodyMapPending.current = null;
      if (bodyMap?.mode === 'drop' && bodyMap.nodeId !== node.id)
        setBodyMap(null);
      return;
    }
    if (bodyMap?.nodeId === node.id) return;
    const now = Date.now();
    const p = bodyMapPending.current;
    if (!p || p.nodeId !== node.id) {
      bodyMapPending.current = { nodeId: node.id, since: now };
      if (bodyMap?.mode === 'drop') setBodyMap(null);
      return;
    }
    if (now - p.since >= BODY_MAP_OPEN_DELAY_MS)
      setBodyMap({ nodeId: node.id, mode: 'drop' });
  };

  const renderNode = (node: StageObject, depth = 0) => {
    const isSelected =
      selectedNodeId === node.id || !!selectedNodeIds?.includes(node.id);
    // A click on the name of the only selected row renames it.
    const isOnlySelected =
      selectedNodeId === node.id && (selectedNodeIds?.length ?? 0) <= 1;
    const owned = ownedCounts.get(node.id);
    const isHidden = node.hidden ?? false;
    const isLocked = isNodeLocked(node);
    // Projected (remote) inner nodes are hidden from the tree — only the opaque
    // remote_object container they live under is shown + editable. Exception
    // (Phase 6): a projected subtree the local user has *edit* rights on is shown
    // + selectable, so its nodes can be edited (commits route to the owner).
    const allChildren = nodes.filter(
      (n) => n.parentId === node.id && (!n.remote || isWritableRemote(n))
    );
    const bones = bonesOf(node);
    // Bone-attached children first, in the avatar's bone order, then the
    // free ones. Attached rows carry an "on <bone>" note (no bone rows).
    const boneRank = (b: string | null | undefined) => {
      const i = b && bones ? bones.refs.indexOf(b) : -1;
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    const attachedChildren = allChildren
      .filter((c) => c.boneAttachment)
      .sort((a, b) => boneRank(a.boneAttachment) - boneRank(b.boneAttachment));
    const freeChildren = allChildren.filter((c) => !c.boneAttachment);
    const childRows = [...attachedChildren, ...freeChildren];

    const hasVisibleChildren = childRows.length > 0;
    const mapOpen = bodyMap?.nodeId === node.id && !!bones;
    const isCollapsed = collapsedNodes.has(node.id);
    const showBehaviors = expandedBehaviors.has(node.id);
    // The pill counts behaviors and camera effects (decision 28).
    const sectionCount =
      behaviors.filter(
        (c) =>
          c.nodeId === node.id &&
          !CAMERA_EFFECT_KINDS.some((k) => k.kind === c.kind)
      ).length + allEffects.filter((fx) => fx.nodeId === node.id).length;
    const showBadges = !isOnlySelected;
    const showPill = sectionCount > 0 || showBehaviors;
    const showPreview =
      node.kind === 'camera' && previewEffectsCamera === node.id;
    // The width of the indicators after the name (.sg-flow, sceneGraph.css),
    // so the name leaves them room: icons 16px + 1px, the pill about
    // 28px + 7px a digit, the preview 22px; 4px gaps.
    const flowParts = [
      showBadges && owned ? (owned.clips ? 17 : 0) + (owned.logic ? 17 : 0) : 0,
      showPill ? 28 + 7 * String(sectionCount).length : 0,
      showPreview ? 22 : 0,
    ].filter((w) => w > 0);
    const flowWidth = flowParts.length
      ? flowParts.reduce((a, b) => a + b + 4, 0)
      : 0;
    const NodeIco = NODE_KIND_ICON[node.kind] ?? NODE_KIND_FALLBACK;
    const isDragOver = dragOverNodeId === node.id;
    const dropZone = isDragOver ? dragOverZone : null;

    return (
      <div key={node.id}>
        {/* Node row */}
        <div
          className="vs-node-row sg-row"
          data-attach-kind="scene_node"
          data-attach-id={node.id}
          data-attach-name={node.name}
          // Not while its name is a field: a drag there selects text.
          draggable={renameTarget !== renameKey.node(node.id)}
          onDragStart={(e) => handleDragStart(e, node.id)}
          onDragEnd={() => {
            setDragNodeId(null);
            setDragOverNodeId(null);
            setDragOverZone(null);
            bodyMapPending.current = null;
            setBodyMap((m) => (m?.mode === 'drop' ? null : m));
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect =
              e.ctrlKey || e.metaKey ? 'copy' : 'move';
            setDragOverNodeId(node.id);
            setDragOverZone(
              dropZoneFromEvent(e, true, hasVisibleChildren && !isCollapsed)
            );
            trackBodyMapDrag(node, !!bones);
          }}
          onDragLeave={() => {
            setDragOverNodeId(null);
            setDragOverZone(null);
          }}
          onDrop={(e) => {
            bodyMapPending.current = null;
            setBodyMap((m) => (m?.mode === 'drop' ? null : m));
            void handleDropOnNode(e, node.id);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            minHeight: 26,
            padding: `1px 4px 1px ${8 + depth * 16}px`,
            cursor: 'pointer',
            background: isSelected
              ? '#1a3a6a'
              : dropZone === 'inside'
                ? '#1a2a1a'
                : 'transparent',
            borderRadius: 4,
            margin: '0 4px',
            fontSize: 13,
            color: '#e0e0e0',
            userSelect: 'none',
            gap: 2,
            outline: dropZone === 'inside' ? '1px solid #4a8' : 'none',
            borderTop:
              dropZone === 'before'
                ? '2px solid #4a8'
                : '2px solid transparent',
            borderBottom:
              dropZone === 'after' ? '2px solid #4a8' : '2px solid transparent',
          }}
          aria-selected={isSelected}
          onClick={(e) => {
            if (node.rootSceneNodeId !== activeRoot)
              setActiveScene(sceneIdOf(node.rootSceneNodeId));
            // A plain click selects only this row (user decision
            // 2026-12-17: no more "click again to deselect").
            useSelectionStore
              .getState()
              .select('scene_node', node.id, selectModeOf(e), rowOrder());
            setSceneSelected(false);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            openNodeMenu(node, e.clientX, e.clientY);
          }}
        >
          {/* Collapse chevron (or spacer) */}
          <span
            className="vs-node-collapse"
            style={{
              width: 16,
              flexShrink: 0,
              color: '#555',
              fontSize: 10,
              textAlign: 'center',
              visibility: hasVisibleChildren ? 'visible' : 'hidden',
            }}
            onClick={(e) => {
              e.stopPropagation();
              toggleCollapse(node.id);
            }}
          >
            {isCollapsed ? '▶' : '▼'}
          </span>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              flexShrink: 0,
              marginRight: 6,
              alignSelf: 'center',
              color: isHidden ? '#5a5a5a' : undefined,
            }}
          >
            <NodeIco size={15} />
          </span>
          {/* One line: name and its badges, then the row buttons. Buttons
              marked sg-reveal show on hover, focus or selection
              (sceneGraph.css). */}
          <span
            style={
              {
                flex: 1,
                minWidth: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                overflow: 'hidden',
                '--sg-flow-w': `${flowWidth}px`,
              } as React.CSSProperties
            }
          >
            <NodeRowName
              id={node.id}
              name={node.name}
              open={isOnlySelected}
              className="sg-name"
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: isHidden ? '#6a6a6a' : undefined,
              }}
            />
            {/* In the row's flow, never in the floating bar: the compact
                clip / logic icons (not on the selected row, which spells
                them out below), the "⚙ N" components pill while there is
                something in the section (or it is open; an empty section
                opens from the ⋯ menu), and a camera's lit effect preview
                while it is on. */}
            <span className="sg-flow">
              {showBadges && (
                <OwnedBadges
                  counts={owned}
                  onOpen={() => openComponents(node)}
                />
              )}
              {showPill && (
                <button
                  className="vs-node-components-toggle sg-pill"
                  aria-pressed={showBehaviors}
                  title={
                    showBehaviors ? t('components.hide') : t('components.show')
                  }
                  aria-label={`${
                    showBehaviors ? t('components.hide') : t('components.show')
                  } (${sectionCount})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleBehaviors(node.id);
                  }}
                >
                  <Settings2 size={11} aria-hidden />
                  {sectionCount}
                </button>
              )}
              {showPreview && (
                <button
                  className="vs-node-preview-effects sg-ib sg-lit"
                  title={t('camera.previewDisable')}
                  aria-label={t('camera.previewDisable')}
                  aria-pressed
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewEffectsCamera(node.id);
                  }}
                >
                  <Sparkle size={13} />
                </button>
              )}
            </span>
            {/* Attached to a bone of the parent: "· on Head" (the kind
                icon stays; the chain sits in the note). */}
            {node.boneAttachment && (
              <span
                className="sg-bone-note"
                title={t('bones.attachedTip', {
                  bone: boneLabel(t, node.boneAttachment),
                })}
              >
                <Link2 size={10} aria-hidden />
                {t('bones.onBone', {
                  bone: boneLabel(t, node.boneAttachment),
                })}
              </span>
            )}
            {mapOpen && bodyMap?.mode === 'drop' && (
              <span className="sg-drop-cap">{t('bodyMap.dropOnBone')}</span>
            )}
            {loadErrors[node.id] && (
              <span
                className="vs-node-load-error-badge"
                title={(['model', 'animation'] as const)
                  .map((slot) => {
                    const e = loadErrors[node.id]?.[slot];
                    return e
                      ? t(`properties:avatar.loadError.${slot}.${e.code}`, {
                          file: decodeURIComponent(
                            e.url.split('/').pop() ?? e.url
                          ),
                        })
                      : null;
                  })
                  .filter(Boolean)
                  .join('\n')}
                style={{
                  flexShrink: 0,
                  color: '#f87171',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <TriangleAlert size={12} />
              </span>
            )}
            {isCompositeRoot('scene_node', node.id) && <CompositeTag />}
            {/* Opaque container for a peer's shared object: editable
                placement, but its contents live on the owner's server
                (read-only internals). */}
            {node.kind === 'remote_object' && (
              <span
                title={t('remote.tip')}
                style={{
                  flexShrink: 0,
                  opacity: 0.7,
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <Antenna size={12} />
              </span>
            )}
          </span>
          {/* The row buttons: visibility, lock and ⋯ (the row's menu, with
              everything else: camera actions, the components section,
              delete). Hidden ones take no room until the row is hovered,
              focused or selected; then the group floats over the row's end
              (sceneGraph.css), so the name keeps its width. Only these three
              float, so the bar stays short in the narrow tree. */}
          <span className="sg-bar-room" aria-hidden="true" />
          <span className="sg-actions">
            {/* Lock (like a compose layer's): a locked node keeps its grey
                lock in view. */}
            <button
              className={`vs-node-lock sg-ib sg-reveal${
                isLocked ? ' sg-on cl-locked' : ''
              }`}
              title={isLocked ? t('lock.unlockTitle') : t('lock.lockTitle')}
              aria-label={
                isLocked ? t('lock.unlockTitle') : t('lock.lockTitle')
              }
              aria-pressed={isLocked}
              onClick={(e) => {
                e.stopPropagation();
                toggleNodesLocked([node.id]);
              }}
            >
              <LockIcon locked={isLocked} size={13} />
            </button>

            {/* Visibility toggle; a hidden node keeps its crossed eye in view. */}
            <button
              className={`vs-node-visibility sg-ib sg-reveal${
                isHidden ? ' sg-on sg-eye-off' : ''
              }`}
              title={isHidden ? t('visibility.show') : t('visibility.hide')}
              aria-label={
                isHidden ? t('visibility.show') : t('visibility.hide')
              }
              onClick={(e) => {
                e.stopPropagation();
                commitNodePatch(node.id, { hidden: !isHidden });
              }}
            >
              {isHidden ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>

            {/* ⋯ opens the row's menu (the right-click one) under itself. */}
            <button
              className="vs-node-more sg-ib sg-reveal"
              title={t('nodes.more')}
              aria-label={t('nodes.more')}
              aria-haspopup="menu"
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                openNodeMenu(node, r.left, r.bottom);
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          </span>
        </div>

        {/* The selected row spells out its clips and logic; a click opens
            the section under it, where they are listed. */}
        {isOnlySelected && (
          <OwnedLinks
            counts={owned}
            onOpen={() => openComponents(node)}
            classPrefix="vs-node"
            title={t('components.show')}
            style={{ padding: `0 4px 2px ${8 + depth * 16 + 37}px` }}
          />
        )}

        {/* Body map: drop on a dot (drag) or click one (paste). */}
        {mapOpen && bones && (
          <div style={{ margin: `0 4px 2px ${4 + depth * 16}px` }}>
            <BoneBodyMap
              avatarId={node.id}
              bones={bones}
              mode={bodyMap!.mode === 'drop' ? 'drop' : 'pick'}
              title={
                bodyMap!.mode === 'paste'
                  ? t('bodyMap.pasteTitle')
                  : t('bodyMap.title')
              }
              onDropBone={(bone, e) => void handleDropOnBone(e, node.id, bone)}
              onPick={(bone) => {
                setBodyMap(null);
                void handlePasteNodeAsChild(
                  node.id,
                  bone,
                  sceneIdOf(node.rootSceneNodeId)
                );
              }}
              onClose={() => setBodyMap(null)}
            />
          </div>
        )}

        {/* Inline attachments: behaviors, camera effects, clips and logic
            merged into one section with a shared + Add menu. */}
        {showBehaviors && (
          <div style={{ paddingLeft: 8 + depth * 16 }}>
            <MergedSections
              nodeId={node.id}
              isCamera={node.kind === 'camera'}
              include={{ behaviors: true, effects: true }}
            />
          </div>
        )}

        {/* Children (not collapsed) */}
        {!isCollapsed && childRows.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const renderSceneRoot = (scene: (typeof scenes)[number]) => {
    const isActive = scene.id === activeSceneId;
    const isSelected = isActive && sceneSelected;
    const isCollapsed = collapsedScenes.has(scene.id);
    const rootNodes = nodes.filter(
      (n) =>
        n.rootSceneNodeId === scene.contentRootId &&
        !n.parentId &&
        n.kind !== 'scene' &&
        !n.remote
    );

    return (
      <div
        key={scene.id}
        // Drops on the scene's own area (header row, empty list, padding) that
        // aren't caught by a child node row land at this scene's top level —
        // this is how a node is dragged from one scene into another. Node rows
        // stopPropagation, so only "empty" drops reach here.
        onDragOver={(e) => {
          if (!dragNodeId && !hasCreatePayload(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = e.ctrlKey || e.metaKey ? 'copy' : 'move';
        }}
        onDrop={(e) => handleDropOnSceneRoot(e, scene.id)}
      >
        {/* Scene row */}
        <div
          className="vs-scene-row"
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '5px 8px',
            cursor: 'pointer',
            background: isSelected
              ? '#2a1a4a'
              : isActive
                ? '#1c1c28'
                : 'transparent',
            borderRadius: 4,
            margin: '1px 4px',
            fontSize: 13,
            color: isActive ? '#e0e0e0' : '#999',
            userSelect: 'none',
            gap: 2,
            borderLeft: isActive
              ? '2px solid #7a5af0'
              : '2px solid transparent',
          }}
          onClick={() => {
            setActiveScene(scene.id);
            setSceneSelected(true);
            selectNode(null);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setSceneCtxMenu({ sceneId: scene.id, x: e.clientX, y: e.clientY });
          }}
        >
          <span
            className="vs-scene-collapse"
            style={{
              width: 16,
              flexShrink: 0,
              color: '#555',
              fontSize: 10,
              textAlign: 'center',
              visibility: rootNodes.length > 0 ? 'visible' : 'hidden',
            }}
            onClick={(e) => {
              e.stopPropagation();
              toggleSceneCollapse(scene.id);
            }}
          >
            {isCollapsed ? '▶' : '▼'}
          </span>
          <span
            style={{
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              color: '#bbb',
            }}
          >
            <Clapperboard size={14} />
          </span>
          <SceneRowName
            id={scene.id}
            name={scene.name}
            open={isSelected}
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontWeight: 600,
              marginLeft: 4,
            }}
          />
          {/* The scene's own clips and logic graphs: a click selects the
              scene, which shows them under its row. */}
          <OwnedBadges
            counts={ownedCounts.get(scene.id)}
            onOpen={() => {
              setActiveScene(scene.id);
              setSceneSelected(true);
              selectNode(null);
            }}
          />
          {/* Collab-scene chain badge: blue = I'm sharing it; a mount is green
              while its author is linked to our server, red while not or once
              it is no longer shared with us (its share is gone; the title
              says which). */}
          {(() => {
            let color: string;
            let title: string;
            if (scene.mount) {
              const share = shares.find((x) => x.id === scene.mount!.shareId);
              color = share?.link === 'up' ? '#4ade80' : '#f87171';
              title = !share
                ? t('collab.badgeUnshared')
                : share.link === 'up'
                  ? t('collab.badgeConnected')
                  : t('collab.badgeDisconnected');
            } else if (sharingScenes[scene.id]?.length) {
              color = '#60a5fa';
              title = t('collab.badgeSharing');
            } else return null;
            return (
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke={color}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ flexShrink: 0, marginRight: 3 }}
              >
                <title>{title}</title>
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            );
          })()}
          {/* Per-scene add-node button — routes to the bottom-dock Create
              palette and flashes it as a hint, rather than opening its own
              menu. The palette adds to whichever scene is active. */}
          <button
            className="vs-scene-add-node sg-ib"
            title={t('nodes.addNodeTitle')}
            aria-label={t('nodes.addNodeTitle')}
            style={{ fontSize: 16 }}
            onClick={(e) => {
              e.stopPropagation();
              setActiveScene(scene.id);
              setSceneSelected(true);
              selectNode(null);
              setDockTab('scene');
              flashBottomTab('create');
            }}
          >
            +
          </button>
          {/* More: Delete scene (Remove for a scene mounted from a peer).
              The right-click menu keeps everything else (decision 30). */}
          <MenuButton
            className="vs-scene-more"
            label={t('scenes.more')}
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
                    {scene.mount
                      ? t('scenes.removeMounted')
                      : t('nodes.deleteScene')}
                  </span>
                ),
                danger: true,
                className: 'vs-scene-delete',
                onClick: () => void handleDeleteScene(scene),
              },
            ]}
          />
        </div>

        {/* Scene-level clips + graphs (owned by the scene node itself), merged
            into one section to match a node's. */}
        {isSelected && (
          <MergedSections
            nodeId={scene.id}
            isCamera={false}
            include={{ behaviors: false, effects: false }}
          />
        )}

        {/* Scene's root nodes */}
        {!isCollapsed &&
          (rootNodes.length === 0 ? (
            <div
              style={{
                color: '#444',
                fontSize: 11,
                padding: '4px 0 4px 30px',
                fontStyle: 'italic',
              }}
            >
              {t('scenes.emptyScene')}
            </div>
          ) : (
            rootNodes.map((n) => renderNode(n, 1))
          ))}
      </div>
    );
  };

  const tabStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    padding: '7px 0',
    fontSize: 11,
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.5,
    color: active ? '#e0e0e0' : '#555',
    background: 'none',
    border: 'none',
    borderBottom: active ? '2px solid #4a90d9' : '2px solid transparent',
    cursor: 'pointer',
  });

  return (
    <div
      style={{
        width: 240,
        flexShrink: 0,
        background: '#141414',
        borderRight: '1px solid #2a2a2a',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'system-ui, sans-serif',
        overflow: 'hidden',
      }}
    >
      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid #2a2a2a',
          flexShrink: 0,
        }}
      >
        <button
          className="vs-tab-stage"
          style={tabStyle(dockTab === 'scene')}
          onClick={() => setDockTab('scene')}
        >
          {t('tabs.stage')}
        </button>
        <button
          className="vs-tab-compose"
          style={tabStyle(dockTab === 'compose')}
          onClick={() => setDockTab('compose')}
          title={t('tabs.compose')}
        >
          {t('tabs.compose')}
        </button>
        <button
          className="vs-tab-logic"
          style={tabStyle(dockTab === 'graphs')}
          onClick={() => setDockTab('graphs')}
        >
          {t('tabs.logic')}
        </button>
        <button
          className="vs-tab-actions"
          style={tabStyle(dockTab === 'actions')}
          onClick={() => setDockTab('actions')}
          title={t('tabs.actions')}
        >
          {t('tabs.actions')}
        </button>
      </div>

      {dockTab === 'graphs' && <LogicListPanel />}
      {dockTab === 'actions' && <ActionsPanel />}
      {dockTab === 'compose' && <ComposeTree />}

      {dockTab === 'scene' && (
        <>
          {/* Scenes header */}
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
              {t('scenes.header')}
              <HelpButton
                topic="scene"
                anchor="nodes"
                tip={t('help.sceneNodes')}
                size={12}
              />
            </span>
            <button
              style={{
                background: '#2563eb',
                border: 'none',
                color: '#fff',
                borderRadius: 4,
                padding: '2px 8px',
                cursor: 'pointer',
                fontSize: 11,
                fontWeight: 500,
              }}
              className="vs-add-scene"
              onClick={handleNewScene}
              title={t('scenes.newButton_title')}
            >
              {t('scenes.newButton')}
            </button>
          </div>

          {/* Scene roots */}
          <div
            ref={treeRef}
            tabIndex={-1}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '4px 0',
              outline: 'none',
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropOnRoot}
            onKeyDown={(e) => {
              const target = e.target as HTMLElement;
              if (target.closest('input, textarea, [contenteditable="true"]'))
                return;
              if (e.key === 'Escape' && (selectedNodeIds?.length ?? 0) > 0) {
                e.stopPropagation();
                useSelectionStore.getState().clearSelection('scene_node');
              } else if (
                (e.ctrlKey || e.metaKey) &&
                e.key.toLowerCase() === 'a'
              ) {
                // All shown objects of the active scene.
                e.preventDefault();
                const inScene = new Set(
                  nodes
                    .filter((n) => n.rootSceneNodeId === activeRoot)
                    .map((n) => n.id)
                );
                useSelectionStore.getState().setSelection(
                  'scene_node',
                  rowOrder().filter((id) => inScene.has(id))
                );
                setSceneSelected(false);
              }
            }}
          >
            {scenes.length === 0 ? (
              <div
                style={{
                  color: '#555',
                  fontSize: 12,
                  padding: '12px',
                  textAlign: 'center',
                }}
              >
                {t('scenes.empty')}
              </div>
            ) : (
              scenes.map((scene) => renderSceneRoot(scene))
            )}
          </div>

          {/* Context menu */}
          {ctxMenu &&
          (selectedNodeIds?.length ?? 0) > 1 &&
          selectedNodeIds!.includes(ctxMenu.nodeId) ? (
            // Several selected: only what acts on all of them (user
            // decision 2026-12-17).
            <ContextMenu
              x={ctxMenu.x}
              y={ctxMenu.y}
              onClose={() => setCtxMenu(null)}
              items={[
                {
                  kind: 'item',
                  label: t('nodes.multi.ctxCopy', {
                    count: selectedNodeIds!.length,
                  }),
                  shortcut: t('common:shortcuts.copy'),
                  onClick: () => void handleCopyNodes(selectedNodeIds!),
                },
                {
                  kind: 'item',
                  label: t('nodes.multi.ctxDuplicate', {
                    count: selectedNodeIds!.length,
                  }),
                  shortcut: t('common:shortcuts.duplicate'),
                  onClick: () =>
                    void duplicateElements('scene_node', selectedNodeIds!),
                },
                { kind: 'divider' },
                selectionLockItem(t, selectedNodeIds!),
                { kind: 'divider' },
                {
                  kind: 'item',
                  label: t('nodes.multi.ctxDelete', {
                    count: selectedNodeIds!.length,
                  }),
                  shortcut: t('common:shortcuts.delete'),
                  danger: true,
                  className: 'vs-node-ctx-delete',
                  onClick: () => void deleteSceneNodes(selectedNodeIds!),
                },
              ]}
            />
          ) : (
            ctxMenu && (
              <SceneNodeContextMenu
                menu={ctxMenu}
                nodes={nodes}
                onClose={() => setCtxMenu(null)}
                onAddChild={(parentId, type) => handleAdd(type, parentId)}
                onReparent={(id, newParentId) =>
                  handleReparent(id, newParentId)
                }
                onUnparent={(id) => handleReparent(id, null, null)}
                onDelete={handleDelete}
                onCopy={(id) => void handleCopyNode(id)}
                onPasteNode={(parentId) =>
                  void handlePasteNodeAsChild(parentId, null)
                }
                onPasteOntoBone={(avatarId) =>
                  // The map opens under the avatar's row (the one clicked).
                  setBodyMap({ nodeId: avatarId, mode: 'paste' })
                }
                onPasteLogic={(id) => void handlePasteLogicAtNode(id)}
                canPasteNode={canPasteSceneNodeClipboard}
                canPasteOntoBone={(() => {
                  const n = nodes.find((x) => x.id === ctxMenu.nodeId);
                  return !!n && !!bonesOf(n);
                })()}
                canPasteLogic={canPasteLogicClipboard}
                componentsOpen={expandedBehaviors.has(ctxMenu.nodeId)}
                onToggleComponents={toggleBehaviors}
              />
            )
          )}
          {sceneCtxMenu && (
            <SceneContextMenu
              sceneId={sceneCtxMenu.sceneId}
              x={sceneCtxMenu.x}
              y={sceneCtxMenu.y}
              onClose={() => setSceneCtxMenu(null)}
              onRename={() =>
                startRename(renameKey.scene(sceneCtxMenu.sceneId))
              }
              onAddNode={(type) =>
                void handleAdd(type, null, sceneCtxMenu.sceneId)
              }
              onPasteNode={() =>
                void handlePasteNodeAsChild(null, null, sceneCtxMenu.sceneId)
              }
              onPasteLogic={() =>
                void handlePasteLogicAtNode(sceneCtxMenu.sceneId)
              }
              canPasteNode={canPasteSceneNodeClipboard}
              canPasteLogic={canPasteLogicClipboard}
            />
          )}
        </>
      )}
    </div>
  );
}
