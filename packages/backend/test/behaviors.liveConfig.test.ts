/**
 * A live config edit never shows a behavior's graph nodes `_nodeState` (the
 * graph's own persisted node state): every manager stores and hands out the
 * config without it (audit 2026-12-22 duplication D#12 — six managers stored
 * the raw config on an edit).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockUnsubscribe, mockSubscribe, mockSend } = vi.hoisted(() => {
  const mockUnsubscribe = vi.fn();
  const mockSubscribe = vi.fn(() => mockUnsubscribe);
  const mockSend = vi.fn(() => true);
  return { mockUnsubscribe, mockSubscribe, mockSend };
});

vi.mock('../src/vmc/udp_socket_pool.js', () => ({
  udpSocketPool: {
    subscribe: mockSubscribe,
    send: mockSend,
    closeAll: vi.fn(),
  },
}));

// ── Mock dgram itself (fallback — VmcManager imports udp_socket_pool, not dgram
// directly, but this ensures no dgram usage leaks through in CI) ──────────────
vi.mock('dgram', () => ({
  createSocket: vi.fn(() => ({
    on: vi.fn(),
    bind: vi.fn(),
    close: vi.fn(),
    address: vi.fn(() => ({ port: 0 })),
  })),
}));

// ── Mock broadcastBus to avoid real DB / WS dependencies in bus logic ────────
vi.mock('../src/broadcast/bus.js', () => ({
  broadcastBus: {
    removeBehavior: vi.fn(),
    emitMergedPose: vi.fn(),
    publishBones: vi.fn(),
    publishBlendshapes: vi.fn(),
    init: vi.fn(),
    stop: vi.fn(),
    setSceneTickRate: vi.fn(),
    reloadSceneSettings: vi.fn(),
  },
}));

// ── Mock pose_broadcast / blendshapes_broadcast initializers (used by VmcManager) ─
vi.mock('../src/signal/nodes/pose_broadcast.js', async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import('../src/signal/nodes/pose_broadcast.js')
    >();
  return {
    ...original,
    initPoseBroadcast: vi.fn(),
  };
});

vi.mock(
  '../src/signal/nodes/blendshapes_broadcast.js',
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import('../src/signal/nodes/blendshapes_broadcast.js')
      >();
    return {
      ...original,
      initBlendshapesBroadcast: vi.fn(),
    };
  }
);

// ── Mock getMeshCollection (used by ApiControllerManager._writeSchedule) ─────
vi.mock('../src/mesh/index.js', () => ({
  getMeshCollection: vi.fn(() => null),
  initBackendMesh: vi.fn(),
  resetBackendMesh: vi.fn(),
  handleMeshUpgrade: vi.fn(),
}));

import { BreathingManager } from '../src/behaviors/breathing/manager.js';
import { PoseStylizerManager } from '../src/behaviors/pose_stylizer/manager.js';
import { LipsyncManager } from '../src/behaviors/lipsync/manager.js';
import { TrackingManager } from '../src/behaviors/mediapipe_tracker/manager.js';
import { ManualCalibrationManager } from '../src/behaviors/manual_calibration/manager.js';
import { BlendshapeLimiterManager } from '../src/behaviors/blendshape_limiter/manager.js';
import { VmcManager } from '../src/behaviors/vmc_receiver/manager.js';
import { IFacialMocapManager } from '../src/behaviors/ifacialmocap_receiver/manager.js';
import { ApiControllerManager } from '../src/behaviors/api_controller/manager.js';
import { EmotionDetectionManager } from '../src/behaviors/emotion_detection/manager.js';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import { SignalGraph } from '../src/signal/engine.js';
import { behaviorTemplateGraph } from '../src/behaviors/templates.js';
import { toDescriptorDoc } from '@vspark/shared/signal';

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});

afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
});

/** Store the kind's template plus a `settings` node, which gets the whole
 *  live config as `_settings`. */
function storeGraphWithSettingsNode(kind: string, behaviorId: string): void {
  const t = behaviorTemplateGraph(kind, behaviorId, {})!;
  const g = {
    ...t,
    nodes: [
      ...t.nodes,
      { id: 'extra_settings', kind: 'settings', position: { x: 0, y: 0 } },
    ],
  };
  getDb()
    .prepare(
      `INSERT INTO logic (id, owner_kind, owner_id, name, enabled, descriptor)
       VALUES (?, 'behavior', ?, ?, 1, ?)`
    )
    .run(g.id, behaviorId, g.label, JSON.stringify(toDescriptorDoc(g)));
}

const makeWs = () => ({
  broadcast: vi.fn(),
  onClientConnected: vi.fn(),
  onMessage: vi.fn(),
  sendTo: vi.fn(),
});

interface AnyManager {
  syncBehaviors(
    rows: Array<{
      id: string;
      nodeId: string;
      kind: string;
      enabled: boolean;
      config: Record<string, unknown>;
    }>
  ): void;
  close(): void;
}

const CASES: Array<[string, () => AnyManager]> = [
  ['breathing', () => new BreathingManager()],
  ['lipsync_processor', () => new LipsyncManager()],
  ['manual_calibration', () => new ManualCalibrationManager()],
  ['pose_stylizer', () => new PoseStylizerManager()],
  ['blendshape_limiter', () => new BlendshapeLimiterManager()],
  ['mediapipe_tracker', () => new TrackingManager()],
  ['emotion_detection', () => new EmotionDetectionManager()],
  ['api_controller', () => new ApiControllerManager()],
  ['vmc_receiver', () => new VmcManager(makeWs() as never)],
  ['vmc_receiver_2d', () => new VmcManager(makeWs() as never)],
  ['ifacialmocap_receiver', () => new IFacialMocapManager(makeWs() as never)],
];

describe.each(CASES)('%s manager hides _nodeState from nodes', (kind, make) => {
  let manager: AnyManager;
  let getConfig: ((nodeId: string) => unknown) | undefined;
  let nodeIds: string[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    getConfig = undefined;
    const real = SignalGraph.fromDescriptor.bind(SignalGraph);
    vi.spyOn(SignalGraph, 'fromDescriptor').mockImplementation(
      (descriptor, registry, cfg, ...rest) => {
        getConfig = cfg;
        nodeIds = descriptor.nodes.map((n) => n.id);
        return real(descriptor, registry, cfg, ...rest);
      }
    );
    manager = make();
  });
  afterEach(() => {
    manager.close();
    vi.useRealTimers();
  });

  it('after a live config edit', () => {
    storeGraphWithSettingsNode(kind, 'b1');
    const row = (config: Record<string, unknown>) => ({
      id: 'b1',
      nodeId: 'n1',
      kind,
      enabled: true,
      config,
    });
    const _nodeState = { some_node: { captured: [1, 2, 3] } };
    manager.syncBehaviors([row({ someSetting: 1, _nodeState })]);
    // A live edit: same graph, a changed setting, the node state still there.
    manager.syncBehaviors([row({ someSetting: 2, _nodeState })]);

    expect(getConfig).toBeDefined();
    expect(nodeIds).toContain('extra_settings');
    const settings = (
      getConfig!('extra_settings') as { _settings: Record<string, unknown> }
    )._settings;
    expect(settings.someSetting).toBe(2);
    for (const id of nodeIds)
      expect(JSON.stringify(getConfig!(id))).not.toContain('_nodeState');
  });
});
