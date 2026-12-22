/**
 * Change propagation (decided by the user 2026-12-22): values are pulled, so a
 * node that acquired something from an input (a socket on a port) learns of a
 * new value through `onInputsChanged`. Sources announce a change, the engine
 * follows value / list edges downstream; an edited owner config wakes every
 * node. `onGraphStart` runs once edges are wired, so wired inputs are readable.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  SignalNode,
  type GraphDescriptor,
  type SignalNodeClass,
} from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { valueIn, valueOut, listIn } from '@vspark/shared/node_decorators';
import { SignalGraph } from '../src/signal/engine.js';
import { noticeConfig } from '../src/behaviors/configChange.js';

let sourceValue = 1;
const sources: TestSource[] = [];

@SignalNode({ label: 'Test source', tags: ['test'], color: '#333333' })
class TestSource extends Node {
  static readonly kind = 'test_source';
  @valueOut('n', 'Float') n = (): number => sourceValue;
  protected override onBind(): void {
    sources.push(this);
  }
  bump(): void {
    sourceValue += 1;
    this.announceChange();
  }
}

@SignalNode({ label: 'Test pass', tags: ['test'], color: '#333333' })
class TestPass extends Node {
  static readonly kind = 'test_pass';
  @valueIn('a', 'Float') a!: () => number | undefined;
  @valueOut('out', 'Float') out = (): number => (this.a() ?? 0) * 10;
}

const probes = new Map<string, TestProbe>();

@SignalNode({ label: 'Test probe', tags: ['test'], color: '#333333' })
class TestProbe extends Node {
  static readonly kind = 'test_probe';
  @valueIn('port', 'Float') port!: () => number | undefined;
  @listIn('many', 'Float') many!: () => number[];
  seenAtBind: number | undefined;
  seenAtStart: number | undefined;
  wakes: number[] = [];
  protected override onBind(): void {
    probes.set(this.selfId, this);
    this.seenAtBind = this.port();
  }
  protected override onGraphStart(): void {
    this.seenAtStart = this.port();
  }
  protected override onInputsChanged(): void {
    this.wakes.push(this.port() ?? this.many().length);
  }
}

const REGISTRY = new Map<string, SignalNodeClass>([
  ['test_source', TestSource],
  ['test_pass', TestPass],
  ['test_probe', TestProbe],
]);

function build(
  nodes: { id: string; kind: string }[],
  edges: [string, string, string, string][],
  config: Record<string, Record<string, unknown>> = {}
): SignalGraph {
  const descriptor: GraphDescriptor = {
    id: 't',
    label: 't',
    readonly: false,
    nodes: nodes.map((n) => ({ ...n, position: { x: 0, y: 0 } })),
    edges: edges.map(([fromNodeId, fromPort, toNodeId, toPort]) => ({
      fromNodeId,
      fromPort,
      toNodeId,
      toPort,
    })),
  };
  return SignalGraph.fromDescriptor(
    descriptor,
    REGISTRY,
    (id) => config[id] ?? {},
    () => undefined,
    () => {}
  );
}

const reset = () => {
  sourceValue = 1;
  sources.length = 0;
  probes.clear();
};

describe('graph start', () => {
  it('a node reads its wired inputs in onGraphStart, not yet in onBind', () => {
    reset();
    build(
      [
        { id: 's', kind: 'test_source' },
        { id: 'p', kind: 'test_probe' },
      ],
      [['s', 'n', 'p', 'port']],
      { p: { port: 99 } }
    );
    // Before wiring the input falls back to its inline value.
    expect(probes.get('p')!.seenAtBind).toBe(99);
    expect(probes.get('p')!.seenAtStart).toBe(1);
  });
});

describe('change propagation', () => {
  it('a source change wakes the nodes downstream of it, through pure nodes', () => {
    reset();
    build(
      [
        { id: 's', kind: 'test_source' },
        { id: 'mid', kind: 'test_pass' },
        { id: 'p', kind: 'test_probe' },
        { id: 'other', kind: 'test_probe' },
      ],
      [
        ['s', 'n', 'mid', 'a'],
        ['mid', 'out', 'p', 'port'],
      ]
    );
    sources[0].bump();
    // The probe re-reads and sees the new value; the unrelated one sleeps.
    expect(probes.get('p')!.wakes).toEqual([20]);
    expect(probes.get('other')!.wakes).toEqual([]);
  });

  it('follows list edges, and wakes each node once per change', () => {
    reset();
    build(
      [
        { id: 's', kind: 'test_source' },
        { id: 'a', kind: 'test_pass' },
        { id: 'b', kind: 'test_pass' },
        { id: 'p', kind: 'test_probe' },
      ],
      [
        ['s', 'n', 'a', 'a'],
        ['s', 'n', 'b', 'a'],
        ['a', 'out', 'p', 'many'],
        ['b', 'out', 'p', 'many'],
      ]
    );
    sources[0].bump();
    expect(probes.get('p')!.wakes).toEqual([2]);
  });

  it('an edited owner config wakes every node', () => {
    reset();
    const graph = build(
      [
        { id: 'p', kind: 'test_probe' },
        { id: 'q', kind: 'test_probe' },
      ],
      [],
      { p: { port: 5 }, q: { port: 7 } }
    );
    graph.configChanged();
    expect(probes.get('p')!.wakes).toEqual([5]);
    expect(probes.get('q')!.wakes).toEqual([7]);
  });

  it('a failing hook does not stop the others', () => {
    reset();
    const graph = build(
      [
        { id: 'p', kind: 'test_probe' },
        { id: 'q', kind: 'test_probe' },
      ],
      []
    );
    probes.get('p')!.wakes = null as unknown as number[];
    graph.configChanged();
    expect(probes.get('q')!.wakes).toEqual([0]);
  });
});

describe('managers wake a graph only on a real config edit', () => {
  it('ignores the first sight, repeats and node state writes', () => {
    reset();
    const graph = build([{ id: 'p', kind: 'test_probe' }], []);
    const wake = vi.spyOn(graph, 'configChanged');
    noticeConfig(graph, { port: 1 });
    noticeConfig(graph, { port: 1 });
    noticeConfig(graph, { port: 1, _nodeState: { calib: [1] } });
    expect(wake).not.toHaveBeenCalled();
    noticeConfig(graph, { port: 2 });
    expect(wake).toHaveBeenCalledTimes(1);
  });
});
