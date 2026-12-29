import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import {
  useNodeBehaviors,
  useTrackingStatuses,
} from '../../../../mesh/behaviorReads';
import { useSelectionStore } from '../../../../store/selectionStore';
import { useCatalogStore } from '../../../../store/catalogStore';
import { CAMERA_EFFECT_KINDS } from '@vspark/shared/cameraEffects';
import type { StageObject } from '../../../../store/editorTypes';
import { BEHAVIOR_FALLBACK, BEHAVIOR_ICON } from '../../../icons';
import { BehaviorStatusDots, behaviorLiveStatus } from '../../BehaviorStatus';
import { PropSection } from '../PropSection';

/** The Behaviors section at the end of an avatar's panel (PROP-14): each of
 *  the node's behaviors with its status dots and a "Settings ›" link that
 *  opens its panel. A list only — adding and removing stay in the Stage tree
 *  and the Behaviors tab (decided 2026-12-28). Left out while the node has
 *  none. */
export function BehaviorsSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const behaviorKinds = useCatalogStore((s) => s.behaviorKinds);
  const selectBehavior = useSelectionStore((s) => s.selectBehavior);
  const statuses = useTrackingStatuses();
  const behaviors = useNodeBehaviors(node.id).filter(
    (b) => !CAMERA_EFFECT_KINDS.some((k) => k.kind === b.kind)
  );
  if (behaviors.length === 0) return null;
  return (
    <PropSection
      fold="avatar.behaviors"
      title={t('behaviorsList.header')}
      count={behaviors.length}
      help={
        <HelpButton
          topic="behaviors"
          anchor="settings"
          tip={t('help.behaviorsList')}
          size={12}
        />
      }
    >
      {behaviors.map((b) => {
        const ct = behaviorKinds.find((k) => k.kind === b.kind);
        const label = t(`kinds:behavior.${b.kind}.label`, {
          defaultValue: ct?.label ?? b.kind,
        });
        const Icon = BEHAVIOR_ICON[b.kind] ?? BEHAVIOR_FALLBACK;
        return (
          <div
            key={b.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              minHeight: 22,
            }}
          >
            <span
              aria-hidden="true"
              style={{ display: 'inline-flex', color: '#aaa', flexShrink: 0 }}
            >
              <Icon size={14} />
            </span>
            <span
              style={{
                color: b.enabled ? '#ccc' : '#666',
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {label}
            </span>
            {!b.enabled && (
              <span style={{ fontSize: 10, color: '#666' }}>
                {t('behaviorPanel.off')}
              </span>
            )}
            <BehaviorStatusDots live={behaviorLiveStatus(b, statuses[b.id])} />
            <span style={{ flex: 1 }} />
            <button
              type="button"
              className="vs-avatar-behavior-open"
              title={t('behaviorsList.openTip', { name: label })}
              onClick={() => selectBehavior(b.id)}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#7ab',
                cursor: 'pointer',
                fontSize: 12,
                flexShrink: 0,
              }}
            >
              {t('behaviorsList.open')}
            </button>
          </div>
        );
      })}
    </PropSection>
  );
}
