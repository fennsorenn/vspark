/**
 * "Edit ›" beside a theme or colour set choice in the look editor: opens
 * that theme or set one step further along the editor's trail, so the
 * trail leads back (ux-layout plan, LOOKS-3).
 */
import { useTranslation } from 'react-i18next';
import { useLookEditStore, type LookEntry } from '../../store/lookEditStore';

export function EditLink({
  target,
  className,
  tip,
}: {
  /** What it opens; nothing (no link) when null. */
  target: LookEntry | null;
  className: string;
  tip: string;
}) {
  const { t } = useTranslation('looks');
  const push = useLookEditStore((s) => s.pushLookEdit);
  if (!target) return null;
  return (
    <button
      type="button"
      className={`vs-look-edit-link ${className}`}
      title={tip}
      onClick={() => push(target)}
      style={{
        flexShrink: 0,
        background: 'none',
        border: 'none',
        color: '#8ab',
        padding: '0 2px',
        fontSize: 11,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      {t('editor.editLink')}
    </button>
  );
}
