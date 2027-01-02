import { useTranslation } from 'react-i18next';
import { pluginKey } from '@vspark/shared/actions';
import type { PluginDoc } from '@vspark/shared/types';
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from '../../../mesh/useCollection';

/**
 * Label of a resolved category (`categoryOf`): a built-in's
 * `actions:categories.<id>`, a plugin's own category its plugin's name, one a
 * plugin named its `categories.<id>` key (falling back to the id).
 */
export function useCategoryLabel(): (category: string) => string {
  const { t, i18n } = useTranslation('actions');
  const pluginDocs = useMeshAll(useCollection<PluginDoc>('plugin'));
  const pluginName = (id: string) => {
    const doc = pluginDocs.find((d) => d.pluginId === id);
    return doc?.name?.[i18n.resolvedLanguage ?? 'en'] ?? doc?.name?.en ?? id;
  };
  return (category) => {
    if (!category.startsWith('plugin:')) return t(`categories.${category}`);
    const [, plugin = '', own] = category.split(':');
    return own
      ? t(pluginKey(plugin, `categories.${own}`), { defaultValue: own })
      : pluginName(plugin);
  };
}
