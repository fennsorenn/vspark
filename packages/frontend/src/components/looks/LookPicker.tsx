/**
 * Picks an element's look: the project's themes' looks of that kind (themes
 * in their list order, user decision 2026-12-16), then the built-in ones, and
 * Custom (the element's own code) — as preview tiles in a window
 * (LookChooser, user decision 2026-12-22).
 */
import { useTranslation } from 'react-i18next';
import { looksForPicker, type Look, themeIdOf } from '@vspark/shared/looks';
import { useLooks, useThemes } from '../../mesh/looks';
import { COMPOSITE_TYPES } from '@vspark/shared/composites';
import { labelKey } from '../editor/composites/CompositeSettings';
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import type { PluginNameDoc } from '@vspark/shared/types';
import { pluginForKind } from '../../plugins/loader';
import { LookChooser, type ChooserItem } from './LookChooser';

/** A look's shown name: a theme look's own, a built-in one translated. */
export function useLookName(): (
  l: Pick<Look, 'kind' | 'name' | 'nameKey'>
) => string {
  const { t } = useTranslation('looks');
  return (l) =>
    themeIdOf(l)
      ? l.name
      : l.nameKey
        ? t(l.nameKey, { defaultValue: l.name })
        : t(`builtin.${l.kind}.${l.name}`, { defaultValue: l.name });
}

/** A look kind's shown name: a frame, or the widget type it styles. */
export function useKindLabel(): (kind: string) => string {
  const { t, i18n } = useTranslation('looks');
  const { t: tc } = useTranslation('composites');
  const pluginDocs = useMeshAll(useCollection<PluginNameDoc>('plugin_name'));
  return (kind) => {
    const def = COMPOSITE_TYPES[kind];
    if (def) return tc(labelKey(def, `type.${kind}`), { defaultValue: kind });
    if (BASE_KINDS.has(kind)) return t(`kind.${kind}`, { defaultValue: kind });
    // A widget type nobody registered: a plugin's that is not installed (a
    // theme keeps its looks for it until the plugin is back).
    const plugin = pluginForKind(pluginDocs, kind, i18n.resolvedLanguage);
    const pid = kind.slice(0, kind.indexOf('_'));
    return t('kind.missingPlugin', {
      plugin: plugin ?? pid,
      name: kind.slice(pid.length + 1).replace(/_/g, ' '),
    });
  };
}

/** The "From look" frame option's label: the frame the look names
 *  ("Panel (from look)"), "None (from look)", or plain "From look" when
 *  there is no look to ask (`frame` undefined). */
export function useFromLookLabel(): (frame: Look | null | undefined) => string {
  const { t } = useTranslation('looks');
  const name = useLookName();
  return (frame) =>
    frame === undefined
      ? t('picker.fromLook')
      : t('picker.fromLookNamed', {
          frame: frame ? name(frame) : t('picker.none'),
        });
}

/** The picker's "From look" option (a frame): picked, the frame the look
 *  names (null: none, undefined: unknown), and what picking it does. */
export interface LookPickerFromLook {
  selected: boolean;
  frame: Look | null | undefined;
  onPick: () => void;
}

const BASE_KINDS = new Set(['frame', 'text', 'image', 'colours']);

const NONE = '__none';
const FROM_LOOK_OPT = '__fromLook';
const CUSTOM = '__custom';

/** The looks of `kind` as chooser items, by theme then built in. */
export function useLookItems(): (kind: string) => ChooserItem[] {
  const { t } = useTranslation('looks');
  const looks = useLooks();
  const themes = useThemes();
  const name = useLookName();
  return (kind) =>
    looksForPicker(kind, looks, themes).flatMap((g) =>
      g.looks.map((l) => ({
        key: l.id,
        label: name(l),
        look: l,
        group: g.theme ? g.theme.name : t('picker.builtin'),
      }))
    );
}

/** The chooser window's title for looks of `kind`. */
export function useChooserTitle(): (kind: string) => string {
  const { t } = useTranslation('looks');
  const kindLabel = useKindLabel();
  return (kind) =>
    kind === 'frame'
      ? t('chooser.frameTitle')
      : t('chooser.lookTitle', { kind: kindLabel(kind) });
}

export function LookPicker({
  kind,
  value,
  onPick,
  className,
  none,
  onNone,
  fromLook,
}: {
  kind: string;
  /** The look id; null: Custom. */
  value: string | null;
  /** Picks a look; null: Custom. */
  onPick: (id: string | null) => void;
  className: string;
  /** The element has no look (an element's optional frame). */
  none?: boolean;
  /** Offer "None" (an element's optional frame). */
  onNone?: () => void;
  /** Offer "From look" (a frame): picked, the frame the look names (null:
   *  none, undefined: unknown), and what picking it does. */
  fromLook?: LookPickerFromLook;
}) {
  const fromLookLabel = useFromLookLabel();
  const { t } = useTranslation('looks');
  const lookItems = useLookItems();
  const title = useChooserTitle();
  const looks = lookItems(kind);
  const items: ChooserItem[] = [
    ...(fromLook
      ? [
          {
            key: FROM_LOOK_OPT,
            label: fromLookLabel(fromLook.frame),
            look: fromLook.frame ?? undefined,
            hint: t('chooser.fromLookHint'),
          },
        ]
      : []),
    ...(onNone ? [{ key: NONE, label: t('picker.none') }] : []),
    { key: CUSTOM, label: t('picker.custom'), hint: t('chooser.customHint') },
    ...looks,
  ];
  const known = looks.some((l) => l.key === value);
  return (
    <LookChooser
      className={`vs-look-picker ${className}`}
      title={title(kind)}
      items={items}
      value={
        fromLook?.selected
          ? FROM_LOOK_OPT
          : none
            ? NONE
            : value && known
              ? value
              : CUSTOM
      }
      onPick={(k) =>
        k === FROM_LOOK_OPT
          ? fromLook?.onPick()
          : k === NONE
            ? onNone?.()
            : onPick(k === CUSTOM ? null : k)
      }
    />
  );
}
