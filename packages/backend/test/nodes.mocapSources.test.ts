/**
 * The UDP mocap source nodes (`vmc_packet_source`,
 * `ifacialmocap_packet_source`) listen on the port their graph gives them,
 * and report connection and tracking through a `tracking_status` node — no
 * manager in between (user decision 2026-12-22).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildGraph } from './helpers/nodeHarness.js';
import { VmcPacketReader } from '../src/vmc/vmc_packet.js';

const { subscribe, unsubscribe, send, published, removeBehavior, grace } =
  vi.hoisted(() => {
    const unsubscribe = vi.fn();
    return {
      unsubscribe,
      subscribe: vi.fn(
        (_port: number, _onPacket: unknown, _onBound?: unknown) => unsubscribe
      ),
      send: vi.fn(() => true),
      published: vi.fn(),
      removeBehavior: vi.fn(),
      grace: vi.fn((_id: string | undefined) => 2000),
    };
  });
vi.mock('../src/vmc/udp_socket_pool.js', () => ({
  udpSocketPool: { subscribe, send },
}));
vi.mock('../src/mesh/status.js', () => ({ publishTracking: published }));
vi.mock('../src/broadcast/bus.js', () => ({
  broadcastBus: { removeBehavior },
}));
vi.mock('../src/behaviors/tracking_grace.js', () => ({
  trackingGraceMs: grace,
}));

type Listener = (buf: Buffer, from: { address: string; port: number }) => void;
const listener = () => subscribe.mock.calls.at(-1)![1] as Listener;
const bound = () => subscribe.mock.calls.at(-1)![2] as () => void;
const FROM = { address: '10.0.0.7', port: 50000 };

// ── OSC builders ─────────────────────────────────────────────────────────────
const oscString = (s: string) => {
  const raw = Buffer.from(s + '\0', 'utf8');
  const out = Buffer.alloc(Math.ceil(raw.length / 4) * 4);
  raw.copy(out);
  return out;
};
const osc = (address: string, args: (string | number)[]) => {
  const tags =
    ',' + args.map((a) => (typeof a === 'string' ? 's' : 'f')).join('');
  const parts = [oscString(address), oscString(tags)];
  for (const a of args) {
    if (typeof a === 'string') parts.push(oscString(a));
    else {
      const b = Buffer.alloc(4);
      b.writeFloatBE(a);
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
};
const bonePos = () => osc('/VMC/Ext/Bone/Pos', ['Head', 0, 0, 0, 0, 0, 0, 1]);
/** A RhyLive /Body frame: 55 bones × 4 floats, all set to `v`. */
const body = (v: number) => osc('/Body', new Array(220).fill(v));

/** A VMC source wired to a Tracking Status node and a log sink. */
function vmcGraph(cfg: Record<string, unknown> = { port: 39539 }) {
  const config = { ...cfg };
  const built = buildGraph(
    [
      { id: 'src', kind: 'vmc_packet_source' },
      { id: 'st', kind: 'tracking_status' },
      { id: 'log', kind: 'log' },
    ],
    [
      {
        fromNodeId: 'src',
        fromPort: 'status',
        toNodeId: 'st',
        toPort: 'update',
      },
      ...['connected', 'tracking', 'remoteAddress'].map((p) => ({
        fromNodeId: 'src',
        fromPort: p,
        toNodeId: 'st',
        toPort: p,
        kind: 'value' as const,
      })),
      {
        fromNodeId: 'src',
        fromPort: 'bones',
        toNodeId: 'log',
        toPort: 'trigger',
      },
    ],
    { src: config, st: { behaviorId: 'b1' } }
  );
  return { ...built, config };
}

