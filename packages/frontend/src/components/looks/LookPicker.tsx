/**
 * Picks an element's look: the project's themes' looks of that kind (themes
 * in their list order, user decision 2026-12-16), then the built-in ones, then
 * Custom (the element's own code).
 */
import { useTranslation } from 'react-i18next';
import { looksForPicker, type Look } from '@vspark/shared/looks';
import { useLooks, useThemes } from '../../mesh/looks';
import { COMPOSITE_TYPES } from '@vspark/shared/composites';
import { labelKey } from '../editor/composites/CompositeSettings';
import { useCollection, useMeshAll } from '@vspark/mesh-react';
import type { PluginDoc } from '@vspark/shared/types';
import { pluginForKind } from '../../plugins/loader';

/** A look's shown name: a theme look's own, a built-in one translated. */
export function useLookName(): (
  l: Pick<Look, 'themeId' | 'kind' | 'name' | 'nameKey'>
) => string {
  const { t } = useTranslation('looks');
  return (l) =>
    l.themeId
      ? l.name
      : l.nameKey
        ? t(l.nameKey, { defaultValue: l.name })
        : t(`builtin.${l.kind}.${l.name}`, { defaultValue: l.name });
}

/** A look kind's shown name: a frame, or the widget type it styles. */
export function useKindLabel(): (kind: string) => string {
  const { t, i18n } = useTranslation('looks');
  const { t: tc } = useTranslation('composites');
  const pluginDocs = useMeshAll(useCollection<PluginDoc>('plugin'));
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
  const looks = useLooks();
  const themes = useThemes();
  const name = useLookName();
  const groups = looksForPicker(kind, looks, themes);
  const known = groups.some((g) => g.looks.some((l) => l.id === value));
  return (
    <select
      className={`vs-look-picker ${className}`}
      value={
        fromLook?.selected
          ? FROM_LOOK_OPT
          : none
            ? NONE
            : value && known
              ? value
              : ''
      }
      onChange={(e) =>
        e.target.value === FROM_LOOK_OPT
          ? fromLook?.onPick()
          : e.target.value === NONE
            ? onNone?.()
            : onPick(e.target.value || null)
      }
      style={{ flex: 1, minWidth: 0 }}
    >
      {fromLook && (
        <option value={FROM_LOOK_OPT}>{fromLookLabel(fromLook.frame)}</option>
      )}
      {onNone && <option value={NONE}>{t('picker.none')}</option>}
      <option value="">{t('picker.custom')}</option>
      {groups.map((g) => (
        <optgroup
          key={g.theme?.id ?? 'builtin'}
          label={g.theme ? g.theme.name : t('picker.builtin')}
        >
          {g.looks.map((l) => (
            <option key={l.id} value={l.id}>
              {name(l)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
