/**
 * A theme's "Defaults for new elements", in three parts: the layers that
 * take a look (frame layers, text, images), the frame each framed element
 * kind starts with, and the widgets — one row per widget type with its look
 * and its frame (3D widgets have none), plugin widgets under their plugin's
 * name (user decision 2026-12-20: table by section).
 */
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useCollection, useMeshAll } from '@vspark/mesh-react';
import { COMPOSITE_TYPES } from '@vspark/shared/composites';
import {
  COLOURS_DEFAULT,
  COLOURS_FALLBACK,
  colourSets,
  colourSetSettings,
  isDynamicSet,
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
} from '@vspark/shared/looks';
import type { PluginDoc } from '@vspark/shared/types';
import { setThemeField } from '../../mesh/looks';
import { pluginForKind } from '../../plugins/loader';
import { useFromLookLabel, useKindLabel, useLookName } from './LookPicker';

const sub: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: '#8a9',
  margin: '10px 0 4px',
};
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
  const lookName = useLookName();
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
  const groups = looksForPicker(lookKind, looks, themes);
  return (
    <select
      className={`vs-theme-default vs-theme-default-${slotKey}`}
      aria-label={label}
      title={label}
      value={v === undefined || v === '' ? '' : v === null ? '__none' : v}
      onChange={(e) =>
        setThemeField(
          theme.id,
          `defaults.${slotKey}`,
          e.target.value === '__none' ? null : e.target.value
        )
      }
      style={{ width: '100%', minWidth: 0 }}
    >
      <option value="">{t('editor.noSay')}</option>
      {lookKind === 'frame' && (
        <option value={FROM_LOOK}>
          {fromLookLabel(
            contentLook ? lookFrameOf(contentLook, looks) : undefined
          )}
        </option>
      )}
      <option value="__none">{t('picker.none')}</option>
      {groups.map((g) => (
        <optgroup
          key={g.theme?.id ?? 'builtin'}
          label={g.theme?.name ?? t('picker.builtin')}
        >
          {g.looks.map((l) => (
            <option key={l.id} value={l.id}>
              {lookName(l)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** The theme's colour sets (colour sets plan, user decision 2026-12-21):
 *  the one looks use unless something picks another, and the one any
 *  set following a source falls back to while it has no picture — which
 *  must not follow a source itself. */
function ColourDefaults({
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
  const pick = (slot: string, statics: boolean) => {
    const v = theme.defaults?.[slot];
    const list = statics
      ? sets.filter((l) => !isDynamicSet(colourSetSettings(l.vars)))
      : sets;
    return (
      <select
        className={`vs-theme-default vs-theme-default-${slot}`}
        aria-label={t(`colourSet.theme.${slot}`)}
        value={typeof v === 'string' ? v : ''}
        onChange={(e) =>
          setThemeField(theme.id, `defaults.${slot}`, e.target.value || null)
        }
        style={{ width: '100%', minWidth: 0 }}
      >
        <option value="">{t('editor.noSay')}</option>
        {list.map((l) => (
          <option key={l.id} value={l.id}>
            {l.themeId && l.themeId !== theme.id
              ? `${l.name} (${name.get(l.themeId) ?? '…'})`
              : l.name}
          </option>
        ))}
      </select>
    );
  };
  return (
    <>
      <div style={sub}>{t('colourSet.theme.section')}</div>
      <div style={row}>
        <span style={lbl}>{t(`colourSet.theme.${COLOURS_DEFAULT}`)}</span>
        {pick(COLOURS_DEFAULT, false)}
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
  const pluginDocs = useMeshAll(useCollection<PluginDoc>('plugin'));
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

  return (
    <>
      <ColourDefaults theme={theme} looks={looks} themes={themes} />
      <div style={sub}>{t('editor.defaultsLayers')}</div>
      {DEFAULT_SLOTS.filter((s) => LAYER_SLOTS.includes(s.key)).map((s) => {
        const label = t(`slot.${s.key}`, { defaultValue: kindLabel(s.key) });
        return (
          <div key={s.key} style={row}>
            <span style={lbl}>{label}</span>
            {select(s.key, s.lookKind, label)}
          </div>
        );
      })}

      <div style={sub}>{t('editor.defaultsFrames')}</div>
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

      {[...groups.entries()]
        .sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
        .map(([plugin, types]) => (
          <div key={plugin || 'builtin'}>
            <div style={sub}>
              {plugin
                ? t('editor.defaultsPluginWidgets', {
                    name:
                      pluginForKind(
                        pluginDocs,
                        `${plugin}_`,
                        i18n.resolvedLanguage
                      ) ?? plugin,
                  })
                : t('editor.defaultsWidgets')}
            </div>
            {widgetTable(types)}
          </div>
        ))}
    </>
  );
}
