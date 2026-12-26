import { useState } from 'react';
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
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useConfirm } from '../components/DialogProvider';
import {
  ExportProjectPanel,
  ImportProjectButton,
} from '../components/ProjectArchive';

export function Home() {
  const navigate = useNavigate();
  const { t } = useTranslation('home');
  const confirm = useConfirm();
  const projects = useProjects();
  useDocumentTitle();
  // Until the tab reaches the backend the list is simply not known yet.
  const loading =
    useMeshStatus(useMesh()).peers.length === 0 && !projects.length;
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const startEdit = (id: string, name: string, description: string) => {
    setEditing(id);
    setEditName(name);
    setEditDesc(description);
  };

  const saveEdit = () => {
    if (!editing || !editName.trim()) return;
    updateProject(editing, { name: editName, description: editDesc });
    setEditing(null);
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
        await api.createScene(project.id, t('defaultSceneName'), {
          populate: true,
        });
      } catch {
        /* non-fatal */
      }
      setShowNewForm(false);
      setNewName('');
      setNewDesc('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('error.createFailed'));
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
      if (!(await deleteProject(id))) setError(t('error.deleteFailed'));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('error.deleteFailed'));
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
        minHeight: '100vh',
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
            onImported={(_reply, message) => setNotice(message)}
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
        {error && (
          <div
            style={{
              background: '#3a1a1a',
              border: '1px solid #7a2a2a',
              borderRadius: 6,
              padding: '10px 16px',
              color: '#f88',
              marginBottom: 24,
            }}
          >
            {error}
          </div>
        )}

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
            <span>{notice}</span>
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
          </div>
        )}

        {/* New Project Form */}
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
                onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                autoFocus
                className="vs-new-project-name"
              />
              <input
                style={inputStyle}
                placeholder={t('form.descPlaceholder')}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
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
                  onClick={() => {
                    setShowNewForm(false);
                    setNewName('');
                    setNewDesc('');
                  }}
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
          <div
            style={{
              color: '#666',
              fontSize: 14,
              textAlign: 'center',
              marginTop: 64,
            }}
          >
            {t('list.empty')}
          </div>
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
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: 16,
                      color: p.active ? '#fff' : '#888',
                    }}
                  >
                    {p.name}
                  </div>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      color: p.active ? '#7c7' : '#888',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                    title={t('card.activeHint')}
                  >
                    <input
                      type="checkbox"
                      className="vs-project-active"
                      checked={p.active}
                      onChange={(e) => setProjectActive(p.id, e.target.checked)}
                    />
                    {p.active ? t('card.active') : t('card.inactive')}
                  </label>
                  <HelpButton
                    topic="overview"
                    anchor="active"
                    tip={t('help.active')}
                    size={12}
                  />
                </div>
                {editing === p.id ? (
                  <div
                    style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                  >
                    <input
                      style={inputStyle}
                      aria-label={t('edit.name')}
                      placeholder={t('form.namePlaceholder')}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      autoFocus
                      className="vs-project-edit-name"
                    />
                    <textarea
                      style={{
                        ...inputStyle,
                        resize: 'vertical',
                        minHeight: 56,
                      }}
                      aria-label={t('edit.description')}
                      placeholder={t('form.descPlaceholder')}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="vs-project-edit-description"
                    />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        style={btnStyle}
                        onClick={saveEdit}
                        disabled={!editName.trim()}
                        className="vs-project-edit-save"
                      >
                        {t('edit.save')}
                      </button>
                      <button
                        style={{ ...btnStyle, background: '#2a2a2a' }}
                        onClick={() => setEditing(null)}
                        className="vs-project-edit-cancel"
                      >
                        {t('form.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  p.description && (
                    <div
                      style={{ fontSize: 13, color: '#888', lineHeight: 1.5 }}
                    >
                      {p.description}
                    </div>
                  )
                )}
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
                  <button
                    style={{ ...btnStyle, background: '#2a2a2a' }}
                    onClick={() => startEdit(p.id, p.name, p.description)}
                    disabled={editing === p.id}
                    className="vs-project-rename"
                  >
                    {t('card.rename')}
                  </button>
                  <button
                    style={{
                      ...btnStyle,
                      background: '#3a1a1a',
                      color: '#f88',
                    }}
                    onClick={() => handleDelete(p.id, p.name)}
                  >
                    {t('card.delete')}
                  </button>
                </div>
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
    </div>
  );
}
