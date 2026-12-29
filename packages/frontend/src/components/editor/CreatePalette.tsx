import { useTranslation } from 'react-i18next';
import { notifyError } from '../../lib/notify';
import { useProjectStore } from '../../store/projectStore';
import { useSelectionStore } from '../../store/selectionStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useComposeViewStore } from '../../store/composeViewStore';
import {
  NODE_KIND_DEFS,
  LAYER_KIND_DEFS,
  createSceneNode,
  createLayer,
  nextNodeName,
  type NodeKindDef,
  type LayerKindDef,
} from './createKinds';
import { DND_CREATE_NODE, DND_CREATE_LAYER } from './dnd';
import { HelpButton } from '../../help/HelpButton';
import type { LucideIcon } from 'lucide-react';
import { useComposeScenes } from '../../mesh/compose';
import {
  COMPOSITE_DEFS,
  compositeLabelKey,
  placeComposite,
  type CompositeDef,
} from './composites/compositeModel';
import { CompositeTag } from './composites/CompositeTag';
import { useScenes } from '../../mesh/nodes';

const grid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
  gap: 8,
};

const tile: React.CSSProperties = {
  background: '#1e1e1e',
  border: '1px solid #2a2a2a',
  borderRadius: 6,
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
};

const tileButton: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  alignSelf: 'stretch',
  background: 'none',
  border: 'none',
  padding: '12px 10px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  color: '#e0e0e0',
  fontSize: 13,
  textAlign: 'left',
  font: 'inherit',
};

const hintStyle: React.CSSProperties = {
  color: '#555',
  fontSize: 12,
  textAlign: 'center',
  paddingTop: 12,
};

interface TileHelp {
  topic: string;
  anchor: string;
  tip: string;
}

/** A palette tile: a card holding the tile button (icon, label and, on its
 *  own line under the label, the composite tag) and, for kinds that have a
 *  help section, a ? inside the card on the right (DOCK-8). The ? can't sit
 *  inside the tile button, so the card is a div holding both. */
function Tile({
  icon: Icon,
  label,
  onClick,
  onDragStart,
  tileTitle,
  className,
  tag,
  help,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  onDragStart?: (e: React.DragEvent) => void;
  tileTitle: string;
  className?: string;
  /** Small marker under the label (the composite tag). */
  tag?: React.ReactNode;
  help?: TileHelp | null;
}) {
  return (
    <div
      style={tile}
      onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#2563eb')}
      onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#2a2a2a')}
    >
      <button
        className={className}
        style={tileButton}
        draggable={!!onDragStart}
        onDragStart={onDragStart}
        onClick={onClick}
        title={tileTitle}
      >
        <span
          style={{
            display: 'inline-flex',
            lineHeight: 1,
            flexShrink: 0,
            color: '#cfcfcf',
          }}
        >
          <Icon size={20} strokeWidth={1.75} />
        </span>
        <span
          style={{
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 3,
          }}
        >
          <span style={{ fontWeight: 500, lineHeight: 1.2 }}>{label}</span>
          {tag}
        </span>
      </button>
      {help && (
        <HelpButton
          topic={help.topic}
          anchor={help.anchor}
          tip={help.tip}
          size={13}
          style={{ marginRight: 8, flexShrink: 0 }}
        />
      )}
    </div>
  );
}

/** Bottom-dock "Create" tab. Shows node kinds while the left dock is on the
 *  Scene tree, or compose-layer kinds while it's on the Compose tree. Clicking
 *  a tile creates the entity with a deduplicated default name and selects it.
 *  Replaces the old per-scene "+" dropdowns. */
