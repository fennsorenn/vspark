/**
 * "3 selected — showing <name>" above the Properties panel while several
 * items of one kind are selected (plan: dev-notes/plans/multi-select.md):
 * the panel shows the primary, the one last clicked.
 */
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../../store/editorStore';
import type { SelectionKind } from '../../store/listSelection';

export function SelectionHeader({
  kind,
  name,
}: {
  kind: SelectionKind;
  name: string;
}) {
  const { t } = useTranslation('common');
  const count = useEditorStore((s) => s.selections[kind]?.ids.length ?? 0);
  if (count < 2) return null;
  return (
    <div
      role="status"
      style={{
        padding: '6px 12px',
        fontSize: 12,
        color: '#9cc4ee',
        background: '#16283a',
        borderBottom: '1px solid #22384e',
      }}
    >
      {t('selection.showing', { count, name })}
    </div>
  );
}
