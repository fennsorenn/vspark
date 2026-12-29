import type React from 'react';
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { ColorPicker } from '../../../ColorPicker';
import { SliderInput } from '../../numericInputs';
import { MixedMark } from '../../mixedValues';
import type { StageObject } from '../../../../store/editorTypes';
import { previewNodePath } from '../../../../mesh/writes';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { useFold } from '../../../../lib/folds';
import {
  type MaterialOverride,
  type MaterialOverrides,
  type MaterialSlotInfo,
  type ShaderKind,
  type AlphaMode,
  type EmissiveMapMode,
} from '../../materialOverrides';
import { SubHeading } from '../SubHeading';
import { LABEL_COL } from '../LabelRow';

// ---------- One material's editor (MToon ⇄ PBR ⇄ APBR) ----------

const matLabel: React.CSSProperties = {
  fontSize: 11,
  color: '#888',
  width: LABEL_COL,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  gap: 4,
};
const matRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};
const selectStyle: React.CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#e0e0e0',
  borderRadius: 4,
  padding: '3px 6px',
  fontSize: 11,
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

/** The shader a slot renders with: its override, else its native one (a
 *  slot that wasn't authored as MToon can't be toon). */
export function slotShader(
  node: StageObject,
  slot: MaterialSlotInfo
): ShaderKind {
  const overrides = (node.properties?.materialOverrides ??
    {}) as MaterialOverrides;
  const ov = overrides[slot.key] as MaterialOverride | undefined;
  const shader = ov?.shader ?? (slot.supportsMToon ? 'mtoon' : 'pbr');
  return shader === 'mtoon' && !slot.supportsMToon ? 'pbr' : shader;
}

/** The small shader tag shown next to a material's name. */
export function ShaderTag({ shader }: { shader: ShaderKind }) {
  const { t } = useTranslation('properties');
  return (
    <span
      title={t(SHADER_TIP_KEY[shader])}
      style={{
        fontSize: 9,
        color: shader === 'apbr' ? '#7c9' : shader === 'pbr' ? '#7ab' : '#a8a',
        border: '1px solid #333',
        borderRadius: 3,
        padding: '1px 5px',
        flexShrink: 0,
      }}
    >
      {t(SHADER_LABEL_KEY[shader])}
    </span>
  );
}

/** One material's editor in the Materials window: a foldable card with the
 *  shader toggle, the settings grouped under Surface / Glow / Toon shading /
 *  Rim / Outline (MToon) or Reflections (+ Advanced for APBR), and Reset. */
export const MaterialCard = forwardRef<
  HTMLDivElement,
  { node: StageObject; slot: MaterialSlotInfo }
