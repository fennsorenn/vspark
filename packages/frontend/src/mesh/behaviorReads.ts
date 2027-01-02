/**
 * Behaviors and their receivers' live status, read from the replica (writes:
 * ./behaviorWrites; a behavior's stored graph: ./behaviorGraphs).
 */
import { useMemo } from 'react';
import {
  useMeshAll,
  useMeshChildren,
  useMeshDoc,
  useMeshSelector,
} from '@fennsorenn/mesh-react';
import { useRunHere } from './activation';
import { useCollection } from './useCollection';
import type { Behavior } from '../store/editorTypes';

/** The behaviors on a node, live from the replica. */
export function useNodeBehaviors(
  nodeId: string | null | undefined
): Behavior[] {
  const col = useCollection<Behavior>('behavior');
  return useRunHere(useMeshChildren(col, nodeId ?? ''));
}

/** Every behavior this tab holds, live (filter by node where it matters: the
 *  tab's subscription spans the server). */
export function useAllBehaviors(): Behavior[] {
  return useRunHere(useMeshAll(useCollection<Behavior>('behavior')));
}

/** One behavior, live. */
export function useBehavior(
  id: string | null | undefined
): Behavior | undefined {
  const doc = useMeshDoc(useCollection<Behavior>('behavior'), id ?? '');
  const list = useMemo(() => (doc ? [doc] : []), [doc]);
  return useRunHere(list)[0];
}

/** The behaviors on a node that some server runs: ours, the scene's home, or
 *  one that reports it is tracking right now. What draws an avatar takes its
 *  settings from these, whoever sends the pose. */
export function useDrivingBehaviors(nodeId: string): Behavior[] {
  const docs = useMeshChildren(useCollection<Behavior>('behavior'), nodeId);
  const here = useRunHere(docs);
  const tracking = useMeshSelector(
    useCollection<{ kind: string; key: string; tracking?: boolean }>(
      'server_status'
    ),
    '**',
    (c) =>
      c
        .all()
        .filter((s) => s.kind === 'tracking' && s.tracking)
        .map((s) => s.key)
        .sort()
        .join('\n')
  );
  return useMemo(() => {
    const live = new Set(tracking.split('\n'));
    return docs.filter(
      (d, i) => d.enabled || here[i]?.enabled || live.has(d.id)
    );
  }, [docs, here, tracking]);
}

/** A mocap receiver behavior's live status (backend mesh/status.ts, kind
 *  'tracking'). It goes when the behavior does, so it cannot outlive it. */
export interface TrackingStatus {
  connected?: boolean;
  tracking?: boolean;
  /** Learned Tracking only: its runtime process (backend
   *  behaviors/learned_tracker/runtime.ts `RuntimeStatus`). */
  runtime?: LearnedRuntimeStatus;
  /** Lipsync only: its server-side PipeWire capture (backend
   *  behaviors/lipsync/pipewireCapture.ts `CaptureStatus`). */
  capture?: LipsyncCaptureStatus;
}

export interface LipsyncCaptureStatus {
  state: 'starting' | 'capturing' | 'idle' | 'error';
  message?: string;
}

export interface LearnedRuntimeStatus {
  state: 'starting' | 'running' | 'error' | 'stopped';
  message?: string;
  fps?: number;
  latencyMs?: number | null;
  detectMs?: number;
  modelMs?: number;
  present?: number;
  model?: string;
  retarget?: { enabled: boolean; active: boolean; reason: string | null };
  refine?: {
    enabled: boolean;
    active: boolean;
    reason: string | null;
    fx?: number;
  };
  settings?: {
    fps: number;
    historyShift: 'none' | 'every' | 'alternate' | null;
  };
  /** Tracker in use and the ones the runtime offers (absent: an older runtime). */
  tracker?: string;
  trackers?: Array<{ name: string; label: string }>;
}

/** Every receiver's status this tab holds, by behavior id. */
export function useTrackingStatuses(): Record<string, TrackingStatus> {
  const all = useMeshAll(
    useCollection<{ id: string; kind: string; key: string } & TrackingStatus>(
      'server_status'
    )
  );
  const out: Record<string, TrackingStatus> = {};
  for (const d of all) if (d.kind === 'tracking') out[d.key] = d;
  return out;
}
