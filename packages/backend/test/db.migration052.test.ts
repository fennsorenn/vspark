/**
 * Migration 052 gives a compose-layer sibling group with duplicate order keys
 * distinct keys again, in the order the editor paints them — (order_key, id)
 * in byte order — and leaves groups without duplicates alone. The duplicates
 * came from the editor's case-folding sort (siblings 'V' and 'k': it appended
 * after 'V' and minted a second 'k').
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import migrate052 from '../src/db/migrations/052_compose_layer_dedupe_order_keys.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});
afterEach(() => closeDb());

const layer = (id: string, parent: string | null, key: string) =>
  getDb()
    .prepare(
      `INSERT INTO compose_layers (id, project_id, root_compose_scene_id, parent_id, name, kind, order_key)
       VALUES (?, 'p', 'cs', ?, ?, 'image', ?)`
    )
    .run(id, parent, id, key);
const keysOf = (parent: string | null) =>
  getDb()
    .prepare(
      `SELECT id, order_key AS k FROM compose_layers
        WHERE root_compose_scene_id = 'cs' AND parent_id IS ?
        ORDER BY order_key, id`
    )
    .all(parent) as { id: string; k: string }[];

describe('migration 052: distinct compose-layer order keys', () => {
  it('re-keys a group with duplicates in byte order, nothing else', () => {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('p', 'P')").run();
    db.prepare(
      `INSERT INTO compose_layers (id, project_id, root_compose_scene_id, parent_id, name, kind, order_key)
       VALUES ('cs', 'p', NULL, NULL, 'Scene', 'compose_scene', 'V')`
    ).run();
    layer('g', null, 'V');
    layer('a', 'g', 'V');
    layer('c', 'g', 'k');
    layer('b', 'g', 'k');
    layer('top2', null, 'k');

    migrate052(db);

    const kids = keysOf('g');
    // byte order kept: V < k, then id breaks the 'k' tie (b before c)
    expect(kids.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(new Set(kids.map((r) => r.k)).size).toBe(3);
    // untouched group keeps its keys
    expect(keysOf(null)).toEqual([
      { id: 'g', k: 'V' },
      { id: 'top2', k: 'k' },
    ]);
  });
});
