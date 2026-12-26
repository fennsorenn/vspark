import { useState, useRef, useEffect, useMemo } from 'react';
import { notifyError } from '../../lib/notify';
import {
  commitBehaviorCreate,
  commitBehaviorPatch,
} from '../../mesh/behaviorWrites';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { commitEffectCreate, commitEffectPatch } from '../../mesh/effectWrites';
import { commitClipCreate } from '../../mesh/clipWrites';
import {
  commitLogicCreate,
  commitLogicPaste,
  commitLogicPatch,
  commitLogicPath,
} from '../../mesh/logicWrites';
import { useEditorStore } from '../../store/editorStore';
import { api } from '../../api/client';
import type { StageObject, Behavior } from '../../store/editorStore';
import { newBehaviorId } from '../../store/editorStore';
import { CAMERA_EFFECT_KINDS } from '../../store/editorStore';
import {
  commitNodeDelete,
  commitNodeDeleteKeepChildren,
  commitNodePatch,
  commitSceneCreate,
  commitSceneDelete,
} from '../../mesh/writes';
import { ComposeTree } from './ComposeTree';
import { ActionsPanel } from './actions/ActionsPanel';
import { ClipsSection } from './ClipsSection';
import { LogicSection } from './LogicSection';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { HelpButton } from '../../help/HelpButton';
import { useConnectionsStore } from '../../store/connectionsStore';
import { isWritableRemoteNode as isWritableRemote } from '../../sync/remoteEdit';
import {
  getObjectGrantees,
  shareObject,
  shareCollabScene,
  getCollabScenes,
} from '../../api/client';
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
  Bone,
  Settings2,
  Sparkle,
  Hexagon,
  Trash2,
  Eye,
  EyeOff,
  Check,
  Square,
  SquareCheck,
  Clapperboard,
  ExternalLink,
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
  const behaviorKinds = useEditorStore((s) => s.behaviorKinds);
  const nodeKind = useSceneNode(nodeId)?.kind ?? '';
  const selectTrackClip = useEditorStore((s) => s.selectTrackClip);
  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
  const setBottomTab = useEditorStore((s) => s.setBottomTab);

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
            label: ct.label,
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
          label: ek.label,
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

// ---------- Context menu ----------
interface CtxMenu {
  nodeId: string;
  x: number;
  y: number;
}

/** The "Share with ▶" item + its fly-out, reused by the object menu
 *  (`shareKind: 'object'`) and the scene menu (`shareKind: 'scene'`). Owns its
 *  grantee list + the "Allow editing" toggle; the parent owns the open state so
 *  it can keep sibling submenus mutually exclusive. `entityId` is the
 *  scene_node id being shared (an object root or a scene root — the backend
 *  treats both as a read/write grant on that node + its subtree). */
