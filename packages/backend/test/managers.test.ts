/**
 * managers.test.ts
 *
 * Lifecycle tests for the behaviour-manager classes:
 *   - BreathingManager   (graph + Clock intervals — fake timers)
 *   - PoseStylizerManager (graph + pose-interceptor registration)
 *   - LipsyncManager     (graph lifecycle + fireVisemes)
 *   - TrackingManager    (graph lifecycle + fireLandmarks)
 *   - ApiControllerManager (graph lifecycle + REST blendshapes through it)
 *   - VmcManager         (UDP socket mocked via vi.mock)
 *   - IFacialMocapManager (same UDP mock; adds the device handshake)
 *
 * Constraints:
 *   - No real network sockets
 *   - No real timers (vi.useFakeTimers for interval-driven code)
 *   - All managers are torn down in afterEach to prevent open handles
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mock the UDP socket pool BEFORE any manager import ──────────────────────
// VmcManager calls udpSocketPool.subscribe() on startReceiver; mock it so no
// real dgram socket is ever opened.
//
// Use vi.hoisted() so the variables are available at mock-factory call time
// (vi.mock factories are hoisted to the top of the file by Vitest's transform).

const { mockUnsubscribe, mockSubscribe, mockSend } = vi.hoisted(() => {
  const mockUnsubscribe = vi.fn();
  const mockSubscribe = vi.fn(() => mockUnsubscribe);
  const mockSend = vi.fn(() => true);
  return { mockUnsubscribe, mockSubscribe, mockSend };
});

// Receiver status is a mesh document now (mesh/status.ts). Report each
// publish into a spy under the kind the old WS broadcast used, so the
// assertions below keep checking the same behavior.
const { statusEvents } = vi.hoisted(() => ({ statusEvents: vi.fn() }));
vi.mock('../src/mesh/status.js', () => ({
  publishTracking: (s: { behaviorId: string; tracking?: boolean }) =>
    statusEvents(
      s.tracking !== undefined ? 'vmc_tracking_state' : 'vmc_status',
      s
    ),
}));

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

// ── Now import everything after mocks are in place ───────────────────────────
import { BreathingManager } from '../src/behaviors/breathing/manager.js';
import { PoseStylizerManager } from '../src/behaviors/pose_stylizer/manager.js';
import { LipsyncManager } from '../src/behaviors/lipsync/manager.js';
import { TrackingManager } from '../src/behaviors/mediapipe_tracker/manager.js';
import { ApiControllerManager } from '../src/behaviors/api_controller/manager.js';
import {
  VmcManager,
  LEARNED_TRACKER_PORT,
} from '../src/behaviors/vmc_receiver/manager.js';
import { IFacialMocapManager } from '../src/behaviors/ifacialmocap_receiver/manager.js';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import { broadcastBus } from '../src/broadcast/bus.js';
import { poseInterceptorRegistry } from '../src/signal/pose_interceptor_registry.js';
import { NormalizedPose, Quaternion } from '@vspark/shared/signal';

// ── Silence console during tests ─────────────────────────────────────────────
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── DB bootstrap (shared across all suites, in-memory) ────────────────────────
// Set before the first dynamic import of db/index.js; testApp does the same.
beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});

afterEach(() => {
  closeDb();
});

// ─────────────────────────────────────────────────────────────────────────────
// BreathingManager
// ─────────────────────────────────────────────────────────────────────────────

describe('BreathingManager', () => {
  let manager: BreathingManager;

  beforeEach(() => {
    vi.useFakeTimers();
    manager = new BreathingManager();
  });

  afterEach(() => {
    manager.close();
    vi.useRealTimers();
  });

  it('builds a graph when start() is called', () => {
    manager.start('b1');

    const descriptor = manager.getGraphDescriptor('b1');
    expect(descriptor).not.toBeNull();
    expect(descriptor!.id).toBe('breathing:b1');
    expect(descriptor!.nodes.length).toBeGreaterThan(0);
  });

  it('getStates() returns graph state after start()', () => {
    manager.start('b1');
    const states = manager.getStates('b1');
    expect(states).not.toBeNull();
  });

  it('start() is idempotent — calling twice keeps the same graph', () => {
    manager.start('b1');
    const d1 = manager.getGraphDescriptor('b1');
    manager.start('b1');
    const d2 = manager.getGraphDescriptor('b1');
    expect(d1).toBe(d2);
  });

  it('stop() tears down the graph', () => {
    manager.start('b1');
    manager.stop('b1');

    // Descriptors are kept (the map is never cleared) but the live graph is removed.
    expect(manager.getStates('b1')).toBeNull();
    expect(broadcastBus.removeBehavior).toHaveBeenCalledWith('b1');
  });

  it('stop() on unknown id is a no-op', () => {
    expect(() => manager.stop('nonexistent')).not.toThrow();
  });

  it('syncBehaviors() starts enabled breathing components', () => {
    manager.syncBehaviors([
      {
        id: 'b1',
        nodeId: 'node1',
        kind: 'breathing',
        enabled: true,
        config: {},
      },
    ]);

    expect(manager.getGraphDescriptor('b1')).not.toBeNull();
  });

  it('syncBehaviors() skips disabled components', () => {
    manager.syncBehaviors([
      {
        id: 'b1',
        nodeId: 'node1',
        kind: 'breathing',
        enabled: false,
        config: {},
      },
    ]);

    expect(manager.getGraphDescriptor('b1')).toBeNull();
  });

  it('syncBehaviors() skips components of the wrong kind', () => {
    manager.syncBehaviors([
      {
        id: 'b1',
        nodeId: 'node1',
        kind: 'lipsync_processor',
        enabled: true,
        config: {},
      },
    ]);

    expect(manager.getGraphDescriptor('b1')).toBeNull();
  });

  it('syncBehaviors() stops previously running graphs not in the new list', () => {
    manager.start('b1');
    manager.syncBehaviors([
      // b1 is absent (not enabled / not present)
    ]);

    // The live graph is gone (getStates returns null) even though the descriptor stays.
    expect(manager.getStates('b1')).toBeNull();
  });

  it('getAllGraphDescriptors() returns all started graphs', () => {
    manager.start('b1');
    manager.start('b2');

    const all = manager.getAllGraphDescriptors();
    expect(all).toHaveLength(2);
  });

  it('close() stops all running graphs', () => {
    manager.start('b1');
    manager.start('b2');
    manager.close();

    expect(manager.getStates('b1')).toBeNull();
    expect(manager.getStates('b2')).toBeNull();
  });

  it('the clock node schedules its own ticks (fake timers, no real waiting)', () => {
    // The clock schedules itself on bind — the manager does no wiring.
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    manager.start('b1');

    // The breathing graph has one clock node, so a tick is scheduled.
    expect(setTimeoutSpy).toHaveBeenCalled();
  });

  it('stop() stops the clock (its graph is disposed)', () => {
    manager.start('b1');
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    manager.stop('b1');

    expect(clearTimeoutSpy).toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// LipsyncManager
// ─────────────────────────────────────────────────────────────────────────────

describe('LipsyncManager', () => {
  let manager: LipsyncManager;

  beforeEach(() => {
    manager = new LipsyncManager();
  });

  afterEach(() => {
    manager.close();
  });

  it('builds a graph when start() is called', () => {
    manager.start('ls1');

    const descriptor = manager.getGraphDescriptor('ls1');
    expect(descriptor).not.toBeNull();
    expect(descriptor!.id).toBe('lipsync:ls1');
  });

  it('getStates() returns graph state after start()', () => {
    manager.start('ls1');
    expect(manager.getStates('ls1')).not.toBeNull();
  });

  it('start() is idempotent', () => {
    manager.start('ls1');
    const d1 = manager.getGraphDescriptor('ls1');
    manager.start('ls1');
    expect(manager.getGraphDescriptor('ls1')).toBe(d1);
  });

  it('stop() removes the graph and notifies the bus', () => {
    manager.start('ls1');
    manager.stop('ls1');

    // Descriptor map is never cleared by stop() — use getStates() to check live graph is gone.
    expect(manager.getStates('ls1')).toBeNull();
    expect(broadcastBus.removeBehavior).toHaveBeenCalledWith('ls1');
  });

  it('stop() on unknown id is a no-op', () => {
    expect(() => manager.stop('missing')).not.toThrow();
  });

  it('syncBehaviors() starts enabled lipsync components', () => {
    manager.syncBehaviors([
      {
        id: 'ls1',
        nodeId: 'node1',
        kind: 'lipsync_processor',
        enabled: true,
        config: { sensitivity: 1.0 },
      },
    ]);

    expect(manager.getGraphDescriptor('ls1')).not.toBeNull();
  });

  it('syncBehaviors() ignores disabled or wrong-kind components', () => {
    manager.syncBehaviors([
      {
        id: 'ls1',
        nodeId: 'n',
        kind: 'lipsync_processor',
        enabled: false,
        config: {},
      },
      { id: 'ls2', nodeId: 'n', kind: 'breathing', enabled: true, config: {} },
    ]);

    expect(manager.getGraphDescriptor('ls1')).toBeNull();
    expect(manager.getGraphDescriptor('ls2')).toBeNull();
  });

  it('syncBehaviors() stops components removed from the list', () => {
    manager.start('ls1');

    manager.syncBehaviors([]);

    expect(manager.getStates('ls1')).toBeNull();
  });

  it('getAllGraphDescriptors() returns all started graphs', () => {
    manager.start('ls1');
    manager.start('ls2');
    expect(manager.getAllGraphDescriptors()).toHaveLength(2);
  });

  it('fireVisemes() does not throw when graph is not started', () => {
    // Should silently no-op.
    expect(() => manager.fireVisemes('ls_missing', { aa: 0.5 })).not.toThrow();
  });

  it('fireVisemes() fires into the graph without throwing', () => {
    manager.start('ls1');
    // Visemes are fed through the graph; no exception means the wiring is valid.
    expect(() =>
      manager.fireVisemes('ls1', { aa: 0.8, ih: 0.2 })
    ).not.toThrow();
  });

  it('close() stops all graphs', () => {
    manager.start('ls1');
    manager.start('ls2');
    manager.close();

    expect(manager.getStates('ls1')).toBeNull();
    expect(manager.getStates('ls2')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// TrackingManager (mediapipe_tracker)
// ─────────────────────────────────────────────────────────────────────────────

describe('TrackingManager', () => {
  let manager: TrackingManager;

  beforeEach(() => {
    manager = new TrackingManager();
  });

  afterEach(() => {
    manager.close();
  });

  it('builds a graph when start() is called', () => {
    manager.start('mp1');
    expect(manager.getGraphDescriptor('mp1')).not.toBeNull();
  });

  it('getStates() returns states after start()', () => {
    manager.start('mp1');
    expect(manager.getStates('mp1')).not.toBeNull();
  });

  it('start() is idempotent', () => {
    manager.start('mp1');
    const d1 = manager.getGraphDescriptor('mp1');
    manager.start('mp1');
    expect(manager.getGraphDescriptor('mp1')).toBe(d1);
  });

  it('stop() removes graph', () => {
    manager.start('mp1');
    manager.stop('mp1');
    expect(manager.getStates('mp1')).toBeNull();
  });

  it('stop() on unknown id is a no-op', () => {
    expect(() => manager.stop('nope')).not.toThrow();
  });

  it('syncBehaviors() starts enabled mediapipe_tracker components', () => {
    manager.syncBehaviors([
      {
        id: 'mp1',
        nodeId: 'node1',
        kind: 'mediapipe_tracker',
        enabled: true,
        config: {},
      },
    ]);
    expect(manager.getGraphDescriptor('mp1')).not.toBeNull();
  });

  it('syncBehaviors() ignores disabled or wrong-kind', () => {
    manager.syncBehaviors([
      {
        id: 'mp1',
        nodeId: 'n',
        kind: 'mediapipe_tracker',
        enabled: false,
        config: {},
      },
    ]);
    expect(manager.getGraphDescriptor('mp1')).toBeNull();
  });

  it('syncBehaviors() stops graphs not in the new list', () => {
    manager.start('mp1');
    manager.syncBehaviors([]);
    expect(manager.getStates('mp1')).toBeNull();
  });

  it('fireLandmarks() does not throw when graph is absent', () => {
    expect(() =>
      manager.fireLandmarks('mp_missing', { face: [] })
    ).not.toThrow();
  });

  it('fireLandmarks() fires events into a started graph without throwing', () => {
    manager.start('mp1');
    const fakeLandmark = { x: 0, y: 0, z: 0 };
    expect(() =>
      manager.fireLandmarks('mp1', {
        face: [fakeLandmark],
        leftHand: [fakeLandmark],
        rightHand: [fakeLandmark],
        pose: [fakeLandmark],
      })
    ).not.toThrow();
  });

  it('fireGraphEvent() is a no-op when graph is absent', () => {
    expect(() =>
      manager.fireGraphEvent('nope', 'mp_source', 'face')
    ).not.toThrow();
  });

  it('getAllGraphDescriptors() returns all started', () => {
    manager.start('mp1');
    manager.start('mp2');
    expect(manager.getAllGraphDescriptors()).toHaveLength(2);
  });

  it('close() stops all graphs', () => {
    manager.start('mp1');
    manager.close();
    expect(manager.getStates('mp1')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// TrackingManager — tracking-loss grace period
// ─────────────────────────────────────────────────────────────────────────────
//
// The camera pipeline has only one loss path (frames stop arriving), but it
// honours the same configured "Idle after" window as vmc_receiver so both
// sources reach idle on one clock instead of each using its own constant.

describe('TrackingManager tracking-loss grace period', () => {
  const makeWs = () => ({
    broadcast: vi.fn(),
    onClientConnected: vi.fn(),
    onMessage: vi.fn(),
    sendTo: vi.fn(),
  });

  let ws: ReturnType<typeof makeWs>;
  let manager: TrackingManager;

  beforeEach(() => {
    vi.useFakeTimers();
    ws = makeWs();
    manager = new TrackingManager(ws as never);
  });

  afterEach(() => {
    manager.close();
    vi.useRealTimers();
  });

  const startWith = (graceSeconds?: number) => {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('pg', 'P')").run();
    db.prepare(
      `INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components, properties)
       VALUES ('node1', 'pg', 'node1', 'Avatar', 'avatar', '{}', ?)`
    ).run(
      JSON.stringify(
        graceSeconds == null ? {} : { trackingGracePeriod: graceSeconds }
      )
    );
    manager.syncBehaviors([
      {
        id: 'mp1',
        nodeId: 'node1',
        kind: 'mediapipe_tracker',
        enabled: true,
        config: {},
      },
    ]);
    manager.fireLandmarks('mp1', { face: [{ x: 0, y: 0, z: 0 }] });
    ws.broadcast.mockClear();
    statusEvents.mockClear();
  };

  const trackingLost = () =>
    statusEvents.mock.calls.some(
      ([kind, payload]) =>
        kind === 'vmc_tracking_state' && payload.tracking === false
    );

  it('a brief frame gap does not report tracking loss', () => {
    startWith(3);

    vi.advanceTimersByTime(1500);

    expect(trackingLost()).toBe(false);
  });

  it('reports loss once the configured window elapses', () => {
    startWith(3);

    vi.advanceTimersByTime(3500);

    expect(statusEvents).toHaveBeenCalledWith('vmc_tracking_state', {
      behaviorId: 'mp1',
      tracking: false,
    });
  });

  it('a resumed frame clears the pending loss', () => {
    startWith(3);

    vi.advanceTimersByTime(2000);
    manager.fireLandmarks('mp1', { face: [{ x: 0, y: 0, z: 0 }] });
    vi.advanceTimersByTime(2000); // 4s total, but only 2s since the last frame

    expect(trackingLost()).toBe(false);
  });

  it('falls back to the 1s camera default when the node sets none', () => {
    startWith();

    vi.advanceTimersByTime(1500);

    expect(trackingLost()).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ApiControllerManager (REST state + a graph its blendshapes go through)
// ─────────────────────────────────────────────────────────────────────────────

describe('ApiControllerManager', () => {
  let manager: ApiControllerManager;

  beforeEach(() => {
    manager = new ApiControllerManager();
  });

  afterEach(() => {
    manager.close();
  });

  it('syncBehaviors() registers an enabled api_controller component', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'nodeA',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);

    const st = manager.getState('ac1');
    expect(st).not.toBeNull();
    expect(st!.sceneNodeId).toBe('nodeA');
  });

  it('getState() returns null for unknown component', () => {
    expect(manager.getState('ghost')).toBeNull();
  });

  it('syncBehaviors() ignores disabled components', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'n',
        kind: 'api_controller',
        enabled: false,
        config: {},
      },
    ]);
    expect(manager.getState('ac1')).toBeNull();
  });

  it('syncBehaviors() ignores wrong-kind components', () => {
    manager.syncBehaviors([
      { id: 'ac1', nodeId: 'n', kind: 'breathing', enabled: true, config: {} },
    ]);
    expect(manager.getState('ac1')).toBeNull();
  });

  it('syncBehaviors() stops components removed from the next reconcile', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'n',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);
    manager.syncBehaviors([]);

    expect(manager.getState('ac1')).toBeNull();
    expect(broadcastBus.removeBehavior).toHaveBeenCalledWith('ac1');
  });

  it('syncBehaviors() is idempotent for the same component', () => {
    const comp = {
      id: 'ac1',
      nodeId: 'n',
      kind: 'api_controller',
      enabled: true,
      config: {},
    };
    manager.syncBehaviors([comp]);
    manager.syncBehaviors([comp]);
    expect(manager.getState('ac1')).not.toBeNull();
  });

  it('findByNode() finds a component by its scene node id', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'nodeA',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);

    const result = manager.findByNode('nodeA');
    expect(result).not.toBeNull();
    expect(result!.behaviorId).toBe('ac1');
  });

  it('findByNode() returns null for unknown node', () => {
    expect(manager.findByNode('ghost-node')).toBeNull();
  });

  it('snapshotAll() returns all active state entries', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'n1',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
      {
        id: 'ac2',
        nodeId: 'n2',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);

    const snap = manager.snapshotAll();
    expect(snap).toHaveLength(2);
    const ids = snap.map((s) => s.behaviorId).sort();
    expect(ids).toEqual(['ac1', 'ac2']);
  });

  it('setExpressionsForNode() and getExpressionsForNode() round-trip', () => {
    manager.setExpressionsForNode('node1', ['happy', 'sad', 'surprised']);
    expect(manager.getExpressionsForNode('node1')).toEqual([
      'happy',
      'sad',
      'surprised',
    ]);
  });

  it('setExpressionsForNode([]) clears the cache', () => {
    manager.setExpressionsForNode('node1', ['happy']);
    manager.setExpressionsForNode('node1', []);
    expect(manager.getExpressionsForNode('node1')).toBeNull();
  });

  it('setAnimationQueue() throws when component is not active', () => {
    expect(() => manager.setAnimationQueue('ghost', [], 'none')).toThrow(
      'not active'
    );
  });

  it('setBlendshapes() throws when component is not active', () => {
    expect(() => manager.setBlendshapes('ghost', { happy: 1.0 })).toThrow(
      'not active'
    );
  });

  it('clearBlendshapes() throws when component is not active', () => {
    expect(() => manager.clearBlendshapes('ghost')).toThrow('not active');
  });

  it('setBlendshapes() does not throw for an active component (bus call is mocked)', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'n1',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);
    expect(() => manager.setBlendshapes('ac1', { happy: 0.5 })).not.toThrow();
    expect(broadcastBus.publishBlendshapes).toHaveBeenCalledWith(
      'n1',
      'ac1',
      expect.anything()
    );
  });

  it('clearBlendshapes() resets blendshapes on an active component', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'n1',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);
    manager.setBlendshapes('ac1', { happy: 0.9 });
    expect(() => manager.clearBlendshapes('ac1')).not.toThrow();
  });

  it('runs a graph whose blendshapes_broadcast publishes the REST weights', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'n1',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);
    const d = manager.getGraphDescriptor('ac1');
    expect(d!.id).toBe('api_controller:ac1');
    expect(d!.nodes.map((n) => n.kind)).toContain('blendshapes_broadcast');
    expect(manager.getStates('ac1')).not.toBeNull();

    vi.mocked(broadcastBus.publishBlendshapes).mockClear();
    manager.setBlendshapes('ac1', { happy: 0.7 });
    const [nodeId, behaviorId, bs] = vi.mocked(broadcastBus.publishBlendshapes)
      .mock.calls[0];
    expect([nodeId, behaviorId]).toEqual(['n1', 'ac1']);
    expect(bs.get('happy')).toBeCloseTo(0.7);

    manager.clearBlendshapes('ac1');
    const cleared = vi.mocked(broadcastBus.publishBlendshapes).mock.calls[1][2];
    expect(cleared.size).toBe(0);
  });

  it('close() removes all active components', () => {
    manager.syncBehaviors([
      {
        id: 'ac1',
        nodeId: 'n1',
        kind: 'api_controller',
        enabled: true,
        config: {},
      },
    ]);
    manager.close();
    expect(manager.getState('ac1')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// VmcManager / IFacialMocapManager (UDP mocked via vi.mock on udp_socket_pool)
//
// The managers only run the behavior's graph; its source node listens on the
// port and reports status (nodes.mocapSources.test.ts covers the node). These
// check that the behavior's settings reach the node through the graph.
// ─────────────────────────────────────────────────────────────────────────────

describe('VmcManager (UDP mocked)', () => {
  const makeWs = () => ({
    broadcast: vi.fn(),
    onClientConnected: vi.fn(),
    onMessage: vi.fn(),
    sendTo: vi.fn(),
  });
  const listener = () =>
    mockSubscribe.mock.calls.at(-1)![1] as unknown as (
      b: Buffer,
      r: { address: string; port: number }
    ) => void;
  const rinfo = { address: '127.0.0.1', port: 1 };
  const vmc = (config: Record<string, unknown>, nodeId = 'node1') => ({
    id: 'vmc1',
    nodeId,
    kind: 'vmc_receiver',
    enabled: true,
    config,
  });
  /** One OSC message with float args. */
  const osc = (address: string, args: number[]): Buffer => {
    const pad = (s: string) => {
      const b = Buffer.from(s + '\0', 'utf8');
      return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
    };
    const data = args.map((a) => {
      const f = Buffer.alloc(4);
      f.writeFloatBE(a);
      return f;
    });
    return Buffer.concat([
      pad(address),
      pad(',' + 'f'.repeat(args.length)),
      ...data,
    ]);
  };
  const body = (v: number) => osc('/Body', new Array(220).fill(v));

  let manager: VmcManager;

  beforeEach(() => {
    vi.useFakeTimers();
    mockSubscribe.mockClear();
    mockUnsubscribe.mockClear();
    statusEvents.mockClear();
    manager = new VmcManager(makeWs() as never);
  });

  afterEach(() => {
    manager.close();
    vi.useRealTimers();
  });

  it('its graph listens on the behavior’s port', () => {
    manager.syncBehaviors([vmc({ port: 39600 })]);
    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    expect(mockSubscribe.mock.calls[0][0]).toBe(39600);
    expect(manager.getGraphDescriptor('vmc1')!.id).toBe('vmc-pipeline:vmc1');
  });

  it('a port edit moves the socket; another edit leaves it', () => {
    manager.syncBehaviors([vmc({ port: 39600 })]);
    manager.syncBehaviors([vmc({ port: 39600, mirror: true })]);
    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    manager.syncBehaviors([vmc({ port: 39601, mirror: true })]);
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(mockSubscribe).toHaveBeenCalledTimes(2);
    expect(mockSubscribe.mock.calls[1][0]).toBe(39601);
  });

  it('reports connection and tracking for the behavior', () => {
    manager.syncBehaviors([vmc({ port: 39539 })]);
    listener()(body(0.1), rinfo);
    listener()(body(0.2), rinfo);
    expect(statusEvents).toHaveBeenCalledWith('vmc_status', {
      behaviorId: 'vmc1',
      connected: true,
      remoteAddress: '127.0.0.1',
    });
    expect(statusEvents).toHaveBeenCalledWith('vmc_tracking_state', {
      behaviorId: 'vmc1',
      tracking: true,
    });
  });

  it('the avatar’s grace period reaches the source', () => {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('pg', 'P')").run();
    db.prepare(
      `INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components, properties)
       VALUES ('node1', 'pg', 'node1', 'Avatar', 'avatar', '{}', ?)`
    ).run(JSON.stringify({ trackingGracePeriod: 6 }));
    manager.syncBehaviors([vmc({ port: 39539 })]);
    listener()(body(0.1), rinfo);
    listener()(body(0.2), rinfo);
    statusEvents.mockClear();
    vi.advanceTimersByTime(4000); // past the 2 s default
    expect(statusEvents).not.toHaveBeenCalledWith(
      'vmc_tracking_state',
      expect.objectContaining({ tracking: false })
    );
    vi.advanceTimersByTime(2500);
    expect(statusEvents).toHaveBeenCalledWith('vmc_tracking_state', {
      behaviorId: 'vmc1',
      tracking: false,
    });
  });

  it('stopping the behavior closes the socket and reports tracking lost', () => {
    manager.syncBehaviors([vmc({ port: 39539 })]);
    listener()(body(0.1), rinfo);
    listener()(body(0.2), rinfo);
    statusEvents.mockClear();
    manager.syncBehaviors([]);
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(manager.getStates('vmc1')).toBeNull();
    expect(statusEvents).toHaveBeenCalledWith('vmc_status', {
      behaviorId: 'vmc1',
      connected: false,
    });
    expect(statusEvents).toHaveBeenCalledWith('vmc_tracking_state', {
      behaviorId: 'vmc1',
      tracking: false,
    });
  });

  it('stopping a behavior that never tracked reports no tracking state', () => {
    manager.syncBehaviors([vmc({ port: 39539 })]);
    manager.syncBehaviors([]);
    expect(statusEvents).not.toHaveBeenCalledWith(
      'vmc_tracking_state',
      expect.anything()
    );
  });

  it('skips disabled behaviors and other kinds', () => {
    manager.syncBehaviors([
      { ...vmc({ port: 39539 }), enabled: false },
      { ...vmc({}), id: 'b2', kind: 'breathing' },
    ]);
    expect(manager.getGraphDescriptor('vmc1')).toBeNull();
    expect(manager.getGraphDescriptor('b2')).toBeNull();
    expect(mockSubscribe).not.toHaveBeenCalled();
  });

  it('getStates() / getAllGraphDescriptors() follow the running graphs', () => {
    expect(manager.getStates('ghost')).toBeNull();
    manager.start('vmc1');
    manager.start('vmc2');
    expect(manager.getStates('vmc1')).not.toBeNull();
    expect(manager.getAllGraphDescriptors()).toHaveLength(2);
  });

  it('start() is idempotent', () => {
    manager.start('vmc1');
    manager.start('vmc1');
    expect(mockSubscribe).toHaveBeenCalledTimes(1);
  });

  it('close() stops every graph', () => {
    manager.start('vmc1');
    manager.close();
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(manager.getStates('vmc1')).toBeNull();
  });

  it('peekBodyCalibInput() / fireGraphEvent() tolerate an unknown behavior', () => {
    expect(manager.peekBodyCalibInput('ghost')).toBeNull();
    expect(() => manager.fireGraphEvent('ghost', 'vmc', 'bones')).not.toThrow();
  });

  it('a Learned Tracking behavior listens on its own default port', () => {
    manager.syncBehaviors([
      { ...vmc({ port: LEARNED_TRACKER_PORT }), kind: 'learned_tracker' },
    ]);
    expect(mockSubscribe.mock.calls[0][0]).toBe(LEARNED_TRACKER_PORT);
  });
});

