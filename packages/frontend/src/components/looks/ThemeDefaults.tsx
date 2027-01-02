/**
 * A theme's "Defaults for new elements", in three parts: the layers that
 * take a look (frame layers, text, images), the frame each framed element
 * kind starts with, and the widgets — one row per widget type with its look
 * and its frame (3D widgets have none), plugin widgets under their plugin's
 * name (user decision 2026-12-20: table by section). Each part is a
 * foldable group with its count (LOOKS-7). The theme's colour sets are a
 * section of their own, `ThemeColours` (**Decided**, user 2026-12-28, plan
 * decision 49: a separate "Colours of this theme" section, since they
 * recolour existing elements at once).
 */
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import { COMPOSITE_TYPES } from '@vspark/shared/composites';
import {
  COLOURS_DEFAULT,
  COLOURS_FALLBACK,
  colourSets,
  colourSetSettings,
  isDynamicSet,
  themeColourSetId,
  DEFAULT_SLOTS,
  ELEMENT_FRAME_KINDS,
  FROM_LOOK,
  defaultLookFor,
  findLook,
  frameSlotKey,
  lookFrameOf,
  looksForPicker,
  type Look,
  type LookKind,
  type Theme,
  themeIdOf,
} from '@vspark/shared/looks';
import type { PluginNameDoc } from '@vspark/shared/types';
import { setThemeField } from '../../mesh/looks';
import { pluginForKind } from '../../plugins/loader';
import { FoldSection } from '../FoldHeader';
import { useFromLookLabel, useKindLabel, useLookItems } from './LookPicker';
import { LookChooser } from './LookChooser';
import { EditLink } from './EditLink';
import { useInheritedItem, useNewColourSetAction } from './ColourSetSection';

/** A sub-group header inside a section (FoldSection `group`). */
const subFold: CSSProperties = { marginTop: 4 };
const row: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginBottom: 5,
};
const lbl: CSSProperties = { width: 86, flexShrink: 0, color: '#aaa' };
const grid: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '78px minmax(0, 1fr) minmax(0, 1fr)',
  alignItems: 'center',
  columnGap: 4,
  rowGap: 5,
};
const cell: CSSProperties = {
  color: '#aaa',
  overflowWrap: 'break-word',
  lineHeight: 1.2,
};
const head: CSSProperties = { color: '#777', fontSize: 11 };

const NO_SAY = '__noSay';
const NONE = '__none';

/** The keys of the layer slots (a look per layer kind). */
const LAYER_SLOTS = ['frame', 'text', 'image'];

function SlotSelect({
  theme,
  slotKey,
  lookKind,
  looks,
  themes,
  label,
  contentSlot,
}: {
  theme: Theme;
  slotKey: string;
  lookKind: LookKind;
  looks: readonly Look[];
  themes: readonly Theme[];
  label: string;
  /** A frame slot: the slot of the look new elements start with (a
   *  widget's type, `image`), whose frame "From look" names. */
  contentSlot?: string;
}) {
  const { t } = useTranslation('looks');
  const lookItems = useLookItems();
  const fromLookLabel = useFromLookLabel();
  // The look new elements start with: the themes' default, else the
  // first built-in one of its kind.
  const contentLook = contentSlot
    ? findLook(
        defaultLookFor(
          contentSlot,
          themes,
          looksForPicker(contentSlot, looks, themes).find((g) => !g.theme)
            ?.looks[0]?.id ?? null
        ),
        looks
      )
    : undefined;
  const v = theme.defaults?.[slotKey];
  const fromFrame = contentLook ? lookFrameOf(contentLook, looks) : undefined;
  return (
    <LookChooser
      className={`vs-theme-default vs-theme-default-${slotKey}`}
      title={label}
      compact
      value={v === undefined || v === '' ? NO_SAY : v === null ? NONE : v}
      items={[
        { key: NO_SAY, label: t('editor.noSay'), hint: t('chooser.noSayHint') },
        ...(lookKind === 'frame'
          ? [
              {
                key: FROM_LOOK,
                label: fromLookLabel(fromFrame),
                look: fromFrame ?? undefined,
                hint: t('chooser.fromLookHint'),
              },
            ]
          : []),
        { key: NONE, label: t('picker.none') },
        ...lookItems(lookKind),
      ]}
      onPick={(k) =>
        setThemeField(
          theme.id,
          `defaults.${slotKey}`,
          k === NONE ? null : k === NO_SAY ? '' : k
        )
      }
    />
  );
}

