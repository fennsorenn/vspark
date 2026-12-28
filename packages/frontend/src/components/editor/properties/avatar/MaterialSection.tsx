import type React from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { ColorPicker } from '../../../ColorPicker';
import { SliderInput } from '../../numericInputs';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorStore';
import { useLoadErrorStore } from '../../../../store/loadErrorStore';
import { previewNodePath } from '../../../../mesh/writes';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { useFold } from '../../../../lib/folds';
import { getVrm } from '../../../../vrmRegistry';
import {
  getMaterialSlots,
  type MaterialOverride,
  type MaterialOverrides,
  type ShaderKind,
  type AlphaMode,
  type EmissiveMapMode,
} from '../../materialOverrides';
import { PropSection } from '../PropSection';
import { LABEL_COL } from '../LabelRow';

// ---------- Material editor (MToon ⇄ PBR) ----------

const matLabel: React.CSSProperties = {
  fontSize: 11,
  color: '#888',
  width: LABEL_COL,
  flexShrink: 0,
};
const matRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};
/** Keys of MaterialOverride whose value is a hex color string. */
type MatColorKey = Exclude<
  {
    [K in keyof MaterialOverride]-?: NonNullable<
      MaterialOverride[K]
    > extends string
      ? K
      : never;
  }[keyof MaterialOverride],
  'shader' | 'alphaMode'
>;
/** Keys of MaterialOverride whose value is a number. */
type MatNumKey = {
  [K in keyof MaterialOverride]-?: NonNullable<
    MaterialOverride[K]
  > extends number
    ? K
    : never;
}[keyof MaterialOverride];

/** Shader names shown to the user; the technical name is the tooltip. */
const SHADER_LABEL_KEY: Record<ShaderKind, string> = {
  mtoon: 'material.shaderToon',
  pbr: 'material.shaderPbr',
  apbr: 'material.shaderApbr',
};
const SHADER_TIP_KEY: Record<ShaderKind, string> = {
  mtoon: 'material.shaderToonTip',
  pbr: 'material.shaderPbrTip',
  apbr: 'material.apbrTip',
};

