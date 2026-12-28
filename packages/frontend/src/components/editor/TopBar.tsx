import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  Bot,
  ExternalLink,
  Mic,
  Pencil,
  Redo2,
  Settings,
  Undo2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useEditorStore, type LeftDockTab } from '../../store/editorStore';
import { useConnectionsStore } from '../../store/connectionsStore';
import { api } from '../../api/client';
import { useConnectionsSeed } from '../../hooks/useConnectionsSeed';
import { useTranslation } from 'react-i18next';
import { MediaInputWindow } from '../MediaInputWindow';
import { LearnedPreviewWindow } from '../LearnedPreviewWindow';
import { ConnectionsWindow } from '../ConnectionsWindow';
import { SettingsWindow, usePluginBadge } from './SettingsWindow';
import { EditableName } from '../EditableName';
import { MenuButton } from '../MenuButton';
import type { ContextMenuItem } from '../ContextMenu';
import { useHelpStore } from '../../help/helpStore';
import { useAssistantStore } from '../../store/assistantStore';
import {
  meshUndo,
  meshRedo,
  onMeshUndoChange,
  getMeshUndoStatus,
} from '../../mesh/peer';
import { updateProject, useProjectDoc } from '../../mesh/projects';
import { useServerLink } from '../../mesh/serverLink';

/** Track the tab peer's undo/redo availability for button enablement. */
function useMeshUndoStatus() {
  const [status, setStatus] = useState(getMeshUndoStatus);
  useEffect(() => onMeshUndoChange(setStatus), []);
  return status;
}

const undoBtnStyle = (enabled: boolean): CSSProperties => ({
  background: 'none',
  border: 'none',
  color: enabled ? '#ccc' : '#555',
  cursor: enabled ? 'pointer' : 'default',
  lineHeight: 0,
  padding: '4px 5px',
  borderRadius: 4,
});

/** The plain top-bar button look (Settings, Sound, Media, …). */
const barBtn: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#ccc',
  borderRadius: 5,
  padding: '3px 10px',
  cursor: 'pointer',
  fontSize: 12,
  display: 'flex',
  alignItems: 'center',
  gap: 5,
};

