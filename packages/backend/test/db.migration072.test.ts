/**
 * Migration 072: a stored scene share no longer lets its grantee delete the
 * scene (audit P#1, decided 2026-12-22). Shares of scene roots lose create +
 * delete and keep read + update; shares of other objects are unchanged.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import sql030 from '../src/db/migrations/030_grants.js';
import sql072 from '../src/db/migrations/072_collab_scene_root_rights.js';

// 072 runs on the grants table as it was before 073 rebuilt it: after the
// full run, the table is put back to its 030 shape.
beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  getDb().exec('DROP TABLE IF EXISTS grants');
  getDb().exec(sql030);
});
afterEach(() => closeDb());

const node = (id: string, kind: string, root: string) =>
  getDb()
    .prepare(
      `INSERT INTO scene_nodes (id, root_scene_node_id, project_id, parent_id, name, kind, properties)
       VALUES (?, ?, 'p', NULL, ?, ?, '{}')`
    )
    .run(id, root, id, kind);
const share = (entityId: string) =>
  getDb()
    .prepare(
      `INSERT INTO grants (id, grantee, entity_rtype, entity_id, include_descendants,
         path_prefix, can_read, can_update, can_create, can_delete)
       VALUES (?, 'peer', 'scene_node', ?, 1, '', 1, 1, 1, 1)`
    )
    .run(`g-${entityId}`, entityId);
const rights = (entityId: string) =>
  getDb()
    .prepare(
      `SELECT can_read, can_update, can_create, can_delete FROM grants WHERE entity_id = ?`
    )
    .get(entityId);

describe('migration 072: scene shares do not delete the scene', () => {
  it('narrows a scene root share to read + update; leaves object shares', () => {
    getDb()
      .prepare(
        `INSERT INTO projects (id, name, created_at, updated_at)
         VALUES ('p', 'P', datetime('now'), datetime('now'))`
      )
      .run();
    getDb().exec('PRAGMA foreign_keys = OFF');
    node('scene', 'scene', 'scene');
    node('avatar', 'vrm', 'scene');
    getDb().exec('PRAGMA foreign_keys = ON');
    share('scene');
    share('avatar');

    getDb().exec(sql072);

    expect(rights('scene')).toEqual({
      can_read: 1,
      can_update: 1,
      can_create: 0,
      can_delete: 0,
    });
    expect(rights('avatar')).toEqual({
      can_read: 1,
      can_update: 1,
      can_create: 1,
      can_delete: 1,
    });
  });
});
