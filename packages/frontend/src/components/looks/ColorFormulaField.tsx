/**
 * A colour value that can be a formula in CSS syntax (user decision
 * 2026-12-21): `oklch(from var(--accent) calc(l - 0.1) c h)`,
 * `color-mix(…)`, `contrast-color(…)`, and vspark's own `readable(…)`. vspark
 * computes the result; the field shows it as a swatch next to the formula,
 * and why when it can't. The Σ
 * button switches between a plain colour and a formula; "Adjust" writes the
 * formula from a base value and sliders (lightness, saturation, hue,
 * opacity, mixing with another value).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal, Sigma } from 'lucide-react';
import {
  adjustFormula,
  formulaNames,
  NO_ADJUST,
  readAdjust,
  type ColorAdjust,
  type ResolvedVar,
  type VarValue,
} from '@vspark/shared/looks';
import { ColorPicker } from '../ColorPicker';
import { DraftText } from '../editor/actions/draftInputs';
import { HelpButton } from '../../help/HelpButton';

/** A colour value the formula can use: `var(--key)`. */
export interface ColorScopeEntry {
  key: string;
  label: string;
  value: VarValue;
}

const CHECKER =
  'repeating-conic-gradient(#666 0% 25%, #999 0% 50%) 50% / 8px 8px';

const iconBtn = (on: boolean) => ({
  background: on ? '#3a4a5e' : '#2a2a2a',
  border: '1px solid #444',
  color: on ? '#cde' : '#aaa',
  borderRadius: 3,
  padding: '2px 4px',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
});

export function ColorFormulaField({
  r,
  scope,
  className,
  onSet,
  onPreview,
  layout = (inline, below) => (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        flex: 1,
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {inline}
      </div>
      {below}
    </div>
  ),
}: {
  r: ResolvedVar;
  /** Places the parts: `inline` (swatch and buttons) on the value's line,
   *  `below` (the formula, its error, the adjust helper) on a full-width
   *  line under it — a formula needs the room. */
  layout?: (inline: ReactNode, below: ReactNode) => ReactNode;
  /** The values a formula here can read (the theme's in a theme, the
   *  look's in a look or on an element). */
  scope: readonly ColorScopeEntry[];
  className: string;
  onSet: (v: VarValue) => void;
  onPreview: (v: VarValue) => void;
}) {
  const { t } = useTranslation('looks');
  const [fx, setFx] = useState(!!r.formula);
  const [adjusting, setAdjusting] = useState(false);
  useEffect(() => {
    if (r.formula) setFx(true);
  }, [r.formula]);
  const shown =
    r.value === null || r.value === undefined ? '' : String(r.value);

  if (!fx)
    return layout(
      <>
        <ColorPicker
          className={className}
          value={shown}
          fallback="#ffffff"
          alpha={r.decl.alpha}
          onPreview={(v) => onPreview(v)}
          onChange={(v) => onSet(v)}
          height={24}
        />
        <button
          type="button"
          className="vs-look-var-fx"
          title={t('formula.toFormula')}
          onClick={() => {
            setFx(true);
            setAdjusting(true);
          }}
          style={iconBtn(false)}
        >
          <Sigma size={12} />
        </button>
      </>,
      null
    );

  const formula = r.formula ?? shown;
  // A formula over a value that has no colour yet (a new theme's frame):
  // not an error, it shows once that value is set.
  const waitingFor =
    !r.error && !shown && r.formula
      ? formulaNames(r.formula)
          .map((k) => scope.find((e) => e.key === k))
          .filter(
            (e): e is ColorScopeEntry =>
              !!e && (e.value === null || e.value === undefined)
          )
          .map((e) => e.label)
      : [];
  const inline = (
    <>
      <span
        className="vs-look-var-result"
        title={r.error ? undefined : shown}
        style={{
          width: 40,
          height: 22,
          flexShrink: 0,
          borderRadius: 3,
          border: `1px solid ${r.error ? '#c55' : '#555'}`,
          background: r.error
            ? '#3a2222'
            : shown
              ? `linear-gradient(${shown}, ${shown}), ${CHECKER}`
              : CHECKER,
        }}
      />
      <span style={{ flex: 1 }} />
      <button
        type="button"
        className="vs-look-var-adjust"
        title={t('formula.adjust')}
        onClick={() => setAdjusting((o) => !o)}
        style={iconBtn(adjusting)}
      >
        <SlidersHorizontal size={12} />
      </button>
      <button
        type="button"
        className="vs-look-var-fx"
        title={t('formula.toPlain')}
        onClick={() => {
          setFx(false);
          setAdjusting(false);
          // Keep what it shows now, as a plain colour.
          if (r.formula && !r.error) onSet(shown);
        }}
        style={iconBtn(true)}
      >
        <Sigma size={12} />
      </button>
    </>
  );
  const below = (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}
    >
      <div style={{ display: 'flex', minWidth: 0 }}>
        <DraftText
          className={`vs-look-var-formula ${className}`}
          value={formula}
          title={t('formula.tip')}
          onCommit={(v) => onSet(v.trim() || null)}
        />
      </div>
      {r.error && (
        <div
          className="vs-look-var-error"
          style={{ color: '#e88', fontSize: 11 }}
        >
          {t(`formula.error.${r.error.code}`, { detail: r.error.detail ?? '' })}
        </div>
      )}
      {waitingFor.length > 0 && (
        <div style={{ color: '#999', fontSize: 11 }}>
          {t('formula.waiting', { names: waitingFor.join(', ') })}
        </div>
      )}
      {adjusting && (
        <AdjustPanel
          start={readAdjust(formula || shown || '#ffffff')}
          scope={scope.filter((s) => s.key !== r.key)}
          onPreview={(f) => onPreview(f)}
          onApply={(f) => {
            onSet(f);
            setAdjusting(false);
          }}
          onCancel={() => {
            onPreview(r.formula ?? r.value);
            setAdjusting(false);
          }}
        />
      )}
    </div>
  );
  return layout(inline, below);
}

