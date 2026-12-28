/**
 * The variables of a look, on one level (an element, a look, a theme), with
 * an icon per value saying where it comes from: the theme, the look, or the
 * element (user decision 2026-12-16). The icon's tooltip says what the value
 * is bound to; it is a reset button only when the value is set on the level
 * being edited. Values not set on the level being edited are drawn paler.
 */
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Brush,
  ChevronDown,
  ChevronRight,
  Palette,
  PenLine,
  Circle,
} from 'lucide-react';
import { withPx, type CompositeSetting } from '@vspark/shared/composites';
import type { ResolvedVar, VarSource, VarValue } from '@vspark/shared/looks';
import { ColorFormulaField, type ColorScopeEntry } from './ColorFormulaField';
import { DraftText, DraftNumber } from '../editor/actions/draftInputs';
import { useFontSuggestions } from '../editor/fonts/fontList';
import { useAssets } from '../../mesh/assets';
import { AssetOptions } from '../editor/AssetOptions';
import { useFoldMap } from '../../lib/folds';

export type LookLevel = 'element' | 'look' | 'theme';

/** The label of a variable: its own, or the built-in translation. */
export function useVarLabel(): (
  r: Pick<ResolvedVar, 'key' | 'decl'>
) => string {
  const { t } = useTranslation('looks');
  return (r) =>
    r.decl.label ||
    (r.decl.labelKey
      ? t(r.decl.labelKey, { defaultValue: r.key })
      : t(`var.${r.key}`, { defaultValue: r.key }));
}

const ICONS: Record<VarSource, typeof Brush> = {
  theme: Palette,
  look: Brush,
  element: PenLine,
  default: Brush,
  fallback: Circle,
};

const show = (v: VarValue) =>
  v === null || v === undefined || v === '' ? '—' : String(v);

/** The source icon of one value. */
export function SourceIcon({
  r,
  level,
  onReset,
}: {
  r: ResolvedVar;
  level: LookLevel;
  onReset: () => void;
}) {
  const { t } = useTranslation('looks');
  // On this level the value is "own" when its source is this level.
  const own =
    (level === 'element' && r.source === 'element') ||
    (level === 'look' && r.source === 'look') ||
    (level === 'theme' && r.source === 'theme');
  const Icon = ICONS[r.source];
  const bound =
    level === 'theme' && r.boundSource === 'default'
      ? t('source.boundSlot', { value: show(r.bound) })
      : r.boundSource === 'theme' && r.boundTheme
        ? t('source.boundTheme', {
            theme: r.boundTheme.name,
            key: r.boundTheme.key,
            value: show(r.bound),
          })
        : r.boundSource === 'look' || r.boundSource === 'default'
          ? t('source.boundLook', { value: show(r.bound) })
          : t('source.boundNone');
  const title = !own
    ? bound
    : level === 'look'
      ? `${t('source.own.look')} — ${t('source.resetLook')}`
      : `${t(`source.own.${level}`)} — ${t('source.resetTo', { bound })}`;
  // A theme's value resets only to a colour slot's standard formula.
  const resettable = own && (level !== 'theme' || r.boundSource === 'default');
  return (
    <button
      type="button"
      className="vs-look-var-source"
      title={title}
      aria-label={title}
      disabled={!resettable}
      onClick={resettable ? onReset : undefined}
      style={{
        background: 'none',
        border: 'none',
        padding: 2,
        cursor: resettable ? 'pointer' : 'default',
        color: own ? '#ffcc66' : '#777',
        display: 'flex',
        flexShrink: 0,
      }}
    >
      <Icon size={13} />
    </button>
  );
}

/** The editor control of one variable. */
function VarControl({
  r,
  scope,
  onSet,
  onPreview,
}: {
  r: ResolvedVar;
  scope: readonly ColorScopeEntry[];
  onSet: (v: VarValue) => void;
  onPreview: (v: VarValue) => void;
}) {
  const { t } = useTranslation('looks');
  const fonts = useFontSuggestions(r.decl.type === 'font');
  const assets = useAssets();
  const keyCls = `vs-look-var-${r.key}`;
  const str = r.value === null || r.value === undefined ? '' : String(r.value);
  switch (r.decl.type) {
    case 'color':
      return (
        <ColorFormulaField
          r={r}
          scope={scope}
          className={`vs-look-var ${keyCls}`}
          onPreview={onPreview}
          onSet={onSet}
        />
      );
    case 'length':
      return (
        <DraftText
          className={`vs-look-var ${keyCls}`}
          value={typeof r.value === 'number' ? `${r.value}px` : str}
          normalize={withPx}
          title={t('lengthTip')}
          onCommit={(v) => onSet(v)}
        />
      );
    case 'number':
      return (
        <DraftNumber
          className={`vs-look-var ${keyCls}`}
          value={typeof r.value === 'number' ? r.value : Number(str) || 0}
          min={r.decl.min}
          step={r.decl.step}
          onCommit={(v) => onSet(v)}
        />
      );
    case 'font':
      return (
        <DraftText
          className={`vs-look-var ${keyCls}`}
          value={str}
          suggestions={fonts}
          onCommit={(v) => onSet(v)}
        />
      );
    case 'enum':
      return (
        <select
          className={`vs-look-var ${keyCls}`}
          value={str}
          onChange={(e) => onSet(e.target.value)}
          style={{ flex: 1, minWidth: 0 }}
        >
          {(r.decl.options ?? []).map((o) => (
            <option key={o} value={o}>
              {t(`option.${r.key}.${o}`, { defaultValue: o })}
            </option>
          ))}
        </select>
      );
    case 'toggle':
      return (
        <input
          type="checkbox"
          className={`vs-look-var ${keyCls}`}
          checked={r.value === true}
          onChange={(e) => onSet(e.target.checked)}
        />
      );
    case 'image':
      return (
        <select
          className={`vs-look-var ${keyCls}`}
          value={str}
          onChange={(e) => onSet(e.target.value || null)}
          style={{ flex: 1, minWidth: 0 }}
        >
          <option value="">{t('noImage')}</option>
          <AssetOptions assets={assets.filter((a) => a.kind === 'image')} />
        </select>
      );
    default:
      return (
        <DraftText
          className={`vs-look-var ${keyCls}`}
          value={str}
          onCommit={(v) => onSet(v)}
        />
      );
  }
}

