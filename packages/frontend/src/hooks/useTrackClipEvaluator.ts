import { useEffect } from 'react';
import { useOverridesStore } from '../store/overridesStore';
import { type ClipPlayback } from '../store/editorTypes';
import type {
  ComposeLayerOverride,
  NodeTransformOverride,
} from '../store/overridesStore';
import type {
  TrackClipLaneRecord,
  TrackClipMode,
  TrackClipRecord,
} from '../api/client';
import {
  evaluateLane,
  resolveClipTime,
} from '../components/editor/trackClipEvaluator';
import { playheadAt } from '@vspark/shared/clipPlayback';
import { getParamPathSpec, paramBaseValue } from '@vspark/shared/paramPaths';
import { commitEnded } from '../mesh/playbackWrites';
import { collectionOf } from '../mesh/docs';
import { trackClipRecordOf } from '../mesh/clipReads';
import { composeLayersNow } from '../mesh/compose';
import { sceneNodesNow } from '../mesh/nodes';
import { spawnsNow, withSpawnsNow } from '../mesh/spawns';
import {
  retargetToSpawn,
  spawnPlayback,
  type SpawnDoc,
} from '@vspark/shared/spawn';
import { parentIdOf } from '../mesh/tree';

interface NodeAccumulator {
  position?: Record<'x' | 'y' | 'z', number | undefined>;
  rotation?: Record<'x' | 'y' | 'z', number | undefined>;
  scale?: Record<'x' | 'y' | 'z', number | undefined>;
  opacity?: number;
}

/** Per-frame evaluator. Reads `clipPlayback` + `trackClips`, computes scalar
 *  values for every active lane, and pushes results into:
 *    - `nodeTransformOverrides` (read by Viewport in its useFrame and applied via direct Three.js mutation)
 *    - `composeLayerOverrides`  (read by ComposeLayerStack / ComposeView when rendering layers)
 *  Mode application:
 *    - 'override': override value = evaluated lane value
 *    - 'relative': override value = base + (evaluated − lane.defaultValue), where
 *      base is the persisted transform/layer field. The viewport / layer renderer adds
 *      these on top of the persisted base, so we emit the *delta* component for relative.
 *      To keep the override consistent regardless of mode, we emit the absolute target
 *      value and let consumers ignore the persisted base. The consumer therefore must
 *      know to ADD vs REPLACE; we encode that by writing a `_mode` field. Simpler: emit
 *      the absolute target the renderer should apply for each scalar.
 *
 *  For 'relative', we still need the persisted base. We read it from the store at
 *  evaluation time (nodes for scene_node, composeLayers for compose_layer) and compose
 *  the absolute value here, so the consumer can treat both modes the same: "if an
 *  override is present for this scalar, replace the persisted value with the override."
 */
