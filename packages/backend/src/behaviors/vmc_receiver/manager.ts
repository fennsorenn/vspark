import { mkEvent } from '@vspark/shared/signal';
import type { NormalizedPose, GraphDescriptor } from '@vspark/shared/signal';
import { defaultArkitNodeConfig } from '@vspark/shared/arkit';
import type { WSSync } from '../../ws/index.js';
import { SignalGraph } from '../../signal/engine.js';
import { NODE_REGISTRY } from '../../signal/registry.js';
import { initPoseBroadcast } from '../../signal/nodes/pose_broadcast.js';
import { initBlendshapesBroadcast } from '../../signal/nodes/blendshapes_broadcast.js';
import { broadcastBus } from '../../broadcast/bus.js';
import {
  behaviorContextConfig,
  liveBehaviorConfig,
  behaviorDescriptorToRun,
  programChanged,
} from '../storedGraph.js';
import { HEAD_CALIB_BONES } from './graph.js';
import { loadVrmSkeleton } from '../../vrm/skeleton.js';
import type { VrmSkeletonData } from '../../vrm/skeleton.js';
import { join } from 'path';
import {
  DEFAULT_TRACKER,
  LearnedRuntime,
  learnedRuntimeDir,
  type RuntimeStatus,
} from '../learned_tracker/runtime.js';
import { onRuntimeInstalled } from '../learned_tracker/download.js';
import { PreviewHub } from '../learned_tracker/preview.js';
import type { WebSocket } from 'ws';
import { getDb } from '../../db/index.js';
import { guestDoc } from '../../mesh/activation.js';
import { BehaviorKind } from '../decorator.js';
import { publishTracking } from '../../mesh/status.js';
import { persistBehaviorNodeState } from '../nodeState.js';
import { noticeConfig } from '../configChange.js';

// ---------- Behaviors ----------

/** Default UDP port between a Learned Tracking runtime and its receiver. Not
 *  39539 (the VMC Receiver default), so both can run side by side. */
export const LEARNED_TRACKER_PORT = 39541;

/** A Learned Tracking behavior's port: its runtime sends there. */
function learnedPort(config: Record<string, unknown>): number {
  return typeof config.port === 'number' ? config.port : LEARNED_TRACKER_PORT;
}

/** Kinds this manager runs. `learned_tracker` is a VMC receiver whose source
 *  is a child process it starts itself (../learned_tracker/runtime.ts). */
export const VMC_MANAGER_KINDS = [
  'vmc_receiver',
  'vmc_receiver_2d',
  'learned_tracker',
] as const;

/** The model file of a scene node, ours or one in a mounted scene. */
const avatarFile = (sceneNodeId: string): string | null | undefined =>
  (
    getDb()
      .prepare('SELECT file_path FROM scene_nodes WHERE id = ?')
      .get(sceneNodeId) as { file_path: string | null } | undefined
  )?.file_path ??
  (guestDoc('scene_node', sceneNodeId)?.filePath as string | undefined);

@BehaviorKind({
  kind: 'vmc_receiver',
  label: 'VMC Receiver',
  icon: '📡',
  description:
    'Receives motion capture data from RhyLive or any VMC-compatible app over UDP.',
  applicableTo: ['any'],
  defaultConfig: {
    host: '0.0.0.0',
    port: 39539,
    mirror: false,
    nodeConfig: defaultArkitNodeConfig(),
  },
})
@BehaviorKind({
  kind: 'vmc_receiver_2d',
  label: 'VMC Receiver (2D)',
  icon: '📡',
  description:
    'Drives a 2D puppet from VMC head pose + ARKit blendshapes. Same VMC ingest as the 3D receiver, minus the skeleton-based arm IK.',
  applicableTo: ['live2d'],
  defaultConfig: {
    host: '0.0.0.0',
    port: 39539,
    mirror: false,
    nodeConfig: defaultArkitNodeConfig(),
  },
})
@BehaviorKind({
  kind: 'learned_tracker',
  label: 'Learned Tracking',
  icon: '🧠',
  description:
    'Body tracking from the webcam with a learned model (motiontracker runtime): drives torso, head, shoulders and arms, plus fingers and facial expressions. Runs as a separate process started from a local motiontracker checkout.',
  applicableTo: ['avatar'],
  defaultConfig: { camera: 0, port: LEARNED_TRACKER_PORT, mirror: false },
})
export class VmcManager {
  private readonly graphs = new Map<string, SignalGraph>();
  private readonly descriptors = new Map<string, GraphDescriptor>();
  private readonly behaviorConfigs = new Map<string, Record<string, unknown>>();
  private readonly behaviorNodeIds = new Map<string, string>();
  // behaviorId → kind ('vmc_receiver' | 'vmc_receiver_2d'); selects the graph template.
  private readonly behaviorKinds = new Map<string, string>();
  private readonly behaviorSkeletons = new Map<
    string,
    VrmSkeletonData | null
  >();
  // Persistent node state: behaviorId → nodeId → state JSON
  private readonly nodeStates = new Map<string, Map<string, unknown>>();
  // Interceptor unregister callbacks: behaviorId → list of cleanup fns
  // learned_tracker only: behaviorId → its runtime process
  private readonly runtimes = new Map<string, LearnedRuntime>();
  // learned_tracker only: editor tabs watching a runtime's camera preview
  private readonly previews = new PreviewHub<WebSocket>();

