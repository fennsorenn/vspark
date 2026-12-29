/** Upgrades applied to saved graph descriptors when they load.
 *  Re-exported from `signal.ts`. */
import type { GraphDescriptor, GraphNodeDescriptor } from './descriptor.js';

/** Nodes that hook into a scene node's stream (an interceptor chain or the
 *  raw ARKit tap). They take the scene node as their `node` input. */
export const SCENE_TAP_NODE_KINDS: readonly string[] = [
  'on_pose_broadcast',
  'on_blendshapes_broadcast',
  'on_arkit_shapes',
];

/**
 * A graph saved before these nodes took their scene node as an input (they
 * used to be told it implicitly, user decision 2026-12-22: no node knows
 * where it lives) gets This Entity wired into each unwired `node` input —
 * reusing the graph's This Entity, or adding one beside the first tap.
 * For graphs owned by a scene node or a behavior, where This Entity is a
 * scene node. Returns `d` itself when there is nothing to wire.
 */
export function wireSceneTapTargets(d: GraphDescriptor): GraphDescriptor {
  const taps = d.nodes.filter(
    (n) =>
      SCENE_TAP_NODE_KINDS.includes(n.kind) &&
      !d.edges.some((e) => e.toNodeId === n.id && e.toPort === 'node')
  );
  if (taps.length === 0) return d;
  const nodes = [...d.nodes];
  const from = contextNode(nodes, 'scene_entity', taps[0].position);
  return {
    ...d,
    nodes,
    edges: [
      ...d.edges,
      ...taps.map((t) => ({
        fromNodeId: from,
        fromPort: 'nodeId',
        toNodeId: t.id,
        toPort: 'node',
        kind: 'value' as const,
      })),
    ],
  };
}

/** The id of the graph's context node of `kind` (This Entity, This
 *  Behavior), adding one left of `near` to `nodes` when there is none. */
function contextNode(
  nodes: GraphNodeDescriptor[],
  kind: string,
  near: { x: number; y: number }
): string {
  const found = nodes.find((n) => n.kind === kind);
  if (found) return found.id;
  let id = kind;
  for (let i = 2; nodes.some((n) => n.id === id); i++) id = `${kind}_${i}`;
  nodes.push({ id, kind, position: { x: near.x - 240, y: near.y } });
  return id;
}

/** Node kinds that listen on a UDP port themselves (since 2026-12-22). */
export const MOCAP_SOURCE_NODE_KINDS: readonly string[] = [
  'vmc_packet_source',
  'ifacialmocap_packet_source',
];

/**
 * A graph saved while its receiver behavior listened for the mocap source
 * node (user decision 2026-12-22: the port goes through the graph; no node
 * knows the behavior it runs in) gets what the node now needs wired:
 * - This Entity into an unwired `node` input (the avatar whose tracking
 *   grace period applies);
 * - in a behavior's graph (`ownerKind` 'behavior'), a Tracking Status node
 *   fed by the source and This Behavior, when the source's `status` is
 *   unwired — the behavior's connection dot and tracking state;
 * - the VMC source's `host` input is gone: edges into it, and a settings node
 *   left with no edges by that, are dropped.
 * Returns `d` itself when there is nothing to change.
 */
export function wireMocapSources(
  d: GraphDescriptor,
  ownerKind: string
): GraphDescriptor {
  const sources = d.nodes.filter((n) =>
    MOCAP_SOURCE_NODE_KINDS.includes(n.kind)
  );
  if (sources.length === 0) return d;
  const vmcIds = new Set(
    sources.filter((n) => n.kind === 'vmc_packet_source').map((n) => n.id)
  );
  let edges = d.edges.filter(
    (e) => !(vmcIds.has(e.toNodeId) && e.toPort === 'host')
  );
  // A node that fed only `host` (the template's host setting) goes with it.
  let nodes = d.nodes.filter(
    (n) =>
      !d.edges.some(
        (e) =>
          e.fromNodeId === n.id && vmcIds.has(e.toNodeId) && e.toPort === 'host'
      ) || edges.some((e) => e.fromNodeId === n.id || e.toNodeId === n.id)
  );
  let changed = edges.length !== d.edges.length;
  const add = (
    fromNodeId: string,
    fromPort: string,
    toNodeId: string,
    toPort: string,
    kind?: 'value'
  ) => {
    edges.push({
      fromNodeId,
      fromPort,
      toNodeId,
      toPort,
      ...(kind ? { kind } : {}),
    });
    changed = true;
  };
  nodes = [...nodes];
  edges = [...edges];
  for (const src of sources) {
    if (!edges.some((e) => e.toNodeId === src.id && e.toPort === 'node'))
      add(
        contextNode(nodes, 'scene_entity', src.position),
        'nodeId',
        src.id,
        'node',
        'value'
      );
    if (
      ownerKind !== 'behavior' ||
      edges.some((e) => e.fromNodeId === src.id && e.fromPort === 'status')
    )
      continue;
    let id = `${src.id}_status`;
    for (let i = 2; nodes.some((n) => n.id === id); i++)
      id = `${src.id}_status_${i}`;
    nodes.push({
      id,
      kind: 'tracking_status',
      position: { x: src.position.x + 300, y: src.position.y - 300 },
    });
    add(src.id, 'status', id, 'update');
    for (const p of ['connected', 'tracking', 'remoteAddress'])
      add(src.id, p, id, p, 'value');
    add(
      contextNode(nodes, 'behavior_id', src.position),
      'id',
      id,
      'behaviorId',
      'value'
    );
  }
  return changed ? { ...d, nodes, edges } : d;
}
