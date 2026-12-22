/**
 * Migration 069: the mocap source nodes listen on their port themselves.
 * Stored behavior graphs get This Entity, a Tracking Status node and lose
 * the VMC `host` input; other graphs stay as they are.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import migrate069 from '../src/db/migrations/069_wire_mocap_sources.js';
import { toGraphDescriptor } from '@vspark/shared/signal';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});
afterEach(() => closeDb());

const at = { x: 0, y: 0 };
const graph = (id: string, ownerKind: string) =>
  getDb()
    .prepare(
      `INSERT INTO logic (id, owner_kind, owner_id, name, descriptor) VALUES (?, ?, 'o', ?, ?)`
    )
    .run(
      id,
      ownerKind,
      id,
      JSON.stringify({
        id,
        label: id,
        readonly: false,
        nodes: {
          h: {
            id: 'h',
            kind: 'settings',
            position: at,
            defaultConfig: { field: 'host' },
          },
          vmc: { id: 'vmc', kind: 'vmc_packet_source', position: at },
        },
        edges: {
          e1: {
            fromNodeId: 'h',
            fromPort: 'value',
            toNodeId: 'vmc',
            toPort: 'host',
            kind: 'value',
          },
        },
      })
    );
const stored = (id: string) =>
  toGraphDescriptor(
    JSON.parse(
      (
        getDb()
          .prepare('SELECT descriptor FROM logic WHERE id = ?')
          .get(id) as {
          descriptor: string;
        }
      ).descriptor
    )
  );

describe('migration 069: mocap sources wired', () => {
  it('upgrades behavior graphs, wires scene-node graphs, leaves the others', () => {
    graph('b', 'behavior');
    graph('n', 'scene_node');
    graph('p', 'project');
    migrate069(getDb());
    expect(
      stored('b')
        .nodes.map((n) => n.kind)
        .sort()
    ).toEqual([
      'behavior_id',
      'scene_entity',
      'tracking_status',
      'vmc_packet_source',
    ]);
    expect(
      stored('n')
        .nodes.map((n) => n.kind)
        .sort()
    ).toEqual(['scene_entity', 'vmc_packet_source']);
    expect(
      stored('p')
        .nodes.map((n) => n.kind)
        .sort()
    ).toEqual(['settings', 'vmc_packet_source']);
  });

  it('is idempotent', () => {
    graph('b', 'behavior');
    migrate069(getDb());
    const once = stored('b');
    migrate069(getDb());
    expect(stored('b')).toEqual(once);
  });
});
