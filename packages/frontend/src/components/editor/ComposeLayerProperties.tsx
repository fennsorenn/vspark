import { useLayerField } from '../../hooks/useMeshField';
import { useTranslation } from 'react-i18next';
import {
  useEditorStore,
  type ComposeLayerRecord,
  type OutputWindowStatus,
} from '../../store/editorStore';
import type { ComposeAnchorH, ComposeAnchorV } from '../../api/client';
import { LAYER_KIND_ICON } from '../icons';
import { Globe } from 'lucide-react';
import { useTrackClipRecorder } from '../../hooks/useTrackClipRecorder';
import { NumInput, VecInput, SliderInput } from './numericInputs';
import { CSS_BLEND_MODES, readChroma } from './videoFx';
import { HelpButton } from '../../help/HelpButton';
import { ClipsSection } from './ClipsSection';
import { LogicSection } from './LogicSection';
import { LAYER_SECTION_CLASS } from './composeLayerSections';
import { ColorPicker } from '../ColorPicker';
import { AddToObsSection } from './AddToObsSection';
import { obsOutputWindowTitle } from '@vspark/shared';
import { orderKeyAt, siblingsInPaintOrder } from './composeOrder';
import { previewLayerPath } from '../../mesh/layerWrites';
import {
  commitLayerPatch,
  commitLayerPath,
  commitWithScope,
} from '../../mesh/multiEdit';
import type { MeshField } from '../../hooks/useMeshField';
import { MixedMark } from './mixedValues';
import { LiveMark } from './liveMark';
import {
  DEFAULT_COMPOSE_WIDTH,
  DEFAULT_COMPOSE_HEIGHT,
  type PreviewBg,
} from './ComposeView';
import { useComposeLayers, useComposeScenes } from '../../mesh/compose';
import { convertFontSize, layerPxSize, parentPxSize } from './composeHitTest';
import { anchorFromEdge, edgeFromAnchor } from './composeAnchor';

/** The anchor grid's symbols, by `<vertical>-<horizontal>`. */
const ANCHOR_ICON: Record<string, string> = {
  'top-left': '◰',
  'top-center': '⬒',
  'top-right': '◳',
  'center-left': '◧',
  'center-center': '▣',
  'center-right': '◨',
  'bottom-left': '◱',
  'bottom-center': '⬓',
  'bottom-right': '◲',
};
import {
  textInput,
  titleInput,
  sectionHeader,
  row,
  label,
  select,
} from './composePropStyles';
import { ComposeFrameProperties } from './ComposeFrameProperties';
import { ElementFrameSection } from './ElementFrameSection';
import { ColourSetSection } from '../looks/ColourSetSection';
import { reportsState } from './elementVisibility';
import { VisibilitySection } from './VisibilitySection';
import { TextLookSection } from './TextLookSection';
import { ImageLookSection } from './ImageLookSection';
import { canHaveFrame, textLookRef } from '@vspark/shared/looks';
import { useSceneNodes } from '../../mesh/nodes';
import { useServerStatus } from '../../mesh/runtime';
import {
  CompositePartNote,
  CompositeSettings,
} from './composites/CompositeSettings';
import { compositeOf } from '../../mesh/composites';
import { useAssets } from '../../mesh/assets';
import { AssetOptions } from './AssetOptions';

// The old `numInput` / `NumberField` / `KfBtn` helpers were removed when the
// numeric controls were unified — see ./numericInputs.tsx.

/** One stack-order step. Reordering is primarily drag-and-drop in the compose
 *  tree; these give a precise nudge without dragging. */
function OrderButton({
  className,
  label,
  disabled,
  onClick,
}: {
  className: string;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={className}
      onClick={onClick}
      disabled={disabled}
      title={label}
      style={{
        flex: 1,
        background: '#1c1c1c',
        border: '1px solid #2a2a2a',
        borderRadius: 4,
        color: disabled ? '#444' : '#bbb',
        cursor: disabled ? 'default' : 'pointer',
        fontSize: 11,
        padding: '3px 0',
      }}
    >
      {label}
    </button>
  );
}

