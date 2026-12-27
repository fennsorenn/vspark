import { mkEvent } from '@vspark/shared/signal';
import type { GraphDescriptor } from '@vspark/shared/signal';
import { defaultArkitNodeConfig } from '@vspark/shared/arkit';
import type { WSSync } from '../../ws/index.js';
import { SignalGraph } from '../../signal/engine.js';
import { NODE_REGISTRY } from '../../signal/registry.js';
import { initPoseBroadcast } from '../../signal/nodes/pose_broadcast.js';
import { initBlendshapesBroadcast } from '../../signal/nodes/blendshapes_broadcast.js';
import { broadcastBus } from '../../broadcast/bus.js';
import { HEAD_CALIB_BONES } from './graph.js';
import {
  behaviorContextConfig,
  liveBehaviorConfig,
  behaviorDescriptorToRun,
  programChanged,
} from '../storedGraph.js';
import { IFM_DEFAULT_PORT } from './protocol.js';
import { getDb } from '../../db/index.js';
import { BehaviorKind } from '../decorator.js';
import { persistBehaviorNodeState } from '../nodeState.js';
import { noticeConfig } from '../configChange.js';

/**
 * iFacialMocap receiver — the ARKit-face sibling of `VmcManager`: runs the
 * behavior's graph, whose `ifacialmocap_packet_source` node does the
 * receiving (port, device handshake, connection and tracking). The protocol
 * is documented in `protocol.ts`.
 */
@BehaviorKind({
  kind: 'ifacialmocap_receiver',
  label: 'iFacialMocap Receiver',
  icon: '📱',
  description:
    'Receives ARKit face tracking from the iFacialMocap iOS app over UDP and drives head, eyes and blendshapes.',
  applicableTo: ['avatar'],
  defaultConfig: {
    deviceHost: '',
    port: IFM_DEFAULT_PORT,
    mirror: false,
    invertPitch: false,
    invertYaw: false,
    invertRoll: false,
    nodeConfig: defaultArkitNodeConfig(),
  },
})
export class IFacialMocapManager {
  private readonly graphs = new Map<string, SignalGraph>();
  private readonly descriptors = new Map<string, GraphDescriptor>();
  private readonly behaviorConfigs = new Map<string, Record<string, unknown>>();
  private readonly behaviorNodeIds = new Map<string, string>();
  // Persistent node state: behaviorId → nodeId → state JSON
  private readonly nodeStates = new Map<string, Map<string, unknown>>();
  // Interceptor unregister callbacks: behaviorId → list of cleanup fns

  constructor(private readonly ws: WSSync) {
    initPoseBroadcast(ws);
    initBlendshapesBroadcast(ws);
  }

  // ── graph management ───────────────────────────────────────────────────────

  private createGraph(behaviorId: string): SignalGraph {
    // The behavior's stored (editable) graph; the template if none is stored.
    const descriptor = behaviorDescriptorToRun(
      'ifacialmocap_receiver',
      behaviorId,
      this.behaviorConfigs.get(behaviorId)
    );
    this.descriptors.set(behaviorId, descriptor);
    if (!this.nodeStates.has(behaviorId))
      this.nodeStates.set(behaviorId, new Map());
    const graph = SignalGraph.fromDescriptor(
      descriptor,
      NODE_REGISTRY,
      (nodeId) => this.getNodeConfig(behaviorId, nodeId),
      (nodeId) => this.nodeStates.get(behaviorId)?.get(nodeId) ?? {},
      (nodeId, state) => {
        this.nodeStates.get(behaviorId)!.set(nodeId, state);
        // Persist via DB so state survives restarts (stored alongside behavior).
        this.persistNodeState(behaviorId, nodeId, state);
      },
      // Behavior graphs are always attached to a scene node.
      'scene_node'
    );

    return graph;
  }

  private persistNodeState(
    behaviorId: string,
    nodeId: string,
    state: unknown
  ): void {
    persistBehaviorNodeState(behaviorId, nodeId, state);
  }

