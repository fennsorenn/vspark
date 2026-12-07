import { useEffect, useRef, useState } from 'react';
import { Mic, Settings, Circle, Volume2, VolumeX } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useEditorStore } from '../../store/editorStore';
import { useConnectionsStore } from '../../store/connectionsStore';
import { api, getConnectionStatus, getConnectionPeers } from '../../api/client';
import { useTranslation } from 'react-i18next';
import { MediaInputWindow } from '../MediaInputWindow';
import { LearnedPreviewWindow } from '../LearnedPreviewWindow';
import { ConnectionsWindow } from '../ConnectionsWindow';
import { UpdateDialog } from './UpdateDialog';
import { OverliveAccountsModal } from './OverliveAccountsModal';
import { PluginsWindow, updateAvailable as pluginUpdateAvailable } from './PluginsWindow';
import { useCollection, useMeshAll } from '@vspark/mesh-react';
import type { PluginCatalogDoc } from '@vspark/shared/types';
import { useServerStatus } from '../../mesh/runtime';
import { LanguageSwitcher } from '../LanguageSwitcher';
import { HelpButton } from '../../help/HelpButton';
import { useAssistantStore } from '../../store/assistantStore';
import {
  meshUndo,
  meshRedo,
  onMeshUndoChange,
  getMeshUndoStatus,
} from '../../mesh/peer';

/** Track the tab peer's undo/redo availability for button enablement. */
function useMeshUndoStatus() {
  const [status, setStatus] = useState(getMeshUndoStatus);
  useEffect(() => onMeshUndoChange(setStatus), []);
  return status;
}

const undoBtnStyle = (enabled: boolean): React.CSSProperties => ({
  background: 'none',
  border: 'none',
  color: enabled ? '#ccc' : '#555',
  cursor: enabled ? 'pointer' : 'default',
  fontSize: 16,
  lineHeight: 1,
  padding: '2px 4px',
});

