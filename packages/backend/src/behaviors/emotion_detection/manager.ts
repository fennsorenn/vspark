import { SignalGraph } from '../../signal/engine.js';
import { NODE_REGISTRY } from '../../signal/registry.js';
import { OnBlendshapesBroadcast } from '../../signal/nodes/on_blendshapes_broadcast.js';
import { OnArkitShapes } from '../../signal/nodes/on_arkit_shapes.js';
import {
  behaviorContextConfig,
  behaviorDescriptorToRun,
  programChanged,
} from '../storedGraph.js';
import { broadcastBus } from '../../broadcast/bus.js';
import type { GraphDescriptor } from '@vspark/shared/signal';
import { defaultEmotions } from '@vspark/shared/emotionDetection';
import { getDb } from '../../db/index.js';
import { BehaviorKind } from '../decorator.js';
import { clearStatus, publishStatus } from '../../mesh/status.js';

/** What the editor shows about a running Emotion Detection behavior. */
export interface EmotionStatus {
  /** The capture node's state (`EmotionCaptureState`). */
  capture: unknown;
  /** How each calibrated emotion came out of the fit (`EmotionFitReport[]`). */
  report: unknown[];
  /** Ids of the emotions being written, in the order of `strengths`. */
  emotions: string[];
  strengths: number[];
  /** Holding the last strengths: the face is unfamiliar or lost. */
  holding: boolean;
}

/** How often the status document is refreshed while a behavior runs. */
const STATUS_INTERVAL_MS = 200;

/**
 * Drives the `emotion_detection` behavior: reads the tracker's raw ARKit shapes
 * for the avatar, measures the configured emotions with the user's calibration
 * profile, and writes them into the avatar's merged blendshape frame.
 *
 * Lifecycle mirrors `BlendshapeLimiterManager` (per-behavior graph + persisted
 * node state + hot-applied config). It registers into two registries: the raw
 * ARKit shapes tap (`OnArkitShapes.register`, the detection's input) and the
 * blendshape interceptor chain (`OnBlendshapesBroadcast.register`, its output).
 */
@BehaviorKind({
  kind: 'emotion_detection',
  label: 'Emotion Detection',
  icon: '🎭',
  description:
    "Drives the avatar's emotion expressions from the face tracking, calibrated on your own face: record a few seconds of each emotion, and the avatar shows them as strongly as you do. Replaces the fixed emotion rows of the tracker's expression mapping while it is on.",
  applicableTo: ['avatar'],
  defaultConfig: {
    emotions: defaultEmotions(),
    profileId: '',
    hold: {},
    captureRequest: null,
  },
})
export class EmotionDetectionManager {
  private readonly graphs = new Map<string, SignalGraph>();
  private readonly descriptors = new Map<string, GraphDescriptor>();
  private readonly nodeStates = new Map<string, Map<string, unknown>>();
  private readonly behaviorNodeIds = new Map<string, string>();
  private readonly behaviorConfigs = new Map<string, Record<string, unknown>>();
  // Interceptor unregister callbacks per behavior.
  private readonly cleanups = new Map<string, Array<() => void>>();

  // Last published status per behavior (as JSON), and the refresh timer.
  private readonly published = new Map<string, string>();
  private statusTimer: ReturnType<typeof setInterval> | null = null;

  /** The state of the first node of `kind` in the behavior's graph. */
  private stateOf(behaviorId: string, kind: string): Record<string, unknown> {
    const graph = this.graphs.get(behaviorId);
    const node = this.descriptors
      .get(behaviorId)
      ?.nodes.find((n) => n.kind === kind);
    const state = node && graph ? graph.getNodeState(node.id) : undefined;
    return (state ?? {}) as Record<string, unknown>;
  }

  /** What the behavior is doing right now, or null when it is not running. */
  status(behaviorId: string): EmotionStatus | null {
    if (!this.graphs.has(behaviorId)) return null;
    const capture = this.stateOf(behaviorId, 'emotion_capture');
    const detect = this.stateOf(behaviorId, 'emotion_detect');
    const apply = this.stateOf(behaviorId, 'emotion_apply');
    const strengths = Array.isArray(apply.strengths)
      ? (apply.strengths as number[])
      : [];
    return {
      capture: {
        handled: capture.handled ?? null,
        recording: capture.recording ?? null,
        last: capture.last ?? null,
      },
      report: Array.isArray(detect.report) ? detect.report : [],
      emotions: Array.isArray(apply.emotions)
        ? (apply.emotions as string[])
        : [],
      strengths: strengths.map((v) => Math.round(v * 100) / 100),
      holding: apply.holding === true,
    };
  }