  private getNodeConfig(behaviorId: string, nodeId: string): unknown {
    const cfg = this.behaviorConfigs.get(behaviorId) ?? {};
    const sceneNodeId = this.behaviorNodeIds.get(behaviorId) ?? '';

    // Infrastructure nodes with non-config-derived values.
    switch (nodeId) {
      case 'head_calib':
        return { boneFilter: HEAD_CALIB_BONES };
    }

    const descriptor = this.descriptors.get(behaviorId);
    const nodeDef = descriptor?.nodes.find((n) => n.id === nodeId);
    const defaults = nodeDef?.defaultConfig ?? {};
    const overrides = ((
      cfg.nodeConfig as Record<string, unknown> | undefined
    )?.[nodeId] ?? {}) as Record<string, unknown>;

    // By node kind: settings nodes get the full live behavior config
    // (`_settings`) to resolve arbitrary dot-notation field paths;
    // scene_entity / behavior_id get this behavior's ids — so the context
    // nodes a user adds on the canvas are fed like the template's.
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

  /** Tear the running graph down: interceptor registrations, then the nodes'
   *  own resources (timers etc.). */
  private disposeGraph(behaviorId: string): void {
    this.graphs.get(behaviorId)?.dispose();
    this.graphs.delete(behaviorId);
  }

  /** Swap the running graph for one built from the current stored graph.
   *  The source starts over with it: connection and tracking are reported
   *  lost, and found again with the next frames. */
  private rebuildGraph(behaviorId: string): void {
    if (!this.graphs.has(behaviorId)) return;
    this.disposeGraph(behaviorId);
    this.graphs.set(behaviorId, this.createGraph(behaviorId));
    console.log(`[iFacialMocap] Rebuilt graph of behavior ${behaviorId}`);
  }

  fireGraphEvent(behaviorId: string, nodeId: string, port: string): void {
    const graph = this.graphs.get(behaviorId);
    if (!graph) return;
    graph.fire(nodeId, port, mkEvent(undefined));
  }

  /** The GraphDescriptor for a running receiver (for the graph editor). */
  getGraphDescriptor(behaviorId: string): GraphDescriptor | null {
    return this.descriptors.get(behaviorId) ?? null;
  }

  /** All active graph descriptors (for the graph list in the scene dock). */
  getAllGraphDescriptors(): GraphDescriptor[] {
    return [...this.descriptors.values()];
  }

  // ── receiver lifecycle ─────────────────────────────────────────────────────

  /** Run the behavior's graph. Its `ifacialmocap_packet_source` listens on
   *  the port, handshakes the device and reports connection and tracking
   *  through the graph's Tracking Status node; this manager touches none of
   *  it. */
  start(behaviorId: string) {
    if (this.graphs.has(behaviorId)) return;
    this.graphs.set(behaviorId, this.createGraph(behaviorId));
  }

  stop(behaviorId: string) {
    if (!this.graphs.has(behaviorId)) return;
    // Ending the graph closes the source; its Tracking Status node reports a
    // live connection and tracking as gone.
    this.disposeGraph(behaviorId);
    broadcastBus.removeBehavior(behaviorId);
    console.log(`[iFacialMocap] Stopped (behavior ${behaviorId})`);
  }

  syncBehaviors(
    comps: Array<{
      id: string;
      nodeId: string;
      kind: string;
      enabled: boolean;
      config: Record<string, unknown>;
    }>
  ) {
    const active = new Set<string>();
    for (const c of comps) {
      if (c.kind !== 'ifacialmocap_receiver' || !c.enabled) continue;
      // Restore persisted node state from the config's _nodeState namespace.
      const savedStates = (c.config._nodeState ?? {}) as Record<
        string,
        unknown
      >;
      const stateMap = this.nodeStates.get(c.id) ?? new Map<string, unknown>();
      for (const [nid, st] of Object.entries(savedStates))
        stateMap.set(nid, st);
      this.nodeStates.set(c.id, stateMap);
      // Strip _nodeState from the live config so nodes don't see it.
      const liveConfig = liveBehaviorConfig(c.config);
      this.behaviorConfigs.set(c.id, liveConfig);
      this.behaviorNodeIds.set(c.id, c.nodeId);
      this.start(c.id);
      // Its stored graph was edited (or reset): rebuild the running one.
      if (
        programChanged(
          this.descriptors.get(c.id),
          behaviorDescriptorToRun('ifacialmocap_receiver', c.id, liveConfig)
        )
      )
        this.rebuildGraph(c.id);
      active.add(c.id);
      // An edited config wakes nodes that hold something from an input.
      noticeConfig(this.graphs.get(c.id), c.config);
    }
    for (const id of [...this.graphs.keys()]) {
      if (!active.has(id)) this.stop(id);
    }
    // Hot-apply config + nodeId updates to running receivers.
    for (const c of comps) {
      if (active.has(c.id)) {
        this.behaviorConfigs.set(c.id, liveBehaviorConfig(c.config));
        this.behaviorNodeIds.set(c.id, c.nodeId);
      }
    }
  }

  /** Returns monitoring state for all nodes and edges in a graph. */
  getStates(
    behaviorId: string
  ): import('@vspark/shared/signal').GraphStateSnapshot | null {
    return this.graphs.get(behaviorId)?.getStates() ?? null;
  }

  close() {
    for (const id of [...this.graphs.keys()]) this.stop(id);
  }
}
