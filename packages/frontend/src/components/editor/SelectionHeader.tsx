/**
 * "3 selected — showing <name>" above the Properties panel while several
 * items of one kind are selected (plan: dev-notes/plans/multi-select.md):
 * the panel shows the primary, the one last clicked. When all of them share
 * its kind, the header also says which edits go to all of them
 * (mesh/sameKindEdits.ts).
 */
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../../store/editorStore';
import type { SelectionKind } from '../../store/listSelection';
import { selectedPeers } from '../../mesh/sameKindEdits';

export function SelectionHeader({
  kind,
  name,
  primaryId,
  appliesToAll,
}: {
  kind: SelectionKind;
  name: string;
  /** With `appliesToAll`: the item shown, to check the others share its kind. */
  primaryId?: string;
  /** Which edits go to every selected item of the primary's kind. */
  appliesToAll?: 'transform' | 'most';
}) {
  const { t } = useTranslation('common');
  const count = useEditorStore((s) => s.selections[kind]?.ids.length ?? 0);
  if (count < 2) return null;
  const sameKind =
    appliesToAll &&
    primaryId &&
    (kind === 'scene_node' || kind === 'compose_layer') &&
    selectedPeers(kind, primaryId).length > 0;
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
      {sameKind &&
        ' ' +
          t(
            appliesToAll === 'transform'
              ? 'selection.allTransform'
              : 'selection.allMost',
            { count }
          )}
    </div>
  );
}
