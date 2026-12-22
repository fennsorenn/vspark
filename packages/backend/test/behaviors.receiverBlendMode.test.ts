/**
 * The VMC / iFacialMocap "Blend" setting (`config.blendMode`) reaches
 * pose_broadcast's animationBlendMode port through a settings node in the
 * receiver templates, so the bus gets the chosen mode instead of the
 * port's 'override' fallback.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  mkEvent,
  NormalizedPose,
  Quaternion,
  type GraphDescriptor,
} from '@vspark/shared/signal';
import { buildGraph } from './helpers/nodeHarness.js';
import { broadcastBus } from '../src/broadcast/bus.js';
import {
  VMC_PIPELINE_TEMPLATE,
  VMC_2D_PIPELINE_TEMPLATE,
} from '../src/behaviors/vmc_receiver/graph.js';
import { IFACIALMOCAP_PIPELINE_TEMPLATE } from '../src/behaviors/ifacialmocap_receiver/graph.js';

afterEach(() => vi.restoreAllMocks());

/** Run the template's blend wiring alone: the node feeding pose_out's
 *  animationBlendMode, with the behavior's config injected as the running
 *  manager does, then fire the broadcast. Returns the mode the bus got. */
function publishedMode(
  template: Omit<GraphDescriptor, 'id'>,
  config: Record<string, unknown>
): unknown {
  const edge = template.edges.find(
    (e) => e.toNodeId === 'pose_out' && e.toPort === 'animationBlendMode'
  );
  expect(edge).toBeDefined();
  const src = template.nodes.find((n) => n.id === edge!.fromNodeId)!;
  const publish = vi
    .spyOn(broadcastBus, 'publishBones')
    .mockImplementation(() => {});
  const { graph } = buildGraph(
    [
      { id: src.id, kind: src.kind },
      { id: 'pose_out', kind: 'pose_broadcast' },
    ],
    [edge!],
    {
      [src.id]: { ...src.defaultConfig, _settings: config },
      pose_out: {
        nodeId: 'avatar',
        behaviorId: 'b1',
        pose: new NormalizedPose([['head', new Quaternion(0, 0, 0, 1)]]),
      },
    }
  );
  graph.deliverExternal('pose_out', 'trigger', mkEvent(undefined));
  expect(publish).toHaveBeenCalledTimes(1);
  return publish.mock.calls[0][4];
}

describe('receiver Blend setting', () => {
  it.each([
    ['vmc_receiver', VMC_PIPELINE_TEMPLATE],
    ['vmc_receiver (2D)', VMC_2D_PIPELINE_TEMPLATE],
    ['ifacialmocap_receiver', IFACIALMOCAP_PIPELINE_TEMPLATE],
  ])('%s publishes the configured blend mode', (_name, template) => {
    expect(publishedMode(template, { blendMode: 'additive' })).toBe('additive');
    expect(publishedMode(template, { blendMode: 'override' })).toBe('override');
    // No stored choice: the panel's default.
    expect(publishedMode(template, {})).toBe('override');
  });
});