export function TopBar() {
  const navigate = useNavigate();
  const { t } = useTranslation('topbar');
  const { canUndo, canRedo } = useMeshUndoStatus();
  const { projectId, updateAvailable, setUpdateAvailable } = useEditorStore();
  // Store-driven open flags so the assistant can open these via a ui_action;
  // the *mounted* flags stay local (lazy-mount, keep alive while hidden).
  const mediaOpen = useEditorStore((s) => s.mediaModalOpen);
  const learnedPreview = useEditorStore((s) => s.learnedPreviewBehavior);
  const setMediaOpen = useEditorStore((s) => s.setMediaModalOpen);
  const [mediaMounted, setMediaMounted] = useState(false);
  const connectionsOpen = useEditorStore((s) => s.connectionsModalOpen);
  const setConnectionsOpen = useEditorStore((s) => s.setConnectionsModalOpen);
  const [connectionsMounted, setConnectionsMounted] = useState(false);
  useEffect(() => {
    if (mediaOpen) setMediaMounted(true);
  }, [mediaOpen]);
  useEffect(() => {
    if (connectionsOpen) setConnectionsMounted(true);
  }, [connectionsOpen]);
  const mpConnectedIds = useConnectionsStore((s) => s.connectedIds);
  const mpNameById = useConnectionsStore((s) => s.nameById);
  const mpIncoming = useConnectionsStore((s) => s.incoming);

  // Seed multiplayer state so the button reflects connections without opening
  // the window (WS mp_* events keep it live afterwards).
  useConnectionsSeed();
  const settingsOpen = useEditorStore((s) => s.settingsOpen);
  const openSettings = useEditorStore((s) => s.openSettings);
  // Badge on the settings button: plugin updates or a pending restart.
  const pluginBadge = usePluginBadge();

  useEffect(() => {
    void api
      .getUpdateStatus()
      .then((s) => {
        if (s.updateAvailable && s.latestVersion) {
          setUpdateAvailable(true, {
            latestVersion: s.latestVersion,
            releaseNotes: s.releaseNotes,
            channel: s.channel,
          });
        }
      })
      .catch(() => {});
  }, []);

  const mpConnected = mpConnectedIds.length > 0;

  const barStyle: CSSProperties = {
    height: 48,
    background: '#1a1a1a',
    borderBottom: '1px solid #2a2a2a',
    display: 'flex',
    alignItems: 'center',
    padding: '0 16px',
    gap: 16,
    flexShrink: 0,
    fontFamily: 'system-ui, sans-serif',
    fontSize: 13,
    color: '#ccc',
  };

  return (
    <>
      <div style={barStyle}>
        {/* Left */}
        <button
          className="vs-topbar-home"
          style={{
            background: 'none',
            border: 'none',
            color: '#ccc',
            cursor: 'pointer',
            fontSize: 13,
            padding: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
          onClick={() => navigate('/')}
        >
          ← vspark
        </button>
        <span style={{ color: '#444' }}>|</span>
        <ProjectName projectId={projectId} />

        {/* Undo / redo (mesh-native, this tab's actions) */}
        <span style={{ color: '#444' }}>|</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            className="vs-topbar-undo"
            style={undoBtnStyle(canUndo)}
            disabled={!canUndo}
            onClick={() => meshUndo()}
            title={t('undo.title')}
            aria-label={t('undo.label')}
          >
            <Undo2 size={16} aria-hidden />
          </button>
          <button
            className="vs-topbar-redo"
            style={undoBtnStyle(canRedo)}
            disabled={!canRedo}
            onClick={() => meshRedo()}
            title={t('redo.title')}
            aria-label={t('redo.label')}
          >
            <Redo2 size={16} aria-hidden />
          </button>
        </div>

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Right: Sound | Media | Multiplayer | server | Update | Settings |
            Assistant | ? */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AudioPreviewToggle />
          {/* Media: a split button, the right half opens it in a new tab. */}
          <div style={{ display: 'flex' }}>
            <button
              className="vs-topbar-media"
              style={{
                ...barBtn,
                background: mediaOpen ? '#1a3a2a' : '#2a2a2a',
                border: `1px solid ${mediaOpen ? '#4ade80' : '#3a3a3a'}`,
                color: mediaOpen ? '#4ade80' : '#ccc',
                borderRadius: '5px 0 0 5px',
              }}
              onClick={() => {
                setMediaOpen(!mediaOpen);
                setMediaMounted(true);
              }}
              title={t('media.title')}
            >
              <Mic size={14} aria-hidden />
              {t('media.label')}
            </button>
            <button
              className="vs-topbar-media-newtab"
              style={{
                ...barBtn,
                borderLeft: 'none',
                borderRadius: '0 5px 5px 0',
                padding: '3px 7px',
              }}
              onClick={() =>
                projectId && window.open(`/media-input/${projectId}`, '_blank')
              }
              title={t('media.openNewTab')}
              aria-label={t('media.openNewTab')}
            >
              <ExternalLink size={13} aria-hidden />
            </button>
          </div>
          <button
            className="vs-topbar-connections"
            aria-pressed={connectionsOpen}
            style={{
              ...barBtn,
              position: 'relative',
              // Open: blue fill; someone connected: green border (and a
              // green fill while closed). Both: green border, blue fill.
              background: connectionsOpen
                ? '#1a2a3a'
                : mpConnected
                  ? '#16261c'
                  : '#2a2a2a',
              border: `1px solid ${
                mpConnected
                  ? '#2f6b4a'
                  : connectionsOpen
                    ? '#60a5fa'
                    : '#3a3a3a'
              }`,
              color: connectionsOpen ? '#60a5fa' : '#ccc',
            }}
            onClick={() => {
              setConnectionsOpen(!connectionsOpen);
              setConnectionsMounted(true);
            }}
            title={
              mpConnected
                ? mpConnectedIds
                    .map((id) => mpNameById[id] || id.slice(0, 8))
                    .join('\n')
                : t('connections.none')
            }
          >
            {/* people icon tinted by connection status: green = ≥1 connected */}
            <Users
              size={14}
              color={mpConnected ? '#4ade80' : '#888'}
              aria-hidden
            />
            {t('connections.label')}
            {mpIncoming.length > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -6,
                  right: -6,
                  minWidth: 16,
                  height: 16,
                  padding: '0 4px',
                  borderRadius: 8,
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: 10,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {mpIncoming.length}
              </span>
            )}
          </button>
          <ServerStatus />
          {updateAvailable && (
            <button
              className="vs-topbar-update-available"
              onClick={() => openSettings('updates')}
              style={{
                background: '#2a1a00',
                border: '1px solid #f59e0b',
                color: '#f59e0b',
                borderRadius: 5,
                padding: '3px 10px',
                cursor: 'pointer',
                fontSize: 12,
              }}
              title={t('update.availableTitle')}
            >
              ↑ {t('update.label')}
            </button>
          )}
          <button
            className="vs-topbar-settings"
            onClick={() => openSettings()}
            style={{ ...barBtn, position: 'relative' }}
            title={t('settings.buttonTitle')}
          >
            <Settings size={13} aria-hidden />
            {t('settings.label')}
            {pluginBadge && (
              <span
                aria-label={t('plugins.badge')}
                style={{
                  position: 'absolute',
                  top: -3,
                  right: -3,
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  background: '#facc15',
                }}
              />
            )}
          </button>
          <AssistantToggle />
          <HelpMenu />
        </div>
      </div>
      {mediaMounted && <MediaInputWindow visible={mediaOpen} />}
      {learnedPreview && (
        <LearnedPreviewWindow
          key={learnedPreview}
          behaviorId={learnedPreview}
        />
      )}
      {connectionsMounted && <ConnectionsWindow visible={connectionsOpen} />}
      {settingsOpen && <SettingsWindow />}
    </>
  );
}

/** Top-bar button that toggles the in-app AI assistant window. */
function AssistantToggle() {
  const { t } = useTranslation('assistant');
  const open = useAssistantStore((s) => s.open);
  const available = useAssistantStore((s) => s.available);
  const toggle = useAssistantStore((s) => s.toggleAssistant);
  // Hide the whole AI affordance until an LLM endpoint is configured (probed
  // from /api/config by AssistantWindow on mount).
  if (available !== true) return null;
  return (
    <button
      className="vs-topbar-assistant"
      onClick={toggle}
      title={t('topbarTip')}
      style={{
        background: open ? '#1a2a3a' : '#2a2a2a',
        border: `1px solid ${open ? '#60a5fa' : '#3a3a3a'}`,
        color: open ? '#60a5fa' : '#ccc',
        borderRadius: 5,
        padding: '3px 10px',
        cursor: 'pointer',
        fontSize: 12,
        display: 'flex',
        alignItems: 'center',
        gap: 5,
      }}
    >
      <Bot size={14} aria-hidden />
      {t('label')}
    </button>
  );
}

/** Whether this editor tab plays audio: audio and video entities, sounds and
 *  generated speech. Off by default so authoring stays quiet; viewers always
 *  play audio. In the top bar so it is visible from every tab. */
function AudioPreviewToggle() {
  const { t } = useTranslation('topbar');
  const on = useEditorStore((s) => s.editorAudioPreviewEnabled);
  const setOn = useEditorStore((s) => s.setEditorAudioPreviewEnabled);
  return (
    <button
      className="vs-topbar-audio-preview"
      aria-pressed={on}
      title={on ? t('audio.on') : t('audio.off')}
      onClick={() => setOn(!on)}
      style={{
        background: on ? '#1e2e4a' : '#2a2a2a',
        border: `1px solid ${on ? '#3a5a9a' : '#3a3a3a'}`,
        color: on ? '#8bc4ff' : '#888',
        borderRadius: 5,
        padding: '3px 10px',
        cursor: 'pointer',
        fontSize: 12,
        display: 'flex',
        alignItems: 'center',
        gap: 5,
      }}
    >
      {on ? <Volume2 size={14} /> : <VolumeX size={14} />}
      {on ? t('audio.labelOn') : t('audio.labelOff')}
    </button>
  );
}

/** The open project's name, from its document; click it to rename it in
 *  place (Enter keeps the new name, Esc leaves it as it was). */
function ProjectName({ projectId }: { projectId: string | null }) {
  const { t } = useTranslation('topbar');
  const name = useProjectDoc(projectId)?.name;
  const [editing, setEditing] = useState(false);
  if (editing && projectId && name != null)
    return (
      <span style={{ width: 220 }}>
        <EditableName
          value={name}
          editing
          onCommit={(next) => updateProject(projectId, { name: next })}
          onDone={() => setEditing(false)}
          ariaLabel={t('project.nameField')}
          inputClassName="vs-topbar-project-name-input"
          style={{ fontSize: 13, fontWeight: 500 }}
        />
      </span>
    );
  return (
    <button
      type="button"
      className="vs-topbar-project-name"
      disabled={name == null}
      onClick={() => setEditing(true)}
      aria-label={name != null ? t('project.rename', { name }) : undefined}
      title={t('project.renameTip')}
      style={{
        background: 'none',
        border: '1px solid transparent',
        borderRadius: 5,
        color: '#e0e0e0',
        fontWeight: 500,
        fontSize: 13,
        padding: '3px 6px',
        margin: '0 -6px',
        cursor: name != null ? 'pointer' : 'default',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        maxWidth: 260,
      }}
    >
      <span
        style={{
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {name ?? t('loading')}
      </span>
      {name != null && <Pencil size={12} color="#8a8a8a" aria-hidden />}
    </button>
  );
}

/** Whether the editor has its link to the vspark server (the mesh link,
 *  which reconnects by itself). */
function ServerStatus() {
  const { t } = useTranslation('topbar');
  const link = useServerLink();
  if (link === 'online')
    return (
      <span
        title={t('server.onlineTip')}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 12,
          color: '#9a9a9a',
          whiteSpace: 'nowrap',
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: '#4ade80',
          }}
        />
        {t('server.online')}
      </span>
    );
  return (
    <span
      role="status"
      title={
        link === 'refused' ? t('server.refusedTip') : t('server.offlineTip')
      }
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 12,
        color: '#f87171',
        padding: '2px 8px',
        border: '1px solid #5a2a2a',
        borderRadius: 5,
        background: '#2a1414',
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          border: '1.5px solid #f87171',
          boxSizing: 'border-box',
        }}
      />
      {link === 'refused' ? t('server.refused') : t('server.offline')}
    </span>
  );
}

