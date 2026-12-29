import { useTranslation } from 'react-i18next';
import type { Behavior } from '../../store/editorStore';
import type { TrackingStatus } from '../../mesh/behaviorReads';

/** What a behavior can report live, and what it reports right now. */
export interface BehaviorLiveStatus {
  /** It has a connection concept (a sender app, or server-side audio). */
  hasConnection: boolean;
  /** It has a tracking concept (a face / body is being tracked). */
  hasTracking: boolean;
  isConnected: boolean;
  isTracking: boolean;
  /** A lip sync capturing on the server (PipeWire): "connected" means audio
   *  is arriving. */
  lipsyncCapture: boolean;
}

/** The UDP receivers (VMC 3D, VMC 2D, iFacialMocap, Learned Tracking — its
 *  runtime sends VMC) have a connection; every tracking source also has
 *  tracking (MediaPipe is browser-driven, so it has no connection concept).
 *  A lip sync capturing server-side (PipeWire) has a connection (audio
 *  arriving), but no tracking. Fed by the behavior's `tracking` status
 *  document (mesh/behaviorReads.ts useTrackingStatuses). */
export function behaviorLiveStatus(
  comp: Pick<Behavior, 'kind' | 'config'>,
  status: TrackingStatus | undefined
): BehaviorLiveStatus {
  const lipsyncCapture =
    comp.kind === 'lipsync_processor' &&
    (comp.config as { inputMode?: string } | undefined)?.inputMode ===
      'pipewire';
  const isReceiver =
    comp.kind === 'vmc_receiver' ||
    comp.kind === 'vmc_receiver_2d' ||
    comp.kind === 'ifacialmocap_receiver' ||
    comp.kind === 'learned_tracker';
  const hasConnection = isReceiver || lipsyncCapture;
  const hasTracking = isReceiver || comp.kind === 'mediapipe_tracker';
  return {
    hasConnection,
    hasTracking,
    isConnected: hasConnection && status?.connected === true,
    isTracking: hasTracking && status?.tracking === true,
    lipsyncCapture,
  };
}

const dot = (bg: string, glow: string | null) => ({
  width: 6,
  height: 6,
  borderRadius: '50%',
  flexShrink: 0,
  background: bg,
  boxShadow: glow ? `0 0 4px ${glow}` : 'none',
});

/** The connection (green) and tracking (yellow) dots of a behavior, as the
 *  Stage tree's behavior rows and the Properties panel show them. Renders
 *  nothing for a behavior that reports neither. */
export function BehaviorStatusDots({ live }: { live: BehaviorLiveStatus }) {
  const { t } = useTranslation('sceneGraph');
  const { hasConnection, hasTracking, isConnected, isTracking } = live;
  return (
    <>
      {hasConnection && (
        <span
          title={
            live.lipsyncCapture
              ? isConnected
                ? t('lipsync.audioArriving')
                : t('lipsync.noAudio')
              : isConnected
                ? t('vmc.clientConnected')
                : t('vmc.noClient')
          }
          style={dot(
            isConnected ? '#4ade80' : '#444',
            isConnected ? '#4ade80' : null
          )}
        />
      )}
      {hasTracking && (
        <span
          title={
            hasConnection && !isConnected
              ? t('vmc.notConnected')
              : isTracking
                ? t('vmc.trackingActive')
                : t('vmc.trackingLost')
          }
          style={dot(
            hasConnection && !isConnected
              ? '#444'
              : isTracking
                ? '#facc15'
                : '#555',
            isTracking ? '#facc15' : null
          )}
        />
      )}
    </>
  );
}