export function useTrackClipEvaluator(): void {
  useEffect(() => {
    let raf = 0;

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const s = useOverridesStore.getState();
      // The synced documents ARE the transport state — the parallel run is
      // over. A clip with no document is not playing anywhere.
      const playbackEntries = collectionOf<ClipPlayback>('clip_playback')
        .all()
        .map((p) => [parentIdOf(p), p] as const);
      // A spawned copy runs its source's clip with the spawn as its transport
      // (@vspark/shared/spawn).
      const spawns = spawnsNow();
      // Fast exit + cleanup when nothing is playing.
      if (playbackEntries.length === 0 && spawns.length === 0) {
        if (Object.keys(s.nodeTransformOverrides).length > 0) {
          for (const id of Object.keys(s.nodeTransformOverrides))
            s.setNodeTransformOverride(id, null);
        }
        if (Object.keys(s.composeLayerOverrides).length > 0) {
          for (const id of Object.keys(s.composeLayerOverrides))
            s.setComposeLayerOverride(id, null);
        }
        return;
      }

      const clipById = new Map<string, TrackClipRecord>(
        collectionOf<Record<string, unknown>>('track_clip')
          .all()
          .map((d) => {
            const c = trackClipRecordOf(d)!;
            return [c.id, c];
          })
      );
      const nodeAcc = new Map<string, NodeAccumulator>();
      const layerAcc = new Map<string, ComposeLayerOverride>();
      const completed: string[] = [];
      // The lanes' targets, spawned copies included; read once per frame.
      let targets: Targets | null = null;
      const targetsNow = (): Targets =>
        (targets ??= {
          nodes: withSpawnsNow('scene_node', sceneNodesNow()),
          layers: withSpawnsNow('compose_layer', composeLayersNow()),
        });

      const runs: Array<{
        clip: TrackClipRecord;
        entry: ClipPlayback;
        spawn?: SpawnDoc;
      }> = [];
      for (const [clipId, entry] of playbackEntries) {
        const clip = clipById.get(clipId);
        if (clip) runs.push({ clip, entry });
      }
      for (const spawn of spawns) {
        const clip = clipById.get(spawn.clip);
        if (clip) runs.push({ clip, entry: spawnPlayback(spawn), spawn });
      }

      for (const { clip, entry, spawn } of runs) {
        const clipId = clip.id;
        // Derived, never received. `playheadAt` is the same function the
        // backend and every other peer run, so all of them agree without
        // anybody shipping a frame. Paused freezes rather than completes, so a
        // lane edit made while paused still takes effect on the next tick.
        const raw = playheadAt(entry);
        const t =
          raw === null ? null : resolveClipTime(raw, clip.duration, entry.loop);
        if (t == null) {
          // Only a clip that is playing can run past its end. A stopped one
          // is already where this would put it — rewriting it every frame
          // floods the server with persisted writes. A spawn's run is ended
          // by the server, which removes the spawn.
          if (entry.state === 'playing' && !spawn) completed.push(clipId);
          continue;
        }
        // Event-lane markers are fired by the backend (track_clips/
        // mediaEvents.ts) into the media entities' shared playback.
        for (const clipLane of clip.lanes) {
          // On a spawned copy, the lanes aimed at the source drive the copy.
          const lane = spawn ? retargetToSpawn(clipLane, spawn) : clipLane;
          // User edits on a driven param insert a key here; skip those so the
          // base value stays visible until the next clip event clears the set.
          const supKey = `${lane.targetKind}:${lane.targetId}:${lane.paramPath}`;
          if (s.suppressedOverrides.has(supKey)) continue;
          const raw = evaluateLane(lane, t);
          applyLaneResult(lane, raw, clip.mode, nodeAcc, layerAcc, targetsNow);
        }
      }

      // Push results into the store. We only set when changed to avoid extra renders.
      // Always clear stale overrides on the next frame.
      const prevNodeIds = new Set(Object.keys(s.nodeTransformOverrides));
      for (const [nodeId, acc] of nodeAcc) {
        prevNodeIds.delete(nodeId);
        const override: NodeTransformOverride = {};
        if (acc.position) override.position = pruneAxes(acc.position);
        if (acc.rotation) override.rotation = pruneAxes(acc.rotation);
        if (acc.scale) override.scale = pruneAxes(acc.scale);
        if (acc.opacity !== undefined) override.opacity = acc.opacity;
        s.setNodeTransformOverride(nodeId, override);
      }
      for (const nodeId of prevNodeIds)
        s.setNodeTransformOverride(nodeId, null);

      // Forward clip-driven transforms of shared objects to subscribers, and
      // revert nodes that stopped animating this frame (prevNodeIds) to base.

      const prevLayerIds = new Set(Object.keys(s.composeLayerOverrides));
      for (const [layerId, override] of layerAcc) {
        prevLayerIds.delete(layerId);
        s.setComposeLayerOverride(layerId, override);
      }
      for (const layerId of prevLayerIds)
        s.setComposeLayerOverride(layerId, null);

      // A clip that ran past its end stops in the document, so every peer sees
      // the same thing. The backend sweep does this too and one of them wins
      // harmlessly — both write `stopped` from the same derivation.
      for (const id of completed) {
        commitEnded(id);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
}

interface Targets {
  nodes: ReturnType<typeof sceneNodesNow>;
  layers: ReturnType<typeof composeLayersNow>;
}

function applyLaneResult(
  lane: TrackClipLaneRecord,
  rawValue: number,
  mode: TrackClipMode,
  nodeAcc: Map<string, NodeAccumulator>,
  layerAcc: Map<string, ComposeLayerOverride>,
  targets: () => Targets
): void {
  if (lane.targetKind === 'scene_node') {
    const node = targets().nodes.find((n) => n.id === lane.targetId);
    if (!node) return;
    const base = laneBase(lane, node);
    if (base == null) return;
    const absolute =
      mode === 'relative' ? base + (rawValue - lane.defaultValue) : rawValue;
    let acc = nodeAcc.get(lane.targetId);
    if (!acc) {
      acc = {};
      nodeAcc.set(lane.targetId, acc);
    }
    writeNodeParam(acc, lane.paramPath, absolute);
    return;
  }
  if (lane.targetKind === 'compose_layer') {
    const layer = targets().layers.find((l) => l.id === lane.targetId);
    if (!layer) return;
    const base = laneBase(lane, layer);
    if (base == null) return;
    const absolute =
      mode === 'relative' ? base + (rawValue - lane.defaultValue) : rawValue;
    const acc = layerAcc.get(lane.targetId) ?? {};
    writeComposeParam(acc, lane.paramPath, absolute);
    layerAcc.set(lane.targetId, acc);
  }
}

/** The saved value a lane's param has on its target, from the shared
 *  paramPath registry (the same base a new lane starts from). Null for a path
 *  that isn't an animatable Float, which skips the lane. */
function laneBase(lane: TrackClipLaneRecord, entity: unknown): number | null {
  const spec = getParamPathSpec(lane.targetKind, lane.paramPath);
  if (!spec || !spec.animatable || spec.type !== 'Float') return null;
  return paramBaseValue(lane.targetKind, lane.paramPath, entity);
}

function writeComposeParam(
  acc: ComposeLayerOverride,
  paramPath: string,
  value: number
): void {
  switch (paramPath) {
    case 'x':
      acc.x = value;
      return;
    case 'y':
      acc.y = value;
      return;
    case 'rotation':
      acc.rotation = value;
      return;
    case 'width':
      acc.width = value;
      return;
    case 'height':
      acc.height = value;
      return;
    case 'opacity':
      acc.opacity = value;
      return;
  }
}

type V3 = { x?: number; y?: number; z?: number };

function writeNodeParam(
  acc: NodeAccumulator,
  paramPath: string,
  value: number
): void {
  if (paramPath === 'opacity') {
    acc.opacity = value;
    return;
  }
  const [group, axis] = paramPath.split('.');
  if (axis !== 'x' && axis !== 'y' && axis !== 'z') return;
  if (group === 'position') {
    acc.position ??= { x: undefined, y: undefined, z: undefined };
    (acc.position as V3)[axis] = value;
    return;
  }
  if (group === 'rotation') {
    acc.rotation ??= { x: undefined, y: undefined, z: undefined };
    (acc.rotation as V3)[axis] = value;
    return;
  }
  if (group === 'scale') {
    acc.scale ??= { x: undefined, y: undefined, z: undefined };
    (acc.scale as V3)[axis] = value;
    return;
  }
}

function pruneAxes(v: Record<'x' | 'y' | 'z', number | undefined>): {
  x?: number;
  y?: number;
  z?: number;
} {
  const out: { x?: number; y?: number; z?: number } = {};
  if (v.x !== undefined) out.x = v.x;
  if (v.y !== undefined) out.y = v.y;
  if (v.z !== undefined) out.z = v.z;
  return out;
}
