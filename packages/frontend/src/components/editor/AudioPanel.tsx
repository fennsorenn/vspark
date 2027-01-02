/**
 * The Audio tab of the Settings window: which page plays the project's sound
 * (@vspark/shared/audioOutput). The mode, the scenes it concerns and the
 * output device are the project's `audio_settings` document; what plays right
 * now is the server's `audio_route`, shown from the open pages' presence.
 */
import { putDoc } from '../../mesh/docs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshAll, useMeshDoc } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import {
  AUDIO_MODES,
  audioRouteId,
  audioSettingsId,
  defaultAudioSettings,
  type AudioMode,
  type AudioRouteDoc,
  type AudioSettingsDoc,
  type ViewerPresenceDoc,
} from '@vspark/shared/audioOutput';
import { useProjectStore } from '../../store/projectStore';
import { useComposeScenes } from '../../mesh/compose';
import { useServerStatus } from '../../mesh/runtime';
import { HelpButton } from '../../help/HelpButton';
import {
  emptyStateStyle,
  sectionHeaderStyle,
  sectionStyle,
  secondaryBtnStyle,
} from './AccountsPanel';

/** The output devices the project's output windows offer, by label. */
export function deviceLabels(
  presences: readonly ViewerPresenceDoc[]
): string[] {
  const labels = new Set<string>();
  for (const p of presences)
    if (p.source === 'window')
      for (const d of p.devices ?? []) labels.add(d.label);
  return [...labels].sort((a, b) => a.localeCompare(b));
}