/** The theme's colour sets (colour sets plan, user decision 2026-12-21):
 *  the one looks use unless something picks another, and the one any
 *  set following a source falls back to while it has no picture — which
 *  must not follow a source itself. The default set has "Edit ›". Each
 *  chooser draws the sets as strips, shows what "No say" gives now (the
 *  next theme's set) and ends with "+ New colour set…" (LOOKS-8/9). */
export function ThemeColours({
  theme,
  looks,
  themes,
}: {
  theme: Theme;
  looks: readonly Look[];
  themes: readonly Theme[];
}) {
  const { t } = useTranslation('looks');
  const sets = colourSets(looks);
  const name = new Map(themes.map((th) => [th.id, th.name]));
  const inheritedItem = useInheritedItem();
  const newSet = useNewColourSetAction();
  // "No say": the next theme's set (the topmost other theme naming one).
  const others = themes.filter((th) => th.id !== theme.id);
  const pick = (slot: string, statics: boolean) => {
    const v = theme.defaults?.[slot];
    const list = statics
      ? sets.filter((l) => !isDynamicSet(colourSetSettings(l.vars)))
      : sets;
    return (
      <LookChooser
        className={`vs-theme-default vs-theme-default-${slot}`}
        title={t(`colourSet.theme.${slot}`)}
        value={typeof v === 'string' && v ? v : NO_SAY}
        sets
        actions={[
          // A new set is harmonic, so it is a valid fallback too.
          newSet({
            themeId: theme.id,
            assign: (id) => setThemeField(theme.id, `defaults.${slot}`, id),
          }),
        ]}
        items={[
          inheritedItem({
            key: NO_SAY,
            label: t('editor.noSay'),
            resolvesTo: themeColourSetId(others, slot),
          }),
          ...list.map((l) => ({
            key: l.id,
            label: l.name,
            look: l,
            group: name.get(themeIdOf(l) ?? '') || t('picker.builtin'),
          })),
        ]}
        onPick={(k) =>
          setThemeField(theme.id, `defaults.${slot}`, k === NO_SAY ? null : k)
        }
      />
    );
  };
  const dflt = theme.defaults?.[COLOURS_DEFAULT];
  return (
    <>
      <div style={row}>
        <span style={lbl}>{t(`colourSet.theme.${COLOURS_DEFAULT}`)}</span>
        {pick(COLOURS_DEFAULT, false)}
        <EditLink
          className="vs-theme-colours-edit"
          tip={t('editor.editSetTip')}
          target={
            typeof dflt === 'string' && dflt && sets.some((l) => l.id === dflt)
              ? { kind: 'look', id: dflt }
              : null
          }
        />
      </div>
      <div style={row}>
        <span style={lbl} title={t('colourSet.theme.fallbackTip')}>
          {t(`colourSet.theme.${COLOURS_FALLBACK}`)}
        </span>
        {pick(COLOURS_FALLBACK, true)}
      </div>
    </>
  );
}

