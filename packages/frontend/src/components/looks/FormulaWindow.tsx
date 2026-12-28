/**
 * The colour formula editor in its own floating window (LOOKS-10, plan
 * decision 3): a before → after swatch pair, the formula text, From, the
 * four sliders, Mix with, and Reset / Cancel / Apply. It works through its
 * row's `onPreview` / `onSet`: changes preview live, Apply writes, Cancel,
 * ✕ and Escape restore what was there. When its row goes away (selection
 * changes, the editor closes, the value's group folds) it cancels and
 * closes; opening another formula window cancels this one.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  adjustFormula,
  computeColor,
  NO_ADJUST,
  readAdjust,
  type ColorAdjust,
  type VarValue,
} from '@vspark/shared/looks';
import { FloatingWindow } from '../FloatingWindow';
import type { ColorScopeEntry } from './ColorFormulaField';

export const CHECKER =
  'repeating-conic-gradient(#666 0% 25%, #999 0% 50%) 50% / 8px 8px';

/** The cancel of the formula window that is open (only one at a time). */
let openCancel: (() => void) | null = null;

const WIDTH = 380;

const field = {
  display: 'flex',
  flexDirection: 'column',
  gap: 1,
  fontSize: 11,
  color: '#aaa',
} as const;

const swatchBg = (c: string | null) =>
  c ? `linear-gradient(${c}, ${c}), ${CHECKER}` : CHECKER;

/** `src` worked out over `scope` (`var(--key)` reads a scope value). */
export function computeIn(
  src: string,
  scope: readonly ColorScopeEntry[]
): ReturnType<typeof computeColor> {
  return computeColor(src, (name) => {
    const v = scope.find((e) => e.key === name)?.value;
    return v === null || v === undefined ? undefined : String(v);
  });
}

