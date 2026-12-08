/**
 * nodes.arkitShapes.test.ts
 *
 * The raw ARKit shapes tap (before the arkit_vrm_mapper trio):
 *   - ArkitShapesRegistry (publish / subscribe / unsubscribe, per scene node)
 *   - arkit_shapes_broadcast (publishes through the real engine)
 *   - on_arkit_shapes (state outputs, register())
 *   - the three tracker templates carry the tap next to their mappers
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Blendshapes, mkEvent } from '@vspark/shared/signal';
import { buildGraph, loneNode, pullValue } from './helpers/nodeHarness.js';
import { arkitShapesRegistry } from '../src/signal/arkit_shapes_registry.js';
import { OnArkitShapes } from '../src/signal/nodes/on_arkit_shapes.js';
import { MEDIAPIPE_PIPELINE_TEMPLATE } from '../src/behaviors/mediapipe_tracker/graph.js';
import {
  VMC_PIPELINE_TEMPLATE,
  VMC_2D_PIPELINE_TEMPLATE,
} from '../src/behaviors/vmc_receiver/graph.js';
import { IFACIALMOCAP_PIPELINE_TEMPLATE } from '../src/behaviors/ifacialmocap_receiver/graph.js';

let consoleMocks: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  consoleMocks = [vi.spyOn(console, 'log').mockImplementation(() => {})];
});
afterEach(() => {
  consoleMocks.forEach((m) => m.mockRestore());
});

const bs = (rec: Record<string, number>) => Blendshapes.fromRecord(rec);

describe('ArkitShapesRegistry', () => {
  it('delivers a frame to the listeners of that scene node only', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = arkitShapesRegistry.subscribe('n1', a);
    const offB = arkitShapesRegistry.subscribe('n2', b);
    const frame = bs({ jawOpen: 0.4 });
    arkitShapesRegistry.publish('n1', 'tracker-1', frame);
    expect(a).toHaveBeenCalledWith('n1', 'tracker-1', frame);
    expect(b).not.toHaveBeenCalled();
    offA();
    offB();
  });

  it('stops delivering after unsubscribe and tolerates no listeners', () => {
    const a = vi.fn();
    const off = arkitShapesRegistry.subscribe('n1', a);
    off();
    off();
    expect(() =>
      arkitShapesRegistry.publish('n1', 'tracker-1', bs({ jawOpen: 1 }))
    ).not.toThrow();
    expect(a).not.toHaveBeenCalled();
  });

  it('lets a listener unsubscribe while a frame is being delivered', () => {
    const second = vi.fn();
    const offFirst = arkitShapesRegistry.subscribe('n1', () => offFirst());
    const offSecond = arkitShapesRegistry.subscribe('n1', second);
    arkitShapesRegistry.publish('n1', 'tracker-1', bs({ jawOpen: 1 }));
    expect(second).toHaveBeenCalledTimes(1);
    offSecond();
  });
});

describe('arkit_shapes_broadcast', () => {
  const fire = (config: Record<string, unknown>) => {
    const { graph } = buildGraph(
      [
        { id: 'trg', kind: 'component_trigger' },
        { id: 'tap', kind: 'arkit_shapes_broadcast' },
      ],
      [
        {
          fromNodeId: 'trg',
          fromPort: 'trigger',
          toNodeId: 'tap',
          toPort: 'trigger',
        },
      ],
      { tap: config }
    );
    graph.fire('trg', 'trigger', mkEvent(undefined));
  };

  it('publishes the shapes with the avatar and the producing behavior', () => {
    const listener = vi.fn();
    const off = arkitShapesRegistry.subscribe('avatar', listener);
    const arkit = bs({ mouthSmileLeft: 0.7 });
    fire({ arkit, nodeId: 'avatar', behaviorId: 'tracker-1' });
    expect(listener).toHaveBeenCalledWith('avatar', 'tracker-1', arkit);
    off();
  });

  it('publishes nothing while an input is missing', () => {
    const listener = vi.fn();
    const off = arkitShapesRegistry.subscribe('avatar', listener);
    fire({ nodeId: 'avatar', behaviorId: 'tracker-1' });
    fire({ arkit: bs({ jawOpen: 1 }), behaviorId: 'tracker-1' });
    fire({ arkit: bs({ jawOpen: 1 }), nodeId: 'avatar' });
    expect(listener).not.toHaveBeenCalled();
    off();
  });
});

describe('on_arkit_shapes', () => {
  it('instantiates without error', () => {
    expect(() => loneNode('on_arkit_shapes')).not.toThrow();
  });

  it('outputs are undefined before any frame arrived', () => {
    expect(pullValue('on_arkit_shapes', 'arkit', {})).toBeUndefined();
    expect(pullValue('on_arkit_shapes', 'behaviorId', {})).toBeUndefined();
  });

  it('outputs read from injected state', () => {
    const arkit = bs({ browInnerUp: 0.3 });
    const state = { arkit, behaviorId: 'tracker-1' };
    expect(pullValue('on_arkit_shapes', 'arkit', {}, state)).toBe(arkit);
    expect(pullValue('on_arkit_shapes', 'behaviorId', {}, state)).toBe(
      'tracker-1'
    );
  });

  it('register() injects the frame, fires trigger and unsubscribes cleanly', () => {
    const setNodeState = vi.fn();
    const fireEvent = vi.fn();
    const off = OnArkitShapes.register(
      'avatar',
      'graph-node',
      setNodeState,
      fireEvent
    );
    const arkit = bs({ jawOpen: 0.2 });
    arkitShapesRegistry.publish('avatar', 'tracker-1', arkit);
    expect(setNodeState).toHaveBeenCalledWith('graph-node', {
      arkit,
      behaviorId: 'tracker-1',
    });
    expect(fireEvent).toHaveBeenCalledTimes(1);
    expect(fireEvent.mock.calls[0].slice(0, 2)).toEqual([
      'graph-node',
      'trigger',
    ]);
    off();
    arkitShapesRegistry.publish('avatar', 'tracker-1', arkit);
    expect(fireEvent).toHaveBeenCalledTimes(1);
  });
});

describe('tracker templates', () => {
  it.each([
    ['mediapipe_tracker', MEDIAPIPE_PIPELINE_TEMPLATE],
    ['vmc_receiver', VMC_PIPELINE_TEMPLATE],
    ['vmc_receiver (2D)', VMC_2D_PIPELINE_TEMPLATE],
    ['ifacialmocap_receiver', IFACIALMOCAP_PIPELINE_TEMPLATE],
  ])('%s taps the same ARKit shapes its mappers read', (_name, template) => {
    const tap = template.nodes.filter(
      (n) => n.kind === 'arkit_shapes_broadcast'
    );
    expect(tap).toHaveLength(1);
    const into = (port: string) =>
      template.edges.find(
        (e) => e.toNodeId === tap[0].id && e.toPort === port
      );
    const mapper = template.nodes.find((n) => n.kind === 'arkit_vrm_mapper')!;
    const mapperIn = template.edges.find(
      (e) => e.toNodeId === mapper.id && e.toPort === 'arkit'
    )!;
    expect(into('arkit')).toMatchObject({
      fromNodeId: mapperIn.fromNodeId,
      fromPort: mapperIn.fromPort,
    });
    expect(into('trigger')?.fromNodeId).toBe(mapperIn.fromNodeId);
    expect(into('nodeId')).toBeDefined();
    expect(into('behaviorId')).toBeDefined();
  });
});
