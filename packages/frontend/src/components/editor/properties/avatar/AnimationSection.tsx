import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorStore';
import type { AssetFile } from '../../../../api/client';
import { commitNodePatch, commitNodePath } from '../../../../mesh/multiEdit';
import { useAssets } from '../../../../mesh/assets';
import { useAnimationClips } from '../../../../mesh/hooks';
import { AssetUrlInput } from '../../AssetOptions';
import { PickButton } from '../PickButton';
import { sectionHeader, textInput } from '../styles';

/** Idle and base animation of an avatar or model node. */
export function AnimationSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const flashBottomTab = useEditorStore((s) => s.flashBottomTab);
  const assets = useAssets();
  const animAssets: AssetFile[] = assets.filter((a) => a.kind === 'animation');
  const animationClips = useAnimationClips();
  // Idle animation, resolved across the legacy (components.animation.idleUrl)
  // and content-addressed (properties.animation.idle.clipId) shapes. Editing
  // always writes the legacy shape and clears the migrated idle, so the
  // Viewport re-derives a fresh clip id (one edit path; collab-correct once
  // migrated). The clip-id url resolves through the synced animation_clips.
  const idleProp = (
    node.properties as
      | { animation?: { idle?: { clipId?: string; speed?: number } } }
      | undefined
  )?.animation?.idle;
  const legacyIdle = node.components?.animation as
    | { idleUrl?: string; speed?: number }
    | undefined;
  const idleUrlDisplay =
    (idleProp?.clipId
      ? animationClips[idleProp.clipId]?.sourceFilePath
      : undefined) ??
    legacyIdle?.idleUrl ??
    '';
  const idleSpeedDisplay = legacyIdle?.speed ?? idleProp?.speed ?? 1;
  const writeIdle = (idleUrl: string | null, speed: number) => {
    // Both fields in one op: retiring the legacy `components.animation` slot
    // and clearing the new `properties.animation.idle` are one edit, so they
    // must also be one undo step.
    commitNodePatch(node.id, {
      components: { animation: idleUrl ? { idleUrl, speed } : undefined },
      properties: { animation: { idle: undefined } },
    } as Partial<StageObject>);
  };

  // Base animation — the loop live tracking stacks onto (see the stacking
  // composition in Viewport). Stored as a raw url slot under
  // properties.animation.base; falls back to the idle when unset.
  const baseProp = (
    node.properties as
      | {
          animation?: {
            base?: { clipId?: string; url?: string; speed?: number };
          };
        }
      | undefined
  )?.animation?.base;
  const baseUrlDisplay =
    (baseProp?.clipId
      ? animationClips[baseProp.clipId]?.sourceFilePath
      : undefined) ??
    baseProp?.url ??
    '';
  const baseSpeedDisplay = baseProp?.speed ?? 1;
  const writeBase = (url: string | null, speed: number) => {
    commitNodePath(
      node.id,
      'properties.animation.base',
      url ? { url, speed } : undefined
    );
  };
  return (
    <>
      {/* Animation. Idle is a content-addressed clip (auto-migrated from the
            legacy URL). Speed is on the raw number input pending the planned
            NumInput unification; the clock-anchored transport has no local
            seek/pause (playback is driven by the synced timeline). */}
      {(node.kind === 'avatar' || node.kind === 'model') && (
        <>
          <div
            style={{
              ...sectionHeader,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {t('avatar.animationHeader')}
            <PickButton onClick={() => flashBottomTab('animations')} />
          </div>
          <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>
            {t('avatar.idleAnimation')}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <AssetUrlInput
              listId="anim-list"
              assets={animAssets}
              style={{ ...textInput, flex: 1 }}
              placeholder={
                animAssets.length
                  ? t('avatar.animPlaceholder')
                  : t('avatar.animNoAssets')
              }
              value={idleUrlDisplay}
              onCommit={(url) => writeIdle(url || null, idleSpeedDisplay)}
            />
            {idleUrlDisplay && (
              <button
                title={t('avatar.animClear')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#666',
                  cursor: 'pointer',
                  fontSize: 16,
                  padding: '0 2px',
                  flexShrink: 0,
                }}
                onClick={() => {
                  writeIdle(null, idleSpeedDisplay);
                }}
              >
                ×
              </button>
            )}
          </div>
          {/* Speed */}
          {idleUrlDisplay && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <label
                style={{
                  flex: 1,
                  fontSize: 12,
                  color: '#888',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                {t('avatar.animSpeed')}
                <input
                  type="number"
                  style={{ ...textInput }}
                  step={0.1}
                  min={0}
                  defaultValue={idleSpeedDisplay}
                  key={`${node.id}-speed-${idleSpeedDisplay}`}
                  onBlur={(e) => {
                    const speed = parseFloat(e.target.value);
                    if (isNaN(speed) || speed < 0) return;
                    writeIdle(idleUrlDisplay || null, speed);
                  }}
                />
              </label>
            </div>
          )}

          {/* Base animation — the layer live tracking stacks onto (avatars
                only). Played while a source is connected; falls back to the idle
                when tracking drops. */}
          {node.kind === 'avatar' && (
            <>
              <div
                style={{
                  fontSize: 12,
                  color: '#888',
                  marginTop: 12,
                  marginBottom: 6,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {t('avatar.baseAnimation')}
                <HelpButton
                  topic="avatar"
                  anchor="base-animation"
                  tip={t('help.baseAnimation')}
                />
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <AssetUrlInput
                  className="vs-base-anim-url"
                  listId="anim-base-list"
                  assets={animAssets}
                  style={{ ...textInput, flex: 1 }}
                  placeholder={
                    animAssets.length
                      ? t('avatar.animPlaceholder')
                      : t('avatar.animNoAssets')
                  }
                  value={baseUrlDisplay}
                  onCommit={(url) => writeBase(url || null, baseSpeedDisplay)}
                />
                {baseUrlDisplay && (
                  <button
                    className="vs-base-anim-clear"
                    title={t('avatar.animClear')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#666',
                      cursor: 'pointer',
                      fontSize: 16,
                      padding: '0 2px',
                      flexShrink: 0,
                    }}
                    onClick={() => {
                      writeBase(null, baseSpeedDisplay);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              {baseUrlDisplay && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <label
                    style={{
                      flex: 1,
                      fontSize: 12,
                      color: '#888',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                    }}
                  >
                    {t('avatar.animSpeed')}
                    <input
                      className="vs-base-anim-speed"
                      type="number"
                      style={{ ...textInput }}
                      step={0.1}
                      min={0}
                      defaultValue={baseSpeedDisplay}
                      key={`${node.id}-base-speed-${baseSpeedDisplay}`}
                      onBlur={(e) => {
                        const speed = parseFloat(e.target.value);
                        if (isNaN(speed) || speed < 0) return;
                        writeBase(baseUrlDisplay || null, speed);
                      }}
                    />
                  </label>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