/** Help topic of each left dock tab, for "Help for this screen". */
const SCREEN_HELP: Record<LeftDockTab, string> = {
  scene: 'scene',
  compose: 'compose',
  graphs: 'logic',
  actions: 'actions',
};

/** The top-right "?": a menu of help pages. */
function HelpMenu() {
  const { t } = useTranslation('topbar');
  const openHelp = useHelpStore((s) => s.openHelp);
  const items = (): ContextMenuItem[] => [
    {
      kind: 'item',
      label: t('help.screen'),
      className: 'vs-topbar-help-screen',
      onClick: () => openHelp(SCREEN_HELP[useEditorStore.getState().leftTab]),
    },
    {
      kind: 'item',
      label: t('help.start'),
      className: 'vs-topbar-help-start',
      onClick: () => openHelp('overview', 'first-session'),
    },
    {
      kind: 'item',
      label: t('help.keyboard'),
      className: 'vs-topbar-help-keyboard',
      onClick: () => openHelp('overview', 'keyboard'),
    },
    {
      kind: 'item',
      label: t('undo.help'),
      className: 'vs-topbar-help-undo',
      onClick: () => openHelp('scene', 'undo'),
    },
    {
      kind: 'item',
      label: t('help.all'),
      className: 'vs-topbar-help-all',
      onClick: () => window.open('/docs', '_blank'),
    },
  ];
  return (
    <MenuButton
      items={items}
      label={t('help.menu')}
      className="vs-topbar-help"
      menuClassName="vs-topbar-help-menu"
      minWidth={210}
      style={{
        ...barBtn,
        width: 28,
        height: 24,
        padding: 0,
        justifyContent: 'center',
        fontSize: 13,
        fontWeight: 600,
      }}
    >
      ?
    </MenuButton>
  );
}
