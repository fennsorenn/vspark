/**
 * Migration 068: interceptor and ARKit-tap nodes take their scene node as a
 * `node` input. Stored graphs of behaviors and scene nodes get This Entity
 * wired into each unwired one; other graphs stay as they are.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import migrate068 from '../src/db/migrations/068_wire_scene_taps.js';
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
        nodes: { i: { id: 'i', kind: 'on_pose_broadcast', position: at } },
        edges: {},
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

describe('migration 068: scene taps wired from This Entity', () => {
  it('wires behavior and scene-node graphs, leaves the others', () => {
    graph('b', 'behavior');
    graph('n', 'scene_node');
    graph('p', 'project');
    migrate068(getDb());
    for (const id of ['b', 'n']) {
      const d = stored(id);
      expect(d.nodes.map((n) => n.kind).sort()).toEqual([
        'on_pose_broadcast',
        'scene_entity',
      ]);
      expect(d.edges).toEqual([
        expect.objectContaining({
          fromNodeId: 'scene_entity',
          fromPort: 'nodeId',
          toNodeId: 'i',
          toPort: 'node',
        }),
      ]);
    }
    expect(stored('p').edges).toEqual([]);
    // Running it again changes nothing.
    const before = JSON.stringify(stored('b'));
    migrate068(getDb());
    expect(JSON.stringify(stored('b'))).toBe(before);
  });
});