describe('IFacialMocapManager (UDP mocked)', () => {
  const makeWs = () => ({
    broadcast: vi.fn(),
    onClientConnected: vi.fn(),
    onMessage: vi.fn(),
    sendTo: vi.fn(),
  });
  const listener = () =>
    mockSubscribe.mock.calls.at(-1)![1] as (
      buf: Buffer,
      rinfo: { address: string; port: number }
    ) => void;
  const onBound = () => mockSubscribe.mock.calls.at(-1)![2] as () => void;
  const rinfo = { address: '192.168.1.42', port: 49983 };
  const frame = (jaw: number, headX: number) =>
    Buffer.from(`jawOpen&${jaw}|=head#${headX},0,0,0,0,0|`, 'utf8');
  const ifm = (config: Record<string, unknown>) => ({
    id: 'ifm1',
    nodeId: 'node1',
    kind: 'ifacialmocap_receiver',
    enabled: true,
    config,
  });

  let manager: IFacialMocapManager;

  beforeEach(() => {
    vi.useFakeTimers();
    mockSubscribe.mockClear();
    mockUnsubscribe.mockClear();
    mockSend.mockClear();
    statusEvents.mockClear();
    manager = new IFacialMocapManager(makeWs() as never);
  });

  afterEach(() => {
    manager.close();
    vi.useRealTimers();
  });

  it('its graph listens on the port and handshakes the configured device', () => {
    manager.syncBehaviors([ifm({ port: 49983, deviceHost: '192.168.1.42' })]);
    expect(mockSubscribe.mock.calls[0][0]).toBe(49983);
    onBound()();
    expect(mockSend).toHaveBeenCalledWith(
      49983,
      expect.any(Buffer),
      '192.168.1.42',
      49983
    );
  });

  it('a device edit sends the handshake to the new device', () => {
    manager.syncBehaviors([ifm({ port: 49983, deviceHost: '192.168.1.42' })]);
    manager.syncBehaviors([ifm({ port: 49983, deviceHost: '192.168.1.43' })]);
    onBound()();
    expect(mockSend.mock.calls.at(-1)![2]).toBe('192.168.1.43');
  });

  it('the invert switches reach the parser', () => {
    manager.syncBehaviors([ifm({ port: 49983, invertPitch: true })]);
    const graph = (
      manager as unknown as {
        graphs: Map<string, { getStates: () => unknown }>;
      }
    ).graphs.get('ifm1')!;
    expect(graph).toBeTruthy();
    // A frame parses (the flips change signs, not acceptance) and connects.
    listener()(frame(10, 5), rinfo);
    expect(statusEvents).toHaveBeenCalledWith('vmc_status', {
      behaviorId: 'ifm1',
      connected: true,
      remoteAddress: '192.168.1.42',
    });
  });

  it('publishes the pose into the broadcast bus', () => {
    manager.syncBehaviors([ifm({ port: 49983, deviceHost: '192.168.1.42' })]);
    listener()(frame(10, 1), rinfo);
    expect(broadcastBus.publishBones).toHaveBeenCalled();
    expect(broadcastBus.publishBlendshapes).toHaveBeenCalled();
  });

  it('starts enabled ifacialmocap_receiver behaviors only', () => {
    manager.syncBehaviors([
      ifm({ port: 49983 }),
      { ...ifm({}), id: 'ifm2', enabled: false },
      { ...ifm({}), id: 'vmc1', kind: 'vmc_receiver' },
    ]);
    expect(manager.getGraphDescriptor('ifm1')).not.toBeNull();
    expect(manager.getStates('ifm2')).toBeNull();
    expect(manager.getStates('vmc1')).toBeNull();
  });

  it('stopping the behavior closes the socket and reports tracking lost', () => {
    manager.syncBehaviors([ifm({ port: 49983 })]);
    listener()(frame(10, 1), rinfo);
    listener()(frame(60, 9), rinfo);
    statusEvents.mockClear();
    manager.syncBehaviors([]);
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(manager.getStates('ifm1')).toBeNull();
    expect(statusEvents).toHaveBeenCalledWith('vmc_tracking_state', {
      behaviorId: 'ifm1',
      tracking: false,
    });
  });

  it('close() stops every graph', () => {
    manager.start('ifm1');
    manager.close();
    expect(manager.getStates('ifm1')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// PoseStylizerManager
//
// Unlike the source-driven managers this one has no input of its own: it splices
// into the pose interceptor chain and only runs while some other producer is
// broadcasting a pose for the avatar.
// ─────────────────────────────────────────────────────────────────────────────

describe('PoseStylizerManager', () => {
  let manager: PoseStylizerManager;

  beforeEach(() => {
    manager = new PoseStylizerManager();
  });

  afterEach(() => {
    manager.close();
  });

  it('builds a graph when start() is called', () => {
    manager.start('s1');
    const descriptor = manager.getGraphDescriptor('s1');
    expect(descriptor).not.toBeNull();
    expect(descriptor!.id).toBe('pose_stylizer:s1');
    expect(descriptor!.nodes.map((n) => n.kind)).toEqual(
      expect.arrayContaining([
        'on_pose_broadcast',
        'pose_style_drivers',
        'pose_stylize',
        'pose_interceptor_broadcast',
      ])
    );
  });

  it('start() is idempotent', () => {
    manager.start('s1');
    const d1 = manager.getGraphDescriptor('s1');
    manager.start('s1');
    expect(manager.getGraphDescriptor('s1')).toBe(d1);
  });

  it('syncBehaviors() starts enabled stylizers and skips other kinds', () => {
    manager.syncBehaviors([
      {
        id: 's1',
        nodeId: 'n1',
        kind: 'pose_stylizer',
        enabled: true,
        config: {},
      },
      {
        id: 's2',
        nodeId: 'n2',
        kind: 'pose_stylizer',
        enabled: false,
        config: {},
      },
      { id: 's3', nodeId: 'n3', kind: 'breathing', enabled: true, config: {} },
    ]);
    expect(manager.getStates('s1')).not.toBeNull();
    expect(manager.getStates('s2')).toBeNull();
    expect(manager.getStates('s3')).toBeNull();
  });

  it('syncBehaviors() stops graphs that dropped out of the list', () => {
    manager.start('s1');
    manager.syncBehaviors([]);
    expect(manager.getStates('s1')).toBeNull();
    expect(broadcastBus.removeBehavior).toHaveBeenCalledWith('s1');
  });

  it('registers into the pose interceptor chain for its scene node', () => {
    manager.syncBehaviors([
      {
        id: 's1',
        nodeId: 'avatar-1',
        kind: 'pose_stylizer',
        enabled: true,
        config: {},
      },
    ]);
    // A pose for this scene node is now claimed by the chain rather than broadcast.
    const claimed = poseInterceptorRegistry.start(
      'avatar-1',
      new NormalizedPose([['head', Quaternion.fromEuler(0, 0.5, 0)]])
    );
    expect(claimed).toBe(true);
  });

  it('unregisters from the chain on stop()', () => {
    manager.syncBehaviors([
      {
        id: 's1',
        nodeId: 'avatar-2',
        kind: 'pose_stylizer',
        enabled: true,
        config: {},
      },
    ]);
    manager.stop('s1');
    expect(
      poseInterceptorRegistry.start('avatar-2', new NormalizedPose())
    ).toBe(false);
  });

  it('stylizes a pose end-to-end through the chain', () => {
    manager.syncBehaviors([
      {
        id: 's1',
        nodeId: 'avatar-3',
        kind: 'pose_stylizer',
        enabled: true,
        config: {
          amount: 1,
          lag: 0,
          response: { maxRate: 1e6, smoothing: 0, deadzone: 0 },
        },
      },
    ]);

    // A head-only pose goes in…
    poseInterceptorRegistry.start(
      'avatar-3',
      new NormalizedPose([
        ['head', Quaternion.fromEuler(0, (45 * Math.PI) / 180, 0)],
      ])
    );

    // …and a whole-body pose comes out the far end of the chain.
    const emit = vi.mocked(broadcastBus.emitMergedPose);
    expect(emit).toHaveBeenCalled();
    const [nodeId, pose] = emit.mock.calls.at(-1)!;
    expect(nodeId).toBe('avatar-3');
    const out = pose as NormalizedPose;
    expect(out.has('hips')).toBe(true);
    expect(out.has('spine')).toBe(true);
    // The head no longer carries the full 45° on its own.
    const headYaw = (out.get('head')!.toEuler().yaw * 180) / Math.PI;
    expect(headYaw).toBeGreaterThan(0);
    expect(headYaw).toBeLessThan(45);
  });

  it('hot-applies config edits without rebuilding the graph', () => {
    manager.syncBehaviors([
      {
        id: 's1',
        nodeId: 'n1',
        kind: 'pose_stylizer',
        enabled: true,
        config: { amount: 1 },
      },
    ]);
    const before = manager.getGraphDescriptor('s1');
    manager.syncBehaviors([
      {
        id: 's1',
        nodeId: 'n1',
        kind: 'pose_stylizer',
        enabled: true,
        config: { amount: 0.2 },
      },
    ]);
    expect(manager.getGraphDescriptor('s1')).toBe(before);
    expect(manager.getStates('s1')).not.toBeNull();
  });

  it('close() stops every running graph', () => {
    manager.start('s1');
    manager.start('s2');
    manager.close();
    expect(manager.getStates('s1')).toBeNull();
    expect(manager.getStates('s2')).toBeNull();
  });

  it('exposes the stock rig for callers that want to seed or display it', () => {
    expect(manager.getDefaultRig().head.drivers.headYaw).toBeDefined();
  });
});