>(function MaterialCard({ node, slot }, ref) {
  const { t } = useTranslation('properties');
  // Per material slot of this node.
  const [open, setOpen] = useFold(materialFoldKey(node.id, slot.key), false);
  const [advOpen, setAdvOpen] = useFold(
    `material.advanced:${node.id}:${slot.key}`,
    false
  );
  const overrides = (node.properties?.materialOverrides ??
    {}) as MaterialOverrides;
  const ov = overrides[slot.key] as MaterialOverride | undefined;
  const d = slot.defaults;
  const defaultShader: ShaderKind = slot.supportsMToon ? 'mtoon' : 'pbr';
  const shader = slotShader(node, slot);
  const isStandard = shader === 'pbr' || shader === 'apbr';

  const slotPath = `properties.materialOverrides.${slot.key}`;

  /** One field of this material. Path writes stamp exactly the field touched,
   *  so editing two materials (or two params) concurrently no longer clobbers.
   *  `persist: false` is the live gesture value; `true` commits one undo step.
   *  Commits go through mesh/multiEdit, so a multi-selection edits every
   *  selected avatar. */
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

  /** A row label with the "mixed" mark of its field (multi-selection). */
  const label = (
    text: string,
    key: keyof MaterialOverride,
    help?: React.ReactNode
  ) => (
    <span style={matLabel}>
      {text}
      {help}
      <MixedMark path={`${slotPath}.${key}`} />
    </span>
  );

  const colorRow = (
    text: string,
    key: MatColorKey,
    fallback: string,
    help?: React.ReactNode
  ) => (
    <div style={matRow}>
      {label(text, key, help)}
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
    text: string,
    key: MatNumKey,
    fallback: number,
    min: number,
    max: number,
    step: number,
    precision: number,
    help?: React.ReactNode
  ) => (
    <div style={matRow}>
      {label(text, key, help)}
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

  const checkRow = (
    text: string,
    key: 'flatShading' | 'doubleSided',
    fallback: boolean
  ) => (
    <div style={matRow}>
      {label(text, key)}
      <input
        type="checkbox"
        checked={val(key, fallback)}
        onChange={(e) =>
          patch({ [key]: e.target.checked } as Partial<MaterialOverride>, true)
        }
      />
    </div>
  );

  const alphaMode = val('alphaMode', d.alphaMode);

  return (
    <div
      ref={ref}
      className="vs-material-card"
      style={{
        border: '1px solid #2a2a2a',
        borderRadius: 6,
        marginBottom: 6,
        background: '#141414',
      }}
    >
      <button
        type="button"
        className="vs-material-card-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          width: '100%',
          padding: '5px 8px',
          cursor: 'pointer',
          userSelect: 'none',
          background: 'none',
          border: 0,
          textAlign: 'left',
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
        <ShaderTag shader={shader} />
      </button>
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
            {label(
              t('material.shader'),
              'shader',
              <HelpButton
                topic="materials"
                anchor="mode"
                tip={t('help.matMode')}
                size={12}
              />
            )}
            <div style={{ display: 'flex', gap: 0 }}>
              {(['mtoon', 'pbr', 'apbr'] as ShaderKind[]).map((s, i, arr) => {
                const active = shader === s;
                const disabled = s === 'mtoon' && !slot.supportsMToon;
                return (
                  <button
                    key={s}
                    type="button"
                    className="vs-material-shader"
                    aria-pressed={active}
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

          {/* Surface — every shader */}
          <SubHeading>{t('material.groupSurface')}</SubHeading>
          {colorRow(t('material.baseColor'), 'baseColor', d.baseColor)}
          {sliderRow(
            t('material.opacity'),
            'opacity',
            d.opacity,
            0,
            1,
            0.01,
            2
          )}
          <div style={matRow}>
            {label(t('material.alphaMode'), 'alphaMode')}
            <select
              value={alphaMode}
              onChange={(e) =>
                patch({ alphaMode: e.target.value as AlphaMode }, true)
              }
              style={selectStyle}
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
          {checkRow(t('material.doubleSided'), 'doubleSided', d.doubleSided)}
          {checkRow(t('material.flatShading'), 'flatShading', d.flatShading)}
          {sliderRow(
            t('material.normalSmoothing'),
            'normalSmoothing',
            0,
            0,
            1,
            0.01,
            2
          )}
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

          {/* Glow — every shader; one help for color + intensity */}
          <SubHeading
            help={
              <HelpButton
                topic="materials"
                anchor="emissive"
                tip={t('help.matEmissive')}
                size={12}
              />
            }
          >
            {t('material.groupGlow')}
          </SubHeading>
          {colorRow(t('material.emissive'), 'emissive', d.emissive)}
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
            {label(t('material.emissiveMap'), 'emissiveMapMode')}
            <select
              value={val('emissiveMapMode', 'original')}
              onChange={(e) =>
                patch(
                  { emissiveMapMode: e.target.value as EmissiveMapMode },
                  true
                )
              }
              style={selectStyle}
            >
              <option value="original">
                {t('material.emissiveMapOriginal')}
              </option>
              <option value="flat">{t('material.emissiveMapFlat')}</option>
              <option value="albedo">{t('material.emissiveMapAlbedo')}</option>
            </select>
          </div>

          {/* MToon-only */}
          {shader === 'mtoon' && (
            <>
              <SubHeading>{t('material.groupToon')}</SubHeading>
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

              <SubHeading>{t('material.groupRim')}</SubHeading>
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
                  <SubHeading>{t('material.groupOutline')}</SubHeading>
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
              <SubHeading
                help={
                  <HelpButton
                    topic="materials"
                    anchor="metalrough"
                    tip={t('help.matMetalRough')}
                    size={12}
                  />
                }
              >
                {t('material.groupReflections')}
              </SubHeading>
              {sliderRow(
                t('material.roughness'),
                'roughness',
                d.roughness,
                0,
                1,
                0.01,
                2
              )}
              {sliderRow(
                t('material.metalness'),
                'metalness',
                d.metalness,
                0,
                1,
                0.01,
                2
              )}
              {sliderRow(
                t('material.envIntensity'),
                'envMapIntensity',
                d.envMapIntensity,
                0,
                3,
                0.01,
                2,
                <HelpButton
                  topic="materials"
                  anchor="env"
                  tip={t('help.matEnv')}
                  size={12}
                />
              )}
            </>
          )}

          {/* APBR-only advanced lobes (MeshPhysicalMaterial) */}
          {shader === 'apbr' && (
            <>
              <div style={{ ...matRow, gap: 4, marginTop: 4 }}>
                <button
                  type="button"
                  className="vs-material-advanced"
                  aria-expanded={advOpen}
                  onClick={() => setAdvOpen((o) => !o)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    background: 'none',
                    border: 0,
                    padding: 0,
                    cursor: 'pointer',
                    userSelect: 'none',
                    color: '#888',
                    fontSize: 10,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: 0.5,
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
                </button>
                <HelpButton
                  topic="materials"
                  anchor="advanced"
                  tip={t('help.matAdvanced')}
                  size={12}
                />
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
              type="button"
              className="vs-material-reset"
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
});

/** The fold key of one material card (remembered per node and slot). */
export const materialFoldKey = (nodeId: string, slotKey: string) =>
  `material:${nodeId}:${slotKey}`;
