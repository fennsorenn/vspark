/**
 * Scene-tap nodes take their scene node as a `node` input; graphs saved
 * before that get This Entity wired in (wireSceneTapTargets).
 */
import { describe, it, expect } from 'vitest';
import { wireSceneTapTargets, type GraphDescriptor } from '../src/signal';

const at = (x: number) => ({ x, y: 10 });
const g = (
  nodes: GraphDescriptor['nodes'],
  edges: GraphDescriptor['edges'] = []
): GraphDescriptor => ({ id: 'g', label: 'g', readonly: false, nodes, edges });

describe('wireSceneTapTargets', () => {
  it('reuses the graph’s This Entity for every unwired tap', () => {
    const d = g([
      { id: 'e', kind: 'scene_entity', position: at(0) },
      { id: 'a', kind: 'on_arkit_shapes', position: at(100) },
      { id: 'b', kind: 'on_blendshapes_broadcast', position: at(200) },
      { id: 'x', kind: 'math', position: at(300) },
    ]);
    const out = wireSceneTapTargets(d);
    expect(out.nodes).toHaveLength(4);
    expect(
      out.edges.map((e) => `${e.fromNodeId}>${e.toNodeId}.${e.toPort}`)
    ).toEqual(['e>a.node', 'e>b.node']);
    expect(out.edges[0].kind).toBe('value');
  });

  it('adds a This Entity beside the first tap, with a free id', () => {
    const out = wireSceneTapTargets(
      g([
        { id: 'scene_entity', kind: 'math', position: at(0) },
        { id: 'p', kind: 'on_pose_broadcast', position: at(500) },
      ])
    );
    const added = out.nodes.find((n) => n.kind === 'scene_entity')!;
    expect(added).toEqual({
      id: 'scene_entity_2',
      kind: 'scene_entity',
      position: { x: 260, y: 10 },
    });
    expect(out.edges[0].fromNodeId).toBe('scene_entity_2');
  });

  it('leaves a graph with nothing to wire as it is', () => {
    const wired = g(
      [
        { id: 'e', kind: 'scene_entity', position: at(0) },
        { id: 'p', kind: 'on_pose_broadcast', position: at(1) },
      ],
      [{ fromNodeId: 'other', fromPort: 'id', toNodeId: 'p', toPort: 'node' }]
    );
    expect(wireSceneTapTargets(wired)).toBe(wired);
    const none = g([{ id: 'm', kind: 'math', position: at(0) }]);
    expect(wireSceneTapTargets(none)).toBe(none);
  });
});