  /** Publish the status of every running behavior that changed. */
  publishStatuses(): void {
    for (const id of this.graphs.keys()) {
      const status = this.status(id);
      const json = JSON.stringify(status);
      if (this.published.get(id) === json) continue;
      this.published.set(id, json);
      publishStatus('emotion', id, { ...status }, { rtype: 'behavior', id });
    }
  }

  private updateStatusTimer(): void {
    if (this.graphs.size > 0 && !this.statusTimer) {
      this.statusTimer = setInterval(
        () => this.publishStatuses(),
        STATUS_INTERVAL_MS
      );
      this.statusTimer.unref?.();
    } else if (this.graphs.size === 0 && this.statusTimer) {
      clearInterval(this.statusTimer);
      this.statusTimer = null;
    }
  }

  // ── graph management ───────────────────────────────────────────────────────

  private createGraph(behaviorId: string): SignalGraph {
    // The behavior's stored (editable) graph; the template if none is stored.
    const descriptor = behaviorDescriptorToRun(
      'emotion_detection',
      behaviorId,
      this.behaviorConfigs.get(behaviorId)
    );
    this.descriptors.set(behaviorId, descriptor);
    if (!this.nodeStates.has(behaviorId))
      this.nodeStates.set(behaviorId, new Map());

    const graph = SignalGraph.fromDescriptor(
      descriptor,
      NODE_REGISTRY,
      (nodeId) => this._getNodeConfig(behaviorId, nodeId),
      (nodeId) => this.nodeStates.get(behaviorId)?.get(nodeId) ?? {},
      (nodeId, state) => {
        this.nodeStates.get(behaviorId)!.set(nodeId, state);
        this._persistNodeState(behaviorId, nodeId, state);
      },
      // Behavior graphs are always attached to a scene node.
      'scene_node'
    );

    // Register on_arkit_shapes nodes on the raw-shapes tap and
    // on_blendshapes_broadcast nodes into the interceptor chain.
    const cleanups: Array<() => void> = [];
    for (const nodeDef of descriptor.nodes) {
      const sceneNodeId = this.behaviorNodeIds.get(behaviorId) ?? '';
      if (nodeDef.kind === 'on_arkit_shapes')
        cleanups.push(
          OnArkitShapes.register(
            sceneNodeId,
            nodeDef.id,
            (gNodeId, state) => graph.setNodeState(gNodeId, state),
            (gNodeId, port, value) => graph.fire(gNodeId, port, value)
          )
        );
      if (nodeDef.kind !== 'on_blendshapes_broadcast') continue;
      const priority =
        (nodeDef.defaultConfig?.priority as number | undefined) ?? 10;
      cleanups.push(
        OnBlendshapesBroadcast.register(
          sceneNodeId,
          nodeDef.id,
          priority,
          (gNodeId, state) => graph.setNodeState(gNodeId, state),
          (gNodeId, port, value) => graph.fire(gNodeId, port, value)
        )
      );
    }
    this.cleanups.set(behaviorId, cleanups);

    return graph;
  }

  private _getNodeConfig(behaviorId: string, nodeId: string): unknown {
    const cfg = this.behaviorConfigs.get(behaviorId) ?? {};
    const descriptor = this.descriptors.get(behaviorId);
    const nodeDef = descriptor?.nodes.find((n) => n.id === nodeId);
    const defaults = nodeDef?.defaultConfig ?? {};
    const overrides = ((
      cfg.nodeConfig as Record<string, unknown> | undefined
    )?.[nodeId] ?? {}) as Record<string, unknown>;
    // `_settings` is consumed by the `settings` nodes to resolve their fields
    // against the live behavior config (read fresh per pull, so edits hot-apply
    // without a graph rebuild).
    // By node kind, so context nodes added on the canvas are fed too.
    return {
      ...defaults,
      ...overrides,
      ...behaviorContextConfig(nodeDef?.kind, {
        behaviorId,
        sceneNodeId: this.behaviorNodeIds.get(behaviorId) ?? '',
        settings: cfg,
      }),
    };
  }

