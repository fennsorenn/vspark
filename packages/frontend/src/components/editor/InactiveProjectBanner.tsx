/**
 * The strip under the top bar while the open project is switched off: its
 * data can be edited, but nothing in it runs until it is activated.
 */
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../help/HelpButton';
import { setProjectActive, useProjectDoc } from '../../mesh/projects';

export function InactiveProjectBanner({ projectId }: { projectId: string }) {
  const { t } = useTranslation('editor');
  const project = useProjectDoc(projectId);
  if (!project || project.active) return null;
  return (
    <div
      role="status"
      className="vs-inactive-project-banner"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '6px 12px',
        background: '#3a2f12',
        borderBottom: '1px solid #5a4a1a',
        color: '#f0d890',
        fontSize: 13,
      }}
    >
      <span style={{ flex: 1 }}>{t('inactive.message')}</span>
      <HelpButton
        topic="overview"
        anchor="active"
        tip={t('inactive.help')}
        size={14}
      />
      <button
        className="vs-project-activate"
        onClick={() => setProjectActive(projectId, true)}
        style={{
          background: '#c9a227',
          color: '#1a1a1a',
          border: 'none',
          borderRadius: 4,
          padding: '4px 12px',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        {t('inactive.activate')}
      </button>
    </div>
  );
}