  constructor(private readonly ws: WSSync) {
    initPoseBroadcast(ws);
    initBlendshapesBroadcast(ws);
    // A finished "Download runtime": restart Learned Tracking on it.
    onRuntimeInstalled(() => this.refreshLearnedRuntimes());
    // Learned Tracking preview windows (learned_tracker/preview.ts).
    ws.onMessage((kind, msg, sock) => {
      if (kind !== 'learned_preview') return;
      const m = msg as {
        behaviorId?: unknown;
        image?: unknown;
        landmarks?: unknown;
      };
      if (typeof m.behaviorId !== 'string') return;
      const want = this.previews.set(m.behaviorId, sock, {
        image: m.image === true,
        landmarks: m.landmarks === true,
      });
      this.runtimes.get(m.behaviorId)?.setPreview(want);
    });
    ws.onClientConnected((sock) =>
      sock.on('close', () => {
        for (const id of this.previews.drop(sock))
          this.runtimes.get(id)?.setPreview(this.previews.wanted(id));
      })
    );
  }

  // ── graph management ───────────────────────────────────────────────────────

  private createGraph(behaviorId: string): SignalGraph {
    // The behavior's stored (editable) graph; the kind's template (3D or 2D)
    // if none is stored.
    const descriptor = behaviorDescriptorToRun(
      this.behaviorKinds.get(behaviorId) ?? 'vmc_receiver',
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
        // Persist via DB so state survives restarts (stored alongside component).
        this.persistNodeState(behaviorId, nodeId, state);
      },
      // Component graphs are always attached to a scene node.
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

    // Template nodes with non-config-derived values.
    switch (nodeId) {
      case 'head_calib':
        return { boneFilter: HEAD_CALIB_BONES };
      case 'arm_ik_calib':
        return {
          skeleton: this.behaviorSkeletons.get(behaviorId) ?? undefined,
        };
    }

    const descriptor = this.descriptors.get(behaviorId);
    const nodeDef = descriptor?.nodes.find((n) => n.id === nodeId);
    const defaults = nodeDef?.defaultConfig ?? {};
    const overrides = ((
      cfg.nodeConfig as Record<string, unknown> | undefined
    )?.[nodeId] ?? {}) as Record<string, unknown>;

    // By node kind: settings nodes get the full live component config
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
   *  lost, and found again with the next packets. */
  private rebuildGraph(behaviorId: string): void {
    if (!this.graphs.has(behaviorId)) return;
    this.disposeGraph(behaviorId);
    this.graphs.set(behaviorId, this.createGraph(behaviorId));
    console.log(`[VMC] Rebuilt graph of component ${behaviorId}`);
  }

  fireGraphEvent(behaviorId: string, nodeId: string, port: string): void {
    const graph = this.graphs.get(behaviorId);
    if (!graph) return;
    graph.fire(nodeId, port, mkEvent(undefined));
  }

  /** The GraphDescriptor for a running VMC receiver (for the graph editor). */
  getGraphDescriptor(behaviorId: string): GraphDescriptor | null {
    return this.descriptors.get(behaviorId) ?? null;
  }

  /** All active VMC graph descriptors (for the graph list in the scene dock). */
  getAllGraphDescriptors(): GraphDescriptor[] {
    return [...this.descriptors.values()];
  }

  /** Returns the uncalibrated NormalizedPose at the head_calib input (last pulled value). */
  peekBodyCalibInput(behaviorId: string): NormalizedPose | null {
    const graph = this.graphs.get(behaviorId);
    if (!graph) return null;
    return graph.peekInput('head_calib', 'pose') as NormalizedPose | null;
  }

  /** Run the behavior's graph. Its `vmc_packet_source` listens on the port
   *  the graph gives it and reports connection and tracking through the
   *  graph's Tracking Status node; this manager touches neither. */
  start(behaviorId: string) {
    if (this.graphs.has(behaviorId)) return;
    this.graphs.set(behaviorId, this.createGraph(behaviorId));
  }

  stop(behaviorId: string) {
    this.runtimes.get(behaviorId)?.stop();
    this.runtimes.delete(behaviorId);
    if (!this.graphs.has(behaviorId)) return;
    // Ending the graph closes the source; its Tracking Status node reports a
    // live connection and tracking as gone.
    this.disposeGraph(behaviorId);
    broadcastBus.removeBehavior(behaviorId);
    console.log(`[VMC] Stopped (behavior ${behaviorId})`);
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
      if (
        !(VMC_MANAGER_KINDS as readonly string[]).includes(c.kind) ||
        !c.enabled
      )
        continue;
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
      this.behaviorKinds.set(c.id, c.kind);
      // The 2D pipeline has no arm-IK stage, so it needs no VRM skeleton (and the
      // node it's attached to has none). Only the 3D receiver loads one.
      if (c.kind === 'vmc_receiver_2d') this.behaviorSkeletons.set(c.id, null);
      else this._loadSkeletonForBehavior(c.id, c.nodeId);
      this.start(c.id);
      // The runtime sends to the port the graph's source listens on: both
      // read the behavior's `port` setting.
      if (c.kind === 'learned_tracker')
        this._applyRuntime(c.id, c.nodeId, liveConfig, learnedPort(liveConfig));
      // Its stored graph was edited (or reset): rebuild the running one.
      if (
        programChanged(
          this.descriptors.get(c.id),
          behaviorDescriptorToRun(c.kind, c.id, liveConfig)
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

  /** Restart a Learned Tracking behavior's runtime by hand; false when it has
   *  none running. */
  restartLearnedRuntime(behaviorId: string): boolean {
    return this.runtimes.get(behaviorId)?.restartNow() ?? false;
  }

  /** Re-resolve the runtime location for every running Learned Tracking
   *  behavior (after a download): a new location restarts its runtime, one that
   *  had failed to start is started again. */
  refreshLearnedRuntimes(): void {
    for (const id of this.runtimes.keys()) {
      const cfg = this.behaviorConfigs.get(id) ?? {};
      const nodeId = this.behaviorNodeIds.get(id);
      if (!nodeId) continue;
      this._applyRuntime(id, nodeId, cfg, learnedPort(cfg));
    }
  }

  /** Start the behavior's runtime, or hand it changed settings. */
  private _applyRuntime(
    behaviorId: string,
    sceneNodeId: string,
    config: Record<string, unknown>,
    port: number
  ): void {
    let rt = this.runtimes.get(behaviorId);
    if (!rt) {
      rt = new LearnedRuntime(behaviorId, (status: RuntimeStatus) =>
        publishTracking({ behaviorId, runtime: status })
      );
      rt.onPreview = (ev) => {
        for (const [sock, frame] of this.previews.deliveries(behaviorId, ev))
          this.ws.sendTo(sock, 'learned_preview_frame', frame);
      };
      rt.setPreview(this.previews.wanted(behaviorId));
      this.runtimes.set(behaviorId, rt);
    }
    rt.apply({
      runtimeDir: learnedRuntimeDir(),
      camera: Math.max(0, Math.round((config.camera as number) ?? 0)),
      cameraId:
        typeof config.cameraId === 'string' && config.cameraId
          ? config.cameraId
          : null,
      cameraName:
        typeof config.cameraName === 'string' && config.cameraName
          ? config.cameraName
          : null,
      port,
      vrmPath: this._avatarFilePath(sceneNodeId),
      retarget: config.retarget === true,
      screenRefine: config.screenRefine === true,
      refineFx:
        typeof config.refineFx === 'number' &&
        config.refineFx >= 0.2 &&
        config.refineFx <= 10
          ? config.refineFx
          : null,
      fps: Math.min(60, Math.max(1, Number(config.fps) || 10)),
      historyShift: (['every', 'alternate'] as const).includes(
        config.historyShift as 'every' | 'alternate'
      )
        ? (config.historyShift as 'every' | 'alternate')
        : 'none',
      tracker:
        typeof config.tracker === 'string' && config.tracker
          ? config.tracker
          : DEFAULT_TRACKER,
    });
  }

  /** Absolute path of the scene node's model file (the avatar), if any. */
  private _avatarFilePath(sceneNodeId: string): string | null {
    try {
      const filePath = avatarFile(sceneNodeId);
      return filePath ? join(process.cwd(), filePath) : null;
    } catch {
      return null;
    }
  }

  private _loadSkeletonForBehavior(
    behaviorId: string,
    sceneNodeId: string
  ): void {
    if (this.behaviorSkeletons.has(behaviorId)) return; // already loaded
    try {
      const filePath = avatarFile(sceneNodeId);
      if (!filePath) {
        this.behaviorSkeletons.set(behaviorId, null);
        return;
      }
      const absPath = join(process.cwd(), filePath);
      const skeleton = loadVrmSkeleton(absPath);
      this.behaviorSkeletons.set(behaviorId, skeleton);
      console.log(
        `[VmcManager] Loaded VRM skeleton for component ${behaviorId}: ${Object.keys(skeleton).length} bones`
      );
    } catch (err) {
      console.warn(
        `[VmcManager] Could not load VRM skeleton for ${behaviorId}:`,
        (err as Error).message
      );
      this.behaviorSkeletons.set(behaviorId, null);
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
