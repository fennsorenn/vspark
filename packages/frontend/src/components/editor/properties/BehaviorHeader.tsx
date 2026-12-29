import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../help/HelpButton';
import { commitBehaviorPatch } from '../../../mesh/behaviorWrites';
import { useTrackingStatuses } from '../../../mesh/behaviorReads';
import type { Behavior } from '../../../store/editorStore';
import { BEHAVIOR_FALLBACK, BEHAVIOR_ICON } from '../../icons';
import {
  BehaviorStatusDots,
  behaviorLiveStatus,
  type BehaviorLiveStatus,
} from '../BehaviorStatus';
import { behaviorKindHelp } from './kindHelp';

/** The status line's text, or null for a behavior that reports no live
 *  status (breathing, API control, …). Connection and tracking only — the
 *  status documents carry no frame rate (decided 2026-12-28). */
export function behaviorStatusText(
  enabled: boolean,
  live: BehaviorLiveStatus,
  t: (key: string) => string
): { text: string; ok: boolean } | null {
  const { hasConnection, hasTracking, isConnected, isTracking } = live;
  if (!hasConnection && !hasTracking) return null;
  if (!enabled) return { text: t('behaviorPanel.status.off'), ok: false };
  if (hasConnection && !isConnected)
    return {
      text: live.lipsyncCapture
        ? t('behaviorPanel.status.noAudio')
        : t('behaviorPanel.status.waiting'),
      ok: false,
    };
  if (hasConnection && !hasTracking)
    return { text: t('behaviorPanel.status.audio'), ok: true };
  if (hasConnection)
    return isTracking
      ? { text: t('behaviorPanel.status.receivingTracking'), ok: true }
      : { text: t('behaviorPanel.status.receivingNoTracking'), ok: false };
  return isTracking
    ? { text: t('behaviorPanel.status.tracking'), ok: true }
    : { text: t('behaviorPanel.status.notTracking'), ok: false };
}

/** The top of a selected behavior's panel: "← <owner> / <behavior>" back to
 *  the node it belongs to (left out when the owner isn't in this scene),
 *  then the kind's icon, name, ? (per-kind help) and an On / Off switch,
 *  the description, and a live status line for behaviors that report one. */
export function BehaviorHeader({
  behavior,
  label,
  description,
  owner,
}: {
  behavior: Behavior;
  label: string;
  description: string;
  owner: { name: string; onBack: () => void } | null;
}) {
  const { t } = useTranslation('properties');
  const statuses = useTrackingStatuses();
  const live = behaviorLiveStatus(behavior, statuses[behavior.id]);
  const status = behaviorStatusText(behavior.enabled, live, t);
  const help = behaviorKindHelp(behavior.kind);
  const Icon = BEHAVIOR_ICON[behavior.kind] ?? BEHAVIOR_FALLBACK;
  const on = behavior.enabled;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {owner && (
        <nav
          aria-label={t('behaviorPanel.breadcrumb')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            color: '#888',
            minWidth: 0,
            margin: '-2px -14px 2px',
            padding: '0 14px 8px',
            borderBottom: '1px solid #242424',
          }}
        >
          <button
            type="button"
            className="vs-behavior-back"
            title={t('behaviorPanel.backTip', { name: owner.name })}
            onClick={owner.onBack}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              color: '#7ab',
              cursor: 'pointer',
              fontSize: 12,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            ← {owner.name}
          </button>
          <span aria-hidden="true" style={{ color: '#555' }}>
            /
          </span>
          <span
            style={{
              color: '#ccc',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
        </nav>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span
          aria-hidden="true"
          style={{ display: 'inline-flex', color: '#cfcfcf', flexShrink: 0 }}
        >
          <Icon size={18} />
        </span>
        <span
          role="heading"
          aria-level={2}
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: '#e0e0e0',
            minWidth: 0,
            overflowWrap: 'anywhere',
          }}
        >
          {label}
        </span>
        <HelpButton
          topic={help.topic}
          anchor={help.anchor}
          tip={t('help.behaviorKind', { kind: label })}
        />
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="vs-behavior-enabled"
          aria-pressed={on}
          title={
            on ? t('behaviorPanel.disableTip') : t('behaviorPanel.enableTip')
          }
          onClick={() => commitBehaviorPatch(behavior.id, { enabled: !on })}
          style={{
            flexShrink: 0,
            fontSize: 11,
            padding: '2px 10px',
            borderRadius: 10,
            cursor: 'pointer',
            border: `1px solid ${on ? '#2a5a3a' : '#333'}`,
            background: on ? '#1a3a2a' : '#1e1e1e',
            color: on ? '#4ade80' : '#888',
          }}
        >
          {on ? t('behaviorPanel.on') : t('behaviorPanel.off')}
        </button>
      </div>

      <div style={{ fontSize: 11, color: '#777', lineHeight: 1.4 }}>
        {description}
      </div>

      {status && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 6,
            fontSize: 12,
            background: status.ok ? '#16261a' : '#1c1c1c',
            color: status.ok ? '#cfe' : '#999',
          }}
        >
          <BehaviorStatusDots live={live} />
          <span>{status.text}</span>
        </div>
      )}
    </div>
  );
}