/** One material's editor: shader toggle + collapsible param body + reset. */
function MaterialRow({
  node,
  slot,
}: {
  node: StageObject;
  slot: ReturnType<typeof getMaterialSlots>[number];
}) {
  const { t } = useTranslation('properties');
  // Per material slot of this node.
  const [open, setOpen] = useFold(`material:${node.id}:${slot.key}`, false);
  const [advOpen, setAdvOpen] = useFold(
    `material.advanced:${node.id}:${slot.key}`,
    false
  );
  const overrides = (node.properties?.materialOverrides ??
    {}) as MaterialOverrides;
  const ov = overrides[slot.key] as MaterialOverride | undefined;
  const d = slot.defaults;
  const defaultShader: ShaderKind = slot.supportsMToon ? 'mtoon' : 'pbr';
  let shader: ShaderKind = ov?.shader ?? defaultShader;
  if (shader === 'mtoon' && !slot.supportsMToon) shader = 'pbr';
  const isStandard = shader === 'pbr' || shader === 'apbr';

  const overridesPath = 'properties.materialOverrides';
  const slotPath = `${overridesPath}.${slot.key}`;

  /** One field of this material. Path writes stamp exactly the field touched,
   *  so editing two materials (or two params) concurrently no longer clobbers.
   *  `persist: false` is the live gesture value; `true` commits one undo step. */
  const patch = (p: Partial<MaterialOverride>, persist: boolean) => {
    const write = persist ? commitNodePath : previewNodePath;
    // No entry yet: seed shader + fields as one write, so the slot never exists
    // in a half-formed state and the edit stays a single undo step.
    if (!ov) return write(node.id, slotPath, { shader: defaultShader, ...p });
    for (const [k, v] of Object.entries(p))
      write(node.id, `${slotPath}.${k}`, v);
  };

  /** Clears this slot only (a `null` entry reads as no override), so the
   *  other slots stay as stored, here and on the other selected nodes. */
  const reset = () => commitNodePath(node.id, slotPath, null);

  const val = <K extends keyof MaterialOverride>(
    key: K,
    fallback: NonNullable<MaterialOverride[K]>
  ): NonNullable<MaterialOverride[K]> =>
    (ov?.[key] as NonNullable<MaterialOverride[K]> | undefined) ?? fallback;

  const colorRow = (label: string, key: MatColorKey, fallback: string) => (
    <div style={matRow}>
      <span style={matLabel}>{label}</span>
      <ColorPicker
        value={val(key, fallback)}
        onPreview={(v) =>
          patch({ [key]: v } as Partial<MaterialOverride>, false)
        }
        onChange={(v) => patch({ [key]: v } as Partial<MaterialOverride>, true)}
        width={32}
        height={22}
      />
    </div>
  );

  const sliderRow = (
    label: string,
    key: MatNumKey,
    fallback: number,
    min: number,
    max: number,
    step: number,
    precision: number
  ) => (
    <div style={matRow}>
      <span style={matLabel}>{label}</span>
      <SliderInput
        value={val(key, fallback)}
        min={min}
        max={max}
        step={step}
        precision={precision}
        style={{ flex: 1 }}
        onChange={(v) =>
          patch({ [key]: v } as Partial<MaterialOverride>, false)
        }
        onCommit={(v) => patch({ [key]: v } as Partial<MaterialOverride>, true)}
      />
    </div>
  );

  const alphaMode = val('alphaMode', d.alphaMode);

  return (
    <div
      style={{
        border: '1px solid #222',
        borderRadius: 4,
        marginBottom: 6,
        background: '#141414',
      }}
    >
      <div
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 8px',
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        <span
          style={{
            fontSize: 9,
            color: '#666',
            display: 'inline-block',
            transform: open ? 'rotate(90deg)' : 'none',
          }}
        >
          ▶
        </span>
        <span
          style={{
            fontSize: 11,
            color: '#bbb',
            fontFamily: 'monospace',
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={slot.displayName}
        >
          {slot.displayName}
        </span>
        <span
          style={{
            fontSize: 9,
            color:
              shader === 'apbr' ? '#7c9' : shader === 'pbr' ? '#7ab' : '#a8a',
            border: '1px solid #333',
            borderRadius: 3,
            padding: '1px 5px',
          }}
        >
          {t(SHADER_LABEL_KEY[shader])}
        </span>
      </div>
      {open && (
        <div
          style={{
            padding: '6px 8px 8px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            borderTop: '1px solid #222',
          }}
        >
          {/* Shader toggle */}
          <div style={matRow}>
            <span
              style={{
                ...matLabel,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {t('material.shader')}
              <HelpButton
                topic="materials"
                anchor="mode"
                tip={t('help.matMode')}
                size={12}
              />
            </span>
            <div style={{ display: 'flex', gap: 0 }}>
              {(['mtoon', 'pbr', 'apbr'] as ShaderKind[]).map((s, i, arr) => {
                const active = shader === s;
                const disabled = s === 'mtoon' && !slot.supportsMToon;
                return (
                  <button
                    key={s}
                    disabled={disabled}
                    title={t(SHADER_TIP_KEY[s])}
                    onClick={() => patch({ shader: s }, true)}
                    style={{
                      background: active ? '#1a3a5a' : '#1e1e1e',
                      border: '1px solid #3a3a3a',
                      color: disabled ? '#555' : active ? '#cde' : '#aaa',
                      padding: '3px 10px',
                      fontSize: 11,
                      cursor: disabled ? 'not-allowed' : 'pointer',
                      borderRadius:
                        i === 0
                          ? '4px 0 0 4px'
                          : i === arr.length - 1
                            ? '0 4px 4px 0'
                            : 0,
                      marginLeft: i === 0 ? 0 : -1,
                    }}
                  >
                    {t(SHADER_LABEL_KEY[s])}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Overlapping params */}
          {colorRow(t('material.baseColor'), 'baseColor', d.baseColor)}
          {/* Emissive group — help on the color label (one affordance for color+intensity) */}
          <div style={matRow}>
            <span
              style={{
                ...matLabel,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {t('material.emissive')}
              <HelpButton
                topic="materials"
                anchor="emissive"
                tip={t('help.matEmissive')}
                size={12}
              />
            </span>
            <ColorPicker
              value={val('emissive', d.emissive)}
              onPreview={(v) =>
                patch({ emissive: v } as Partial<MaterialOverride>, false)
              }
              onChange={(v) =>
                patch({ emissive: v } as Partial<MaterialOverride>, true)
              }
              width={32}
              height={22}
            />
          </div>
          {sliderRow(
            t('material.emissiveInt'),
            'emissiveIntensity',
            d.emissiveIntensity,
            0,
            5,
            0.01,
            2
          )}
          <div style={matRow}>
            <span style={matLabel}>{t('material.emissiveMap')}</span>
            <select
              value={val('emissiveMapMode', 'original')}
              onChange={(e) =>
                patch(
                  { emissiveMapMode: e.target.value as EmissiveMapMode },
                  true
                )
              }
              style={{
                background: '#2a2a2a',
                border: '1px solid #3a3a3a',
                color: '#e0e0e0',
                borderRadius: 4,
                padding: '3px 6px',
                fontSize: 11,
              }}
            >
              <option value="original">
                {t('material.emissiveMapOriginal')}
              </option>
              <option value="flat">{t('material.emissiveMapFlat')}</option>
              <option value="albedo">{t('material.emissiveMapAlbedo')}</option>
            </select>
          </div>
          {d.hasNormalMap &&
            sliderRow(
              t('material.normalScale'),
              'normalScale',
              d.normalScale,
              0,
              2,
              0.01,
              2
            )}
          {sliderRow(
            t('material.normalSmoothing'),
            'normalSmoothing',
            0,
            0,
            1,
            0.01,
            2
          )}
          <div style={matRow}>
            <span style={matLabel}>{t('material.flatShading')}</span>
            <input
              type="checkbox"
              checked={val('flatShading', d.flatShading)}
              onChange={(e) => patch({ flatShading: e.target.checked }, true)}
            />
          </div>
          <div style={matRow}>
            <span style={matLabel}>{t('material.doubleSided')}</span>
            <input
              type="checkbox"
              checked={val('doubleSided', d.doubleSided)}
              onChange={(e) => patch({ doubleSided: e.target.checked }, true)}
            />
          </div>
          <div style={matRow}>
            <span style={matLabel}>{t('material.alphaMode')}</span>
            <select
              value={alphaMode}
              onChange={(e) =>
                patch({ alphaMode: e.target.value as AlphaMode }, true)
              }
              style={{
                background: '#2a2a2a',
                border: '1px solid #3a3a3a',
                color: '#e0e0e0',
                borderRadius: 4,
                padding: '3px 6px',
                fontSize: 11,
              }}
            >
              <option value="opaque">{t('material.alphaModeOpaque')}</option>
              <option value="mask">{t('material.alphaModeMask')}</option>
              <option value="blend">{t('material.alphaModeBlend')}</option>
            </select>
          </div>
          {alphaMode === 'mask' &&
            sliderRow(
              t('material.alphaCutoff'),
              'alphaCutoff',
              d.alphaCutoff,
              0,
              1,
              0.01,
              2
            )}
          {sliderRow(
            t('material.opacity'),
            'opacity',
            d.opacity,
            0,
            1,
            0.01,
            2
          )}

          {/* MToon-only */}
          {shader === 'mtoon' && (
            <>
              {colorRow(t('material.shadeColor'), 'shadeColor', d.shadeColor)}
              {sliderRow(
                t('material.shadingShift'),
                'shadingShiftFactor',
                d.shadingShiftFactor,
                -1,
                1,
                0.01,
                2
              )}
              {sliderRow(
                t('material.shadingToony'),
                'shadingToonyFactor',
                d.shadingToonyFactor,
                0,
                1,
                0.01,
                2
              )}
              {sliderRow(
                t('material.giEqualize'),
                'giEqualization',
                d.giEqualization,
                0,
                1,
                0.01,
                2
              )}
              {colorRow(t('material.matcap'), 'matcapColor', d.matcapColor)}
              {colorRow(t('material.rimColor'), 'rimColor', d.rimColor)}
              {sliderRow(
                t('material.rimMix'),
                'rimLightingMix',
                d.rimLightingMix,
                0,
                1,
                0.01,
                2
              )}
              {sliderRow(
                t('material.rimFresnel'),
                'rimFresnelPower',
                d.rimFresnelPower,
                0,
                50,
                0.1,
                1
              )}
              {sliderRow(
                t('material.rimLift'),
                'rimLift',
                d.rimLift,
                0,
                1,
                0.01,
                2
              )}
              {d.hasOutline && (
                <>
                  {sliderRow(
                    t('material.outlineWidth'),
                    'outlineWidth',
                    d.outlineWidth,
                    0,
                    0.05,
                    0.001,
                    3
                  )}
                  {colorRow(
                    t('material.outlineColor'),
                    'outlineColor',
                    d.outlineColor
                  )}
                  {sliderRow(
                    t('material.outlineMix'),
                    'outlineLightingMix',
                    d.outlineLightingMix,
                    0,
                    1,
                    0.01,
                    2
                  )}
                </>
              )}
            </>
          )}

          {/* PBR + APBR shared */}
          {isStandard && (
            <>
              {/* Roughness + Metalness group — one ? on roughness label */}
              <div style={matRow}>
                <span
                  style={{
                    ...matLabel,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {t('material.roughness')}
                  <HelpButton
                    topic="materials"
                    anchor="metalrough"
                    tip={t('help.matMetalRough')}
                    size={12}
                  />
                </span>
                <SliderInput
                  value={val('roughness', d.roughness)}
                  min={0}
                  max={1}
                  step={0.01}
                  precision={2}
                  style={{ flex: 1 }}
                  onChange={(v) =>
                    patch({ roughness: v } as Partial<MaterialOverride>, false)
                  }
                  onCommit={(v) =>
                    patch({ roughness: v } as Partial<MaterialOverride>, true)
                  }
                />
              </div>
              {sliderRow(
                t('material.metalness'),
                'metalness',
                d.metalness,
                0,
                1,
                0.01,
                2
              )}
              <div style={matRow}>
                <span
                  style={{
                    ...matLabel,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {t('material.envIntensity')}
                  <HelpButton
                    topic="materials"
                    anchor="env"
                    tip={t('help.matEnv')}
                    size={12}
                  />
                </span>
                <SliderInput
                  value={val('envMapIntensity', d.envMapIntensity)}
                  min={0}
                  max={3}
                  step={0.01}
                  precision={2}
                  style={{ flex: 1 }}
                  onChange={(v) =>
                    patch(
                      { envMapIntensity: v } as Partial<MaterialOverride>,
                      false
                    )
                  }
                  onCommit={(v) =>
                    patch(
                      { envMapIntensity: v } as Partial<MaterialOverride>,
                      true
                    )
                  }
                />
              </div>
            </>
          )}

          {/* APBR-only advanced lobes (MeshPhysicalMaterial) */}
          {shader === 'apbr' && (
            <>
              <div
                onClick={() => setAdvOpen((o) => !o)}
                style={{
                  ...matRow,
                  cursor: 'pointer',
                  userSelect: 'none',
                  color: '#888',
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                  marginTop: 4,
                }}
              >
                <span
                  style={{
                    fontSize: 9,
                    color: '#666',
                    display: 'inline-block',
                    transform: advOpen ? 'rotate(90deg)' : 'none',
                  }}
                >
                  ▶
                </span>
                {t('material.advanced')}
                <span
                  onClick={(e) => e.stopPropagation()}
                  style={{ display: 'inline-flex', alignItems: 'center' }}
                >
                  <HelpButton
                    topic="materials"
                    anchor="advanced"
                    tip={t('help.matAdvanced')}
                    size={12}
                  />
                </span>
              </div>
              {advOpen && (
                <>
                  {sliderRow(
                    t('material.specular'),
                    'specularIntensity',
                    d.specularIntensity,
                    0,
                    1,
                    0.01,
                    2
                  )}
                  {colorRow(
                    t('material.specularTint'),
                    'specularColor',
                    d.specularColor
                  )}
                  {sliderRow(
                    t('material.clearcoat'),
                    'clearcoat',
                    d.clearcoat,
                    0,
                    1,
                    0.01,
                    2
                  )}
                  {sliderRow(
                    t('material.clearcoatRoughness'),
                    'clearcoatRoughness',
                    d.clearcoatRoughness,
                    0,
                    1,
                    0.01,
                    2
                  )}
                  {sliderRow(
                    t('material.sheen'),
                    'sheen',
                    d.sheen,
                    0,
                    1,
                    0.01,
                    2
                  )}
                  {sliderRow(
                    t('material.sheenRoughness'),
                    'sheenRoughness',
                    d.sheenRoughness,
                    0,
                    1,
                    0.01,
                    2
                  )}
                  {colorRow(
                    t('material.sheenColor'),
                    'sheenColor',
                    d.sheenColor
                  )}
                  {sliderRow(
                    t('material.transmission'),
                    'transmission',
                    d.transmission,
                    0,
                    1,
                    0.01,
                    2
                  )}
                  {sliderRow(
                    t('material.thickness'),
                    'thickness',
                    d.thickness,
                    0,
                    5,
                    0.01,
                    2
                  )}
                  {sliderRow(
                    t('material.ior'),
                    'ior',
                    d.ior,
                    1,
                    2.333,
                    0.001,
                    3
                  )}
                  {colorRow(
                    t('material.attenuation'),
                    'attenuationColor',
                    d.attenuationColor
                  )}
                  {sliderRow(
                    t('material.attenuationDist'),
                    'attenuationDistance',
                    d.attenuationDistance,
                    0,
                    5,
                    0.01,
                    2
                  )}
                  {sliderRow(
                    t('material.iridescence'),
                    'iridescence',
                    d.iridescence,
                    0,
                    1,
                    0.01,
                    2
                  )}
                  {sliderRow(
                    t('material.iridescenceIor'),
                    'iridescenceIor',
                    d.iridescenceIor,
                    1,
                    2.333,
                    0.001,
                    3
                  )}
                  {sliderRow(
                    t('material.anisotropy'),
                    'anisotropy',
                    d.anisotropy,
                    0,
                    1,
                    0.01,
                    2
                  )}
                </>
              )}
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              onClick={reset}
              disabled={!ov}
              title={t('material.resetTip')}
              style={{
                background: 'none',
                border: '1px solid #3a3a3a',
                color: ov ? '#c88' : '#555',
                borderRadius: 4,
                padding: '2px 10px',
                fontSize: 11,
                cursor: ov ? 'pointer' : 'default',
              }}
            >
              {t('material.reset')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The Materials section of an avatar: every material on the loaded VRM
 *  with its shader controls (or why there is nothing to edit yet). */
export function MaterialSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  // Re-render when the VRM (re)loads. The materials slice is written LAST in the
  // Viewport load path (after registerVrm), so when this fires the registry
  // read below is guaranteed populated — the fix for the empty-until-reload bug.
  const loadedMaterials = useEditorStore((s) => s.vrmMaterialsByNode[node.id]);
  const modelFailed = useLoadErrorStore((s) => !!s.errors[node.id]?.model);
  const vrm = getVrm(node.id);
  const help = (
    <HelpButton
      topic="materials"
      anchor="materials"
      tip={t('help.materials')}
    />
  );
  if (!vrm || !loadedMaterials) {
    return (
      <PropSection
        fold="material.header"
        title={t('material.header')}
        help={help}
      >
        <div style={{ fontSize: 11, color: '#555' }}>
          {modelFailed ? t('material.modelFailed') : t('material.noModel')}
        </div>
      </PropSection>
    );
  }
  const slots = getMaterialSlots(vrm);
  if (slots.length === 0) return null;
  return (
    <PropSection
      fold="material.header"
      title={t('material.header')}
      count={slots.length}
      help={help}
      bodyStyle={{ display: 'block' }}
    >
      <div
        style={{
          fontSize: 10,
          color: '#555',
          lineHeight: 1.4,
          marginBottom: 6,
        }}
      >
        {t('material.toonHint')}
      </div>
      {slots.map((slot) => (
        <MaterialRow key={slot.key} node={node} slot={slot} />
      ))}
    </PropSection>
  );
}