export function TopBar() {
  const navigate = useNavigate();
  const { t } = useTranslation('topbar');
  const { canUndo, canRedo } = useMeshUndoStatus();
  const { projectId, projectName, updateAvailable, setUpdateAvailable } =
    useEditorStore();
  const [connected, setConnected] = useState(false);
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
  const setMpMeta = useConnectionsStore((s) => s.setMeta);
  const setMpPeers = useConnectionsStore((s) => s.setPeers);

  // Seed multiplayer state so the button reflects connections without opening
  // the window (WS mp_* events keep it live afterwards).
  useEffect(() => {
    void getConnectionStatus()
      .then((st) => {
        setMpMeta({
          enabled: st.enabled,
          status: st.status,
          identityPeerId: st.peerId,
        });
        if (st.enabled)
          void getConnectionPeers()
            .then(setMpPeers)
            .catch(() => {});
      })
      .catch(() => {});
  }, [setMpMeta, setMpPeers]);
  const updateOpen = useEditorStore((s) => s.updateDialogOpen);
  const setUpdateOpen = useEditorStore((s) => s.setUpdateDialogOpen);
  // Store-driven so the assistant can open it via a ui_action (open_window).
  const accountsOpen = useEditorStore((s) => s.accountsModalOpen);
  const setAccountsOpen = useEditorStore((s) => s.setAccountsModalOpen);
  const pluginsOpen = useEditorStore((s) => s.pluginsModalOpen);
  const setPluginsOpen = useEditorStore((s) => s.setPluginsModalOpen);
  // Badge: an update is offered, or a change waits for a restart.
  const pluginCatalog = useMeshAll(useCollection<PluginCatalogDoc>('plugin_catalog'));
  const pluginHost = useServerStatus('plugins', 'main') as { restartRequired?: boolean } | undefined;
  const pluginBadge = pluginHost?.restartRequired || pluginCatalog.some(pluginUpdateAvailable);
  // Anchor the Updates popover under whichever control opened it.
  const updateAnchorRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const ws = new WebSocket(
      `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`
    );
    ws.onopen = () => setConnected(true);
    ws.onclose = () => setConnected(false);
    ws.onerror = () => setConnected(false);
    return () => ws.close();
  }, []);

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

  const barStyle: React.CSSProperties = {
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
        <span style={{ color: '#e0e0e0', fontWeight: 500 }}>
          {projectName || t('loading')}
        </span>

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
            ↶
          </button>
          <button
            className="vs-topbar-redo"
            style={undoBtnStyle(canRedo)}
            disabled={!canRedo}
            onClick={() => meshRedo()}
            title={t('redo.title')}
            aria-label={t('redo.label')}
          >
            ↷
          </button>
          <HelpButton topic="scene" anchor="undo" tip={t('undo.help')} />
        </div>

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Right - Media input + WS status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AudioPreviewToggle />
          <button
            className="vs-topbar-media"
            style={{
              background: mediaOpen ? '#1a3a2a' : '#2a2a2a',
              border: `1px solid ${mediaOpen ? '#4ade80' : '#3a3a3a'}`,
              color: mediaOpen ? '#4ade80' : '#ccc',
              borderRadius: 5,
              padding: '3px 10px',
              cursor: 'pointer',
              fontSize: 12,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
            onClick={() => {
              setMediaOpen(!mediaOpen);
              setMediaMounted(true);
            }}
            title={t('media.title')}
          >
            <Mic size={14} />
            {t('media.label')}
          </button>
          <button
            className="vs-topbar-connections"
            style={{
              position: 'relative',
              background: connectionsOpen ? '#1a2a3a' : '#2a2a2a',
              border: `1px solid ${connectionsOpen ? '#60a5fa' : '#3a3a3a'}`,
              color: connectionsOpen ? '#60a5fa' : '#ccc',
              borderRadius: 5,
              padding: '3px 10px',
              cursor: 'pointer',
              fontSize: 12,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
            onClick={() => {
              setConnectionsOpen(!connectionsOpen);
              setConnectionsMounted(true);
            }}
            title={
              mpConnectedIds.length > 0
                ? mpConnectedIds
                    .map((id) => mpNameById[id] || id.slice(0, 8))
                    .join('\n')
                : t('connections.none')
            }
          >
            {/* chain icon tinted by connection status: green = ≥1 connected */}
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke={mpConnectedIds.length > 0 ? '#4ade80' : '#888'}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
              <path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
            </svg>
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
          <button
            className="vs-topbar-media-newtab"
            style={{
              background: 'none',
              border: 'none',
              color: '#555',
              cursor: 'pointer',
              fontSize: 11,
              padding: 0,
            }}
            onClick={() =>
              projectId && window.open(`/media-input/${projectId}`, '_blank')
            }
            title={t('media.openNewTab')}
          >
            ↗
          </button>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              color: connected ? '#4ade80' : '#f87171',
            }}
          >
            <span style={{ fontSize: 10 }}>{connected ? '●' : '○'}</span>
            {connected ? t('status.connected') : t('status.disconnected')}
          </div>
          <button
            className="vs-topbar-accounts"
            style={{
              background: '#2a2a2a',
              border: '1px solid #3a3a3a',
              color: '#ccc',
              borderRadius: 5,
              padding: '3px 10px',
              cursor: 'pointer',
              fontSize: 12,
            }}
            onClick={() => setAccountsOpen(true)}
            title={t('accounts.title')}
          >
            <Circle
              size={10}
              fill="#a970ff"
              color="#a970ff"
              style={{ verticalAlign: '-1px', marginRight: 5 }}
            />
            {t('accounts.label')}
          </button>
          <button
            className="vs-topbar-plugins"
            style={{
              background: '#2a2a2a',
              border: '1px solid #3a3a3a',
              color: '#ccc',
              borderRadius: 5,
              padding: '3px 10px',
              cursor: 'pointer',
              fontSize: 12,
              position: 'relative',
            }}
            onClick={() => setPluginsOpen(true)}
            title={t('plugins.title')}
          >
            {t('plugins.label')}
            {pluginBadge && (
              <span
                aria-label={t('plugins.badge')}
                style={{ position: 'absolute', top: -3, right: -3, width: 8, height: 8, borderRadius: 4, background: '#facc15' }}
              />
            )}
          </button>
          {updateAvailable && (
            <button
              className="vs-topbar-update-available"
              onClick={() => setUpdateOpen(true)}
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
            ref={updateAnchorRef}
            onClick={() => setUpdateOpen(true)}
            style={{
              background: 'none',
              border: 'none',
              color: '#555',
              cursor: 'pointer',
              fontSize: 11,
              padding: '0 2px',
            }}
            title={t('update.settingsTitle')}
          >
            <Settings
              size={13}
              style={{ verticalAlign: '-2px', marginRight: 4 }}
            />
            {t('update.versionLabel')}
          </button>
          <AssistantToggle />
          <LanguageSwitcher compact />
          <HelpButton topic="overview" tip={t('help.tip')} size={18} />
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
      {updateOpen && (
        <UpdateDialog
          onClose={() => setUpdateOpen(false)}
          anchorRef={updateAnchorRef}
        />
      )}
      {accountsOpen && (
        <OverliveAccountsModal onClose={() => setAccountsOpen(false)} />
      )}
      {pluginsOpen && <PluginsWindow onClose={() => setPluginsOpen(false)} />}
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
      }}
    >
      🤖 {t('label')}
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