beforeEach(() => {
  vi.useFakeTimers();
  subscribe.mockClear();
  unsubscribe.mockClear();
  send.mockClear();
  published.mockClear();
  removeBehavior.mockClear();
  grace.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('vmc_packet_source: its port', () => {
  it('listens on the port it is given once the graph starts', () => {
    vmcGraph();
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(subscribe.mock.calls[0][0]).toBe(39539);
  });

  it('listens on nothing without a port', () => {
    vmcGraph({});
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('moves when its port changes, and only then', () => {
    const { graph, config } = vmcGraph();
    graph.configChanged();
    expect(subscribe).toHaveBeenCalledTimes(1);
    config.port = 39540;
    graph.configChanged();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(subscribe.mock.calls[1][0]).toBe(39540);
  });

  it('stops listening when the graph ends, reporting a live connection gone', () => {
    const { graph } = vmcGraph();
    listener()(bonePos(), FROM);
    published.mockClear();
    graph.dispose();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(published).toHaveBeenCalledWith({
      behaviorId: 'b1',
      connected: false,
    });
  });
});

describe('vmc_packet_source: packets', () => {
  it('fires bones for a bone packet', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vmcGraph();
    listener()(bonePos(), FROM);
    const fired = log.mock.calls.filter((c) => c.includes('event payload:'));
    expect(fired).toHaveLength(1);
    log.mockRestore();
  });

  it('reports the sender connected, with its address, once', () => {
    vmcGraph();
    listener()(bonePos(), FROM);
    listener()(bonePos(), FROM);
    expect(published).toHaveBeenCalledTimes(1);
    expect(published).toHaveBeenCalledWith({
      behaviorId: 'b1',
      connected: true,
      remoteAddress: '10.0.0.7',
    });
  });

  it('reports the connection gone after 3 s without packets', () => {
    vmcGraph();
    listener()(bonePos(), FROM);
    published.mockClear();
    vi.advanceTimersByTime(2500);
    expect(published).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(published).toHaveBeenCalledWith({
      behaviorId: 'b1',
      connected: false,
    });
  });

  it('never reports tracking for a sender with no motion signal', () => {
    vmcGraph();
    for (let i = 0; i < 5; i++) listener()(bonePos(), FROM);
    vi.advanceTimersByTime(10_000);
    expect(published.mock.calls.some(([s]) => 'tracking' in s)).toBe(false);
  });
});

describe('vmc_packet_source: tracking', () => {
  const tracked = () =>
    published.mock.calls
      .filter(([s]) => 'tracking' in s)
      .map(([s]) => s.tracking);

  it('tracks once a /Body frame differs from the last', () => {
    vmcGraph();
    listener()(body(0.1), FROM);
    expect(tracked()).toEqual([]);
    listener()(body(0.2), FROM);
    expect(tracked()).toEqual([true]);
  });

  it('a body held still is lost only after the grace period', () => {
    vmcGraph();
    listener()(body(0.1), FROM);
    listener()(body(0.2), FROM);
    // Still frames keep arriving: the connection stays, the motion stops.
    for (let t = 0; t < 1500; t += 250) {
      listener()(body(0.2), FROM);
      vi.advanceTimersByTime(250);
    }
    expect(tracked()).toEqual([true]);
    for (let t = 0; t < 1000; t += 250) {
      listener()(body(0.2), FROM);
      vi.advanceTimersByTime(250);
    }
    expect(tracked()).toEqual([true, false]);
    expect(removeBehavior).toHaveBeenCalledWith('b1');
  });

  it('packets stopping are lost on the same clock, once', () => {
    vmcGraph();
    listener()(body(0.1), FROM);
    listener()(body(0.2), FROM);
    vi.advanceTimersByTime(1500);
    expect(tracked()).toEqual([true]);
    vi.advanceTimersByTime(10_000);
    expect(tracked()).toEqual([true, false]);
  });

  it('reads the grace period of the avatar wired into it', () => {
    grace.mockReturnValue(6000);
    const { graph } = vmcGraph({ port: 39539, node: 'avatar-1' });
    listener()(body(0.1), FROM);
    listener()(body(0.2), FROM);
    vi.advanceTimersByTime(4000);
    expect(tracked()).toEqual([true]);
    vi.advanceTimersByTime(2500);
    expect(tracked()).toEqual([true, false]);
    expect(grace).toHaveBeenCalledWith('avatar-1');
    graph.dispose();
    grace.mockReturnValue(2000);
  });

  it('motiontracker presence tracks and loses', () => {
    vmcGraph();
    listener()(osc('/MT/Present', [1]), FROM);
    expect(tracked()).toEqual([true]);
    listener()(osc('/MT/Present', [0]), FROM);
    vi.advanceTimersByTime(2500);
    expect(tracked()).toEqual([true, false]);
  });

  it('reports tracking lost when the graph ends while tracking', () => {
    const { graph } = vmcGraph();
    listener()(body(0.1), FROM);
    listener()(body(0.2), FROM);
    published.mockClear();
    graph.dispose();
    expect(published).toHaveBeenCalledWith({
      behaviorId: 'b1',
      tracking: false,
    });
  });
});

describe('VmcPacketReader', () => {
  it('applies /VMC/Ext/Blend/Val ARKit weights on Apply only', () => {
    const r = new VmcPacketReader();
    expect(r.read(osc('/VMC/Ext/Blend/Val', ['jawOpen', 0.5])).arkit).toEqual(
      {}
    );
    expect(r.read(osc('/VMC/Ext/Blend/Val', ['A', 1])).arkit).toEqual({});
    expect(r.read(osc('/VMC/Ext/Blend/Apply', [])).arkit).toEqual({
      jawOpen: 0.5,
    });
  });

  it('reads a bone position into an [x, y, z, w] rotation', () => {
    const r = new VmcPacketReader();
    expect(
      r.read(osc('/VMC/Ext/Bone/Pos', ['Head', 1, 2, 3, 0, 0, 0, 1])).bones
    ).toEqual({
      Head: [0, 0, 0, 1],
    });
  });
});

describe('ifacialmocap_packet_source', () => {
  const frame = (jaw: number) =>
    Buffer.from(`jawOpen-${jaw}|=head#1,2,3,0,0,0|`);

  function ifmGraph(cfg: Record<string, unknown>) {
    const config = { ...cfg };
    const built = buildGraph(
      [
        { id: 'src', kind: 'ifacialmocap_packet_source' },
        { id: 'st', kind: 'tracking_status' },
      ],
      [
        {
          fromNodeId: 'src',
          fromPort: 'status',
          toNodeId: 'st',
          toPort: 'update',
        },
        ...['connected', 'tracking', 'remoteAddress'].map((p) => ({
          fromNodeId: 'src',
          fromPort: p,
          toNodeId: 'st',
          toPort: p,
          kind: 'value' as const,
        })),
      ],
      { src: config, st: { behaviorId: 'f1' } }
    );
    return { ...built, config };
  }

  it('handshakes the device once bound, from the port it listens on', () => {
    ifmGraph({ port: 49983, deviceHost: '192.168.1.42' });
    expect(subscribe.mock.calls[0][0]).toBe(49983);
    bound()();
    expect(send).toHaveBeenCalledWith(
      49983,
      expect.any(Buffer),
      '192.168.1.42',
      49983
    );
  });

  it('sends no handshake without a device address', () => {
    ifmGraph({ port: 49983, deviceHost: '' });
    bound()();
    vi.advanceTimersByTime(5000);
    expect(send).not.toHaveBeenCalled();
  });

  it('retries the handshake every second until the device answers, then every 5 s', () => {
    ifmGraph({ port: 49983, deviceHost: '192.168.1.42' });
    bound()();
    vi.advanceTimersByTime(3000);
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(3);
    listener()(frame(10), FROM);
    send.mockClear();
    for (let t = 0; t < 2000; t += 250) {
      listener()(frame(10), FROM);
      vi.advanceTimersByTime(250);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('starts over when the device changes', () => {
    const { graph, config } = ifmGraph({
      port: 49983,
      deviceHost: '192.168.1.42',
    });
    config.deviceHost = '192.168.1.43';
    graph.configChanged();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(2);
    bound()();
    expect(send.mock.calls.at(-1)![2]).toBe('192.168.1.43');
  });

  it('ignores datagrams that are not iFacialMocap frames', () => {
    ifmGraph({ port: 49983 });
    listener()(Buffer.from('hello'), FROM);
    expect(published).not.toHaveBeenCalled();
  });

  it('connects on a frame and tracks once the face moves', () => {
    ifmGraph({ port: 49983 });
    listener()(frame(10), FROM);
    expect(published).toHaveBeenCalledWith({
      behaviorId: 'f1',
      connected: true,
      remoteAddress: '10.0.0.7',
    });
    listener()(frame(60), FROM);
    expect(published).toHaveBeenCalledWith({
      behaviorId: 'f1',
      tracking: true,
    });
  });
});
