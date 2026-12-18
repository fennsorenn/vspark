/**
 * "Mixed" values for a multi-selection (multi-select step 8): inside a
 * MixedValuesProvider, a field that names its document path shows "mixed"
 * instead of one item's value when the selected items differ there. Fields
 * opt in — NumInput / VecInput take `mixedPath(s)`, any other control can
 * sit next to a <MixedMark path=… />.
 */
import { createContext, useContext, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { getPath } from '@vspark/shared/composites';

const MixedCtx = createContext<readonly unknown[] | null>(null);

/** Values differ between `docs` at `path` (a missing value counts as its
 *  own value). */
export function isMixed(docs: readonly unknown[], path: string): boolean {
  if (docs.length < 2) return false;
  const first = JSON.stringify(getPath(docs[0], path) ?? null);
  return docs.some((d) => JSON.stringify(getPath(d, path) ?? null) !== first);
}

export function MixedValuesProvider({
  docs,
  children,
}: {
  docs: readonly unknown[];
  children: ReactNode;
}) {
  return <MixedCtx.Provider value={docs}>{children}</MixedCtx.Provider>;
}

/** Whether the documents in scope differ at `path` (false outside a
 *  provider or without a path). */
export function useMixed(path: string | undefined): boolean {
  const docs = useContext(MixedCtx);
  return !!docs && !!path && isMixed(docs, path);
}

/** A small "mixed" badge for controls that can't show it themselves. */
export function MixedMark({ path }: { path: string }) {
  const { t } = useTranslation('misc');
  if (!useMixed(path)) return null;
  return (
    <span
      className="vs-mixed-mark"
      title={t('mixedTitle')}
      style={{
        fontSize: 10,
        color: '#e0b060',
        border: '1px solid #5a4a2a',
        borderRadius: 3,
        padding: '0 4px',
        marginLeft: 6,
      }}
    >
      {t('mixed')}
    </span>
  );
}
