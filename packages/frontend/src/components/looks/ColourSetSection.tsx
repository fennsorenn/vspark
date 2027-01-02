/**
 * An element's colour set in its properties (colour sets plan, user
 * decisions 2026-12-21): which set it uses — the inherited one (from its
 * group or scene, else the look's own or the theme's default) or one picked
 * here. A group's or scene's choice is what everything inside it inherits.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  COLOUR_SET_KIND,
  COLOURS_DEFAULT,
  colourSetColours,
  colourSets,
  findLook,
  themeColourSetId,
  type ResolvedVar,
  type Theme,
  type Look,
  type VarValue,
  themeIdOf,
} from '@vspark/shared/looks';
import { LookVarsEditor } from './LookVarsEditor';
import { PALETTE } from './ColourSetEditor';
import {
  LookChooser,
  type ChooserAction,
  type ChooserItem,
} from './LookChooser';
import type { ComposeLayerRecord } from '../../api/client';
import { HelpButton } from '../../help/HelpButton';
import { useLooks, useThemes } from '../../mesh/looks';
import { useComposeAll } from '../../mesh/compose';
import { newColourSetAssigned } from '../../mesh/lookActions';
import {
  useLookEditStore,
  type LookEntry,
  type LookOrigin,
} from '../../store/lookEditStore';
import { useKindLabel } from './LookPicker';
import {
  colourChoiceOf,
  inheritedColourSetId,
  type ColourChoice,
} from './colourSets';
import { label, row, sectionHeader } from '../editor/composePropStyles';
import { drawnElementFrame } from '../editor/elementFrame';
import { useFold } from '../../lib/folds';

/** The key of "Inherited" / "the theme's" in a colour set chooser. */
export const SET_INHERITED = '__inherited';

/** The project's colour sets as chooser items, by theme (`skip`: leave
 *  one out, e.g. the set being edited). */
export function useColourSetItems(skip?: string): ChooserItem[] {
  const looks = useLooks();
  const themes = useThemes();
  const sets = colourSets(looks);
  return themes.flatMap((th) =>
    sets
      .filter((s) => themeIdOf(s) === th.id && s.id !== skip)
      .map((s) => ({ key: s.id, label: s.name, look: s, group: th.name }))
  );
}

/** A chooser's "Inherited" (or "No say", "Theme's fallback set") with the
 *  set it stands for now, `resolvesTo`: its strip and "now <set>"
 *  (LOOKS-8). Without one: the plain choice. */
export function useInheritedItem(): (
  item: ChooserItem & { resolvesTo: string | null }
) => ChooserItem {
  const { t } = useTranslation('looks');
  const looks = useLooks();
  return ({ resolvesTo, ...item }) => {
    const set = resolvesTo
      ? colourSets(looks).find((l) => l.id === resolvesTo)
      : undefined;
    return set
      ? { ...item, look: set, note: t('colourSet.now', { name: set.name }) }
      : item;
  };
}

/** "+ New colour set…" at the end of a colour set chooser (LOOKS-9, plan
 *  decision 51): a new harmonic set in `themeId` (null: the project's own
 *  theme), assigned by `assign` in the same undo step, then opened in the
 *  look editor — one step further along its trail, or (`origin` given,
 *  from an element's properties) as a new trail from that element. */
export function useNewColourSetAction(): (opts: {
  themeId: string | null;
  assign: (id: string) => void;
  origin?: LookOrigin | null;
}) => ChooserAction {
  const { t } = useTranslation('looks');
  const kindLabel = useKindLabel();
  const editLook = useLookEditStore((s) => s.editLook);
  const push = useLookEditStore((s) => s.pushLookEdit);
  return ({ themeId, assign, origin }) => ({
    key: '__new-set',
    label: t('colourSet.newSet'),
    className: 'vs-colour-set-new',
    onRun: () => {
      const { id, done } = newColourSetAssigned({
        themeId,
        name: t('dock.newLookName', { kind: kindLabel(COLOUR_SET_KIND) }),
        ownThemeName: t('dock.ownThemeName'),
        assign,
      });
      const entry: LookEntry = { kind: 'look', id };
      if (origin !== undefined) editLook(entry, origin);
      else push(entry);
      done.catch((e: unknown) =>
        console.error('Failed to create colour set:', e)
      );
    },
  });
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
  const themes = useThemes();
  const all = useComposeAll();
  const inheritedItem = useInheritedItem();
  const newSet = useNewColourSetAction();
  const id = choice?.id ?? '';
  const missing = !!id && !looks.some((l) => l.id === id);
  const vars: Record<string, VarValue> | undefined = choice?.vars;
  const items = useColourSetItems();
  // What Inherited gives now: the set the element's look names, else its
  // group's or scene's, else the theme's default. A kind with only a frame
  // (video, camera view, browser, feed, cutout) is drawn by its frame look,
  // so that look's set counts (a "From look" frame resolved as drawn).
  const ownLook =
    findLook(
      (layer.config?.look as { id?: string | null } | undefined)?.id ?? null,
      looks
    ) ?? drawnElementFrame(layer, looks)?.look;
  const resolvesTo =
    ownLook?.colours ||
    inheritedColourSetId(layer.id, all) ||
    themeColourSetId(themes, COLOURS_DEFAULT, themeIdOf(ownLook));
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
        <LookChooser
          className="vs-layer-colour-set"
          title={t('properties.colourSet')}
          value={id || SET_INHERITED}
          sets
          items={[
            inheritedItem({
              key: SET_INHERITED,
              label: t('properties.colourSetInherited'),
              hint: t('properties.colourSetInheritedHint'),
              resolvesTo,
            }),
            ...(missing
              ? [{ key: id, label: t('properties.colourSetMissing') }]
              : []),
            ...items,
          ]}
          actions={[
            newSet({
              themeId: null,
              origin: { kind: 'compose_layer', id: layer.id },
              assign: (set) => commit({ id: set, ...(vars ? { vars } : {}) }),
            }),
          ]}
          onPick={(k) => {
            const next = k === SET_INHERITED ? null : k;
            commit(
              next || vars ? { id: next, ...(vars ? { vars } : {}) } : null
            );
          }}
        />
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
  // Remembered per element; open by default when it has single colours.
  const [open, setOpen] = useFold(`colourSet.single:${id}`, changed > 0);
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
          ? changed > 0
            ? t('properties.coloursSingleHideCount', { count: changed })
            : t('properties.coloursSingleHide')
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
