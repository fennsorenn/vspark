/**
 * The mocap source nodes listen on their port themselves; graphs saved
 * before that get This Entity, a Tracking Status node and no VMC `host`
 * (wireMocapSources).
 */
import { describe, it, expect } from 'vitest';
import { wireMocapSources, type GraphDescriptor } from '../src/signal';

const at = (x: number) => ({ x, y: 10 });
const g = (
  nodes: GraphDescriptor['nodes'],
  edges: GraphDescriptor['edges'] = []
): GraphDescriptor => ({ id: 'g', label: 'g', readonly: false, nodes, edges });
const arrows = (d: GraphDescriptor) =>
  d.edges.map((e) => `${e.fromNodeId}.${e.fromPort}>${e.toNodeId}.${e.toPort}`);

/** The old VMC template's shape: host and port settings into the source. */
const legacyVmc = () =>
  g(
    [
      {
        id: 'cfg_host',
        kind: 'settings',
        position: at(0),
        defaultConfig: { field: 'host' },
      },
      {
        id: 'cfg_port',
        kind: 'settings',
        position: at(0),
        defaultConfig: { field: 'port' },
      },
      { id: 'comp_id', kind: 'behavior_id', position: at(0) },
      { id: 'vmc', kind: 'vmc_packet_source', position: at(300) },
    ],
    [
      {
        fromNodeId: 'cfg_host',
        fromPort: 'value',
        toNodeId: 'vmc',
        toPort: 'host',
        kind: 'value',
      },
      {
        fromNodeId: 'cfg_port',
        fromPort: 'value',
        toNodeId: 'vmc',
        toPort: 'port',
        kind: 'value',
      },
    ]
  );

describe('wireMocapSources', () => {
  it('upgrades a behavior’s legacy VMC graph', () => {
    const out = wireMocapSources(legacyVmc(), 'behavior');
    expect(out.nodes.map((n) => n.id).sort()).toEqual([
      'cfg_port',
      'comp_id',
      'scene_entity',
      'vmc',
      'vmc_status',
    ]);
    expect(arrows(out).sort()).toEqual(
      [
        'cfg_port.value>vmc.port',
        'scene_entity.nodeId>vmc.node',
        'vmc.status>vmc_status.update',
        'vmc.connected>vmc_status.connected',
        'vmc.tracking>vmc_status.tracking',
        'vmc.remoteAddress>vmc_status.remoteAddress',
        'comp_id.id>vmc_status.behaviorId',
      ].sort()
    );
    // The trigger is an event edge; the rest are value edges.
    expect(out.edges.find((e) => e.toPort === 'update')!.kind).toBeUndefined();
    expect(out.nodes.find((n) => n.id === 'vmc_status')!.kind).toBe(
      'tracking_status'
    );
  });

  it('keeps a host setting that still feeds something else', () => {
    const d = legacyVmc();
    d.nodes.push({ id: 'log', kind: 'log', position: at(0) });
    d.edges.push({
      fromNodeId: 'cfg_host',
      fromPort: 'value',
      toNodeId: 'log',
      toPort: 'value',
      kind: 'value',
    });
    const out = wireMocapSources(d, 'behavior');
    expect(out.nodes.some((n) => n.id === 'cfg_host')).toBe(true);
    expect(arrows(out)).not.toContain('cfg_host.value>vmc.host');
  });

  it('adds no Tracking Status outside a behavior’s graph', () => {
    const out = wireMocapSources(legacyVmc(), 'scene_node');
    expect(out.nodes.some((n) => n.kind === 'tracking_status')).toBe(false);
    expect(arrows(out)).toContain('scene_entity.nodeId>vmc.node');
  });

  it('adds This Behavior when the graph has none, and the iFacialMocap source too', () => {
    const out = wireMocapSources(
      g([{ id: 'ifm', kind: 'ifacialmocap_packet_source', position: at(500) }]),
      'behavior'
    );
    expect(out.nodes.map((n) => n.kind).sort()).toEqual([
      'behavior_id',
      'ifacialmocap_packet_source',
      'scene_entity',
      'tracking_status',
    ]);
    expect(arrows(out)).toContain('behavior_id.id>ifm_status.behaviorId');
  });

  it('is done once: an upgraded graph comes back as it is', () => {
    const once = wireMocapSources(legacyVmc(), 'behavior');
    expect(wireMocapSources(once, 'behavior')).toBe(once);
  });

  it('returns a graph without mocap sources as it is', () => {
    const d = g([{ id: 'x', kind: 'math', position: at(0) }]);
    expect(wireMocapSources(d, 'behavior')).toBe(d);
  });
});
