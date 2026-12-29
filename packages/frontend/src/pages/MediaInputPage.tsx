import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { MediaInputWindow } from '../components/MediaInputWindow';
import { useProjectStore } from '../store/projectStore';
import { HelpButton } from '../help/HelpButton';
import { useScenes } from '../mesh/nodes';
import { useProjectDoc, useProjectsLoaded } from '../mesh/projects';
import { NotFound } from '../components/NotFound';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

/**
 * Standalone page for the Media Input window — can be opened in a separate tab
 * so the main editor doesn't need to remain in focus.
 * Route: /media-input/:projectId
 */
export function MediaInputPage() {
  const { t } = useTranslation('media');
  const { projectId } = useParams<{ projectId: string }>();
  const { setProject, setActiveScene } = useProjectStore();
  const scenes = useScenes();
  const projectName = useProjectDoc(projectId)?.name;
  useDocumentTitle(t('common:titles.mediaInput'), projectName);

  // The project's nodes come from the replica; MediaInputWindow resolves its
  // behaviors against them, so the open project is all this page has to say.
  useEffect(() => {
    if (!projectId) return;
    setProject(projectId, '');
  }, [projectId, setProject]);
  const firstSceneId = scenes[0]?.id;
  useEffect(() => {
    if (firstSceneId) setActiveScene(firstSceneId);
  }, [firstSceneId, setActiveScene]);
  const projectDoc = useProjectDoc(projectId);
  const projectsLoaded = useProjectsLoaded();
  const ready = !!projectId && !!projectDoc;

  const style: React.CSSProperties = {
    background: '#111',
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingTop: 32,
    fontFamily: 'system-ui, sans-serif',
    color: '#ccc',
  };

  if (projectsLoaded && !projectDoc) return <NotFound what="project" />;

  if (!ready)
    return (
      <div style={style}>
        <div style={{ padding: 24, color: '#666' }}>{t('page.loading')}</div>
      </div>
    );

  return (
    <div style={style}>
      <div
        style={{
          fontSize: 13,
          color: '#444',
          position: 'fixed',
          top: 8,
          left: 12,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        {t('page.pageLabel')}
        <HelpButton
          topic="behaviors"
          anchor="devices"
          tip={t('help.devices')}
        />
      </div>
      {/* Window rendered in place (alwaysExpanded, no position dragging needed on this page) */}
      <MediaInputWindow alwaysExpanded={true} />
    </div>
  );
}
