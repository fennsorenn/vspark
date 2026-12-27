/**
 * An element's Visibility in its properties (user decisions 2026-12-21):
 * how visible it is while its content is idle, normally, and for a while
 * after a change (elementVisibility).
 */
import { useTranslation } from 'react-i18next';
import type { ComposeLayerRecord } from '../../store/editorStore';
import { HelpButton } from '../../help/HelpButton';
import { SliderInput } from './numericInputs';
import { label, row, sectionHeader } from './composePropStyles';
import {
  DEFAULT_CHANGED_OPACITY,
  EDITOR_MIN_OPACITY,
  visibilityOf,
  type ElementVisibility,
} from './elementVisibility';

export function VisibilitySection({
  layer,
  commit,
}: {
  layer: ComposeLayerRecord;
  /** Writes only the fields given: the others stay as stored (or unset, and
   *  so at their defaults), also on the other layers of a multi-selection. */
  commit: (patch: Partial<ElementVisibility>) => void;
}) {
  const { t } = useTranslation('compose');
  const v = visibilityOf(layer.config);
  const set = commit;
  const slider = (
    cls: string,
    text: string,
    value: number,
    max: number,
    step: number,
    onChange: (n: number) => void,
    tip?: string
  ) => (
    <div style={row}>
      <span style={label} title={tip}>
        {text}
      </span>
      <SliderInput
        className={cls}
        value={value}
        min={0}
        max={max}
        step={step}
        precision={2}
        onChange={onChange}
        style={{ flex: 1 }}
      />
    </div>
  );
  const onChange = v.changed !== null;
  // Resting below the editor's floor: say why it still shows when selected.
  const rests = Math.min(v.normal, v.idle) < EDITOR_MIN_OPACITY;
  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionVisibility')}</span>
        <HelpButton
          topic="compose"
          anchor="element-visibility"
          tip={t('help.elementVisibility')}
        />
      </div>
      {slider(
        'vs-layer-vis-normal',
        t('properties.visNormal'),
        v.normal,
        1,
        0.01,
        (n) => set({ normal: n }),
        t('properties.visNormalTip')
      )}
      {slider(
        'vs-layer-vis-idle',
        t('properties.visIdle'),
        v.idle,
        1,
        0.01,
        (n) => set({ idle: n }),
        t('properties.visIdleTip')
      )}
      <div style={row}>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 12,
            color: '#bbb',
            cursor: 'pointer',
          }}
          title={t('properties.visChangedTip')}
        >
          <input
            type="checkbox"
            className="vs-layer-vis-changed-on"
            checked={onChange}
            onChange={(e) =>
              set({
                changed: e.target.checked ? DEFAULT_CHANGED_OPACITY : null,
              })
            }
          />
          {t('properties.visChangedOn')}
        </label>
      </div>
      {onChange && (
        <>
          {slider(
            'vs-layer-vis-changed',
            t('properties.visChanged'),
            v.changed!,
            1,
            0.01,
            (n) => set({ changed: n })
          )}
          {slider(
            'vs-layer-vis-hold',
            t('properties.visHold'),
            v.hold,
            60,
            0.5,
            (n) => set({ hold: n })
          )}
        </>
      )}
      {slider(
        'vs-layer-vis-fade-in',
        t('properties.visFadeIn'),
        v.fadeIn,
        3,
        0.05,
        (n) => set({ fadeIn: n })
      )}
      {slider(
        'vs-layer-vis-fade-out',
        t('properties.visFadeOut'),
        v.fadeOut,
        5,
        0.05,
        (n) => set({ fadeOut: n })
      )}
      {rests && (
        <div
          style={{ fontSize: 10, color: '#777', lineHeight: 1.4, marginTop: 2 }}
        >
          {t('properties.visEditorHint', {
            percent: Math.round(EDITOR_MIN_OPACITY * 100),
          })}
        </div>
      )}
    </>
  );
}