/**
 * Every variable of a look on `level`. `onSet(key, value)` writes the value
 * on this level, `onReset(key)` removes it there (the value then follows the
 * level below), `onPreview` is the live value while dragging.
 */
export function LookVarsEditor({
  resolved,
  level,
  onSet,
  onReset,
  onPreview,
  extra,
  scopeFrom,
}: {
  resolved: readonly ResolvedVar[];
  level: LookLevel;
  onSet: (key: string, value: VarValue) => void;
  onReset: (key: string) => void;
  onPreview: (key: string, value: VarValue) => void;
  /** Rendered after a variable's control (e.g. a Pick button for images). */
  extra?: (r: ResolvedVar) => ReactNode;
  /** Every value of the level, when `resolved` shows only some of them
   *  (the theme editor splits its rows): what a formula can read. */
  scopeFrom?: readonly ResolvedVar[];
}) {
  const label = useVarLabel();
  const { t } = useTranslation('looks');
  // Remembered per group name, the same in every look (lib/folds.ts).
  const folds = useFoldMap('lookVars.group:');
  if (resolved.length === 0) return null;
  // The colours a formula on this level can read (`var(--key)`).
  const scope: ColorScopeEntry[] = (scopeFrom ?? resolved)
    .filter((r) => r.decl.type === 'color')
    .map((r) => ({ key: r.key, label: label(r), value: r.value }));
  // Rows of a group follow its header; groups of extras (text, panel) start
  // closed unless one of their values is set on the level being edited.
  const isOpenByDefault = (g: string) =>
    !FOLDED.has(g) ||
    resolved.some((r) => r.decl.group === g && r.source === level);
  const isOpen = (g: string) => folds.isOpen(g, isOpenByDefault(g));
  const rows: ReactNode[] = [];
  let group: string | undefined;
  // A group's values together, the groups in order of their first value (a
  // look may list them interleaved).
  const firstOf = new Map<string | undefined, number>();
  resolved.forEach((r, i) => {
    if (!firstOf.has(r.decl.group)) firstOf.set(r.decl.group, i);
  });
  const ordered = resolved
    .map((r, i) => ({ r, i }))
    .sort(
      (a, b) =>
        firstOf.get(a.r.decl.group)! - firstOf.get(b.r.decl.group)! || a.i - b.i
    )
    .map((x) => x.r);
  for (const r of ordered) {
    const g = r.decl.group;
    if (g && g !== group) {
      const o = isOpen(g);
      rows.push(
        <button
          key={`group-${g}`}
          type="button"
          className={`vs-look-group vs-look-group-${g}`}
          onClick={() => folds.toggle(g, isOpenByDefault(g))}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            background: 'none',
            border: 'none',
            color: '#888',
            fontSize: 11,
            padding: '4px 0 0',
            cursor: 'pointer',
          }}
        >
          {o ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {t(`group.${g}`, { defaultValue: g })}
        </button>
      );
    }
    group = g;
    if (g && !isOpen(g)) continue;
    rows.push(row(r));
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {rows}
    </div>
  );

  function row(r: ResolvedVar) {
    // A value not set on this level (it follows the look, the theme or the
    // default) is drawn paler, so what this level changes stands out.
    // (On the look itself, its fallback is its own value too.)
    const inherited =
      r.source !== level && !(level === 'look' && r.source === 'default');
    const shell = (control: ReactNode, below?: ReactNode) => (
      <div
        key={r.key}
        style={{ display: 'flex', flexDirection: 'column', gap: 3 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              width: 86,
              flexShrink: 0,
              fontSize: 12,
              color: inherited ? '#777' : '#ddd',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={label(r)}
          >
            {label(r)}
          </span>
          <SourceIcon r={r} level={level} onReset={() => onReset(r.key)} />
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              opacity: inherited ? 0.5 : 1,
            }}
          >
            {control}
            {extra?.(r)}
          </div>
        </div>
        {below && <div style={{ opacity: inherited ? 0.6 : 1 }}>{below}</div>}
      </div>
    );
    if (r.decl.type === 'color')
      return (
        <ColorFormulaField
          key={r.key}
          r={r}
          scope={scope}
          className={`vs-look-var vs-look-var-${r.key}`}
          onSet={(v) => onSet(r.key, v)}
          onPreview={(v) => onPreview(r.key, v)}
          layout={shell}
        />
      );
    return shell(
      <VarControl
        r={r}
        scope={scope}
        onSet={(v) => onSet(r.key, v)}
        onPreview={(v) => onPreview(r.key, v)}
      />
    );
  }
}

/** Groups shown folded until opened (the many extra values of a widget). */
const FOLDED = new Set(['text', 'panel']);

export type { CompositeSetting };
