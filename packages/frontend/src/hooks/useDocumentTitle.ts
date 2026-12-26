/**
 * The browser tab's title for a page: its parts, most specific first, then
 * the app name — e.g. "My Project — Editor — vspark" — so several vspark tabs
 * (editor, viewers, media input, help) can be told apart.
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

export function documentTitle(
  appName: string,
  ...parts: (string | null | undefined)[]
): string {
  return [...parts.map((p) => p?.trim()).filter(Boolean), appName].join(' — ');
}

export function useDocumentTitle(
  ...parts: (string | null | undefined)[]
): void {
  const { t } = useTranslation('common');
  const title = documentTitle(t('appName'), ...parts);
  useEffect(() => {
    document.title = title;
  }, [title]);
}
