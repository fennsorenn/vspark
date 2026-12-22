/** Files as picker entries, grouped by theme (theme assets): the project's
 *  own files first, then each theme's in theme order. */
import { Fragment } from 'react';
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

/** `<option>`s for a `<datalist>` (suggestions take no headings): in the
 *  same order, a theme's files labelled with the theme's name. Values are
 *  the files' URLs. */
export function AssetSuggestions<T extends Item & { url: string }>({
  assets,
}: {
  assets: readonly T[];
}) {
  const { t } = useTranslation('assets');
  const themes = useThemes();
  return (
    <>
      {pickerGroups(assets, themes).flatMap((g) =>
        g.items.map((a) => (
          <option
            key={a.id}
            value={a.url}
            label={
              g.theme
                ? t('sections.inTheme', { name: a.name, theme: g.theme.name })
                : a.name
            }
          />
        ))
      )}
    </>
  );
}