export function ComposeLayerProperties({
  layer,
  multi = false,
}: {
  layer: ComposeLayerRecord;
  /** Part of the multi-selection panel: the name, position, size, rotation
   *  and stack order (one item's own, or in the shared basic section) are
   *  left out, and edits go to every layer of this kind (mesh/multiEdit). */
  multi?: boolean;
}) {
  const { t } = useTranslation('compose');
  const { t: tk } = useTranslation('kinds');
  const assets = useAssets();
  const composeLayers = useComposeLayers();
  const flashBottomTab = useEditorStore((s) => s.flashBottomTab);
  const nodes = useSceneNodes();
  const { canRecord, recordKeyframe, recordKeyframes } = useTrackClipRecorder();

  const cameraNode = layer.cameraNodeId
    ? nodes.find((n) => n.id === layer.cameraNodeId)
    : null;
  // Under the name: the layer's kind, and a camera view's camera (U94,
  // decision 32), as on the layer's row in the compose tree.
  const kindLabel = tk(`layer.${layer.kind}`, { defaultValue: layer.kind });
  const scopeLabel =
    layer.kind === 'camera_view'
      ? `${kindLabel} · ${
          layer.cameraNodeId
            ? (cameraNode?.name ?? t('properties.scopeUnknown'))
            : t('properties.optionNone')
        }`
      : kindLabel;

  const commit = (patch: Partial<ComposeLayerRecord>) =>
    commitLayerPatch(layer.id, patch);
  /** A text draft's binding whose blur also goes to the other selected
   *  layers of this kind (mesh/multiEdit.commitWithScope). */
  const scoped = (field: MeshField<string>, path: string) => {
    const b = field.bind();
    return {
      ...b,
      onBlur: () =>
        commitWithScope('compose_layer', layer.id, path, b.value, b.onBlur),
    };
  };

  // Text fields bind to the layer document: a local draft while typing (so a
  // replica echo can't clobber it), one committed write on blur. The URL and
  // the feed template/css only commit — half-typed, they would reload the
  // page or fail to compile in every tab.
  const nameField = useLayerField<string>(layer.id, 'name', '');
  const urlField = useLayerField<string>(layer.id, 'config.url', '', {
    livePreview: false,
  });
  const contentField = useLayerField<string>(layer.id, 'config.content', '');
  const templateField = useLayerField<string>(layer.id, 'config.template', '', {
    livePreview: false,
  });
  const cssField = useLayerField<string>(layer.id, 'config.css', '', {
    livePreview: false,
  });

  // Stack order. Drag-and-drop in the compose tree is the primary way to
  // reorder; these buttons are the precision path. Paint order is ascending
  // orderKey, so index 0 is the BACK and the last index is the front.
  const siblings = siblingsInPaintOrder(layer, composeLayers);
  const orderIdx = siblings.findIndex((l) => l.id === layer.id);

  /** Re-key this layer so it sits at `target` in the back→front sequence. */
  const moveTo = (target: number) =>
    commit({ orderKey: orderKeyAt(siblings, layer.id, target) });

  // Mirror the 3D media nodes' "Pick…" affordance: jump to + flash the matching
  // bottom-dock asset tab, where the asset's "Apply to <layer>" button sets the
  // source of this selected layer.
  const pickBtn = (tab: Parameters<typeof flashBottomTab>[0]) => (
    <button
      onClick={() => flashBottomTab(tab)}
      title={t('properties.pickBtnTitle')}
      style={{
        marginLeft: 8,
        background: '#2a2a2a',
        border: '1px solid #3a3a3a',
        color: '#9cf',
        borderRadius: 4,
        padding: '1px 6px',
        cursor: 'pointer',
        fontSize: 10,
      }}
    >
      {t('properties.pickBtn')}
    </button>
  );

  // The compose scene this layer belongs to defines the % reference frame.
  const composeScenes = useComposeScenes();
  const parentScene = composeScenes.find(
    (cs) => cs.id === layer.rootComposeSceneId
  );
  const frameW = parentScene?.width ?? 1920;
  const frameH = parentScene?.height ?? 1080;

  type UnitKey = 'xUnit' | 'yUnit' | 'widthUnit' | 'heightUnit';
  const unitOf = (key: UnitKey): 'px' | '%' =>
    layer.config[key] === '%' ? '%' : 'px';

  /** The box this layer's '%' values and anchors measure against, in px: its
   *  parent layer's, or the compose frame's for a top-level layer. */
  const parentBox = () => parentPxSize(layer, composeLayers, frameW, frameH);

  /** Toggle a field's unit, converting the stored value so the on-screen size
   *  stays the same (relative to the parent's box). */
  const setUnit = (
    field: 'x' | 'y' | 'width' | 'height',
    unitKey: UnitKey,
    unit: 'px' | '%'
  ) => {
    const current = unitOf(unitKey);
    if (current === unit) return;
    const box = parentBox();
    const basis = field === 'x' || field === 'width' ? box.w : box.h;
    if (basis <= 0) return;
    const value = layer[field];
    const converted =
      unit === '%'
        ? Math.round(((value / basis) * 100 + Number.EPSILON) * 100) / 100
        : Math.round((value / 100) * basis);
    commit({
      [field]: converted,
      config: { [unitKey]: unit },
    } as Partial<ComposeLayerRecord>);
  };

  /** Switch the text's font size between px and % of the layer's height,
   *  converting the value so the text keeps its size on screen. */
  const setFontSizeUnit = (unit: 'px' | '%') => {
    const current = layer.config.fontSizeUnit === '%' ? '%' : 'px';
    if (current === unit) return;
    const size =
      typeof layer.config.fontSize === 'number' ? layer.config.fontSize : 16;
    const { h } = layerPxSize(layer, composeLayers, frameW, frameH);
    if (h <= 0) return;
    const fontSize = convertFontSize(size, h, unit);
    commit({ config: { fontSize, fontSizeUnit: unit } });
  };

  // Compact unit toggle rendered inside a numeric field (right edge), so units
  // live on the value row instead of a separate line.
  const unitSelectInline = (
    field: 'x' | 'y' | 'width' | 'height',
    unitKey: UnitKey,
    vsHandle: string
  ) => (
    <select
      className={vsHandle}
      value={unitOf(unitKey)}
      onChange={(e) => setUnit(field, unitKey, e.target.value as 'px' | '%')}
      title={t('properties.unitTitle')}
      style={{
        background: 'transparent',
        border: 'none',
        color: '#888',
        fontSize: 10,
        outline: 'none',
        cursor: 'pointer',
        padding: '0 2px 0 0',
        appearance: 'none',
        WebkitAppearance: 'none',
        MozAppearance: 'none',
        textAlignLast: 'right',
      }}
    >
      <option value="px">px</option>
      <option value="%">%</option>
    </select>
  );

  // One of the four layer corners. Highlights the active anchor and sets both
  // axes at once.
  /** Switch the anchor, converting x / y so the layer stays where it is. */
  const setAnchor = (h: ComposeAnchorH, v: ComposeAnchorV) => {
    if (layer.anchorH === h && layer.anchorV === v) return;
    const box = parentBox();
    const { w, h: hPx } = layerPxSize(layer, composeLayers, frameW, frameH);
    const cfg = layer.config;
    const toPx = (val: number, key: string, basis: number) =>
      cfg[key] === '%' ? (val / 100) * basis : val;
    const fromPx = (px: number, key: string, basis: number) =>
      cfg[key] === '%'
        ? basis > 0
          ? Math.round((px / basis) * 10000) / 100
          : px
        : Math.round(px);
    const left = edgeFromAnchor(
      layer.anchorH,
      toPx(layer.x, 'xUnit', box.w),
      w,
      box.w
    );
    const top = edgeFromAnchor(
      layer.anchorV,
      toPx(layer.y, 'yUnit', box.h),
      hPx,
      box.h
    );
    commit({
      anchorH: h,
      anchorV: v,
      x: fromPx(anchorFromEdge(h, left, w, box.w), 'xUnit', box.w),
      y: fromPx(anchorFromEdge(v, top, hPx, box.h), 'yUnit', box.h),
    });
  };

  const anchorBtn = (
    h: ComposeAnchorH,
    v: ComposeAnchorV,
    icon: string,
    title: string,
    vsHandle: string
  ) => {
    const active = layer.anchorH === h && layer.anchorV === v;
    return (
      <button
        key={vsHandle}
        type="button"
        className={vsHandle}
        onClick={() => setAnchor(h, v)}
        title={title}
        style={{
          width: 26,
          height: 22,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: active ? '#2a4a6a' : '#2a2a2a',
          border: `1px solid ${active ? '#5a8acc' : '#3a3a3a'}`,
          color: active ? '#cfe3ff' : '#888',
          borderRadius: 4,
          cursor: 'pointer',
          fontSize: 13,
          lineHeight: 1,
          padding: 0,
        }}
      >
        {icon}
      </button>
    );
  };

  const compatibleAssets = assets.filter((a) => {
    if (layer.kind === 'image') return a.kind === 'image';
    if (layer.kind === 'video') return a.mimeType.startsWith('video/');
    if (layer.kind === 'audio') return a.mimeType.startsWith('audio/');
    return false;
  });

  const locked = layer.config.locked === true;
  const locked3d = layer.config.locked3d === true;
  const toggleLock = (key: 'locked' | 'locked3d') =>
    commit({ config: { [key]: !layer.config[key] } });

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 14,
        }}
      >
        <span style={{ display: 'inline-flex', color: '#cfcfcf' }}>
          {(() => {
            const I = LAYER_KIND_ICON[layer.kind] ?? Globe;
            return <I size={18} />;
          })()}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          {!multi && (
            <input
              type="text"
              className="vs-layer-name title-input"
              aria-label={t('properties.sectionName')}
              title={t('properties.renameTitle')}
              {...nameField.bind()}
              style={titleInput}
            />
          )}
          <div style={{ fontSize: 10, color: '#555', marginTop: 1 }}>
            {scopeLabel}
          </div>
        </div>
        <HelpButton
          topic="compose"
          anchor="layers"
          tip={t('help.layerProperties')}
        />
      </div>

      <CompositePartNote rtype="compose_layer" id={layer.id} />
      <CompositeSettings rtype="compose_layer" rootId={layer.id} />

      <div style={sectionHeader}>{t('properties.sectionLock')}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 12,
            color: '#bbb',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={locked}
            onChange={() => toggleLock('locked')}
          />
          {t('properties.lockLayer2d')}
          <MixedMark path="config.locked" />
        </label>
        {layer.kind === 'camera_view' && (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              color: '#bbb',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={locked3d}
              onChange={() => toggleLock('locked3d')}
            />
            {t('properties.lockLayer3d')}
          </label>
        )}
      </div>

      {layer.kind === 'camera_view' && (
        <>
          <div style={sectionHeader}>{t('properties.sectionCamera')}</div>
          <select
            value={layer.cameraNodeId ?? ''}
            onChange={(e) =>
              commit({
                cameraNodeId: e.target.value || null,
              })
            }
            style={{
              ...textInput,
              background: '#1a1a1a',
              color: '#ccc',
              cursor: 'pointer',
            }}
          >
            <option value="">{t('properties.optionNone')}</option>
            {nodes
              .filter((n) => n.kind === 'camera')
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
          </select>
        </>
      )}

      {layer.kind === 'scene_include' && (
        <>
          <div style={sectionHeader}>
            {t('properties.sectionIncludedScene')}
          </div>
          <select
            value={(layer.config.includeSceneId as string | undefined) ?? ''}
            onChange={(e) =>
              commit({
                config: {
                  includeSceneId: e.target.value || null,
                },
              })
            }
            style={{
              ...textInput,
              background: '#1a1a1a',
              color: '#ccc',
              cursor: 'pointer',
            }}
          >
            <option value="">{t('properties.optionNone')}</option>
            {composeScenes
              .filter((cs) => cs.id !== layer.rootComposeSceneId)
              .map((cs) => (
                <option key={cs.id} value={cs.id}>
                  {cs.name}
                </option>
              ))}
          </select>
        </>
      )}

      {!multi && (
        <>
          <div style={sectionHeader}>{t('properties.sectionPosition')}</div>
          <VecInput
            className="vs-layer-position"
            values={[layer.x, layer.y]}
            labels={['X', 'Y']}
            step={1}
            axisSuffix={(axis) =>
              unitSelectInline(
                axis === 0 ? 'x' : 'y',
                axis === 0 ? 'xUnit' : 'yUnit',
                axis === 0 ? 'vs-layer-x-unit' : 'vs-layer-y-unit'
              )
            }
            onChange={(_next, axis) => {
              // Suppress any active clip override so the typed value isn't masked.
              const paramPath = axis === 0 ? 'x' : 'y';
              useEditorStore
                .getState()
                .suppressOverride('compose_layer', layer.id, paramPath);
            }}
            onCommit={(next, axis) =>
              commit(axis === 0 ? { x: next[0] } : { y: next[1] })
            }
            canRecord={canRecord}
            onSetAxisKeyframe={(axis, value) => {
              const paramPath = axis === 0 ? 'x' : 'y';
              return recordKeyframe({
                targetKind: 'compose_layer',
                targetId: layer.id,
                paramPath,
                value,
              });
            }}
            onSetGroupKeyframe={() =>
              recordKeyframes([
                {
                  targetKind: 'compose_layer',
                  targetId: layer.id,
                  paramPath: 'x',
                  value: layer.x,
                },
                {
                  targetKind: 'compose_layer',
                  targetId: layer.id,
                  paramPath: 'y',
                  value: layer.y,
                },
              ])
            }
          />
          <LiveMark
            kind="compose_layer"
            id={layer.id}
            paths={['x', 'y']}
            labels={['X', 'Y']}
          />
        </>
      )}
      <div style={row}>
        <span style={label}>{t('properties.labelAnchor')}</span>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, auto)',
            gap: 3,
          }}
        >
          {(['top', 'center', 'bottom'] as const).flatMap((v) =>
            (['left', 'center', 'right'] as const).map((h) =>
              anchorBtn(
                h,
                v,
                ANCHOR_ICON[`${v}-${h}`],
                t(`properties.anchor.${v}-${h}`),
                `vs-layer-anchor-${h}-${v}`
              )
            )
          )}
        </div>
      </div>

      {!multi && (
        <>
          <div style={sectionHeader}>{t('properties.sectionSize')}</div>
          <VecInput
            className="vs-layer-size"
            values={[layer.width, layer.height]}
            labels={['W', 'H']}
            step={1}
            min={[0, 0]}
            axisSuffix={(axis) =>
              unitSelectInline(
                axis === 0 ? 'width' : 'height',
                axis === 0 ? 'widthUnit' : 'heightUnit',
                axis === 0 ? 'vs-layer-w-unit' : 'vs-layer-h-unit'
              )
            }
            onCommit={(next, axis) =>
              commit(axis === 0 ? { width: next[0] } : { height: next[1] })
            }
          />
          <LiveMark
            kind="compose_layer"
            id={layer.id}
            paths={['width', 'height']}
            labels={['W', 'H']}
          />

          <div style={sectionHeader}>{t('properties.sectionRotation')}</div>
          <NumInput
            className="vs-layer-rotation"
            value={layer.rotation}
            step={1}
            prefix="∠"
            suffix="°"
            onChange={() =>
              useEditorStore
                .getState()
                .suppressOverride('compose_layer', layer.id, 'rotation')
            }
            onCommit={(v) => commit({ rotation: v })}
            canRecord={canRecord}
            onSetKeyframe={(value) =>
              recordKeyframe({
                targetKind: 'compose_layer',
                targetId: layer.id,
                paramPath: 'rotation',
                value,
              })
            }
            style={{ width: 110 }}
          />
          <LiveMark kind="compose_layer" id={layer.id} paths={['rotation']} />
        </>
      )}
      <div style={sectionHeader}>{t('properties.sectionVisibility')}</div>
      <div style={row}>
        <label
          className="vs-layer-visible"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            color: '#bbb',
          }}
        >
          <input
            type="checkbox"
            checked={layer.visible}
            onChange={(e) => commit({ visible: e.target.checked })}
          />
          {t('properties.labelVisible')}
          <MixedMark path="visible" />
        </label>
      </div>
      {!multi && (
        <LiveMark kind="compose_layer" id={layer.id} paths={['visible']} />
      )}
      <div style={row}>
        <label
          className="vs-layer-clip"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            color: '#bbb',
          }}
        >
          <input
            type="checkbox"
            checked={layer.config.clipContents === true}
            onChange={(e) =>
              commit({
                config: { clipContents: e.target.checked },
              })
            }
          />
          {t('properties.labelClipContents')}
          <MixedMark path="config.clipContents" />
        </label>
      </div>
      <div style={row}>
        <span style={label}>
          {t('properties.labelOpacity')}
          <MixedMark path="config.opacity" />
        </span>
        <SliderInput
          className="vs-layer-opacity"
          value={
            typeof layer.config.opacity === 'number' ? layer.config.opacity : 1
          }
          min={0}
          max={1}
          step={0.01}
          precision={2}
          onChange={(o) => commit({ config: { opacity: o } })}
          style={{ flex: 1 }}
        />
      </div>
      {!multi && (
        <LiveMark kind="compose_layer" id={layer.id} paths={['opacity']} />
      )}
      <div style={row}>
        <span style={label}>
          {t('properties.labelBlend')}
          <MixedMark path="config.blendMode" />
        </span>
        <select
          className="vs-layer-blend"
          value={(layer.config.blendMode as string | undefined) ?? 'normal'}
          onChange={(e) => commit({ config: { blendMode: e.target.value } })}
          style={select}
        >
          {CSS_BLEND_MODES.map((m) => (
            <option key={m} value={m}>
              {t(`properties.blendModes.${m}`)}
            </option>
          ))}
        </select>
      </div>

      {(layer.kind === 'image' || layer.kind === 'video') && (
        <>
          <div
            style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}
          >
            {layer.kind === 'image'
              ? t('properties.sectionImageAsset')
              : t('properties.sectionVideoAsset')}
            <MixedMark path="assetId" />
            {pickBtn(layer.kind === 'image' ? 'images' : 'videos')}
          </div>
          <select
            value={layer.assetId ?? ''}
            onChange={(e) => commit({ assetId: e.target.value || null })}
            style={{ ...select, width: '100%' }}
          >
            <option value="">{t('properties.optionNoneAsset')}</option>
            <AssetOptions assets={compatibleAssets} />
          </select>
          <div style={{ ...row, marginTop: 6 }}>
            <span style={label}>
              {t('properties.labelFit')}
              <MixedMark path="config.objectFit" />
            </span>
            <select
              value={(layer.config.objectFit as string | undefined) ?? 'cover'}
              onChange={(e) =>
                commit({
                  config: { objectFit: e.target.value },
                })
              }
              style={select}
            >
              <option value="cover">{t('properties.fitCover')}</option>
              <option value="contain">{t('properties.fitContain')}</option>
              <option value="fill">{t('properties.fitFill')}</option>
            </select>
          </div>
          {layer.kind === 'image' && <ImageLookSection layer={layer} />}
        </>
      )}

      {layer.kind === 'video' && (
        <>
          <div style={sectionHeader}>{t('properties.sectionPlayback')}</div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelAutoplay')}
              <MixedMark path="config.autoplay" />
            </span>
            <input
              type="checkbox"
              checked={layer.config.autoplay !== false}
              onChange={(e) =>
                commit({
                  config: { autoplay: e.target.checked },
                })
              }
            />
          </div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelLoop')}
              <MixedMark path="config.loop" />
            </span>
            <input
              type="checkbox"
              checked={layer.config.loop !== false}
              onChange={(e) =>
                commit({
                  config: { loop: e.target.checked },
                })
              }
            />
          </div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelOnEnd')}
              <MixedMark path="config.onEnd" />
            </span>
            <select
              value={(layer.config.onEnd as string | undefined) ?? 'freeze'}
              onChange={(e) =>
                commit({
                  config: { onEnd: e.target.value },
                })
              }
              style={select}
            >
              <option value="freeze">{t('properties.onEndFreeze')}</option>
              <option value="hide">{t('properties.onEndHide')}</option>
            </select>
          </div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelMuted')}
              <MixedMark path="config.muted" />
            </span>
            <input
              type="checkbox"
              checked={layer.config.muted !== false}
              onChange={(e) =>
                commit({
                  config: { muted: e.target.checked },
                })
              }
            />
          </div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelVolume')}
              <MixedMark path="config.volume" />
            </span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={
                typeof layer.config.volume === 'number'
                  ? layer.config.volume
                  : 1
              }
              onChange={(e) =>
                commit({
                  config: {
                    volume: parseFloat(e.target.value),
                  },
                })
              }
              style={textInput}
            />
          </div>
          {(() => {
            const ck = readChroma(
              layer.config.chromaKey as Record<string, unknown>
            );
            const saveCk = (p: Partial<typeof ck>) =>
              commit({
                config: {
                  chromaKey: p,
                },
              });
            return (
              <>
                <div style={sectionHeader}>
                  {t('properties.sectionChromaKey')}
                </div>
                <div style={row}>
                  <span style={label}>{t('properties.labelEnabled')}</span>
                  <input
                    type="checkbox"
                    checked={ck.enabled}
                    onChange={(e) => saveCk({ enabled: e.target.checked })}
                  />
                </div>
                {ck.enabled && (
                  <>
                    <div style={row}>
                      <span style={label}>{t('properties.labelKeyColor')}</span>
                      {/* The key colour feeds the shader: no alpha. */}
                      <ColorPicker
                        value={ck.color}
                        onPreview={(v) =>
                          previewLayerPath(
                            layer.id,
                            'config.chromaKey.color',
                            v
                          )
                        }
                        onChange={(v) => saveCk({ color: v })}
                        height={22}
                      />
                    </div>
                    <div style={row}>
                      <span style={label}>
                        {t('properties.labelSimilarity')}
                      </span>
                      <SliderInput
                        value={ck.similarity}
                        min={0}
                        max={1}
                        step={0.01}
                        precision={2}
                        onChange={(v) => saveCk({ similarity: v })}
                        style={{ flex: 1 }}
                      />
                    </div>
                    <div style={row}>
                      <span style={label}>
                        {t('properties.labelSmoothness')}
                      </span>
                      <SliderInput
                        value={ck.smoothness}
                        min={0}
                        max={1}
                        step={0.01}
                        precision={2}
                        onChange={(v) => saveCk({ smoothness: v })}
                        style={{ flex: 1 }}
                      />
                    </div>
                    <div style={row}>
                      <span style={label}>{t('properties.labelSpill')}</span>
                      <SliderInput
                        value={ck.spill}
                        min={0}
                        max={1}
                        step={0.01}
                        precision={2}
                        onChange={(v) => saveCk({ spill: v })}
                        style={{ flex: 1 }}
                      />
                    </div>
                  </>
                )}
              </>
            );
          })()}
        </>
      )}

      {layer.kind === 'audio' && (
        <>
          <div
            style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}
          >
            {t('properties.sectionAudioAsset')}
            {pickBtn('audio')}
          </div>
          <select
            value={layer.assetId ?? ''}
            onChange={(e) => commit({ assetId: e.target.value || null })}
            style={{ ...select, width: '100%' }}
          >
            <option value="">{t('properties.optionNoneAsset')}</option>
            <AssetOptions assets={compatibleAssets} />
          </select>
          <div style={sectionHeader}>{t('properties.sectionPlayback')}</div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelAutoplay')}
              <MixedMark path="config.autoplay" />
            </span>
            <input
              type="checkbox"
              checked={layer.config.autoplay === true}
              onChange={(e) =>
                commit({
                  config: { autoplay: e.target.checked },
                })
              }
            />
          </div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelLoop')}
              <MixedMark path="config.loop" />
            </span>
            <input
              type="checkbox"
              checked={layer.config.loop === true}
              onChange={(e) => commit({ config: { loop: e.target.checked } })}
            />
          </div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelMuted')}
              <MixedMark path="config.muted" />
            </span>
            <input
              type="checkbox"
              checked={layer.config.muted === true}
              onChange={(e) => commit({ config: { muted: e.target.checked } })}
            />
          </div>
          <div style={row}>
            <span style={label}>
              {t('properties.labelVolume')}
              <MixedMark path="config.volume" />
            </span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={
                typeof layer.config.volume === 'number'
                  ? layer.config.volume
                  : 1
              }
              onChange={(e) =>
                commit({
                  config: {
                    volume: parseFloat(e.target.value),
                  },
                })
              }
              style={textInput}
            />
          </div>
        </>
      )}

      {layer.kind === 'browser' && (
        <>
          <div style={sectionHeader}>{t('properties.sectionUrl')}</div>
          <input
            type="text"
            {...scoped(urlField, 'config.url')}
            placeholder="https://…"
            style={textInput}
          />
        </>
      )}

      {layer.kind === 'cutout' && (
        <div
          style={{
            display: 'flex',
            gap: 6,
            alignItems: 'flex-start',
            marginTop: 8,
          }}
        >
          <div
            style={{ fontSize: 11, color: '#888', lineHeight: 1.4, flex: 1 }}
          >
            {t('properties.cutoutHint')}
          </div>
          <HelpButton topic="compose" anchor="cutouts" tip={t('help.cutout')} />
        </div>
      )}

      {layer.kind === 'group' && (
        <div
          style={{
            display: 'flex',
            gap: 6,
            alignItems: 'flex-start',
            marginTop: 8,
          }}
        >
          <div
            style={{ fontSize: 11, color: '#888', lineHeight: 1.4, flex: 1 }}
          >
            {t('properties.groupHint')}
          </div>
          <HelpButton topic="compose" anchor="group" tip={t('help.group')} />
        </div>
      )}

      {layer.kind === 'frame' && (
        <ComposeFrameProperties layer={layer} pickButton={pickBtn('images')} />
      )}

      {layer.kind === 'text' && (
        <>
          <div style={sectionHeader}>{t('properties.sectionText')}</div>
          <textarea
            {...scoped(contentField, 'config.content')}
            rows={3}
            style={{ ...textInput, resize: 'vertical' }}
          />
          <LiveMark
            kind="compose_layer"
            id={layer.id}
            paths={['text.content']}
          />
          <div style={{ ...row, marginTop: 6 }}>
            <span style={label}>{t('properties.labelFontSize')}</span>
            <NumInput
              mixedPath="config.fontSize"
              className="vs-text-fontsize"
              value={
                typeof layer.config.fontSize === 'number'
                  ? layer.config.fontSize
                  : 16
              }
              min={1}
              step={1}
              precision={layer.config.fontSizeUnit === '%' ? 1 : 0}
              onChange={(v) => commit({ config: { fontSize: v } })}
              style={{ flex: 1, minWidth: 0 }}
            />
            <select
              className="vs-text-fontsize-unit"
              value={layer.config.fontSizeUnit === '%' ? '%' : 'px'}
              onChange={(e) => setFontSizeUnit(e.target.value as 'px' | '%')}
              title={t('properties.fontSizeUnitTitle')}
              style={{ ...select, width: 52, marginLeft: 4 }}
            >
              <option value="px">px</option>
              <option value="%">%</option>
            </select>
          </div>
          <TextLookSection layer={layer} />
          {!textLookRef(layer.config) && (
            <>
              <div style={row}>
                <span style={label}>
                  {t('properties.labelColor')}
                  <MixedMark path="config.color" />
                </span>
                <ColorPicker
                  className="vs-text-color"
                  value={
                    (layer.config.color as string | undefined) ?? '#ffffff'
                  }
                  onPreview={(v) =>
                    previewLayerPath(layer.id, 'config.color', v)
                  }
                  onChange={(v) => commit({ config: { color: v } })}
                  alpha
                  height={26}
                />
              </div>
            </>
          )}
          <div style={row}>
            <span style={label}>
              {t('properties.labelAlign')}
              <MixedMark path="config.align" />
            </span>
            <select
              className="vs-text-align"
              value={(layer.config.align as string | undefined) ?? 'left'}
              onChange={(e) => commit({ config: { align: e.target.value } })}
              style={{ ...select, width: '100%' }}
            >
              <option value="left">{t('properties.alignLeft')}</option>
              <option value="center">{t('properties.alignCenter')}</option>
              <option value="right">{t('properties.alignRight')}</option>
            </select>
          </div>
          {!textLookRef(layer.config) && (
            <div style={row}>
              <span style={label}>
                {t('properties.labelWeight')}
                <MixedMark path="config.weight" />
              </span>
              <select
                className="vs-text-weight"
                value={String(layer.config.weight ?? 'normal')}
                onChange={(e) =>
                  commit({
                    config: { weight: e.target.value },
                  })
                }
                style={{ ...select, width: '100%' }}
              >
                <option value="normal">{t('properties.weightNormal')}</option>
                <option value="700">{t('properties.weightBold')}</option>
              </select>
            </div>
          )}
          <div style={row}>
            <label
              className="vs-text-allowhtml"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                color: '#bbb',
              }}
            >
              <input
                type="checkbox"
                checked={layer.config.allowHtml === true}
                onChange={(e) =>
                  commit({
                    config: { allowHtml: e.target.checked },
                  })
                }
              />
              {t('properties.labelAllowHtml')}
            </label>
          </div>
        </>
      )}

      {/* A composite with a Template setting edits the code there. */}
      {layer.kind === 'feed' &&
        !compositeOf('compose_layer', layer)?.def.settings.some(
          (s) => s.control === 'template'
        ) && (
          <>
            <div style={sectionHeader}>{t('properties.sectionTemplate')}</div>
            <textarea
              {...scoped(templateField, 'config.template')}
              placeholder={
                '<div className="chat">\n  ${(chat || []).map((m) => html`\n    <div key=${m.id}>${m.displayName}: <${Emote} html=${m.html} /></div>\n  `)}\n</div>'
              }
              rows={8}
              spellCheck={false}
              style={{
                ...textInput,
                resize: 'vertical',
                fontFamily: 'monospace',
                fontSize: 12,
                whiteSpace: 'pre',
              }}
            />
            <div
              style={{
                fontSize: 10,
                color: '#555',
                lineHeight: 1.4,
                marginTop: 4,
              }}
            >
              {t('properties.feedHint')}
            </div>

            <div style={sectionHeader}>{t('properties.sectionStyles')}</div>
            <textarea
              {...scoped(cssField, 'config.css')}
              placeholder={'.chat { display:flex; flex-direction:column; }'}
              rows={6}
              spellCheck={false}
              style={{
                ...textInput,
                resize: 'vertical',
                fontFamily: 'monospace',
                fontSize: 12,
                whiteSpace: 'pre',
              }}
            />
            <div
              style={{
                fontSize: 10,
                color: '#555',
                lineHeight: 1.4,
                marginTop: 4,
              }}
            >
              {t('properties.stylesHint')}
            </div>
          </>
        )}

      <ElementFrameSection layer={layer} />

      {(canHaveFrame(layer.kind) ||
        layer.kind === 'text' ||
        layer.kind === 'frame' ||
        layer.kind === 'group' ||
        layer.kind === 'scene_include' ||
        layer.kind === 'compose_scene') && (
        <ColourSetSection
          layer={layer}
          // The colour set as one field: a colour cleared from it is removed
          // (a merge-patch would keep it).
          commit={(c) => commitLayerPath(layer.id, 'config.colours', c)}
        />
      )}

      {reportsState(layer.kind) && (
        <VisibilitySection
          layer={layer}
          commit={(v) =>
            commit({ config: { visibility: v } } as Partial<ComposeLayerRecord>)
          }
        />
      )}

      {!multi && (
        <>
          <div style={sectionHeader}>{t('properties.sectionStackOrder')}</div>
          <div style={row}>
            <OrderButton
              className="vs-layer-order-back"
              label={t('properties.orderBack')}
              disabled={orderIdx <= 0}
              onClick={() => moveTo(0)}
            />
            <OrderButton
              className="vs-layer-order-backward"
              label={t('properties.orderBackward')}
              disabled={orderIdx <= 0}
              onClick={() => moveTo(orderIdx - 1)}
            />
            <OrderButton
              className="vs-layer-order-forward"
              label={t('properties.orderForward')}
              disabled={orderIdx < 0 || orderIdx >= siblings.length - 1}
              onClick={() => moveTo(orderIdx + 1)}
            />
            <OrderButton
              className="vs-layer-order-front"
              label={t('properties.orderFront')}
              disabled={orderIdx < 0 || orderIdx >= siblings.length - 1}
              onClick={() => moveTo(siblings.length - 1)}
            />
          </div>
          <div
            style={{
              fontSize: 10,
              color: '#555',
              lineHeight: 1.4,
              marginTop: -2,
            }}
          >
            {t('properties.stackOrderHint')}
          </div>

          {/* The layer's clips and logic graphs; the compose tree's links on
              the selected row scroll here (decision 31). */}
          <div className={LAYER_SECTION_CLASS.clips}>
            <div style={sectionHeader}>{t('properties.sectionClips')}</div>
            <ClipsSection owner={{ kind: 'layer', id: layer.id }} inPanel />
          </div>
          <div className={LAYER_SECTION_CLASS.logic}>
            <div style={sectionHeader}>{t('properties.sectionLogic')}</div>
            <LogicSection owner={{ kind: 'layer', id: layer.id }} inPanel />
          </div>
        </>
      )}
    </>
  );
}