export function FormulaWindow({
  name,
  before,
  start,
  scope,
  anchor,
  onPreview,
  onApply,
  onCancel,
  onAbandon,
}: {
  /** The value's label (the window's title). */
  name: string;
  /** What the value shows when the window opens. */
  before: string;
  /** The formula (or colour) the window starts from. */
  start: string;
  /** The values the formula can read, without the value itself. */
  scope: readonly ColorScopeEntry[];
  /** The button that opened it: the window opens beside it. */
  anchor: DOMRect | null;
  onPreview: (v: VarValue) => void;
  onApply: (f: string) => void;
  /** Restores the value (the caller previews the original) and closes. */
  onCancel: () => void;
  /** It unmounts without Apply or Cancel after previewing (its row went
   *  away): the caller restores the value. */
  onAbandon: () => void;
}) {
  const { t } = useTranslation('looks');
  const initial = readAdjust(start);
  const [a, setA] = useState<ColorAdjust>(initial);
  const [text, setText] = useState(start);
  // Previewed something: an unmount without Apply has to restore it.
  const dirty = useRef(false);
  const done = useRef(false);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const abandonRef = useRef(onAbandon);
  abandonRef.current = onAbandon;

  useEffect(() => {
    const mine = () => {
      done.current = true;
      cancelRef.current();
    };
    if (openCancel) openCancel();
    openCancel = mine;
    return () => {
      if (openCancel === mine) openCancel = null;
      // The row went away (or the window was swapped out) without Apply.
      if (!done.current && dirty.current) abandonRef.current();
    };
    // Mount and unmount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const preview = (f: string) => {
    dirty.current = true;
    onPreview(f);
  };
  const set = (patch: Partial<ColorAdjust>) => {
    const next = { ...a, ...patch };
    setA(next);
    const f = adjustFormula(next);
    setText(f);
    preview(f);
  };
  const typed = (f: string) => {
    setText(f);
    setA(readAdjust(f || before || '#ffffff'));
    preview(f.trim() || start);
  };
  const cancel = () => {
    done.current = true;
    onCancel();
  };
  const apply = () => {
    done.current = true;
    onApply(text.trim() || adjustFormula(a));
  };

  const result = text.trim() ? computeIn(text.trim(), scope) : null;
  const after = result && 'value' in result ? result.value : null;
  const error = result && 'error' in result ? result.error : null;
  const isVar = (s: string) => /^var\(--[\w-]+\)$/.test(s);
  const baseChoice = isVar(a.base) ? a.base : '';
  // A base that isn't one of the values (a colour, a typed formula).
  const ownBase = !isVar(a.base)
    ? a.base
    : !isVar(initial.base)
      ? initial.base
      : null;
  const baseResult = computeIn(a.base, scope);
  const baseColour = 'value' in baseResult ? baseResult.value : null;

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
    <label style={field}>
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
  const swatch = (cls: string, c: string | null, bad = false) => (
    <span
      className={cls}
      title={c ?? undefined}
      style={{
        width: 56,
        height: 32,
        borderRadius: 4,
        flexShrink: 0,
        border: `1px solid ${bad ? '#c55' : '#555'}`,
        background: bad ? '#3a2222' : swatchBg(c),
      }}
    />
  );

  return createPortal(
    <FloatingWindow
      id="looks.colorFormula"
      title={t('formula.windowTitle', { name })}
      className="vs-color-formula-window"
      closeClassName="vs-color-formula-close"
      onClose={cancel}
      escape="focus"
      help={{
        topic: 'looks',
        anchor: 'derived-colours',
        tip: t('formula.help'),
      }}
      width={WIDTH}
      maxHeight="calc(100vh - 16px)"
      defaultPlace={(vw, vh) => {
        if (!anchor) return { x: (vw - WIDTH) / 2, y: vh * 0.15 };
        // Beside the row: left of it when there is room, else right.
        const left = anchor.left - WIDTH - 12;
        const x = left >= 8 ? left : Math.min(anchor.right + 12, vw - WIDTH);
        return { x, y: Math.max(8, Math.min(anchor.top - 40, vh - 480)) };
      }}
    >
      <div
        className="vs-color-adjust"
        style={{
          padding: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          fontSize: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={field}>
            <span>{t('formula.before')}</span>
            {swatch('vs-color-adjust-before', before || null)}
          </span>
          <span style={{ color: '#888', paddingTop: 12 }}>→</span>
          <span style={field}>
            <span>{t('formula.after')}</span>
            {swatch('vs-color-adjust-after', after, !!error)}
          </span>
          <span
            className="vs-color-adjust-hex"
            style={{
              paddingTop: 12,
              fontFamily: 'monospace',
              color: error ? '#e88' : '#ccc',
            }}
          >
            {after ?? '—'}
          </span>
        </div>
        <label style={field}>
          <span>{t('formula.formula')}</span>
          <input
            type="text"
            className="vs-color-adjust-formula"
            value={text}
            title={t('formula.tip')}
            spellCheck={false}
            onChange={(e) => typed(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') apply();
            }}
            style={{ width: '100%', fontFamily: 'monospace', fontSize: 11 }}
          />
        </label>
        {error && (
          <div
            className="vs-color-adjust-error"
            style={{ color: '#e88', fontSize: 11 }}
          >
            {t(`formula.error.${error.code}`, { detail: error.detail ?? '' })}
          </div>
        )}
        <label style={field}>
          <span>{t('formula.base')}</span>
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span
              className="vs-color-adjust-base-swatch"
              title={baseColour ?? undefined}
              style={{
                width: 18,
                height: 18,
                borderRadius: 3,
                flexShrink: 0,
                border: '1px solid #555',
                background: swatchBg(baseColour),
              }}
            />
            <select
              className="vs-color-adjust-base"
              value={baseChoice}
              onChange={(e) =>
                set({ base: e.target.value || ownBase || initial.base })
              }
              style={{ flex: 1, minWidth: 0 }}
            >
              {ownBase !== null && (
                <option value="">
                  {t('formula.baseOwn', { value: ownBase })}
                </option>
              )}
              {scope.map((s) => (
                <option key={s.key} value={`var(--${s.key})`}>
                  {s.label}
                </option>
              ))}
            </select>
          </span>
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
        <label style={field}>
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
            marginTop: 4,
          }}
        >
          <button
            type="button"
            className="vs-color-adjust-reset"
            onClick={() => set({ ...NO_ADJUST, mix: undefined })}
          >
            {t('formula.reset')}
          </button>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="vs-color-adjust-cancel"
            onClick={cancel}
          >
            {t('formula.cancel')}
          </button>
          <button
            type="button"
            className="vs-color-adjust-apply"
            onClick={apply}
          >
            {t('formula.apply')}
          </button>
        </div>
      </div>
    </FloatingWindow>,
    document.body
  );
}
