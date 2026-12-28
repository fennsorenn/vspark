import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import type { StageObject } from '../../../../store/editorStore';
import { previewNodePath } from '../../../../mesh/writes';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { NumInput } from '../../numericInputs';
import { sectionHeader } from '../styles';

/** Blend transition and idle-after time of an avatar. */
export function AvatarPropertiesSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  return (
    <>
      {/* Avatar properties — broadcast pose blend, etc. */}
      {node.kind === 'avatar' && (
        <>
          <div style={sectionHeader}>{t('avatar.propertiesHeader')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                fontSize: 12,
                color: '#888',
                width: 110,
                flexShrink: 0,
              }}
            >
              {t('avatar.blendTransition')}
            </span>
            <NumInput
              value={node.properties?.blendTransitionTime ?? 0.5}
              step={0.05}
              min={0}
              suffix="s"
              style={{ flex: 1, minWidth: 0 }}
              onChange={(v) =>
                previewNodePath(node.id, 'properties.blendTransitionTime', v)
              }
              onCommit={(v) =>
                commitNodePath(node.id, 'properties.blendTransitionTime', v)
              }
            />
          </div>

          {/* Sits next to the blend time on purpose: that one is how *fast*
                the return to idle runs, this one is *when* it starts. Every
                tracking source on the avatar (VMC, MediaPipe) shares it. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                fontSize: 12,
                color: '#888',
                width: 110,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {t('avatar.trackingGracePeriod')}
              <HelpButton
                topic="avatar"
                anchor="animation"
                tip={t('help.trackingGracePeriod')}
                size={12}
              />
            </span>
            <NumInput
              className="vs-avatar-tracking-grace"
              value={node.properties?.trackingGracePeriod ?? 2}
              step={0.1}
              min={0.1}
              max={60}
              suffix="s"
              style={{ flex: 1, minWidth: 0 }}
              onChange={(v) =>
                previewNodePath(node.id, 'properties.trackingGracePeriod', v)
              }
              onCommit={(v) =>
                commitNodePath(node.id, 'properties.trackingGracePeriod', v)
              }
            />
          </div>
        </>
      )}
    </>
  );
}
