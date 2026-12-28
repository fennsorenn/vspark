import { useTranslation } from 'react-i18next';

/** Small "Pick…" button that routes the user to a bottom-dock asset tab and
 *  flashes it as a hint. The asset tab's existing "Apply to <node>" buttons do
 *  the actual assignment (flash-only picker). */
export function PickButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation('properties');
  return (
    <button
      onClick={onClick}
      title={t('pickButton')}
      style={{
        background: '#1a3a5a',
        border: 'none',
        color: '#7ab',
        borderRadius: 4,
        padding: '2px 8px',
        cursor: 'pointer',
        fontSize: 11,
        marginLeft: 8,
      }}
    >
      {t('pickLabel')}
    </button>
  );
}
