import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorTypes';
import type { AssetFile } from '../../../../api/client';
import { commitNodePatch, commitNodePath } from '../../../../mesh/multiEdit';
import { useAssets } from '../../../../mesh/assets';
import { useAnimationClips } from '../../../../mesh/animationReads';
import { AssetUrlInput } from '../../AssetOptions';
import { PickButton } from '../PickButton';
import { textInput } from '../styles';
import { previewNodePath } from '../../../../mesh/writes';
import { NumInput } from '../../numericInputs';
import { PropSection } from '../PropSection';
import { SubHeading } from '../SubHeading';
import { LabelRow } from '../LabelRow';

/** The Animation section of an avatar or model node: the idle clip and its
 *  speed, and for avatars the base clip and the Switching group (blend
 *  transition, idle after). */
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
  const speedInput = (
    className: string | undefined,
    value: number,
    key: string,
    commit: (speed: number) => void
  ) => (
    // Commits on blur; keyed by the value so a change made elsewhere shows.
    <input
      className={className}
      type="number"
      aria-label={t('avatar.animSpeed')}
      style={{ ...textInput, flex: 1, minWidth: 0 }}
      step={0.1}
      min={0}
      defaultValue={value}
      key={key}
      onBlur={(e) => {
        const speed = parseFloat(e.target.value);
        if (isNaN(speed) || speed < 0) return;
        commit(speed);
      }}
    />
  );
  const clearButton = (className: string | undefined, onClick: () => void) => (
    <button
      className={className}
      title={t('avatar.animClear')}
      aria-label={t('avatar.animClear')}
      style={{
        background: 'none',
        border: 'none',
        color: '#666',
        cursor: 'pointer',
        fontSize: 16,
        padding: '0 2px',
        flexShrink: 0,
      }}
      onClick={onClick}
    >
      ×
    </button>
  );
  const placeholder = animAssets.length
    ? t('avatar.animPlaceholder')
    : t('avatar.animNoAssets');
  const isAvatar = node.kind === 'avatar';
  return (
    <PropSection
      fold="avatar.animation"
      title={t('avatar.animationHeader')}
      defaultOpen={false}
      action={<PickButton onClick={() => flashBottomTab('animations')} />}
    >
      {/* Idle. A content-addressed clip (auto-migrated from the legacy URL);
          the clock-anchored transport has no local seek/pause (playback is
          driven by the synced timeline). */}
      <SubHeading>{t('avatar.idleAnimation')}</SubHeading>
      <LabelRow label={t('avatar.animClip')}>
        <AssetUrlInput
          listId="anim-list"
          assets={animAssets}
          style={{ ...textInput, flex: 1, minWidth: 0 }}
          placeholder={placeholder}
          value={idleUrlDisplay}
          onCommit={(url) => writeIdle(url || null, idleSpeedDisplay)}
        />
        {idleUrlDisplay &&
          clearButton(undefined, () => writeIdle(null, idleSpeedDisplay))}
      </LabelRow>
      {idleUrlDisplay && (
        <LabelRow label={t('avatar.animSpeed')}>
          {speedInput(
            undefined,
            idleSpeedDisplay,
            `${node.id}-speed-${idleSpeedDisplay}`,
            (speed) => writeIdle(idleUrlDisplay || null, speed)
          )}
        </LabelRow>
      )}

      {/* Base animation — the layer live tracking stacks onto (avatars
          only). Played while a source is connected; falls back to the idle
          when tracking drops. */}
      {isAvatar && (
        <>
          <SubHeading
            help={
              <HelpButton
                topic="avatar"
                anchor="base-animation"
                tip={t('help.baseAnimation')}
                size={12}
              />
            }
          >
            {t('avatar.baseAnimation')}
          </SubHeading>
          <LabelRow label={t('avatar.animClip')}>
            <AssetUrlInput
              className="vs-base-anim-url"
              listId="anim-base-list"
              assets={animAssets}
              style={{ ...textInput, flex: 1, minWidth: 0 }}
              placeholder={placeholder}
              value={baseUrlDisplay}
              onCommit={(url) => writeBase(url || null, baseSpeedDisplay)}
            />
            {baseUrlDisplay &&
              clearButton('vs-base-anim-clear', () =>
                writeBase(null, baseSpeedDisplay)
              )}
          </LabelRow>
          {baseUrlDisplay && (
            <LabelRow label={t('avatar.animSpeed')}>
              {speedInput(
                'vs-base-anim-speed',
                baseSpeedDisplay,
                `${node.id}-base-speed-${baseSpeedDisplay}`,
                (speed) => writeBase(baseUrlDisplay || null, speed)
              )}
            </LabelRow>
          )}
        </>
      )}

      {/* Switching (avatars only): how fast the avatar blends between
          animation and tracking, and when it returns to idle. */}
      {isAvatar && (
        <>
          <SubHeading>{t('avatar.switchingHeader')}</SubHeading>
          <LabelRow
            label={t('avatar.blendTransition')}
            help={
              <HelpButton
                topic="avatar"
                anchor="animation"
                tip={t('help.blendTransition')}
                size={12}
              />
            }
          >
            <NumInput
              className="vs-avatar-blend-transition"
              value={node.properties?.blendTransitionTime ?? 0.5}
              step={0.05}
              min={0}
              style={{ flex: 1, minWidth: 0 }}
              onChange={(v) =>
                previewNodePath(node.id, 'properties.blendTransitionTime', v)
              }
              onCommit={(v) =>
                commitNodePath(node.id, 'properties.blendTransitionTime', v)
              }
            />
          </LabelRow>
          {/* Sits next to the blend time on purpose: that one is how *fast*
              the return to idle runs, this one is *when* it starts. Every
              tracking source on the avatar (VMC, MediaPipe) shares it. */}
          <LabelRow
            label={t('avatar.trackingGracePeriod')}
            help={
              <HelpButton
                topic="avatar"
                anchor="animation"
                tip={t('help.trackingGracePeriod')}
                size={12}
              />
            }
          >
            <NumInput
              className="vs-avatar-tracking-grace"
              value={node.properties?.trackingGracePeriod ?? 2}
              step={0.1}
              min={0.1}
              max={60}
              style={{ flex: 1, minWidth: 0 }}
              onChange={(v) =>
                previewNodePath(node.id, 'properties.trackingGracePeriod', v)
              }
              onCommit={(v) =>
                commitNodePath(node.id, 'properties.trackingGracePeriod', v)
              }
            />
          </LabelRow>
        </>
      )}
    </PropSection>
  );
}