/** Properties for a selected compose scene (kind='compose_scene'): the fixed
 *  canonical resolution and the editor preview background. Shown in the compose
 *  tab when no layer is selected. */
export function ComposeSceneProperties({
  scene,
}: {
  scene: ComposeLayerRecord;
}) {
  const { t } = useTranslation('compose');
  const assets = useAssets();
  const imageAssets = assets.filter((a) => a.kind === 'image');

  const w =
    scene.width && scene.width > 0 ? scene.width : DEFAULT_COMPOSE_WIDTH;
  const h =
    scene.height && scene.height > 0 ? scene.height : DEFAULT_COMPOSE_HEIGHT;
  const pb = (scene.config?.previewBg ?? {}) as PreviewBg;
  const mode = pb.mode ?? 'transparent';

  const commitSize = (values: number[]) => {
    const nw = Math.max(16, Math.round(values[0]));
    const nh = Math.max(16, Math.round(values[1]));
    commitLayerPatch(scene.id, { width: nw, height: nh });
  };
  // Only the fields edited: rewriting all of `config` would drop keys added
  // elsewhere and commit values other tabs are previewing.
  const setPb = (patch: Partial<PreviewBg>) =>
    commitLayerPatch(scene.id, {
      config: { previewBg: patch },
    } as Partial<ComposeLayerRecord>);
  const nameField = useLayerField<string>(scene.id, 'name', '');
  const obsWindow = scene.config?.obsWindowCapture === true;
  const runtime = useServerStatus('output_window', 'main') as
    | OutputWindowStatus
    | undefined;
  const setObsWindow = (on: boolean) =>
    commitLayerPath(scene.id, 'config.obsWindowCapture', on);

  return (
    <div style={{ padding: '4px 2px' }}>
      <input
        type="text"
        className="vs-compose-scene-name title-input"
        aria-label={t('properties.sectionName')}
        title={t('properties.renameTitle')}
        {...nameField.bind()}
        style={{ ...titleInput, marginBottom: 6 }}
      />

      <div style={sectionHeader}>{t('sceneProps.resolution')}</div>
      <VecInput
        className="vs-compose-resolution"
        values={[w, h]}
        labels={['W', 'H']}
        min={16}
        step={1}
        precision={0}
        onCommit={commitSize}
      />

      <div
        style={{
          ...sectionHeader,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        {t('sceneProps.obsWindowHeader')}
        <HelpButton
          topic="compose"
          anchor="obs-window-capture"
          tip={t('help.obsWindowCapture')}
        />
      </div>
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 12,
          color: '#bbb',
          cursor: 'pointer',
        }}
      >
        <input
          className="vs-compose-obs-window"
          type="checkbox"
          checked={obsWindow}
          onChange={(e) => setObsWindow(e.target.checked)}
        />
        {t('sceneProps.obsWindowCapture')}
      </label>
      {obsWindow && (
        <div
          style={{
            fontSize: 10,
            color: runtime?.state === 'error' ? '#e06c6c' : '#666',
            lineHeight: 1.4,
            marginTop: 4,
          }}
        >
          {runtime?.state === 'downloading'
            ? t('sceneProps.obsWindowDownloading', {
                progress: runtime.progress,
              })
            : runtime?.state === 'error'
              ? t('sceneProps.obsWindowError', { message: runtime.message })
              : runtime?.state === 'unavailable'
                ? t('sceneProps.obsWindowUnavailable')
                : t('sceneProps.obsWindowHint', {
                    title: obsOutputWindowTitle(scene.name),
                  })}
        </div>
      )}

      <AddToObsSection scene={scene} headerStyle={sectionHeader} />

      <div style={sectionHeader}>{t('sceneProps.previewBgHeader')}</div>
      <div
        style={{
          fontSize: 10,
          color: '#666',
          lineHeight: 1.4,
          marginBottom: 8,
        }}
      >
        {t('sceneProps.previewBgHint')}
      </div>
      <div style={row}>
        <span style={label}>{t('sceneProps.previewBgMode')}</span>
        <select
          className="vs-compose-bg-mode"
          value={mode}
          onChange={(e) => setPb({ mode: e.target.value as PreviewBg['mode'] })}
          style={{ ...select, width: '100%' }}
        >
          <option value="transparent">{t('sceneProps.bgTransparent')}</option>
          <option value="color">{t('sceneProps.bgColor')}</option>
          <option value="image">{t('sceneProps.bgImage')}</option>
        </select>
      </div>
      {mode === 'color' && (
        <div style={row}>
          <span style={label}>{t('sceneProps.bgColor')}</span>
          <ColorPicker
            className="vs-compose-bg-color"
            value={pb.color ?? '#000000'}
            onPreview={(v) =>
              previewLayerPath(scene.id, 'config.previewBg.color', v)
            }
            onChange={(v) => setPb({ color: v })}
            alpha
            height={26}
          />
          <span style={{ fontSize: 12, color: '#888' }}>
            {pb.color ?? '#000000'}
          </span>
        </div>
      )}
      {mode === 'image' && (
        <select
          className="vs-compose-bg-image"
          value={pb.assetId ?? ''}
          onChange={(e) => setPb({ assetId: e.target.value || undefined })}
          style={{ ...select, width: '100%' }}
        >
          <option value="">{t('properties.optionNoneAsset')}</option>
          <AssetOptions assets={imageAssets} />
        </select>
      )}
    </div>
  );
}
