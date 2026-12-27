import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

/** What a page shows for an address that leads nowhere: an unknown route,
 *  or a project that does not exist (any more). */
export function NotFound({ what }: { what: 'project' | 'page' }) {
  const { t } = useTranslation('common');
  return (
    <div
      className="vs-not-found"
      style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        background: '#0f0f0f',
        color: '#ccc',
        fontSize: 14,
      }}
    >
      <div style={{ fontSize: 18, fontWeight: 600, color: '#e0e0e0' }}>
        {t('notFound.title')}
      </div>
      <div>{t(what === 'project' ? 'notFound.project' : 'notFound.page')}</div>
      <Link
        to="/"
        className="vs-not-found-home"
        style={{ color: '#6aa8ff', textDecoration: 'none' }}
      >
        {t('notFound.home')}
      </Link>
    </div>
  );
}