function AdjustPanel({
  start,
  scope,
  onPreview,
  onApply,
  onCancel,
}: {
  start: ColorAdjust;
  scope: readonly ColorScopeEntry[];
  onPreview: (f: string) => void;
  onApply: (f: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('looks');
  const [a, setA] = useState<ColorAdjust>(start);
  const set = (patch: Partial<ColorAdjust>) => {
    const next = { ...a, ...patch };
    setA(next);
    onPreview(adjustFormula(next));
  };
  const isVar = (s: string) => /^var\(--[\w-]+\)$/.test(s);
  const baseChoice = isVar(a.base) ? a.base : '';
  const slider = (
    cls: string,
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    shown: string,
    on: (v: number) => void
  ) => (
    <label
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        fontSize: 11,
        color: '#aaa',
      }}
    >
      <span style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{label}</span>
        <span style={{ color: '#ccc' }}>{shown}</span>
      </span>
      <input
        type="range"
        className={cls}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => on(Number(e.target.value))}
        style={{ width: '100%', minWidth: 60, margin: 0 }}
      />
    </label>
  );
  const sign = (v: number) => (v > 0 ? `+${v}` : String(v));
  return (
    <div
      className="vs-color-adjust"
      style={{
        border: '1px solid #444',
        borderRadius: 4,
        padding: 6,
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        background: '#1e1e1e',
      }}
    >
      <label
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          fontSize: 11,
          color: '#aaa',
        }}
      >
        <span>{t('formula.base')}</span>
        <select
          className="vs-color-adjust-base"
          value={baseChoice}
          onChange={(e) => set({ base: e.target.value || start.base })}
          style={{ width: '100%' }}
        >
          {!isVar(start.base) && (
            <option value="">
              {t('formula.baseOwn', { value: start.base })}
            </option>
          )}
          {scope.map((s) => (
            <option key={s.key} value={`var(--${s.key})`}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {slider(
        'vs-color-adjust-lightness',
        t('formula.lightness'),
        Math.round(a.lightness * 100),
        -60,
        60,
        1,
        sign(Math.round(a.lightness * 100)),
        (v) => set({ lightness: v / 100 })
      )}
      {slider(
        'vs-color-adjust-saturation',
        t('formula.saturation'),
        Math.round(a.saturation * 100),
        0,
        200,
        5,
        `${Math.round(a.saturation * 100)}%`,
        (v) => set({ saturation: v / 100 })
      )}
      {slider(
        'vs-color-adjust-hue',
        t('formula.hue'),
        a.hue,
        -180,
        180,
        5,
        `${sign(a.hue)}°`,
        (v) => set({ hue: v })
      )}
      {slider(
        'vs-color-adjust-opacity',
        t('formula.opacity'),
        Math.round(a.opacity * 100),
        0,
        100,
        5,
        `${Math.round(a.opacity * 100)}%`,
        (v) => set({ opacity: v / 100 })
      )}
      <label
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          fontSize: 11,
          color: '#aaa',
        }}
      >
        <span>{t('formula.mixWith')}</span>
        <select
          className="vs-color-adjust-mix"
          value={a.mix?.with ?? ''}
          onChange={(e) =>
            set({
              mix: e.target.value
                ? { with: e.target.value, amount: a.mix?.amount || 0.3 }
                : undefined,
            })
          }
          style={{ flex: 1, minWidth: 0 }}
        >
          <option value="">{t('formula.mixNone')}</option>
          {scope.map((s) => (
            <option key={s.key} value={`var(--${s.key})`}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {a.mix &&
        slider(
          'vs-color-adjust-mix-amount',
          t('formula.mixAmount'),
          Math.round(a.mix.amount * 100),
          0,
          100,
          5,
          `${Math.round(a.mix.amount * 100)}%`,
          (v) => set({ mix: { ...a.mix!, amount: v / 100 } })
        )}
      <div
        style={{
          display: 'flex',
          gap: 6,
          justifyContent: 'flex-end',
          alignItems: 'center',
        }}
      >
        <HelpButton
          topic="looks"
          anchor="derived-colours"
          tip={t('formula.help')}
        />
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="vs-color-adjust-reset"
          onClick={() => set({ ...NO_ADJUST, mix: undefined })}
        >
          {t('formula.reset')}
        </button>
        <button
          type="button"
          className="vs-color-adjust-cancel"
          onClick={onCancel}
        >
          {t('formula.cancel')}
        </button>
        <button
          type="button"
          className="vs-color-adjust-apply"
          onClick={() => onApply(adjustFormula(a))}
        >
          {t('formula.apply')}
        </button>
      </div>
    </div>
  );
}