function ShareWithMenuItem({
  entityId,
  shareKind,
  itemStyle,
  open,
  onOpen,
}: {
  entityId: string;
  shareKind: 'object' | 'scene';
  itemStyle: React.CSSProperties;
  open: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation('sceneGraph');
  const connectedIds = useConnectionsStore((s) => s.connectedIds);
  const nameById = useConnectionsStore((s) => s.nameById);
  const [grantees, setGrantees] = useState<string[]>([]);
  /** When set, sharing also grants edit (update/create/delete) rights. */
  const [shareWithEdit, setShareWithEdit] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void getObjectGrantees(entityId)
      .then((g) => alive && setGrantees(g))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, entityId]);

  // Share only — clicking an already-shared peer is a no-op. Un-sharing lives in
  // the Connections window ("Shared by you" section), not here. A scene share is
  // collaborative (the collab endpoint); an object share is a read-only projection.
  const share = async (granteePeerId: string) => {
    if (grantees.includes(granteePeerId)) return;
    try {
      if (shareKind === 'scene') {
        await shareCollabScene(entityId, granteePeerId);
      } else {
        await shareObject(entityId, granteePeerId, shareKind, shareWithEdit);
      }
      setGrantees((g) => [...g, granteePeerId]);
      // Refresh the Connections window's "Shared by you" list: it stays mounted
      // and only refetches on a revision change (peer events don't fire on a
      // local share), so without this a freshly shared scene/object wouldn't
      // appear there until the next peer event or reload.
      useConnectionsStore.getState().bumpRevision();
    } catch {
      /* ignore */
    }
  };

  const hover = (e: React.MouseEvent<HTMLDivElement>, on: boolean) =>
    ((e.currentTarget as HTMLDivElement).style.background = on
      ? '#2a2a2a'
      : 'transparent');

  return (
    <div
      style={itemStyle}
      onMouseEnter={(e) => {
        hover(e, true);
        onOpen();
      }}
      onMouseLeave={(e) => hover(e, false)}
    >
      <span>{t('context.shareWith')}</span>
      <span style={{ color: '#666' }}>▶</span>
      {open && (
        <div
          style={{
            position: 'absolute',
            left: '100%',
            top: 0,
            background: '#1e1e1e',
            border: '1px solid #3a3a3a',
            borderRadius: 6,
            minWidth: 180,
            maxHeight: 280,
            overflowY: 'auto',
            boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
          }}
        >
          {connectedIds.length === 0 && (
            <div style={{ ...itemStyle, color: '#888', cursor: 'default' }}>
              {t('context.shareNobody')}
            </div>
          )}
          {connectedIds.length > 0 && (
            <div
              style={{
                ...itemStyle,
                borderBottom: '1px solid #3a3a3a',
                color: shareWithEdit ? '#4ade80' : '#aaa',
              }}
              onClick={() => setShareWithEdit((v) => !v)}
              title={t('context.shareCanEditHint')}
            >
              <span>{t('context.shareCanEdit')}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                {shareWithEdit ? (
                  <SquareCheck size={14} />
                ) : (
                  <Square size={14} />
                )}
              </span>
            </div>
          )}
          {connectedIds.length > 0 && (
            <div
              style={itemStyle}
              onMouseEnter={(e) => hover(e, true)}
              onMouseLeave={(e) => hover(e, false)}
              onClick={() => void share('*')}
            >
              <span>{t('context.shareEveryone')}</span>
              <span
                style={{
                  color: '#4ade80',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                {grantees.includes('*') ? <Check size={14} /> : null}
              </span>
            </div>
          )}
          {connectedIds.map((peerId) => (
            <div
              key={peerId}
              style={itemStyle}
              onMouseEnter={(e) => hover(e, true)}
              onMouseLeave={(e) => hover(e, false)}
              onClick={() => void share(peerId)}
            >
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {nameById[peerId] || peerId.slice(0, 12)}
              </span>
              <span
                style={{
                  color: '#4ade80',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                {grantees.includes(peerId) ? <Check size={14} /> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Right-click menu for a *scene* root row — currently just sharing the whole
 *  scene with connected peers (the backend treats a scene share as a grant on
 *  the scene node + its subtree, same as an object). */
function SceneContextMenu({
  sceneId,
  x,
  y,
  onClose,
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
  onAddNode: (type: (typeof NODE_TYPES)[number]) => void;
  onPasteNode: () => void;
  onPasteLogic: () => void;
  canPasteNode: boolean;
  canPasteLogic: boolean;
}) {
  const { t } = useTranslation('sceneGraph');
  const mpEnabled = useConnectionsStore((s) => s.enabled);
  const [showShare, setShowShare] = useState(false);
  const [showAddNode, setShowAddNode] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  const itemStyle: React.CSSProperties = {
    padding: '7px 14px',
    fontSize: 13,
    color: '#e0e0e0',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    userSelect: 'none',
  };

  return (
    <div
      ref={ref}
      style={{
        position: 'fixed',
        top: y,
        left: x,
        background: '#1e1e1e',
        border: '1px solid #3a3a3a',
        borderRadius: 6,
        zIndex: 9999,
        minWidth: 180,
        boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
        fontFamily: 'system-ui, sans-serif',
        // fly-out submenu escapes to the right; must not be clipped.
        overflow: 'visible',
      }}
    >
      {/* Add node submenu — create a node at the scene's top level. */}
      <div
        style={itemStyle}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLDivElement).style.background = '#2a2a2a';
          setShowAddNode(true);
          setShowShare(false);
        }}
        onMouseLeave={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = 'transparent')
        }
      >
        <span>{t('context.addNode')}</span>
        <span style={{ color: '#666' }}>▶</span>
        {showAddNode && (
          <div
            style={{
              position: 'absolute',
              left: '100%',
              top: 0,
              background: '#1e1e1e',
              border: '1px solid #3a3a3a',
              borderRadius: 6,
              minWidth: 160,
              maxHeight: 320,
              overflowY: 'auto',
              boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
            }}
          >
            {NODE_TYPES.map((def) => (
              <div
                key={def.i18nKey}
                style={itemStyle}
                onMouseEnter={(e) =>
                  ((e.currentTarget as HTMLDivElement).style.background =
                    '#2a2a2a')
                }
                onMouseLeave={(e) =>
                  ((e.currentTarget as HTMLDivElement).style.background =
                    'transparent')
                }
                onClick={() => {
                  onAddNode(def);
                  onClose();
                }}
              >
                <KindIcon kind={def.kind} size={13} />{' '}
                {t(`kinds:node.${def.i18nKey}`, { defaultValue: def.label })}
              </div>
            ))}
          </div>
        )}
      </div>

      {canPasteNode && (
        <div
          style={itemStyle}
          onMouseEnter={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
          }
          onMouseLeave={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background =
              'transparent')
          }
          onClick={() => {
            onPasteNode();
            onClose();
          }}
        >
          {t('context.pasteNodeAtRoot')}
        </div>
      )}

      {canPasteLogic && (
        <div
          style={itemStyle}
          onMouseEnter={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
          }
          onMouseLeave={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background =
              'transparent')
          }
          onClick={() => {
            onPasteLogic();
            onClose();
          }}
        >
          {t('context.pasteLogicHere')}
        </div>
      )}

      <div style={{ height: 1, background: '#2a2a2a', margin: '3px 0' }} />

      {mpEnabled ? (
        <ShareWithMenuItem
          entityId={sceneId}
          shareKind="scene"
          itemStyle={itemStyle}
          open={showShare}
          onOpen={() => {
            setShowShare(true);
            setShowAddNode(false);
          }}
        />
      ) : (
        <div style={{ ...itemStyle, color: '#888', cursor: 'default' }}>
          {t('context.shareDisabled')}
        </div>
      )}
    </div>
  );
}

/** Scene-tree-specific right-click menu. Older than the generic
 *  ContextMenu in ./ContextMenu.tsx; renamed away from `ContextMenu` so
 *  the two don't collide. Worth eventually rewriting on top of the
 *  generic one once we settle the submenu-by-hover pattern there. */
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
  onPasteLogic,
  canPasteNode,
  canPasteLogic,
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
  onPasteLogic: (nodeId: string) => void;
  canPasteNode: boolean;
  canPasteLogic: boolean;
}) {
  const { t } = useTranslation('sceneGraph');
  const node = nodes.find((n) => n.id === menu.nodeId)!;
  const [showAddChild, setShowAddChild] = useState(false);
  const [showMoveInto, setShowMoveInto] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Sharing is offered (the ShareWithMenuItem) only when multiplayer is on and
  // this is a local, shareable node (not a projected remote object).
  const mpEnabled = useConnectionsStore((s) => s.enabled);
  const canShare = mpEnabled && !node.remote && node.kind !== 'remote_object';

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  const menuStyle: React.CSSProperties = {
    position: 'fixed',
    top: menu.y,
    left: menu.x,
    background: '#1e1e1e',
    border: '1px solid #3a3a3a',
    borderRadius: 6,
    zIndex: 9999,
    minWidth: 180,
    boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
    fontFamily: 'system-ui, sans-serif',
    // NB: must stay `visible` — the Add Child / Move Into / Share with fly-out
    // submenus are positioned at `left: 100%`, so `hidden` would clip them away.
    overflow: 'visible',
  };

  const itemStyle: React.CSSProperties = {
    padding: '7px 14px',
    fontSize: 13,
    color: '#e0e0e0',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    userSelect: 'none',
  };

  const dividerStyle: React.CSSProperties = {
    height: 1,
    background: '#2a2a2a',
    margin: '3px 0',
  };

  return (
    <div ref={ref} style={menuStyle}>
      {/* Add Child submenu */}
      <div
        style={itemStyle}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLDivElement).style.background = '#2a2a2a';
          setShowAddChild(true);
          setShowMoveInto(false);
        }}
        onMouseLeave={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = 'transparent')
        }
      >
        <span>{t('context.addChild')}</span>
        <span style={{ color: '#666' }}>▶</span>
        {showAddChild && (
          <div
            style={{
              position: 'absolute',
              left: '100%',
              top: 0,
              background: '#1e1e1e',
              border: '1px solid #3a3a3a',
              borderRadius: 6,
              minWidth: 160,
              boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
              overflow: 'hidden',
            }}
          >
            {NODE_TYPES.map((def) => (
              <div
                key={def.i18nKey}
                style={itemStyle}
                onMouseEnter={(e) =>
                  ((e.currentTarget as HTMLDivElement).style.background =
                    '#2a2a2a')
                }
                onMouseLeave={(e) =>
                  ((e.currentTarget as HTMLDivElement).style.background =
                    'transparent')
                }
                onClick={() => {
                  onAddChild(menu.nodeId, def);
                  onClose();
                }}
              >
                <KindIcon kind={def.kind} size={13} />{' '}
                {t(`kinds:node.${def.i18nKey}`, { defaultValue: def.label })}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Move Into submenu */}
      <div
        style={itemStyle}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLDivElement).style.background = '#2a2a2a';
          setShowMoveInto(true);
          setShowAddChild(false);
        }}
        onMouseLeave={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = 'transparent')
        }
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {t('context.moveInto')}
          <HelpButton
            topic="scene"
            anchor="hierarchy"
            tip={t('help.hierarchy')}
            size={11}
          />
        </span>
        <span style={{ color: '#666' }}>▶</span>
        {showMoveInto && (
          <div
            style={{
              position: 'absolute',
              left: '100%',
              top: 32,
              background: '#1e1e1e',
              border: '1px solid #3a3a3a',
              borderRadius: 6,
              minWidth: 180,
              maxHeight: 240,
              overflowY: 'auto',
              boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
            }}
          >
            {nodes
              .filter((n) => n.id !== menu.nodeId && n.id !== node.parentId)
              .map((n) => (
                <div
                  key={n.id}
                  style={itemStyle}
                  onMouseEnter={(e) =>
                    ((e.currentTarget as HTMLDivElement).style.background =
                      '#2a2a2a')
                  }
                  onMouseLeave={(e) =>
                    ((e.currentTarget as HTMLDivElement).style.background =
                      'transparent')
                  }
                  onClick={() => {
                    onReparent(menu.nodeId, n.id);
                    onClose();
                  }}
                >
                  <KindIcon kind={n.kind} size={13} /> {n.name}
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Share with (multiplayer) submenu */}
      {canShare && (
        <ShareWithMenuItem
          entityId={menu.nodeId}
          shareKind="object"
          itemStyle={itemStyle}
          open={showShare}
          onOpen={() => {
            setShowShare(true);
            setShowAddChild(false);
            setShowMoveInto(false);
          }}
        />
      )}

      {node.parentId && (
        <div
          style={itemStyle}
          onMouseEnter={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
          }
          onMouseLeave={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background =
              'transparent')
          }
          onClick={() => {
            onUnparent(menu.nodeId);
            onClose();
          }}
        >
          {t('context.unparent')}
        </div>
      )}

      {isCompositeRoot('scene_node', menu.nodeId) && (
        <div
          className="vs-node-ctx-dissolve"
          style={itemStyle}
          onMouseEnter={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
          }
          onMouseLeave={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background =
              'transparent')
          }
          onClick={() => {
            dissolveComposite('scene_node', menu.nodeId);
            onClose();
          }}
        >
          {t('composites:dissolve')}
        </div>
      )}

      <div style={dividerStyle} />

      <div
        style={itemStyle}
        onMouseEnter={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
        }
        onMouseLeave={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = 'transparent')
        }
        onClick={() => {
          onCopy(menu.nodeId);
          onClose();
        }}
      >
        {t('context.copyNode')}
      </div>

      <div
        className="vs-node-ctx-duplicate"
        style={itemStyle}
        onMouseEnter={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
        }
        onMouseLeave={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = 'transparent')
        }
        onClick={() => {
          void duplicateElements('scene_node', [menu.nodeId]);
          onClose();
        }}
      >
        {t('context.duplicateNode')}
      </div>

      {canPasteNode && (
        <div
          style={itemStyle}
          onMouseEnter={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
          }
          onMouseLeave={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background =
              'transparent')
          }
          onClick={() => {
            onPasteNode(menu.nodeId);
            onClose();
          }}
        >
          {t('context.pasteNodeAsChild')}
        </div>
      )}

      {canPasteLogic && (
        <div
          style={itemStyle}
          onMouseEnter={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
          }
          onMouseLeave={(e) =>
            ((e.currentTarget as HTMLDivElement).style.background =
              'transparent')
          }
          onClick={() => {
            onPasteLogic(menu.nodeId);
            onClose();
          }}
        >
          {t('context.pasteLogicHere')}
        </div>
      )}

      <div style={dividerStyle} />

      <div
        style={{ ...itemStyle, color: '#e05555' }}
        onMouseEnter={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = '#2a2a2a')
        }
        onMouseLeave={(e) =>
          ((e.currentTarget as HTMLDivElement).style.background = 'transparent')
        }
        onClick={() => {
          onDelete(menu.nodeId);
          onClose();
        }}
      >
        {t('context.delete')}
      </div>
    </div>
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
  const selectedBehaviorId = useEditorStore((s) => s.selectedBehaviorId);
  const selectBehavior = useEditorStore((s) => s.selectBehavior);
  const receiverStatus = useTrackingStatuses();
  const behaviorKinds = useEditorStore((s) => s.behaviorKinds);
  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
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
        // The UDP receivers (VMC 3D, VMC 2D, iFacialMocap, Learned Tracking —
        // its runtime sends VMC) have a connection dot; every tracking source
        // also has a tracking dot (MediaPipe is browser-driven, so it has no
        // connection concept).
        // A lipsync behavior capturing server-side (PipeWire) has a connection
        // dot too (audio arriving), but no tracking dot.
        const lipsyncCapture =
          comp.kind === 'lipsync_processor' &&
          (comp.config as { inputMode?: string }).inputMode === 'pipewire';
        const isReceiver =
          comp.kind === 'vmc_receiver' ||
          comp.kind === 'vmc_receiver_2d' ||
          comp.kind === 'ifacialmocap_receiver' ||
          comp.kind === 'learned_tracker';
        const hasConnection = isReceiver || lipsyncCapture;
        const hasTracking = isReceiver || comp.kind === 'mediapipe_tracker';
        const isConnected =
          hasConnection && receiverStatus[comp.id]?.connected === true;
        const isTracking =
          hasTracking && receiverStatus[comp.id]?.tracking === true;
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
              {ct?.label ?? comp.kind}
            </span>
            {hasConnection && (
              <span
                title={
                  lipsyncCapture
                    ? isConnected
                      ? t('lipsync.audioArriving')
                      : t('lipsync.noAudio')
                    : isConnected
                      ? t('vmc.clientConnected')
                      : t('vmc.noClient')
                }
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  flexShrink: 0,
                  background: isConnected ? '#4ade80' : '#444',
                  boxShadow: isConnected ? '0 0 4px #4ade80' : 'none',
                }}
              />
            )}
            {hasTracking && (
              <span
                title={
                  hasConnection && !isConnected
                    ? t('vmc.notConnected')
                    : isTracking
                      ? t('vmc.trackingActive')
                      : t('vmc.trackingLost')
                }
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  flexShrink: 0,
                  background:
                    hasConnection && !isConnected
                      ? '#444'
                      : isTracking
                        ? '#facc15'
                        : '#555',
                  boxShadow: isTracking ? '0 0 4px #facc15' : 'none',
                }}
              />
            )}
            <button
              title={
                comp.enabled ? t('behaviors.disable') : t('behaviors.enable')
              }
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: comp.enabled ? '#4a9' : '#555',
                fontSize: 13,
                padding: '0 2px',
                lineHeight: 1,
              }}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleEnabled(comp);
              }}
            >
              {comp.enabled ? '●' : '○'}
            </button>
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
                      <div style={{ fontWeight: 500 }}>{ct.label}</div>
                      <div
                        style={{ fontSize: 10, color: '#666', marginTop: 1 }}
                      >
                        {ct.description}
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
  const selectedEffect = useEditorStore((s) => s.selectedEffect);
  const selectEffect = useEditorStore((s) => s.selectEffect);
  const clearSelectedEffect = useEditorStore((s) => s.clearSelectedEffect);
  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
  const canPasteEffect =
    clipboardItems(clipboardPayload, 'camera-effect').length > 0;
  // Several effects, also across cameras (multi-select step 9).
  const effectOrder = useMemo(() => effects.map((e) => e.id), [effects]);
  const effectSel = useComponentSelection('camera_effect', effectOrder);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    effect: import('../../store/editorStore').CameraEffectRecord;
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
    effect: import('../../store/editorStore').CameraEffectRecord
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
            <button
              title={
                effect.enabled ? t('effects.disable') : t('effects.enable')
              }
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: effect.enabled ? '#4a9' : '#555',
                fontSize: 13,
                padding: '0 2px',
                lineHeight: 1,
              }}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleEnabled(effect);
              }}
            >
              {effect.enabled ? '●' : '○'}
            </button>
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

