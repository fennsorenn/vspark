/** Files as picker entries, grouped by theme (theme assets): the project's
 *  own files first, then each theme's in theme order. */
import { Fragment, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useThemes } from '../../mesh/looks';
import { pickerGroups } from '../../mesh/themeAssets';

interface Item {
  id: string;
  name: string;
  url?: string;
}

/** `<option>`s for a `<select>`: theme files under a heading per theme.
 *  `optionValue` picks what an option's value is (default: the file's id). */
export function AssetOptions<T extends Item>({
  assets,
  optionValue = (a) => a.id,
}: {
  assets: readonly T[];
  optionValue?: (a: T) => string;
}) {
  const { t } = useTranslation('assets');
  const themes = useThemes();
  return (
    <>
      {pickerGroups(assets, themes).map((g) => {
        const options = g.items.map((a) => (
          <option key={a.id} value={optionValue(a)}>
            {a.name}
          </option>
        ));
        return g.theme ? (
          <optgroup
            key={g.theme.id}
            label={t('sections.theme', { name: g.theme.name })}
          >
            {options}
          </optgroup>
        ) : (
          <Fragment key="own">{options}</Fragment>
        );
      })}
    </>
  );
}

/** A file field that takes a picked file or a typed URL. It shows the file's
 *  name rather than its storage path (the path is the tooltip); typing or
 *  picking a name commits that file's URL, anything else is taken as a URL.
 *  Commits on blur, with '' for an emptied field. */
export function AssetUrlInput<T extends Item & { url: string }>({
  assets,
  value,
  onCommit,
  listId,
  className,
  style,
  placeholder,
}: {
  assets: readonly T[];
  value: string | null | undefined;
  onCommit: (url: string) => void;
  listId: string;
  className?: string;
  style?: CSSProperties;
  placeholder?: string;
}) {
  const { t } = useTranslation('assets');
  const themes = useThemes();
  // One label per file — a theme's files carry the theme's name, so the same
  // file name in two themes stays two entries.
  const entries = pickerGroups(assets, themes).flatMap((g) =>
    g.items.map((a) => ({
      url: a.url,
      label: g.theme
        ? t('sections.inTheme', { name: a.name, theme: g.theme.name })
        : a.name,
    }))
  );
  const url = value ?? '';
  const shown = entries.find((e) => e.url === url)?.label ?? url;
  return (
    <>
      <datalist id={listId}>
        {entries.map((e) => (
          <option key={`${e.url}:${e.label}`} value={e.label} />
        ))}
      </datalist>
      <input
        key={url}
        className={className}
        list={listId}
        style={style}
        placeholder={placeholder}
        title={url || undefined}
        defaultValue={shown}
        onBlur={(ev) => {
          const text = ev.target.value.trim();
          const picked = entries.find((e) => e.label === text);
          const next = picked ? picked.url : text;
          if (next !== url) onCommit(next);
        }}
      />
    </>
  );
}