export function AudioPanel() {
  const { t } = useTranslation('audio');
  const projectId = useProjectStore((s) => s.projectId) ?? '';
  const settingsCol = useCollection<AudioSettingsDoc>('audio_settings');
  const saved = useMeshDoc(settingsCol, audioSettingsId(projectId));
  const settings = saved ?? defaultAudioSettings(projectId);
  const route = useMeshDoc(
    useCollection<AudioRouteDoc>('audio_route'),
    audioRouteId(projectId)
  );
  const presences = useMeshAll(
    useCollection<ViewerPresenceDoc>('viewer_presence')
  ).filter((p) => p.projectId === projectId);
  const scenes = useComposeScenes();
  const sceneName = (id: string | null) =>
    scenes.find((s) => s.id === id)?.name ?? t('unknownScene');
  const runtime = useServerStatus('output_window', 'main') as
    | { state?: string; progress?: number }
    | undefined;
  const [copied, setCopied] = useState(false);

  const write = (patch: Partial<AudioSettingsDoc>) => {
    const next = { ...settings, ...patch };
    putDoc(
      settingsCol,
      next,
      { rtype: 'project', id: projectId },
      { undo: false }
    );
  };
  const toggleScene = (id: string) =>
    write({
      scenes: settings.scenes.includes(id)
        ? settings.scenes.filter((s) => s !== id)
        : [...settings.scenes, id],
    });

  const describe = (id: string) => {
    const p = presences.find((x) => x.id === id);
    if (!p) return t('playing.gone');
    const where = t(`source.${p.source}`);
    return p.page === 'audio'
      ? t('playing.audioPage', { where })
      : t('playing.viewer', { where, scene: sceneName(p.sceneId) });
  };

  const mode = settings.mode;
  const labels = deviceLabels(presences);
  const showDevices =
    mode === 'app' || presences.some((p) => p.source === 'window');
  const audioUrl = `${window.location.origin}/audio/${projectId}`;

  return (
    <div className="vs-audio-panel">
      <div style={sectionStyle}>
        <div style={sectionHeaderStyle}>
          <span
            style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
          >
            {t('mode.title')}
            <HelpButton topic="audio" anchor="modes" tip={t('mode.help')} />
          </span>
        </div>
        {AUDIO_MODES.map((m: AudioMode) => (
          <label key={m} style={choice(mode === m)}>
            <input
              type="radio"
              name="audio-mode"
              className={`vs-audio-mode vs-audio-mode-${m}`}
              checked={mode === m}
              onChange={() => write({ mode: m })}
            />
            <span>
              <span style={{ color: '#e0e0e0' }}>{t(`mode.${m}.label`)}</span>
              <span style={hint}>{t(`mode.${m}.hint`)}</span>
            </span>
          </label>
        ))}
      </div>

      {mode !== 'auto' && (
        <div style={sectionStyle}>
          <div style={sectionHeaderStyle}>
            {t(mode === 'manual' ? 'scenes.manual' : 'scenes.dedicated')}
          </div>
          {scenes.length === 0 && (
            <div style={emptyStateStyle}>{t('scenes.none')}</div>
          )}
          {scenes.map((s) => (
            <label key={s.id} style={row}>
              <input
                type="checkbox"
                className="vs-audio-scene"
                checked={settings.scenes.includes(s.id)}
                onChange={() => toggleScene(s.id)}
              />
              {s.name}
            </label>
          ))}
          {mode === 'manual' && settings.scenes.length > 1 && (
            <div style={warn} role="note">
              {t('scenes.severalWarning')}
            </div>
          )}
          {mode !== 'manual' && (
            <div style={hint}>{t('scenes.dedicatedHint')}</div>
          )}
        </div>
      )}

      {mode === 'web' && (
        <div style={sectionStyle}>
          <div style={sectionHeaderStyle}>{t('web.title')}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <code style={urlBox}>{audioUrl}</code>
            <button
              className="vs-audio-copy-url"
              style={secondaryBtnStyle}
              onClick={() => {
                void navigator.clipboard?.writeText(audioUrl);
                setCopied(true);
              }}
            >
              {copied ? t('web.copied') : t('web.copy')}
            </button>
          </div>
          <div style={hint}>{t('web.hint')}</div>
        </div>
      )}

      {mode === 'app' && (
        <div style={sectionStyle}>
          <div style={sectionHeaderStyle}>{t('app.title')}</div>
          <div style={hint}>
            {runtime?.state === 'downloading'
              ? t('app.downloading', { progress: runtime.progress ?? 0 })
              : runtime?.state === 'unavailable' || runtime?.state === 'error'
                ? t('app.unavailable')
                : t('app.hint')}
          </div>
        </div>
      )}

      {showDevices && (
        <div style={sectionStyle}>
          <div style={sectionHeaderStyle}>
            <span
              style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
            >
              {t('device.title')}
              <HelpButton
                topic="audio"
                anchor="device"
                tip={t('device.help')}
              />
            </span>
          </div>
          <select
            className="vs-audio-device"
            value={settings.device ?? ''}
            onChange={(e) => write({ device: e.target.value || null })}
            style={select}
          >
            <option value="">{t('device.default')}</option>
            {settings.device && !labels.includes(settings.device) && (
              <option value={settings.device}>
                {t('device.missing', { label: settings.device })}
              </option>
            )}
            {labels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          {labels.length === 0 && (
            <div style={hint}>{t('device.noWindow')}</div>
          )}
        </div>
      )}

      <div style={sectionStyle} className="vs-audio-status">
        <div style={sectionHeaderStyle}>{t('playing.title')}</div>
        {route && route.media.length > 0 ? (
          route.media.map((id) => (
            <div key={id} style={row}>
              {describe(id)}
              {route.cues === id && route.media.length > 1 && (
                <span style={hint}>{t('playing.sounds')}</span>
              )}
            </div>
          ))
        ) : (
          <div style={emptyStateStyle}>{t('playing.nothing')}</div>
        )}
        {route?.note && <div style={warn}>{t(`note.${route.note}`)}</div>}
        <div style={hint}>{t('playing.editor')}</div>
      </div>
    </div>
  );
}

const choice = (on: boolean): React.CSSProperties => ({
  display: 'flex',
  gap: 8,
  alignItems: 'flex-start',
  padding: '8px 10px',
  margin: '2px 0',
  borderRadius: 4,
  background: on ? '#24324a' : '#202020',
  cursor: 'pointer',
});
const row: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  alignItems: 'center',
  padding: '4px 2px',
  color: '#ddd',
};
const hint: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  color: '#888',
  marginTop: 2,
};
const warn: React.CSSProperties = {
  fontSize: 12,
  color: '#e0b050',
  marginTop: 6,
};
const urlBox: React.CSSProperties = {
  flex: 1,
  background: '#111',
  border: '1px solid #333',
  borderRadius: 4,
  padding: '4px 8px',
  fontSize: 12,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
const select: React.CSSProperties = {
  background: '#111',
  color: '#ddd',
  border: '1px solid #333',
  borderRadius: 4,
  padding: '4px 6px',
  minWidth: 260,
};
