/**
 * A colour value that can be a formula in CSS syntax (user decision
 * 2026-12-21): `oklch(from var(--accent) calc(l - 0.1) c h)`,
 * `color-mix(…)`, `contrast-color(…)`, and vspark's own `readable(…)`. vspark
 * computes the result; the field shows it as a swatch next to the formula,
 * and why when it can't. The Σ
 * button switches between a plain colour and a formula; "Adjust" opens the
 * formula window (`FormulaWindow`), which writes the formula from a base
 * value and sliders (lightness, saturation, hue, opacity, mixing with
 * another value).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal, Sigma } from 'lucide-react';
import {
  formulaNames,
  type ResolvedVar,
  type VarValue,
} from '@vspark/shared/looks';
import { ColorPicker } from '../ColorPicker';
import { DraftText } from '../editor/actions/draftInputs';
import { CHECKER, FormulaWindow } from './FormulaWindow';

/** A colour value the formula can use: `var(--key)`. */
export interface ColorScopeEntry {
  key: string;
  label: string;
  value: VarValue;
}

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
  // What the value showed, and the button's place, when the window opened.
  const [opened, setOpened] = useState<{
    before: string;
    start: string;
    original: VarValue;
    /** Restores the value it was opened on, even if the field has since
     *  been handed another target. */
    restore: () => void;
    anchor: DOMRect | null;
  } | null>(null);
  // Σ back to a plain colour keeps what the window previews.
  const keepPreview = useRef(false);
  const adjustRef = useRef<HTMLButtonElement>(null);
  const fxRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (r.formula) setFx(true);
  }, [r.formula]);
  const shown =
    r.value === null || r.value === undefined ? '' : String(r.value);
  const open = (from: HTMLElement | null, start: string) => {
    keepPreview.current = false;
    const original = r.formula ?? r.value;
    const previewOpened = onPreview;
    setOpened({
      before: shown,
      start,
      original,
      restore: () => previewOpened(original),
      anchor: from?.getBoundingClientRect() ?? null,
    });
    setAdjusting(true);
  };
  const close = () => {
    setAdjusting(false);
    setOpened(null);
  };
  const label =
    scope.find((e) => e.key === r.key)?.label || r.decl.label || r.key;
  const win =
    adjusting && opened ? (
      <FormulaWindow
        name={label}
        before={opened.before}
        start={opened.start}
        scope={scope.filter((s) => s.key !== r.key)}
        anchor={opened.anchor}
        onPreview={(f) => onPreview(f)}
        onApply={(f) => {
          onSet(f);
          close();
        }}
        onCancel={() => {
          opened.restore();
          close();
        }}
        onAbandon={() => {
          if (!keepPreview.current) opened.restore();
        }}
      />
    ) : null;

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
          ref={fxRef}
          type="button"
          className="vs-look-var-fx"
          title={t('formula.toFormula')}
          onClick={() => {
            setFx(true);
            open(fxRef.current, shown || '#ffffff');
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
        ref={adjustRef}
        type="button"
        className="vs-look-var-adjust"
        title={t('formula.adjust')}
        aria-expanded={adjusting}
        onClick={() =>
          adjusting && opened
            ? (opened.restore(), close())
            : open(adjustRef.current, formula || shown || '#ffffff')
        }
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
          if (adjusting) {
            keepPreview.current = true;
            close();
          }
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
      {win}
    </div>
  );
  return layout(inline, below);
}
