/**
 * The Video tab of the Settings window: how the project's output pages render
 * (@vspark/shared/videoOutput). The settings are the project's
 * `video_settings` document; which pages are slowed right now is the server's
 * `video_route`, shown against the open pages' presence.
 */
import { putDoc } from '../../mesh/docs';
import { useTranslation } from 'react-i18next';
import { useMeshAll, useMeshDoc } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import type { ViewerPresenceDoc } from '@vspark/shared/audioOutput';
import {
  defaultVideoSettings,
  MAX_OFF_AIR_FPS,
  videoRouteId,
  videoSettingsId,
  type VideoRouteDoc,
  type VideoSettingsDoc,
} from '@vspark/shared/videoOutput';
import { useProjectStore } from '../../store/projectStore';
import { HelpButton } from '../../help/HelpButton';
import { NumInput } from './numericInputs';
import { sectionHeaderStyle, sectionStyle } from './AccountsPanel';

export function VideoPanel() {
  const { t } = useTranslation('video');
  const projectId = useProjectStore((s) => s.projectId) ?? '';
  const settingsCol = useCollection<VideoSettingsDoc>('video_settings');
  const saved = useMeshDoc(settingsCol, videoSettingsId(projectId));
  const settings = saved ?? defaultVideoSettings(projectId);
  const route = useMeshDoc(
    useCollection<VideoRouteDoc>('video_route'),
    videoRouteId(projectId)
  );
  const scenePages = useMeshAll(
    useCollection<ViewerPresenceDoc>('viewer_presence')
  ).filter((p) => p.projectId === projectId && p.page === 'compose');

  // Settings are not an edit of the scene: kept off the undo stack, like the
  // audio settings.
  const write = (patch: Partial<VideoSettingsDoc>) => {
    const next = { ...settings, ...patch };
    putDoc(
      settingsCol,
      next,
      { rtype: 'project', id: projectId },
      { undo: false }
    );
  };

  const slowed = route?.offAir.length ?? 0;

  return (
    <div className="vs-video-panel">
      <div style={sectionStyle}>
        <div style={sectionHeaderStyle}>
          <span
            style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
          >
            {t('offAir.title')}
            <HelpButton topic="obs" anchor="off-air" tip={t('offAir.help')} />
          </span>
        </div>
        <label style={row}>
          <input
            type="checkbox"
            className="vs-video-off-air"
            checked={settings.offAirThrottle}
            onChange={(e) => write({ offAirThrottle: e.target.checked })}
          />
          <span>
            <span style={{ color: '#e0e0e0' }}>{t('offAir.enable')}</span>
            <span style={hint}>{t('offAir.hint')}</span>
          </span>
        </label>
        <div style={{ ...row, paddingLeft: 26 }}>
          <span style={{ color: settings.offAirThrottle ? '#ddd' : '#777' }}>
            {t('offAir.fps')}
          </span>
          <NumInput
            className="vs-video-off-air-fps"
            value={settings.offAirFps}
            min={0}
            max={MAX_OFF_AIR_FPS}
            step={1}
            precision={0}
            suffix={t('offAir.fpsUnit')}
            disabled={!settings.offAirThrottle}
            style={{ width: 90 }}
            onCommit={(v) => write({ offAirFps: Math.round(v) })}
          />
        </div>
        <div style={{ ...hint, paddingLeft: 26 }}>
          {settings.offAirFps === 0
            ? t('offAir.stopHint')
            : t('offAir.fpsHint')}
        </div>
        {settings.offAirThrottle && (
          <div className="vs-video-off-air-status" style={status}>
            {scenePages.length === 0
              ? t('offAir.noPages')
              : t('offAir.status', { slowed, count: scenePages.length })}
          </div>
        )}
      </div>
    </div>
  );
}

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
const status: React.CSSProperties = {
  fontSize: 12,
  color: '#aaa',
  marginTop: 8,
};
