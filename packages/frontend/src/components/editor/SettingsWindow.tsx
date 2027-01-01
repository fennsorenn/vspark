/**
 * The Settings window (top bar → Settings): one window with a tab per area —
 * general (language), video output, audio output, stream accounts, app
 * updates and plugins. It stays a centred modal (plan D66) with the floating
 * windows' title bar. Open state and tab live in the
 * editor store (`settingsOpen` / `settingsTab`) so the assistant's
 * `open_window` action and other panels (`openAccounts`) can open a tab.
 */
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import type { PluginCatalogDoc } from '@vspark/shared/types';
import { useWindowsStore, type SettingsTab } from '../../store/windowsStore';
import { useUpdateStore } from '../../store/updateStore';
import { useServerStatus } from '../../mesh/runtime';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { HelpButton } from '../../help/HelpButton';
import { AccountsPanel } from './AccountsPanel';
import { GeneralPanel } from './GeneralPanel';
import { AudioPanel } from './AudioPanel';
import { VideoPanel } from './VideoPanel';
import { UpdatesPanel } from './UpdatesPanel';
import {
  PluginsPanel,
  updateAvailable as pluginUpdateAvailable,
} from './PluginsPanel';
import '../ui.css';

const TABS: SettingsTab[] = [
  'general',
  'video',
  'audio',
  'accounts',
  'updates',
  'plugins',
];

/** Plugin updates offered, or a plugin change waiting for a restart. */
export function usePluginBadge(): boolean {
  const catalog = useMeshAll(useCollection<PluginCatalogDoc>('plugin_catalog'));
  const host = useServerStatus('plugins', 'main') as
    | { restartRequired?: boolean }
    | undefined;
  return !!host?.restartRequired || catalog.some(pluginUpdateAvailable);
}

export function SettingsWindow() {
  const { t } = useTranslation('topbar');
  const tab = useWindowsStore((s) => s.settingsTab);
  const setTab = useWindowsStore((s) => s.setSettingsTab);
  const close = useWindowsStore((s) => s.closeSettings);
  const updateOffered = useUpdateStore((s) => s.updateAvailable);
  const pluginBadge = usePluginBadge();
  // While an update downloads, nothing closes the window or leaves the
  // Updates tab: the tab polls the download and applies it when done.
  const [busy, setBusy] = useState(false);
  const onBusyChange = useCallback((b: boolean) => setBusy(b), []);
  useEscapeKey(close, !busy);

  const badge = (k: SettingsTab) =>
    (k === 'plugins' && pluginBadge) || (k === 'updates' && updateOffered);

  return (
    <div
      className="vs-settings-window"
      style={overlay}
      onMouseDown={(e) => !busy && e.target === e.currentTarget && close()}
    >
      <div style={modal} role="dialog" aria-label={t('settings.title')}>
        <div className="ui-win-bar" style={header}>
          <span className="ui-win-title" style={title}>
            {t('settings.title')}
          </span>
          {busy && (
            <span
              className="vs-settings-busy"
              style={busyPill}
              title={t('settings.busy')}
            >
              {t('settings.busyPill')}
            </span>
          )}
          <HelpButton
            topic="overview"
            anchor="settings"
            tip={t('settings.help')}
            size={13}
          />
          <button
            type="button"
            className="ui-win-btn vs-settings-close"
            style={busy ? disabledBtn : undefined}
            onClick={close}
            disabled={busy}
            aria-label={t('settings.close')}
            title={busy ? t('settings.busy') : t('settings.close')}
          >
            ✕
          </button>
        </div>
        <div style={tabRow} role="tablist">
          {TABS.map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={`vs-settings-tab vs-settings-tab-${k}`}
              style={{
                ...tabBtn(tab === k),
                ...(busy && tab !== k ? disabledBtn : null),
              }}
              onClick={() => setTab(k)}
              disabled={busy && tab !== k}
              title={busy && tab !== k ? t('settings.busy') : undefined}
            >
              {t(`settings.tab.${k}`)}
              {badge(k) && (
                <span aria-label={t(`settings.badge.${k}`)} style={dot} />
              )}
            </button>
          ))}
        </div>
        <div style={body} role="tabpanel">
          {tab === 'general' && <GeneralPanel />}
          {tab === 'video' && <VideoPanel />}
          {tab === 'audio' && <AudioPanel />}
          {tab === 'accounts' && <AccountsPanel />}
          {tab === 'updates' && <UpdatesPanel onBusyChange={onBusyChange} />}
          {tab === 'plugins' && <PluginsPanel />}
        </div>
      </div>
    </div>
  );
}

const disabledBtn: React.CSSProperties = {
  opacity: 0.4,
  cursor: 'not-allowed',
};
const overlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0,0,0,0.6)',
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  zIndex: 1000,
  paddingTop: 48,
};
const modal: React.CSSProperties = {
  background: '#181818',
  border: '1px solid #2a2a2a',
  borderRadius: 8,
  width: 'min(760px, calc(100vw - 32px))',
  height: 'calc(100vh - 96px)',
  display: 'flex',
  flexDirection: 'column',
  color: '#ddd',
  fontSize: 13,
  fontFamily: 'system-ui, sans-serif',
};
const header: React.CSSProperties = {
  borderRadius: '8px 8px 0 0',
};
const title: React.CSSProperties = {
  fontSize: 13,
};
const busyPill: React.CSSProperties = {
  flexShrink: 0,
  fontSize: 11,
  color: '#fbbf24',
  border: '1px solid #6b5a1a',
  borderRadius: 4,
  padding: '1px 6px',
};
const tabRow: React.CSSProperties = {
  display: 'flex',
  gap: 2,
  padding: '4px 12px 0',
  borderBottom: '1px solid #2a2a2a',
};
const tabBtn = (active: boolean): React.CSSProperties => ({
  position: 'relative',
  background: 'none',
  border: 'none',
  borderBottom: `2px solid ${active ? '#60a5fa' : 'transparent'}`,
  color: active ? '#fff' : '#999',
  cursor: 'pointer',
  fontSize: 13,
  padding: '6px 12px',
  marginBottom: -1,
});
const dot: React.CSSProperties = {
  display: 'inline-block',
  width: 7,
  height: 7,
  borderRadius: 4,
  background: '#facc15',
  marginLeft: 6,
  verticalAlign: 1,
};
const body: React.CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: '12px 16px 16px',
};
