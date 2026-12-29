/**
 * Warnings on a node card: a node whose settings will likely not do what the
 * user means, shown on the card while the graph is edited (so also on an
 * inactive project or a disabled graph). Each kind that can warn registers a
 * hook here; the card renders {@link NodeWarnings} only for those kinds, so a
 * kind's hook runs only on its own cards.
 *
 * Decided by the user (2026-12-23, audit round 3): a frontend check on the
 * card. A wired input is judged by the last value the node received on it.
 */
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../help/HelpButton';
import { useTrackClip } from '../../../mesh/clipReads';
import type { SignalNodeData } from './SignalNodeCard';

export interface NodeWarning {
  /** i18n key in the `signalGraph` namespace, under `nodeWarnings.` */
  key: string;
  /** Help page section that explains it. */
  help: { topic: string; anchor: string };
}

type WarningData = Pick<
  SignalNodeData,
  'config' | 'portValues' | 'connectedInputPorts'
>;

/** A port's value as the node sees it: the last value received when the
 *  input is wired, else the value typed into the card. */
function inputValue(d: WarningData, port: string): unknown {
  if (d.connectedInputPorts.includes(port)) return d.portValues[`in:${port}`];
  return ((d.config ?? {}) as Record<string, unknown>)[port];
}

/** Spawn Clip: the clip loops and no timeout is set, so a copy only ends when
 *  the clip is stopped or the project switched off. A wired timeout counts as
 *  set, whatever it last carried. */
export function spawnClipWarnings(
  d: WarningData,
  clipLoops: boolean | undefined
): NodeWarning[] {
  if (!clipLoops) return [];
  if (d.connectedInputPorts.includes('timeout')) return [];
  const timeout = Number(inputValue(d, 'timeout'));
  if (Number.isFinite(timeout) && timeout > 0) return [];
  return [
    {
      key: 'spawnLoopNoTimeout',
      help: { topic: 'logic', anchor: 'spawn-clip' },
    },
  ];
}

function useSpawnClipWarnings(d: WarningData): NodeWarning[] {
  const clipId = inputValue(d, 'clipId');
  const clip = useTrackClip(typeof clipId === 'string' ? clipId : null);
  return spawnClipWarnings(d, clip?.loop);
}

const WARNERS: Record<string, (d: WarningData) => NodeWarning[]> = {
  spawn_clip: useSpawnClipWarnings,
};

/** Whether a kind can show warnings (the card renders {@link NodeWarnings}). */
export function kindHasWarnings(kind: string): boolean {
  return kind in WARNERS;
}

/** The warning rows of one node card. Render only for a kind with
 *  {@link kindHasWarnings}; the kind must not change for a mounted instance. */
export function NodeWarnings({
  kind,
  data,
}: {
  kind: string;
  data: WarningData;
}) {
  const { t } = useTranslation('signalGraph');
  const warnings = WARNERS[kind]!(data);
  if (!warnings.length) return null;
  return (
    <div style={{ padding: '4px 10px 0' }}>
      {warnings.map((w) => (
        <div
          key={w.key}
          className="vs-signal-node-warning"
          role="note"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 6,
            fontSize: 10,
            lineHeight: 1.35,
            color: '#ffcc66',
            background: '#ffcc6614',
            border: '1px solid #ffcc6644',
            borderRadius: 4,
            padding: '4px 6px',
          }}
        >
          <span aria-hidden>⚠</span>
          <span style={{ flex: 1 }}>{t(`nodeWarnings.${w.key}`)}</span>
          <HelpButton
            topic={w.help.topic}
            anchor={w.help.anchor}
            tip={t('nodeWarnings.help')}
            size={12}
          />
        </div>
      ))}
    </div>
  );
}
