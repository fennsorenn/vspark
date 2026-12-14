import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssetFile } from '../../api/client';
import type { ComposeLayerRecord } from '../../store/editorStore';
import { useLayerField } from '../../hooks/useMeshField';
import { NumInput, VecInput } from './numericInputs';
import { HelpButton } from '../../help/HelpButton';
import {
  FRAME_DEFAULTS,
  FRAME_REPEATS,
  FRAME_STYLES,
  type FrameConfig,
} from './composeFrame';
import {
  label,
  row,
  sectionHeader,
  select,
  textInput,
} from './composePropStyles';

/** Settings of a frame layer: CSS styles, or a 9-slice image. */
export function ComposeFrameProperties({
  layer,
  assets,
  commit,
  pickButton,
}: {
  layer: ComposeLayerRecord;
  assets: AssetFile[];
  commit: (patch: Partial<ComposeLayerRecord>) => void;
  /** The "Pick…" button that opens the image assets in the drawer. */
  pickButton: ReactNode;
}) {
  const { t } = useTranslation('compose');
  const cfg = layer.config as FrameConfig;
  const mode = cfg.mode === 'image' ? 'image' : 'css';
  const style = cfg.style ?? FRAME_DEFAULTS.style;
  const set = (patch: Partial<FrameConfig>) =>
    commit({ config: { ...layer.config, ...patch } });
  // Custom CSS commits on blur: half-typed, it would flash broken frames.
  const cssField = useLayerField<string>(layer.id, 'config.css', '', {
    livePreview: false,
  });

  const colorInput = (
    key: 'color' | 'color2',
    vs: string,
    fallback: string
  ) => (
    <input
      className={vs}
      type="color"
      value={/^#[0-9a-f]{6}$/i.test(cfg[key] ?? '') ? cfg[key] : fallback}
      onChange={(e) => set({ [key]: e.target.value })}
      style={{
        width: 40,
        height: 26,
        padding: 0,
        border: '1px solid #3a3a3a',
        borderRadius: 4,
        background: '#2a2a2a',
        cursor: 'pointer',
      }}
    />
  );

  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionFrame')}</span>
        <HelpButton topic="compose" anchor="frames" tip={t('help.frame')} />
      </div>
      <div style={row}>
        <span style={label}>{t('properties.frame.mode')}</span>
        <select
          className="vs-frame-mode"
          value={mode}
          onChange={(e) => set({ mode: e.target.value as FrameConfig['mode'] })}
          style={select}
        >
          <option value="css">{t('properties.frame.modeCss')}</option>
          <option value="image">{t('properties.frame.modeImage')}</option>
        </select>
      </div>

      {mode === 'css' && (
        <>
          <div style={row}>
            <span style={label}>{t('properties.frame.style')}</span>
            <select
              className="vs-frame-style"
              value={style}
              onChange={(e) =>
                set({ style: e.target.value as FrameConfig['style'] })
              }
              style={select}
            >
              {FRAME_STYLES.map((s) => (
                <option key={s} value={s}>
                  {t(`properties.frame.styles.${s}`)}
                </option>
              ))}
            </select>
          </div>
          {style !== 'custom' && (
            <>
              <div style={row}>
                <span style={label}>{t('properties.frame.color')}</span>
                {colorInput('color', 'vs-frame-color', FRAME_DEFAULTS.color)}
                {style === 'gradient' &&
                  colorInput(
                    'color2',
                    'vs-frame-color2',
                    FRAME_DEFAULTS.color2
                  )}
              </div>
              <div style={row}>
                <span style={label}>{t('properties.frame.thickness')}</span>
                <NumInput
                  className="vs-frame-thickness"
                  value={cfg.thickness ?? FRAME_DEFAULTS.thickness}
                  min={0}
                  step={1}
                  precision={0}
                  suffix="px"
                  onChange={(v) => set({ thickness: v })}
                  style={{ flex: 1, minWidth: 0 }}
                />
              </div>
              {style !== 'gradient' && (
                <div style={row}>
                  <span style={label}>{t('properties.frame.radius')}</span>
                  <NumInput
                    className="vs-frame-radius"
                    value={cfg.radius ?? 0}
                    min={0}
                    step={1}
                    precision={0}
                    suffix="px"
                    onChange={(v) => set({ radius: v })}
                    style={{ flex: 1, minWidth: 0 }}
                  />
                </div>
              )}
            </>
          )}
          {style === 'custom' && (
            <>
              <textarea
                className="vs-frame-css"
                {...cssField.bind()}
                placeholder="border: 6px solid #fff; border-radius: 12px; box-shadow: 0 0 12px #fff;"
                rows={4}
                spellCheck={false}
                style={{
                  ...textInput,
                  resize: 'vertical',
                  fontFamily: 'monospace',
                  fontSize: 12,
                }}
              />
              <div style={{ fontSize: 10, color: '#666', marginTop: 4 }}>
                {t('properties.frame.cssHint')}
              </div>
            </>
          )}
        </>
      )}

      {mode === 'image' && (
        <>
          <div style={{ ...row, marginTop: 6 }}>
            <span style={label}>{t('properties.frame.image')}</span>
            <select
              className="vs-frame-image"
              value={layer.assetId ?? ''}
              onChange={(e) => commit({ assetId: e.target.value || null })}
              style={select}
            >
              <option value="">{t('properties.optionNoneAsset')}</option>
              {assets
                .filter((a) => a.kind === 'image')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
            {pickButton}
          </div>
          <div style={{ fontSize: 11, color: '#999', margin: '6px 0 4px' }}>
            {t('properties.frame.slice')}
          </div>
          <VecInput
            className="vs-frame-slice"
            values={cfg.slice ?? FRAME_DEFAULTS.slice!}
            labels={['T', 'R', 'B', 'L']}
            step={1}
            min={0}
            precision={0}
            onCommit={(next) =>
              set({ slice: next.slice(0, 4) as FrameConfig['slice'] })
            }
          />
          <div style={{ ...row, marginTop: 6 }}>
            <span style={label}>{t('properties.frame.width')}</span>
            <NumInput
              className="vs-frame-width"
              value={cfg.width ?? FRAME_DEFAULTS.width!}
              min={0}
              step={1}
              precision={0}
              suffix="px"
              onChange={(v) => set({ width: v })}
              style={{ flex: 1, minWidth: 0 }}
            />
          </div>
          <div style={row}>
            <span style={label}>{t('properties.frame.repeat')}</span>
            <select
              className="vs-frame-repeat"
              value={cfg.repeat ?? 'stretch'}
              onChange={(e) =>
                set({ repeat: e.target.value as FrameConfig['repeat'] })
              }
              style={select}
            >
              {FRAME_REPEATS.map((r) => (
                <option key={r} value={r}>
                  {t(`properties.frame.repeats.${r}`)}
                </option>
              ))}
            </select>
          </div>
          <label
            className="vs-frame-fill"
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
              checked={cfg.fill === true}
              onChange={(e) => set({ fill: e.target.checked })}
            />
            {t('properties.frame.fill')}
          </label>
        </>
      )}
    </>
  );
}
