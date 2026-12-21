/**
 * An element's colour set in its properties (colour sets plan, user
 * decisions 2026-12-21): which set it uses — the inherited one (from its
 * group or scene, else the look's own or the theme's default) or one picked
 * here. A group's or scene's choice is what everything inside it inherits.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  COLOURS_DEFAULT,
  colourSetColours,
  colourSets,
  findLook,
  themeColourSetId,
  type ResolvedVar,
  type Theme,
  type Look,
  type VarValue,
} from '@vspark/shared/looks';
import { LookVarsEditor } from './LookVarsEditor';
import { PALETTE } from './ColourSetEditor';
import type { ComposeLayerRecord } from '../../api/client';
import { HelpButton } from '../../help/HelpButton';
import { useLooks, useThemes } from '../../mesh/looks';
import { colourChoiceOf, type ColourChoice } from './colourSets';
import { label, row, sectionHeader } from '../editor/composePropStyles';

const select = {
  background: '#1e1e1e',
  border: '1px solid #444',
  color: '#ddd',
  borderRadius: 3,
  padding: '2px 4px',
  fontSize: 12,
  minWidth: 0,
  flex: 1,
} as const;

/** The project's colour sets as `<option>`s, by theme. */
export function ColourSetOptions() {
  const looks = useLooks();
  const themes = useThemes();
  const sets = colourSets(looks);
  return (
    <>
      {themes.map((t) => {
        const mine = sets.filter((s) => s.themeId === t.id);
        if (!mine.length) return null;
        return (
          <optgroup key={t.id} label={t.name}>
            {mine.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

/** "Colours: <set>" for an element, group or scene. */
export function ColourSetSection({
  layer,
  commit,
}: {
  layer: ComposeLayerRecord;
  commit: (c: ColourChoice | null) => void;
}) {
  const { t } = useTranslation('compose');
  const choice = colourChoiceOf(layer.config);
  const looks = useLooks();
  const id = choice?.id ?? '';
  const missing = !!id && !looks.some((l) => l.id === id);
  const vars: Record<string, VarValue> | undefined = choice?.vars;
  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionColours')}</span>
        <HelpButton
          topic="looks"
          anchor="colour-sets"
          tip={t('help.colours')}
        />
      </div>
      <div style={row}>
        <span style={label}>{t('properties.colourSet')}</span>
        <select
          className="vs-layer-colour-set"
          value={id}
          onChange={(e) => {
            const next = e.target.value || null;
            commit(
              next || vars ? { id: next, ...(vars ? { vars } : {}) } : null
            );
          }}
          style={select}
        >
          <option value="">{t('properties.colourSetInherited')}</option>
          {missing && (
            <option value={id}>{t('properties.colourSetMissing')}</option>
          )}
          <ColourSetOptions />
        </select>
      </div>
      <SingleColours
        id={id}
        vars={vars}
        set={(v) =>
          commit(
            id || Object.keys(v).length
              ? {
                  id: id || null,
                  ...(Object.keys(v).length ? { vars: v } : {}),
                }
              : null
          )
        }
      />
    </>
  );
}

/** The set's colours as rows (the picked set, else the topmost theme's
 *  default; a set following a source shows its fixed colours): what an
 *  element changes, one by one (user decision 2026-12-21). */
function setRows(
  set: Look | undefined,
  vars: Record<string, VarValue> | undefined
): ResolvedVar[] {
  const base = set
    ? (colourSetColours(set, undefined, null, { asStatic: true })?.colours ??
      {})
    : {};
  return PALETTE.map((key, i): ResolvedVar => {
    const own = vars?.[key];
    const bound = base[key] ?? null;
    return {
      key,
      decl: {
        type: 'color',
        alpha: true,
        order: i,
        labelKey: `looks:colorSlot.${key}`,
      },
      value: own ?? bound,
      source: own != null ? 'element' : 'look',
      bound,
      boundSource: 'look',
    };
  });
}

function SingleColours({
  id,
  vars,
  set,
}: {
  id: string;
  vars: Record<string, VarValue> | undefined;
  set: (v: Record<string, VarValue>) => void;
}) {
  const { t } = useTranslation('compose');
  const looks = useLooks();
  const themes: Theme[] = useThemes();
  const changed = Object.keys(vars ?? {}).length;
  const [open, setOpen] = useState(changed > 0);
  const setLook = findLook(
    id || themeColourSetId(themes, COLOURS_DEFAULT),
    looks
  );
  const rows = useMemo(() => setRows(setLook, vars), [setLook, vars]);
  return (
    <>
      <button
        type="button"
        className="vs-layer-colours-single"
        onClick={() => setOpen((o) => !o)}
        style={{
          background: 'none',
          border: 'none',
          color: '#8ab',
          padding: 0,
          margin: '2px 0 6px',
          fontSize: 11,
          cursor: 'pointer',
        }}
      >
        {open
          ? t('properties.coloursSingleHide')
          : t('properties.coloursSingle', { count: changed })}
      </button>
      {open && (
        <LookVarsEditor
          resolved={rows}
          level="element"
          onSet={(k, v) => set({ ...vars, [k]: v })}
          onReset={(k) => {
            const next = { ...vars };
            delete next[k];
            set(next);
          }}
          onPreview={() => {}}
        />
      )}
    </>
  );
}
