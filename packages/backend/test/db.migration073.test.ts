/**
 * Migration 073: stored grants become (grantee, root node, rights). Share
 * grants on a scene-node subtree keep their ids and rights, a '*' grantee
 * (share with everyone) included; shapes the share code never wrote ('*'
 * type or id, one node only, path-prefixed) are dropped.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import sql030 from '../src/db/migrations/030_grants.js';
import sql073 from '../src/db/migrations/073_grants_rooted.js';

// Seed the grants table in its pre-073 (030) shape, then run 073 on it.
beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  getDb().exec('DROP TABLE IF EXISTS grants');
  getDb().exec(sql030);
});
afterEach(() => closeDb());

const old = (
  id: string,
  grantee: string,
  entityRtype: string,
  entityId: string,
  opts: {
    desc?: number;
    path?: string;
    rucd?: [number, number, number, number];
  } = {}
) => {
  const [r, u, c, d] = opts.rucd ?? [1, 0, 0, 0];
  getDb()
    .prepare(
      `INSERT INTO grants (id, grantee, entity_rtype, entity_id, include_descendants,
         path_prefix, can_read, can_update, can_create, can_delete, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-01-02 03:04:05')`
    )
    .run(
      id,
      grantee,
      entityRtype,
      entityId,
      opts.desc ?? 1,
      opts.path ?? '',
      r,
      u,
      c,
      d
    );
};

describe('migration 073: grants rooted at a node', () => {
  it("keeps subtree share rows (a '*' grantee too) with their ids and rights, drops impossible shapes", () => {
    // A scene share (072 left it read + update) and an object share with canWrite.
    old('g-scene', 'peerB', 'scene_node', 'scene1', { rucd: [1, 1, 0, 0] });
    old('g-object', 'peerB', 'scene_node', 'obj1', { rucd: [1, 1, 1, 1] });
    // A share with everyone connected.
    old('g-star-grantee', '*', 'scene_node', 'obj2');
    // Shapes no share code wrote.
    old('g-star-id', 'peerB', 'scene_node', '*');
    old('g-star-type', 'peerB', '*', 'obj3');
    old('g-one-node', 'peerB', 'scene_node', 'obj4', { desc: 0 });
    old('g-path', 'peerB', 'scene_node', 'obj5', { path: 'name' });

    getDb().exec(sql073);

    const rows = getDb()
      .prepare(
        `SELECT id, grantee, root_rtype, root_id, can_read, can_update, can_create,
                can_delete, created_at
           FROM grants ORDER BY id`
      )
      .all();
    expect(rows).toEqual([
      {
        id: 'g-object',
        grantee: 'peerB',
        root_rtype: 'scene_node',
        root_id: 'obj1',
        can_read: 1,
        can_update: 1,
        can_create: 1,
        can_delete: 1,
        created_at: '2026-01-02 03:04:05',
      },
      {
        id: 'g-scene',
        grantee: 'peerB',
        root_rtype: 'scene_node',
        root_id: 'scene1',
        can_read: 1,
        can_update: 1,
        can_create: 0,
        can_delete: 0,
        created_at: '2026-01-02 03:04:05',
      },
      {
        id: 'g-star-grantee',
        grantee: '*',
        root_rtype: 'scene_node',
        root_id: 'obj2',
        can_read: 1,
        can_update: 0,
        can_create: 0,
        can_delete: 0,
        created_at: '2026-01-02 03:04:05',
      },
    ]);
  });

  it('the new table is unique on (grantee, root) and keeps the grantee index', () => {
    getDb().exec(sql073);
    const insert = () =>
      getDb()
        .prepare(
          `INSERT INTO grants (id, grantee, root_rtype, root_id, can_read)
           VALUES (?, 'peerB', 'scene_node', 'n1', 1)`
        )
        .run(`id-${Math.random()}`);
    insert();
    expect(insert).toThrow();
    const idx = getDb()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_grants_grantee'"
      )
      .all();
    expect(idx).toHaveLength(1);
  });
});
