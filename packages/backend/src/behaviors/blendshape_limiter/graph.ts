import type { GraphDescriptor } from '@vspark/shared/signal';

/**
 * Expression limits pipeline (blendshape interceptor).
 *
 * Splices into the avatar's blendshape stream:
 *
 *   Intercept Blendshapes → Expression Limits → Send Intercepted Blendshapes
 *
 * The avatar's model overlap table (This Entity → Model Shape Overlap) feeds the
 * emotion overlap rule.
 *
 * The rule set is exposed as a `settings` (Settings) node
 * reading the behavior's `limits` field and wired into the Expression Limits
 * node — so the input is visible on the graph, not pulled from config behind the
 * node's back. The interceptor node joins the behavior's scene node chain at its
 * priority itself (the graph's host), as in the manual calibration behavior.
 *
 * Priority 5 matches the manual-calibration default: the limiter is a corrective
 * pass, so anything a user adds later at a higher priority runs first and the
 * limiter still gets the last word before broadcast.
 */
export const BLENDSHAPE_LIMITER_TEMPLATE: Omit<GraphDescriptor, 'id'> = {
  label: 'Expression Limits',
  readonly: false,
  nodes: [
    {
      id: 'intercept',
      kind: 'on_blendshapes_broadcast',
      position: { x: -300, y: 0 },
      defaultConfig: { priority: 5 },
    },
    {
      id: 'cfg_limits',
      kind: 'settings',
      position: { x: -300, y: 160 },
      defaultConfig: { field: 'limits', defaultValue: {} },
    },
    {
      id: 'entity',
      kind: 'scene_entity',
      position: { x: -300, y: 300 },
    },
    {
      id: 'overlap',
      kind: 'model_shape_overlap',
      position: { x: -60, y: 300 },
    },
    {
      id: 'limits',
      kind: 'blendshape_limits',
      position: { x: 60, y: 0 },
    },
    {
      id: 'send',
      kind: 'blendshapes_interceptor_broadcast',
      position: { x: 420, y: 0 },
    },
  ],
  edges: [
    // The scene node it taps: explicit, from This Entity.
    {
      fromNodeId: 'entity',
      fromPort: 'nodeId',
      toNodeId: 'intercept',
      toPort: 'node',
      kind: 'value',
    },
    // Event: intercept trigger → terminal trigger
    {
      fromNodeId: 'intercept',
      fromPort: 'trigger',
      toNodeId: 'send',
      toPort: 'trigger',
    },
    // Carry the interceptor frame (nodeId + priority) to the terminal
    {
      fromNodeId: 'intercept',
      fromPort: 'frame',
      toNodeId: 'send',
      toPort: 'frame',
      kind: 'value',
    },
    // Blendshapes: intercept → limits → terminal
    {
      fromNodeId: 'intercept',
      fromPort: 'blendshapes',
      toNodeId: 'limits',
      toPort: 'blendshapes',
      kind: 'value',
    },
    // The avatar's model file → its overlap table → limits node
    {
      fromNodeId: 'entity',
      fromPort: 'nodeId',
      toNodeId: 'overlap',
      toPort: 'nodeId',
      kind: 'value',
    },
    {
      fromNodeId: 'overlap',
      fromPort: 'overlap',
      toNodeId: 'limits',
      toPort: 'overlap',
      kind: 'value',
    },
    // Behavior settings: the rule set → limits node
    {
      fromNodeId: 'cfg_limits',
      fromPort: 'value',
      toNodeId: 'limits',
      toPort: 'limits',
      kind: 'value',
    },
    {
      fromNodeId: 'limits',
      fromPort: 'blendshapes',
      toNodeId: 'send',
      toPort: 'blendshapes',
      kind: 'value',
    },
  ],
};

export function makeBlendshapeLimiterGraphDescriptor(
  behaviorId: string
): GraphDescriptor {
  return {
    ...BLENDSHAPE_LIMITER_TEMPLATE,
    id: `blendshape_limiter:${behaviorId}`,
  };
}