export function ThemeDefaults({
  theme,
  looks,
  themes,
}: {
  theme: Theme;
  looks: readonly Look[];
  themes: readonly Theme[];
}) {
  const { t, i18n } = useTranslation('looks');
  const kindLabel = useKindLabel();
  const pluginDocs = useMeshAll(useCollection<PluginNameDoc>('plugin_name'));
  const select = (
    slotKey: string,
    lookKind: LookKind,
    label: string,
    contentSlot?: string
  ) => (
    <SlotSelect
      theme={theme}
      slotKey={slotKey}
      lookKind={lookKind}
      looks={looks}
      themes={themes}
      label={label}
      contentSlot={contentSlot}
    />
  );

  // Widget types with a look slot, built-in first, then by plugin.
  const widgets = DEFAULT_SLOTS.filter(
    (s) => s.widget && s.lookKind === s.widget
  ).map((s) => s.widget!);
  const groups = new Map<string, string[]>();
  for (const w of widgets) {
    const plugin = COMPOSITE_TYPES[w]?.plugin ?? '';
    groups.set(plugin, [...(groups.get(plugin) ?? []), w]);
  }
  const frameSlots = new Set(
    DEFAULT_SLOTS.filter((s) => s.widget && s.lookKind === 'frame').map(
      (s) => s.key
    )
  );
  const widgetTable = (types: string[]) => (
    <div style={grid}>
      <span />
      <span style={head}>{t('editor.defaultsLook')}</span>
      <span style={head}>{t('editor.defaultsFrame')}</span>
      {types.map((w) => {
        const name = kindLabel(w);
        const frameKey = frameSlotKey(w);
        return (
          <div key={w} style={{ display: 'contents' }}>
            <span style={cell} title={name}>
              {name}
            </span>
            {select(w, w, t('editor.defaultsLookOf', { name }))}
            {frameSlots.has(frameKey) ? (
              select(
                frameKey,
                'frame',
                t('editor.defaultsFrameOf', { name }),
                w
              )
            ) : (
              <span
                style={{ ...head, paddingLeft: 4 }}
                title={t('editor.defaultsNoFrame')}
              >
                —
              </span>
            )}
          </div>
        );
      })}
    </div>
  );

  const layerSlots = DEFAULT_SLOTS.filter((s) => LAYER_SLOTS.includes(s.key));
  return (
    <>
      <FoldSection
        fold="themeDefaults.layers"
        variant="group"
        className="vs-theme-defaults-layers"
        title={t('editor.defaultsLayers')}
        count={layerSlots.length}
        style={subFold}
      >
        {layerSlots.map((s) => {
          const label = t(`slot.${s.key}`, { defaultValue: kindLabel(s.key) });
          return (
            <div key={s.key} style={row}>
              <span style={lbl}>{label}</span>
              {select(s.key, s.lookKind, label)}
            </div>
          );
        })}
      </FoldSection>

      <FoldSection
        fold="themeDefaults.frames"
        variant="group"
        className="vs-theme-defaults-frames"
        title={t('editor.defaultsFrames')}
        count={ELEMENT_FRAME_KINDS.length}
        style={subFold}
      >
        {ELEMENT_FRAME_KINDS.map((k) => {
          const label = t(`frameKind.${k}`, { defaultValue: k });
          return (
            <div key={k} style={row}>
              <span style={lbl}>{label}</span>
              {select(
                frameSlotKey(k),
                'frame',
                t(`slot.${frameSlotKey(k)}`),
                DEFAULT_SLOTS.some((s) => s.key === k) ? k : undefined
              )}
            </div>
          );
        })}
      </FoldSection>

      {[...groups.entries()]
        .sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
        .map(([plugin, types]) => (
          <FoldSection
            key={plugin || 'builtin'}
            // One memory per plugin (its widgets' group), the built-in
            // widgets under their own.
            fold={`themeDefaults.widgets:${plugin}`}
            variant="group"
            className="vs-theme-defaults-widgets"
            title={
              plugin
                ? t('editor.defaultsPluginWidgets', {
                    name:
                      pluginForKind(
                        pluginDocs,
                        `${plugin}_`,
                        i18n.resolvedLanguage
                      ) ?? plugin,
                  })
                : t('editor.defaultsWidgets')
            }
            count={types.length}
            style={subFold}
          >
            {widgetTable(types)}
          </FoldSection>
        ))}
    </>
  );
}