const formatBoneName = (name: string) =>
  name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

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
  useCameraEffects,
  useLogicRecords,
  useNodeBehaviors,
  useTrackClips,
  useTrackingStatuses,
} from '../../mesh/hooks';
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
import { useAssets } from '../../mesh/assets';

function LogicListPanel() {
  const { t } = useTranslation('sceneGraph');
  const { projectId } = useParams<{ projectId: string }>();
  const prompt = usePrompt();
  const { activeLogicId, setActiveLogic } = useEditorStore();
  const [behaviorLogic, setBehaviorLogic] = useState<GraphDescriptor[]>([]);
  const [scopedLogicOpen, setScopedLogicOpen] = useState(true);
  const [actionLogicOpen, setActionLogicOpen] = useState(true);
  const [behaviorLogicOpen, setBehaviorLogicOpen] = useState(false);
  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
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

  const handleRename = async (g: LogicRecord) => {
    const name = await prompt({
      title: t('logic.promptRename'),
      defaultValue: g.name,
      confirmLabel: t('common:actions.rename'),
    });
    if (!name?.trim() || name.trim() === g.name) return;
    commitLogicPath(g.id, 'name', name.trim());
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
        } else if (e.key === 'Delete' && ids.length) {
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
                <div
                  style={{
                    fontWeight: 500,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {g.name}
                </div>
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
                  <div
                    style={{
                      fontWeight: 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {g.name}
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
          items={logicSel.menuFor(
            ctxMenu.graph.id,
            ctxMenu.graph.ownerKind === 'project'
              ? [
                  {
                    kind: 'item',
                    label: t('logic.ctxRename'),
                    onClick: () => handleRename(ctxMenu.graph),
                  },
                ]
              : []
          )}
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
  const {
    activeSceneId,
    selectedNodeId,
    selectNode,
    vrmBonesByNode,
    setHoveredBone,
    boneListExpanded,
    setBoneListExpanded,
    previewEffectsCamera,
    setPreviewEffectsCamera,
    sceneSelected,
    setSceneSelected,
  } = useEditorStore();
  const assets = useAssets();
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
  const selectedNodeIds = useEditorStore((s) => s.selections.scene_node?.ids);
  const treeRef = useRef<HTMLDivElement>(null);
  const rowOrder = () =>
    Array.from(
      treeRef.current?.querySelectorAll<HTMLElement>('.vs-node-row') ?? []
    )
      .map((el) => el.dataset.attachId ?? '')
      .filter(Boolean);
  const dragMany = useRef<string[] | null>(null);
  const { deleteSceneNodes } = useDeleteElement();

  const dockTab = useEditorStore((s) => s.leftTab);
  const setDockTab = useEditorStore((s) => s.setLeftTab);
  const setActiveScene = useEditorStore((s) => s.setActiveScene);
  const flashBottomTab = useEditorStore((s) => s.flashBottomTab);
  const requestFocusName = useEditorStore((s) => s.requestFocusName);
  const clipboardPayload = useEditorStore((s) => s.clipboardPayload);
  const setClipboard = useEditorStore((s) => s.setClipboard);
  const canPasteSceneNodeClipboard = clipboardPayload?.kind === 'scene-node';
  const canPasteLogicClipboard =
    clipboardItems(clipboardPayload, 'graph').length > 0;
  // Collapsed scene roots (scene id set).
  const [collapsedScenes, setCollapsedScenes] = useState<Set<string>>(
    new Set()
  );
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());
  const [collapsedBones, setCollapsedBones] = useState<Set<string>>(new Set()); // key: `${nodeId}:${boneName}`
  const [expandedBehaviors, setExpandedBehaviors] = useState<Set<string>>(
    new Set()
  );
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null);
  const [sceneCtxMenu, setSceneCtxMenu] = useState<{
    sceneId: string;
    x: number;
    y: number;
  } | null>(null);
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);
  const [dragOverBone, setDragOverBone] = useState<{
    nodeId: string;
    bone: string;
  } | null>(null);
  const [dragOverNodeId, setDragOverNodeId] = useState<string | null>(null);
  // Which band of the hovered row the drag is over: `before`/`after` place the
  // dragged node as a *sibling* at that position, `inside` nests it as a child.
  const [dragOverZone, setDragOverZone] = useState<DropZone | null>(null);

  const toggleBones = (id: string) =>
    setBoneListExpanded(id, !(boneListExpanded[id] ?? false));

  // Bone names pre-extracted into asset metadata at upload, keyed by file path.
  // Lets the bone affordance show for any avatar with a model — even one in a
  // non-active scene or whose VRM the viewport hasn't loaded yet — without
  // waiting on the live `vrmBonesByNode` side-effect. Live bones (when present)
  // still win, since they're the exact set for the loaded instance.
  const bonesByFilePath = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of assets) {
      const bones = a.metadata?.bones;
      if (bones && bones.length) m.set(a.url, bones);
    }
    return m;
  }, [assets]);

  const sceneNodes = nodes.filter((n) => n.rootSceneNodeId === activeRoot);

  const toggleCollapse = (id: string) =>
    setCollapsedNodes((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const toggleBoneCollapse = (key: string) =>
    setCollapsedBones((s) => {
      const n = new Set(s);
      n.has(key) ? n.delete(key) : n.add(key);
      return n;
    });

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
    const sel = useEditorStore.getState().selections.scene_node?.ids ?? [];
    if (sel.length > 1 && sel.includes(nodeId)) dragMany.current = sel;
    else {
      dragMany.current = null;
      if (!sel.includes(nodeId))
        useEditorStore.getState().select('scene_node', nodeId, 'replace');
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
        useEditorStore.getState().setSelection('scene_node', rootIds);
      else selectNode(rootId);
      setSceneSelected(false);
    } catch (err) {
      notifyError(t('nodes.failMove'), err);
    }
  };

  const handleDropOnBone = async (
    e: React.DragEvent,
    parentNodeId: string,
    boneName: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverBone(null);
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

  const renderNode = (node: StageObject, depth = 0) => {
    const isSelected =
      selectedNodeId === node.id || !!selectedNodeIds?.includes(node.id);
    const isHidden = node.hidden ?? false;
    // Projected (remote) inner nodes are hidden from the tree — only the opaque
    // remote_object container they live under is shown + editable. Exception
    // (Phase 6): a projected subtree the local user has *edit* rights on is shown
    // + selectable, so its nodes can be edited (commits route to the owner).
    const allChildren = nodes.filter(
      (n) => n.parentId === node.id && (!n.remote || isWritableRemote(n))
    );
    const bones =
      node.kind === 'avatar' || node.kind === 'model'
        ? (vrmBonesByNode[node.id] ??
          (node.filePath ? (bonesByFilePath.get(node.filePath) ?? null) : null))
        : null;
    const showBones = boneListExpanded[node.id] ?? false;

    // Split children: bone-attached vs unattached
    const attachedChildren = allChildren.filter((c) => c.boneAttachment);
    const freeChildren = allChildren.filter((c) => !c.boneAttachment);

    const hasVisibleChildren =
      freeChildren.length > 0 ||
      (bones && attachedChildren.length > 0) ||
      (bones && showBones && bones.length > 0);
    const isCollapsed = collapsedNodes.has(node.id);
    const showBehaviors = expandedBehaviors.has(node.id);
    const compCount = behaviors.filter(
      (c) =>
        c.nodeId === node.id &&
        !CAMERA_EFFECT_KINDS.some((k) => k.kind === c.kind)
    ).length;
    const NodeIco = NODE_KIND_ICON[node.kind] ?? NODE_KIND_FALLBACK;
    const isDragOver = dragOverNodeId === node.id;
    const dropZone = isDragOver ? dragOverZone : null;

    return (
      <div key={node.id}>
        {/* Node row */}
        <div
          className="vs-node-row"
          data-attach-kind="scene_node"
          data-attach-id={node.id}
          data-attach-name={node.name}
          draggable
          onDragStart={(e) => handleDragStart(e, node.id)}
          onDragEnd={() => {
            setDragNodeId(null);
            setDragOverNodeId(null);
            setDragOverZone(null);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect =
              e.ctrlKey || e.metaKey ? 'copy' : 'move';
            setDragOverNodeId(node.id);
            setDragOverZone(dropZoneFromEvent(e));
            setDragOverBone(null);
          }}
          onDragLeave={() => {
            setDragOverNodeId(null);
            setDragOverZone(null);
          }}
          onDrop={(e) => handleDropOnNode(e, node.id)}
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: `4px 8px 4px ${8 + depth * 16}px`,
            cursor: 'pointer',
            background: isSelected
              ? '#1a3a6a'
              : dropZone === 'inside'
                ? '#1a2a1a'
                : 'transparent',
            borderRadius: 4,
            margin: '1px 4px',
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
            useEditorStore
              .getState()
              .select('scene_node', node.id, selectModeOf(e), rowOrder());
            setSceneSelected(false);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            const sel = useEditorStore.getState().selections.scene_node?.ids;
            if (!sel?.includes(node.id))
              useEditorStore
                .getState()
                .select('scene_node', node.id, 'replace');
            setCtxMenu({ nodeId: node.id, x: e.clientX, y: e.clientY });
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
            }}
          >
            <NodeIco size={15} />
          </span>
          {/* Two-row body: name on top, action controls beneath. Keeping the
              actions on their own row stops them from crowding or being
              clipped by long node names. */}
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                overflow: 'hidden',
              }}
            >
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {node.name}
              </span>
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {/* Bones toggle — avatar/model only, shown once VRM is loaded.
                  Given a subtle border/background so it reads as a distinct,
                  discoverable control (it's the entry point for attaching
                  objects to bones) rather than blending into the icon row. */}
              {bones && (
                <button
                  title={showBones ? t('bones.collapse') : t('bones.expand')}
                  style={{
                    background: showBones ? '#16202e' : 'transparent',
                    border: `1px solid ${showBones ? '#2a4060' : '#3a3a3a'}`,
                    color: showBones ? '#8af' : '#9aa3b0',
                    cursor: 'pointer',
                    fontSize: 11,
                    padding: '1px 4px',
                    borderRadius: 3,
                    flexShrink: 0,
                    lineHeight: 1,
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleBones(node.id);
                  }}
                >
                  <Bone size={13} />
                </button>
              )}

              {/* Components toggle */}
              <button
                className="vs-node-components-toggle"
                title={
                  showBehaviors ? t('components.hide') : t('components.show')
                }
                style={{
                  background: 'none',
                  border: 'none',
                  color: showBehaviors
                    ? '#4a8'
                    : compCount > 0
                      ? '#666'
                      : '#333',
                  cursor: 'pointer',
                  fontSize: 11,
                  padding: '0 3px',
                  flexShrink: 0,
                  lineHeight: 1,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleBehaviors(node.id);
                }}
              >
                <Settings2 size={13} />
                {compCount > 0 ? (
                  <sup style={{ fontSize: 8 }}>{compCount}</sup>
                ) : null}
              </button>

              {/* Camera-only controls */}
              {node.kind === 'camera' && (
                <>
                  <button
                    title={
                      previewEffectsCamera === node.id
                        ? t('camera.previewDisable')
                        : t('camera.previewEnable')
                    }
                    style={{
                      background: 'none',
                      border: 'none',
                      color: previewEffectsCamera === node.id ? '#7ab' : '#444',
                      cursor: 'pointer',
                      fontSize: 11,
                      padding: '0 2px',
                      flexShrink: 0,
                      lineHeight: 1,
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewEffectsCamera(node.id);
                    }}
                  >
                    <Sparkle size={13} />
                  </button>
                  {projectId && (
                    <a
                      href={`/viewer/${projectId}/${node.id}`}
                      target="_blank"
                      rel="noreferrer"
                      title={t('camera.openViewer')}
                      style={{
                        color: '#555',
                        fontSize: 12,
                        padding: '0 2px',
                        flexShrink: 0,
                        lineHeight: 1,
                        textDecoration: 'none',
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ExternalLink size={12} />
                    </a>
                  )}
                </>
              )}

              {/* Visibility toggle */}
              <button
                className="vs-node-visibility"
                title={isHidden ? t('visibility.show') : t('visibility.hide')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: isHidden ? '#444' : '#666',
                  cursor: 'pointer',
                  padding: '0 2px',
                  fontSize: 12,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  commitNodePatch(node.id, { hidden: !isHidden });
                }}
              >
                {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>

              {/* Delete button */}
              <button
                className="vs-node-delete"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#555',
                  cursor: 'pointer',
                  padding: '0 2px',
                  fontSize: 14,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(node.id);
                }}
                title={t('nodes.deleteTitle')}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>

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

        {/* Children + bone rows (not collapsed) */}
        {!isCollapsed && (
          <>
            {/* Bone rows for skeletal nodes */}
            {bones &&
              (() => {
                const bonesWithChildren = bones.filter((b) =>
                  attachedChildren.some((c) => c.boneAttachment === b)
                );
                const emptyBones = bones.filter(
                  (b) => !attachedChildren.some((c) => c.boneAttachment === b)
                );
                const visibleBones = [
                  ...bonesWithChildren,
                  ...(showBones ? emptyBones : []),
                ];

                return visibleBones.map((boneName) => {
                  const boneKey = `${node.id}:${boneName}`;
                  const boneChildren = attachedChildren.filter(
                    (c) => c.boneAttachment === boneName
                  );
                  const hasBoneChildren = boneChildren.length > 0;
                  const isBoneCollapsed = collapsedBones.has(boneKey);
                  const isDragOverThis =
                    dragOverBone?.nodeId === node.id &&
                    dragOverBone.bone === boneName;

                  return (
                    <div key={boneKey}>
                      {/* Bone row */}
                      <div
                        onContextMenu={(e) => {
                          if (!canPasteSceneNodeClipboard) return;
                          e.preventDefault();
                          // Single-action prompt — full menu is overkill
                          // when "paste here" is the only meaningful action
                          // a bone can host.
                          void confirm({
                            message: t('bones.pasteConfirm', {
                              bone: formatBoneName(boneName),
                            }),
                          }).then((yes) => {
                            if (yes)
                              void handlePasteNodeAsChild(node.id, boneName);
                          });
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverBone({ nodeId: node.id, bone: boneName });
                          setDragOverNodeId(null);
                        }}
                        onDragLeave={() => setDragOverBone(null)}
                        onDrop={(e) => handleDropOnBone(e, node.id, boneName)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          padding: `3px 8px 3px ${8 + (depth + 1) * 16}px`,
                          fontSize: 11,
                          color: isDragOverThis ? '#8af' : '#556',
                          userSelect: 'none',
                          gap: 4,
                          background: isDragOverThis
                            ? '#1a2a3a'
                            : 'transparent',
                          borderRadius: 3,
                          margin: '1px 4px',
                          outline: isDragOverThis ? '1px dashed #4a8' : 'none',
                        }}
                        onMouseEnter={() => setHoveredBone(boneName)}
                        onMouseLeave={() => setHoveredBone(null)}
                      >
                        <span
                          style={{
                            width: 14,
                            flexShrink: 0,
                            color: '#444',
                            fontSize: 9,
                            textAlign: 'center',
                            visibility: hasBoneChildren ? 'visible' : 'hidden',
                            cursor: 'pointer',
                          }}
                          onClick={() => toggleBoneCollapse(boneKey)}
                        >
                          {isBoneCollapsed ? '▶' : '▼'}
                        </span>
                        <span
                          style={{
                            flexShrink: 0,
                            display: 'inline-flex',
                            alignItems: 'center',
                          }}
                        >
                          <Bone size={12} />
                        </span>
                        <span
                          style={{
                            flex: 1,
                            fontFamily: 'monospace',
                            fontSize: 10,
                          }}
                        >
                          {formatBoneName(boneName)}
                        </span>
                      </div>

                      {/* Bone's attached children */}
                      {!isBoneCollapsed &&
                        boneChildren.map((child) =>
                          renderNode(child, depth + 2)
                        )}
                    </div>
                  );
                });
              })()}

            {/* Free children (no bone attachment) */}
            {freeChildren.map((child) => renderNode(child, depth + 1))}
          </>
        )}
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
            className="vs-scene-add-node"
            title={t('nodes.addNodeTitle')}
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
          {/* Delete scene */}
          <button
            className="vs-scene-delete"
            title={t('nodes.deleteScene')}
            style={{
              background: 'none',
              border: 'none',
              color: '#555',
              cursor: 'pointer',
              padding: '0 2px',
              fontSize: 14,
              lineHeight: 1,
              flexShrink: 0,
            }}
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteScene(scene);
            }}
          >
            ×
          </button>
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
                useEditorStore.getState().clearSelection('scene_node');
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
                useEditorStore.getState().setSelection(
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
                  onClick: () => void handleCopyNodes(selectedNodeIds!),
                },
                {
                  kind: 'item',
                  label: t('nodes.multi.ctxDuplicate', {
                    count: selectedNodeIds!.length,
                  }),
                  onClick: () =>
                    void duplicateElements('scene_node', selectedNodeIds!),
                },
                { kind: 'divider' },
                {
                  kind: 'item',
                  label: t('nodes.multi.ctxDelete', {
                    count: selectedNodeIds!.length,
                  }),
                  danger: true,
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
                onPasteLogic={(id) => void handlePasteLogicAtNode(id)}
                canPasteNode={canPasteSceneNodeClipboard}
                canPasteLogic={canPasteLogicClipboard}
              />
            )
          )}
          {sceneCtxMenu && (
            <SceneContextMenu
              sceneId={sceneCtxMenu.sceneId}
              x={sceneCtxMenu.x}
              y={sceneCtxMenu.y}
              onClose={() => setSceneCtxMenu(null)}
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
