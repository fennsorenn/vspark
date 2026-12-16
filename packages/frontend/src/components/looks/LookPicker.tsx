/**
 * Picks an element's look: the project's themes' looks of that kind (themes
 * in their list order, user decision 2026-12-16), then the built-in ones, then
 * Custom (the element's own code).
 */
import { useTranslation } from 'react-i18next';
import { looksForPicker, type Look } from '@vspark/shared/looks';
import { useLooks, useThemes } from '../../mesh/looks';

/** A look's shown name: a theme look's own, a built-in one translated. */
export function useLookName(): (
  l: Pick<Look, 'themeId' | 'kind' | 'name'>
) => string {
  const { t } = useTranslation('looks');
  return (l) =>
    l.themeId
      ? l.name
      : t(`builtin.${l.kind}.${l.name}`, { defaultValue: l.name });
}

const NONE = '__none';

export function LookPicker({
  kind,
  value,
  onPick,
  className,
  none,
  onNone,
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
}) {
  const { t } = useTranslation('looks');
  const looks = useLooks();
  const themes = useThemes();
  const name = useLookName();
  const groups = looksForPicker(kind, looks, themes);
  const known = groups.some((g) => g.looks.some((l) => l.id === value));
  return (
    <select
      className={`vs-look-picker ${className}`}
      value={none ? NONE : value && known ? value : ''}
      onChange={(e) =>
        e.target.value === NONE ? onNone?.() : onPick(e.target.value || null)
      }
      style={{ flex: 1, minWidth: 0 }}
    >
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
