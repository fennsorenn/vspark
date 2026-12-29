/**
 * "Add to OBS" in the compose scene settings: puts the scene into OBS over the
 * project's OBS connection — into OBS's current scene or a new one — as a
 * Browser Source, or as a Window Capture source when "OBS window capture" is
 * on (backend obs/add_compose_scene.ts).
 */
import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { ObsCommandReply } from '@vspark/shared/types';
import { useProjectStore } from '../../store/projectStore';
import { useWindowsStore } from '../../store/windowsStore';
import { useServerStatuses } from '../../mesh/runtime';
import { sendObsCommand } from '../../mesh/obsCommands';
import { HelpButton } from '../../help/HelpButton';

const field: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#e0e0e0',
  borderRadius: 4,
  padding: '3px 6px',
  fontSize: 12,
  outline: 'none',
  flex: 1,
  minWidth: 0,
};

const button: CSSProperties = {
  background: '#2f4a6b',
  border: '1px solid #3d5f88',
  color: '#e0e0e0',
  borderRadius: 4,
  padding: '4px 10px',
  fontSize: 12,
  cursor: 'pointer',
};

const linkButton: CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#7cb7ff',
  cursor: 'pointer',
  padding: 0,
  textDecoration: 'underline',
  fontSize: 'inherit',
};

/** True while the project has an OBS connection that is up. */
export function useObsConnected(projectId: string | null): boolean {
  const statuses = useServerStatuses('obs_connection');
  return Object.values(statuses).some(
    (d) => d.projectId === projectId && d.status === 'connected'
  );
}

type AddToObsScene = {
  id: string;
  name: string;
  config?: Record<string, unknown>;
};

/** The Add to OBS action for one compose scene: the target choice, the new
 *  OBS scene's name, the busy flag and OBS's answer. Shared by the scene
 *  settings section and the compose toolbar's Add to OBS popover. */
export function useAddToObs(scene: AddToObsScene) {
  const { t } = useTranslation('compose');
  const projectId = useProjectStore((s) => s.projectId);
  const connected = useObsConnected(projectId);
  const windowMode = scene.config?.obsWindowCapture === true;
  const [target, setTarget] = useState<'current' | 'new'>('current');
  const [sceneName, setSceneName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ObsCommandReply | null>(null);
  const name = sceneName ?? scene.name;

  const add = async () => {
    if (!projectId) return;
    setBusy(true);
    setResult(null);
    const reply = await sendObsCommand({
      action: 'add_compose_scene',
      projectId,
      composeSceneId: scene.id,
      target,
      ...(target === 'new' ? { sceneName: name } : {}),
    });
    setBusy(false);
    setResult(reply);
  };

  const resultText = (r: ObsCommandReply): string => {
    if (r.ok)
      return t(
        r.alreadyInScene
          ? 'addToObs.alreadyInScene'
          : r.reused
            ? 'addToObs.addedReused'
            : 'addToObs.added',
        { source: r.sourceName, scene: r.sceneName }
      );
    const code = r.error ?? 'obs_error';
    return t(`addToObs.error.${code}`, {
      defaultValue: t('addToObs.error.obs_error', { message: code }),
      message: r.message ?? code,
      source: r.sourceName,
      scene: r.sceneName,
    });
  };

  return {
    connected,
    windowMode,
    target,
    setTarget,
    name,
    setSceneName,
    busy,
    result,
    add,
    resultText,
  };
}

export function AddToObsSection({
  scene,
  headerStyle,
}: {
  scene: AddToObsScene;
  headerStyle: CSSProperties;
}) {
  const { t } = useTranslation('compose');
  const openAccounts = useWindowsStore((s) => s.openAccounts);
  const {
    connected,
    windowMode,
    target,
    setTarget,
    name,
    setSceneName,
    busy,
    result,
    add,
    resultText,
  } = useAddToObs(scene);

  return (
    <>
      <div
        style={{
          ...headerStyle,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        {t('addToObs.header')}
        <HelpButton
          topic="compose"
          anchor="add-to-obs"
          tip={t('help.addToObs')}
        />
      </div>
      <div
        style={{
          fontSize: 10,
          color: '#666',
          lineHeight: 1.4,
          marginBottom: 6,
        }}
      >
        {connected ? (
          t(windowMode ? 'addToObs.asWindow' : 'addToObs.asBrowser')
        ) : (
          <>
            <span>{t('addToObs.notConnected')}</span>{' '}
            <button
              type="button"
              className="vs-compose-add-to-obs-setup"
              onClick={() => openAccounts()}
              style={linkButton}
            >
              {t('addToObs.setupLink')}
            </button>
          </>
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
        <select
          className="vs-compose-add-to-obs-target"
          value={target}
          disabled={!connected || busy}
          onChange={(e) => setTarget(e.target.value as 'current' | 'new')}
          style={field}
        >
          <option value="current">{t('addToObs.targetCurrent')}</option>
          <option value="new">{t('addToObs.targetNew')}</option>
        </select>
      </div>
      {target === 'new' && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          <input
            className="vs-compose-add-to-obs-name"
            type="text"
            value={name}
            disabled={!connected || busy}
            placeholder={t('addToObs.sceneNamePlaceholder')}
            onChange={(e) => setSceneName(e.target.value)}
            style={field}
          />
        </div>
      )}
      <button
        type="button"
        className="vs-compose-add-to-obs"
        disabled={!connected || busy || (target === 'new' && !name.trim())}
        onClick={() => void add()}
        style={{
          ...button,
          opacity: !connected || busy ? 0.5 : 1,
          cursor: !connected || busy ? 'default' : 'pointer',
        }}
      >
        {busy ? t('addToObs.adding') : t('addToObs.button')}
      </button>
      {result && (
        <div
          className="vs-compose-add-to-obs-result"
          style={{
            fontSize: 10,
            color: result.ok ? '#4ade80' : '#e06c6c',
            lineHeight: 1.4,
            marginTop: 4,
          }}
        >
          {resultText(result)}
        </div>
      )}
    </>
  );
}
