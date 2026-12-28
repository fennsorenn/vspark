import { useEffect, useState } from 'react';
import { notifyError } from '../lib/notify';
import { EditableName } from '../components/EditableName';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api/client';
import { useMesh, useMeshStatus } from '@fennsorenn/mesh-react';
import {
  createProject,
  deleteProject,
  setProjectActive,
  updateProject,
  useProjects,
} from '../mesh/projects';
import { HelpButton } from '../help/HelpButton';
import { HelpWindow } from '../help/HelpWindow';
import { useHelpStore } from '../help/helpStore';
import { Switch } from '../components/Switch';
import { MenuButton } from '../components/MenuButton';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useConfirm } from '../components/DialogProvider';
import {
  ExportProjectPanel,
  ImportProjectButton,
  useArchiveErrorText,
} from '../components/ProjectArchive';
import { duplicateProject } from '../mesh/projectArchive';

export function Home() {
  const navigate = useNavigate();
  const { t } = useTranslation('home');
  const confirm = useConfirm();
  const openHelp = useHelpStore((s) => s.openHelp);
  const projects = useProjects();
  useDocumentTitle();
  // Until the tab reaches the backend the list is simply not known yet.
  const loading =
    useMeshStatus(useMesh()).peers.length === 0 && !projects.length;
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  // A notice may point at a project (an import): it then offers to open it.
  const [notice, setNotice] = useState<{
    message: string;
    projectId?: string;
  } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  // Projects being copied (the server packs and unpacks the whole project,
  // which takes a while for a big one).
  const [duplicating, setDuplicating] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const archiveErrorText = useArchiveErrorText();
  // The card's name or description being edited in place.
  const [editing, setEditing] = useState<{
    id: string;
    field: 'name' | 'description';
  } | null>(null);
  const isEditing = (id: string, field: 'name' | 'description') =>
    editing?.id === id && editing.field === field;

  const cancelNewForm = () => {
    setShowNewForm(false);
    setNewName('');
    setNewDesc('');
  };

  const onFormKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !creating) void handleCreate();
    else if (e.key === 'Escape') cancelNewForm();
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const project = await createProject(newName.trim(), newDesc.trim());
      // Give new projects a ready-to-use starting scene so the editor opens onto
      // something instead of an empty void with no obvious next step. This is the
      // ONLY caller that opts into seeding (`populate`) — scenes are otherwise
      // empty, because furnishing one is a separate act from creating it.
      // Best-effort: the project is still usable if this fails.
      try {
        const sceneName = t('defaultSceneName');
        await api.createScene(project.id, sceneName, {
          populate: true,
          seedNames: {
            camera: t('seedNames.camera'),
            keyLight: t('seedNames.keyLight'),
            fillLight: t('seedNames.fillLight'),
            output: t('seedNames.output', { scene: sceneName }),
            cameraView: t('seedNames.cameraView'),
          },
        });
      } catch {
        /* non-fatal */
      }
      setShowNewForm(false);
      setNewName('');
      setNewDesc('');
      // Creating a project is the first step of working in it: open it.
      navigate(`/editor/${project.id}`);
    } catch (e: unknown) {
      notifyError(t('error.createFailed'), e);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (
      !(await confirm({
        message: t('confirm.delete', { name }),
        confirmLabel: t('card.delete'),
        danger: true,
      }))
    )
      return;
    try {
      // A refusal is already reported by deleteProject (as a toast).
      await deleteProject(id);
    } catch (e: unknown) {
      notifyError(t('error.deleteFailed'), e);
    }
  };

  // The copy stays on Home: a notice names it and offers to open it.
  const handleDuplicate = async (id: string, name: string) => {
    if (duplicating.has(id)) return;
    setDuplicating((cur) => new Set(cur).add(id));
    try {
      const reply = await duplicateProject(
        id,
        t('duplicate.copyName', { name })
      );
      if (reply.ok && reply.projectId)
        setNotice({
          message: t('duplicate.done', { name: reply.projectName ?? '' }),
          projectId: reply.projectId,
        });
      else
        notifyError(
          t('duplicate.failed', { reason: archiveErrorText(reply) }),
          reply.message
        );
    } catch (e: unknown) {
      notifyError(
        t('duplicate.failed', {
          reason: archiveErrorText({
            message: e instanceof Error ? e.message : String(e),
          }),
        })
      );
    } finally {
      setDuplicating((cur) => {
        const next = new Set(cur);
        next.delete(id);
        return next;
      });
    }
  };

  const cardStyle: React.CSSProperties = {
    background: '#1e1e1e',
    border: '1px solid #2a2a2a',
    borderRadius: 8,
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    transition: 'border-color 0.15s',
  };

  const btnStyle: React.CSSProperties = {
    background: '#2563eb',
    color: '#fff',
    border: 'none',
    borderRadius: 6,
    padding: '6px 14px',
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: 500,
  };

  const inputStyle: React.CSSProperties = {
    background: '#2a2a2a',
    border: '1px solid #3a3a3a',
    borderRadius: 6,
    color: '#fff',
    padding: '8px 12px',
    fontSize: 14,
    outline: 'none',
    width: '100%',
  };

  return (
    <div
      style={{
        background: '#0f0f0f',
        // The app shell clips overflow (the editor fills the window), so the
        // project list scrolls in its own container.
        height: '100vh',
        overflowY: 'auto',
        color: '#e0e0e0',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '20px 32px',
          borderBottom: '1px solid #1e1e1e',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: '#fff',
              letterSpacing: -0.5,
            }}
          >
            vspark
          </span>
          <HelpButton topic="overview" tip={t('help.overview')} size={16} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <LanguageSwitcher />
          <ImportProjectButton
            projects={projects}
            onImported={(reply, message) =>
              setNotice({ message, projectId: reply.projectId })
            }
          />
          <button
            style={btnStyle}
            onClick={() => setShowNewForm(true)}
            className="vs-new-project-button"
          >
            {t('header.newProject')}
          </button>
        </div>
      </div>

      <div style={{ padding: '32px' }}>
        {notice && (
          <div
            className="vs-project-notice"
            style={{
              background: '#14301e',
              border: '1px solid #2a6a3a',
              borderRadius: 6,
              padding: '10px 16px',
              color: '#8e8',
              marginBottom: 24,
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <span>{notice.message}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {notice.projectId && (
                <button
                  className="vs-project-notice-open"
                  style={btnStyle}
                  onClick={() => navigate(`/editor/${notice.projectId}`)}
                >
                  {t('card.open')}
                </button>
              )}
              <button
                className="vs-project-notice-dismiss"
                onClick={() => setNotice(null)}
                aria-label={t('common:actions.dismiss')}
                title={t('common:actions.dismiss')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#8e8',
                  cursor: 'pointer',
                }}
              >
                ×
              </button>
            </span>
          </div>
        )}

        {/* New Project Form: Enter in either field creates, Escape cancels. */}
        {showNewForm && (
          <div
            style={{
              background: '#1e1e1e',
              border: '1px solid #2a2a2a',
              borderRadius: 8,
              padding: 24,
              marginBottom: 32,
              maxWidth: 480,
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 16, fontSize: 15 }}>
              {t('form.title')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <input
                style={inputStyle}
                placeholder={t('form.namePlaceholder')}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={onFormKey}
                autoFocus
                className="vs-new-project-name"
              />
              <input
                style={inputStyle}
                placeholder={t('form.descPlaceholder')}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                onKeyDown={onFormKey}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  style={btnStyle}
                  onClick={handleCreate}
                  disabled={creating || !newName.trim()}
                  className="vs-new-project-create"
                >
                  {creating ? t('form.creating') : t('form.create')}
                </button>
                <button
                  style={{ ...btnStyle, background: '#2a2a2a' }}
                  onClick={cancelNewForm}
                >
                  {t('form.cancel')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Projects grid */}
        {loading ? (
          <div style={{ color: '#888', fontSize: 14 }}>{t('list.loading')}</div>
        ) : projects.length === 0 ? (
          // While the New-project form is open it is the next step; the
          // empty-state block would only repeat it.
          !showNewForm && (
            <div
              className="vs-empty-home"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 16,
                marginTop: 64,
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 18, fontWeight: 600, color: '#fff' }}>
                {t('list.emptyTitle')}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  style={btnStyle}
                  onClick={() => setShowNewForm(true)}
                  className="vs-empty-new-project"
                >
                  {t('header.newProject')}
                </button>
                <ImportProjectButton
                  projects={projects}
                  label={t('list.emptyImport')}
                  className="vs-empty-import"
                  style={{ ...btnStyle, background: '#2a2a2a' }}
                  onImported={(reply, message) =>
                    setNotice({ message, projectId: reply.projectId })
                  }
                />
              </div>
              <button
                className="vs-empty-guide"
                onClick={() => openHelp('overview', 'first-session')}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: '#6aa8ff',
                  cursor: 'pointer',
                  fontSize: 13,
                  textDecoration: 'underline',
                }}
              >
                {t('list.emptyGuide')}
              </button>
            </div>
          )
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
              gap: 16,
            }}
          >
            {projects.map((p) => (
              <div key={p.id} style={cardStyle} className="vs-project-card">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <EditableName
                      value={p.name}
                      editing={isEditing(p.id, 'name')}
                      onCommit={(name) => updateProject(p.id, { name })}
                      onDone={() => setEditing(null)}
                      ariaLabel={t('edit.name')}
                      inputClassName="vs-project-edit-name"
                      className="vs-project-name"
                      title={t('edit.nameHint')}
                      onTextClick={() =>
                        setEditing({ id: p.id, field: 'name' })
                      }
                      style={{
                        display: 'block',
                        fontWeight: 600,
                        fontSize: 16,
                        color: p.active ? '#fff' : '#888',
                        cursor: 'text',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    />
                  </div>
                  <MenuButton
                    label={t('card.more', { name: p.name })}
                    className="vs-project-menu"
                    menuClassName="vs-project-menu-list"
                    items={[
                      {
                        kind: 'item',
                        label: t('card.rename'),
                        className: 'vs-project-menu-rename',
                        onClick: () => setEditing({ id: p.id, field: 'name' }),
                      },
                      {
                        kind: 'item',
                        label: t('card.editDescription'),
                        className: 'vs-project-menu-description',
                        onClick: () =>
                          setEditing({ id: p.id, field: 'description' }),
                      },
                      {
                        kind: 'item',
                        label: t('card.duplicate'),
                        className: 'vs-project-menu-duplicate',
                        disabled: duplicating.has(p.id),
                        onClick: () => void handleDuplicate(p.id, p.name),
                      },
                      { kind: 'divider' },
                      {
                        kind: 'item',
                        label: t('card.deleteProject'),
                        danger: true,
                        className: 'vs-project-menu-delete',
                        onClick: () => void handleDelete(p.id, p.name),
                      },
                    ]}
                  />
                </div>
                <EditableName
                  value={p.description}
                  editing={isEditing(p.id, 'description')}
                  multiline
                  onCommit={(description) =>
                    updateProject(p.id, { description })
                  }
                  onDone={() => setEditing(null)}
                  ariaLabel={t('edit.description')}
                  placeholder={t('form.descPlaceholder')}
                  emptyText={t('edit.addDescription')}
                  inputClassName="vs-project-edit-description"
                  className="vs-project-description"
                  title={t('edit.descriptionHint')}
                  onTextClick={() =>
                    setEditing({ id: p.id, field: 'description' })
                  }
                  style={{
                    display: 'block',
                    fontSize: 13,
                    color: '#888',
                    lineHeight: 1.5,
                    cursor: 'text',
                    whiteSpace: 'pre-wrap',
                  }}
                />
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                  }}
                >
                  <Switch
                    checked={p.active}
                    onChange={(on) => setProjectActive(p.id, on)}
                    label={t('card.active')}
                    title={t('card.activeHint')}
                    className="vs-project-active"
                    style={{ color: p.active ? '#7c7' : '#aaa' }}
                  />
                  <span
                    className="vs-project-active-note"
                    style={{ color: '#777', flex: 1, minWidth: 0 }}
                  >
                    {p.active ? t('card.activeOn') : t('card.activeOff')}
                  </span>
                  <HelpButton
                    topic="overview"
                    anchor="active"
                    tip={t('help.active')}
                    size={12}
                  />
                </div>
                <div style={{ fontSize: 12, color: '#555', marginTop: 4 }}>
                  {p.createdAt &&
                    t('list.created', {
                      date: new Date(p.createdAt).toLocaleDateString(),
                    })}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button
                    style={btnStyle}
                    onClick={() => navigate(`/editor/${p.id}`)}
                    className="vs-project-open"
                  >
                    {t('card.open')}
                  </button>
                  <button
                    style={{ ...btnStyle, background: '#2a2a2a' }}
                    onClick={() =>
                      setExporting((cur) => (cur === p.id ? null : p.id))
                    }
                    className="vs-project-export"
                  >
                    {t('card.export')}
                  </button>
                </div>
                {duplicating.has(p.id) && (
                  <div
                    className="vs-project-duplicating"
                    role="status"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      color: '#aaa',
                    }}
                  >
                    <DuplicatingText />
                    <HelpButton
                      topic="overview"
                      anchor="duplicate"
                      tip={t('help.duplicate')}
                      size={12}
                    />
                  </div>
                )}
                {exporting === p.id && (
                  <ExportProjectPanel
                    project={p}
                    onClose={() => setExporting(null)}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <HelpWindow />
    </div>
  );
}

/** "Duplicating…", then the seconds it has taken so far: the server gives no
 *  percentage, but a big project should visibly still be working. */
function DuplicatingText() {
  const { t } = useTranslation('home');
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - started) / 1000)),
      1000
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <span style={{ flex: 1, minWidth: 0 }}>
      {seconds < 3 ? t('duplicate.busy') : t('duplicate.busyFor', { seconds })}
    </span>
  );
}