  private _persistNodeState(
    behaviorId: string,
    nodeId: string,
    state: unknown
  ): void {
    try {
      const existing = getDb()
        .prepare('SELECT config FROM behaviors WHERE id = ?')
        .get(behaviorId) as { config: string } | undefined;
      if (!existing) return;
      const db = getDb();
      const cfg = JSON.parse(existing.config || '{}') as Record<
        string,
        unknown
      >;
      const ns = (cfg._nodeState ?? {}) as Record<string, unknown>;
      ns[nodeId] = state;
      cfg._nodeState = ns;
      db.prepare('UPDATE behaviors SET config = ? WHERE id = ?').run(
        JSON.stringify(cfg),
        behaviorId
      );
    } catch {
      /* non-fatal */
    }
  }

  // ── lifecycle ──────────────────────────────────────────────────────────────

  start(behaviorId: string): void {
    if (this.graphs.has(behaviorId)) return;
    const graph = this.createGraph(behaviorId);
    this.graphs.set(behaviorId, graph);
    this.updateStatusTimer();
    console.log(`[EmotionDetection] Started behavior ${behaviorId}`);
  }

  stop(behaviorId: string): void {
    if (!this.graphs.has(behaviorId)) return;
    for (const fn of this.cleanups.get(behaviorId) ?? []) fn();
    this.cleanups.delete(behaviorId);
    // Release the nodes' own resources (timers etc.) before dropping it.
    this.graphs.get(behaviorId)?.dispose();
    this.graphs.delete(behaviorId);
    broadcastBus.removeBehavior(behaviorId);
    this.published.delete(behaviorId);
    clearStatus('emotion', behaviorId);
    this.updateStatusTimer();
    console.log(`[EmotionDetection] Stopped behavior ${behaviorId}`);
  }

  syncBehaviors(
    comps: Array<{
      id: string;
      nodeId: string;
      kind: string;
      enabled: boolean;
      config: Record<string, unknown>;
    }>
  ): void {
    const active = new Set<string>();
    for (const c of comps) {
      if (c.kind !== 'emotion_detection' || !c.enabled) continue;
      const { _nodeState: saved, ...liveConfig } = c.config;
      // Restore persisted node state.
      const stateMap = this.nodeStates.get(c.id) ?? new Map<string, unknown>();
      for (const [nid, st] of Object.entries(
        (saved ?? {}) as Record<string, unknown>
      )) {
        stateMap.set(nid, st);
      }
      this.nodeStates.set(c.id, stateMap);
      this.behaviorConfigs.set(c.id, liveConfig);
      this.behaviorNodeIds.set(c.id, c.nodeId);
      // Its stored graph was edited (or reset): rebuild the running one.
      if (
        this.graphs.has(c.id) &&
        programChanged(
          this.descriptors.get(c.id),
          behaviorDescriptorToRun('emotion_detection', c.id, liveConfig)
        )
      )
        this.stop(c.id);
      this.start(c.id);
      active.add(c.id);
    }
    for (const id of this.graphs.keys()) {
      if (!active.has(id)) this.stop(id);
    }
    // Hot-apply config updates (the nodes read their settings live).
    for (const c of comps) {
      if (active.has(c.id)) {
        const { _nodeState: _saved, ...liveConfig } = c.config;
        this.behaviorConfigs.set(c.id, liveConfig);
        this.behaviorNodeIds.set(c.id, c.nodeId);
      }
    }
  }

  getStates(
    behaviorId: string
  ): import('@vspark/shared/signal').GraphStateSnapshot | null {
    return this.graphs.get(behaviorId)?.getStates() ?? null;
  }

  getGraphDescriptor(behaviorId: string): GraphDescriptor | null {
    return this.descriptors.get(behaviorId) ?? null;
  }

  getAllGraphDescriptors(): GraphDescriptor[] {
    return [...this.descriptors.values()];
  }

  close(): void {
    for (const id of [...this.graphs.keys()]) this.stop(id);
  }
}