export function CreatePalette() {
  const { t } = useTranslation('sceneGraph');
  const leftTab = useLayoutStore((s) => s.leftTab);
  const activeSceneId = useProjectStore((s) => s.activeSceneId);
  const activeComposeSceneId = useComposeViewStore(
    (s) => s.activeComposeSceneId
  );
  const scenes = useScenes();
  const composeScenes = useComposeScenes();
  const selectNode = useSelectionStore((s) => s.selectNode);
  const setSceneSelected = useSelectionStore((s) => s.setSceneSelected);
  const requestFocusName = useLayoutStore((s) => s.requestFocusName);

  const composeMode = leftTab === 'compose';
  const projectId = useProjectStore((s) => s.projectId);
  const selectComposeLayer = useSelectionStore((s) => s.selectComposeLayer);

  const handleAddComposite = async (def: CompositeDef) => {
    if (!projectId) return;
    try {
      const rootId = await placeComposite(def, {
        projectId,
        sceneId: activeSceneId,
        composeSceneId: activeComposeSceneId,
      });
      if (def.rootRtype === 'compose_layer') selectComposeLayer(rootId);
      else {
        selectNode(rootId);
        setSceneSelected(false);
      }
    } catch (e) {
      notifyError(t('palette.failCreate'), e);
    }
  };

  const compositeTiles = (rtype: CompositeDef['rootRtype']) =>
    COMPOSITE_DEFS.filter((d) => d.rootRtype === rtype).map((def) => (
      <Tile
        key={def.type}
        className="vs-palette-composite"
        icon={def.icon}
        label={t(compositeLabelKey(def), { defaultValue: def.label })}
        tileTitle={t('palette.tileTitle')}
        tag={<CompositeTag block />}
        onClick={() => void handleAddComposite(def)}
      />
    ));

  const handleAddNode = async (def: NodeKindDef) => {
    if (!activeSceneId) return;
    const name = nextNodeName(def, activeSceneId);
    try {
      const node = await createSceneNode(activeSceneId, def, null, name);
      selectNode(node.id);
      setSceneSelected(false);
      requestFocusName();
    } catch (e) {
      notifyError(t('palette.failCreate'), e);
    }
  };

  const handleAddLayer = (def: LayerKindDef) => {
    if (!activeComposeSceneId) return;
    void createLayer(activeComposeSceneId, def.kind);
  };

  if (composeMode) {
    const target = composeScenes.find((s) => s.id === activeComposeSceneId);
    return (
      <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
        {!activeComposeSceneId ? (
          <div style={hintStyle}>{t('palette.noComposeScene')}</div>
        ) : (
          <>
            <div style={{ color: '#777', fontSize: 11, marginBottom: 8 }}>
              {t('palette.addLayerTo')}{' '}
              <span style={{ color: '#aaa' }}>
                {target?.name ?? t('palette.scene')}
              </span>
            </div>
            <div style={grid}>
              {LAYER_KIND_DEFS.map((def) => (
                <Tile
                  key={def.kind}
                  icon={def.icon}
                  label={t(`kinds:layer.${def.kind}`, {
                    defaultValue: def.label,
                  })}
                  tileTitle={t('palette.tileTitle')}
                  onClick={() => handleAddLayer(def)}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copy';
                    e.dataTransfer.setData(
                      DND_CREATE_LAYER,
                      JSON.stringify({ kind: def.kind })
                    );
                  }}
                />
              ))}
              {compositeTiles('compose_layer')}
            </div>
          </>
        )}
      </div>
    );
  }

  const target = scenes.find((s) => s.id === activeSceneId);
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
      {!activeSceneId ? (
        <div style={hintStyle}>{t('palette.noScene')}</div>
      ) : (
        <>
          <div style={{ color: '#777', fontSize: 11, marginBottom: 8 }}>
            {t('palette.addTo')}{' '}
            <span style={{ color: '#aaa' }}>
              {target?.name ?? t('palette.scene')}
            </span>
          </div>
          <div style={grid}>
            {NODE_KIND_DEFS.map((def) => {
              // Help only for the kinds that have a section (D79).
              const help: TileHelp | null =
                def.kind === 'avatar'
                  ? {
                      topic: 'avatar',
                      anchor: 'loading',
                      tip: t('help.avatar'),
                    }
                  : def.kind === 'camera'
                    ? {
                        topic: 'scene',
                        anchor: 'cameras',
                        tip: t('help.camera'),
                      }
                    : def.kind === 'light'
                      ? {
                          topic: 'scene',
                          anchor: 'lights',
                          tip: t('help.lights'),
                        }
                      : null;
              return (
                <Tile
                  key={def.i18nKey}
                  icon={def.icon}
                  label={t(`kinds:node.${def.i18nKey}`, {
                    defaultValue: def.label,
                  })}
                  tileTitle={t('palette.tileTitle')}
                  help={help}
                  onClick={() => handleAddNode(def)}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copy';
                    e.dataTransfer.setData(
                      DND_CREATE_NODE,
                      JSON.stringify(def)
                    );
                  }}
                />
              );
            })}
            {compositeTiles('scene_node')}
          </div>
        </>
      )}
    </div>
  );
}
