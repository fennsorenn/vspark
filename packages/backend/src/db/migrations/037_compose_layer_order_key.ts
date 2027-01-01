// 037_compose_layer_order_key: replace the integer scene_order/camera_order
// pair on compose_layers with a single string fractional order key.
//
// Why: integer ordering renumbered EVERY sibling on one drag
// (moveComposeLayer assigned 1..n across the group), which is hostile to
// concurrent editing — two peers reordering the same group each write a full
// renumbering and LWW resolves them into a stack neither asked for. A
// fractional key is generated strictly between the moved layer's new
// neighbours, so a move touches exactly one row and concurrent moves commute.
//
// Ordering is per sibling set, scoped to (root_compose_scene_id, parent_id).
// Sort is plain lexicographic on order_key, tie-broken by id — two peers
// inserting into the same gap can generate the same key, and every peer has to
// break that tie identically.
//
// Backfill walks each sibling group in its CURRENT paint order
// (scene_order ASC = back→front, then camera_order, then id for determinism)
// and hands out evenly-spread keys, so the visible stack is unchanged.
//
// camera_order goes with it: it was only a tie-break within a scene_order slot,
// moveComposeLayer flattened it to 0 on every reorder, and fractional keys make
// ties within a sibling set impossible.
//
// FKs are toggled OFF for the rebuild (node-sqlite3-wasm enables them by
// default, unlike stock SQLite) so dropping the old table doesn't cascade.
//
// Re-runnable: migrations don't run in a transaction, so a run that fails
// midway leaves `order_key` added but the table not rebuilt. "Applied" is
// therefore "scene_order is gone", and every step before the rebuild tolerates
// having run already. Prepared statements are single-use (db/index.ts
// finalizes after each call), so the backfill prepares one per row.
import { keysBetween } from './orderKeys037.js';

interface Db {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}

function hasColumn(db: Db, table: string, column: string): boolean {
  return db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .some((r) => r.name === column);
}

export default function migrate(db: Db): void {
  if (!hasColumn(db, 'compose_layers', 'scene_order')) return; // already applied

  if (!hasColumn(db, 'compose_layers', 'order_key'))
    db.exec('ALTER TABLE compose_layers ADD COLUMN order_key TEXT');

  // --- backfill, one sibling group at a time -------------------------------
  const rows = db
    .prepare(
      `SELECT id, root_compose_scene_id, parent_id
         FROM compose_layers
        ORDER BY scene_order ASC, camera_order ASC, id ASC`
    )
    .all() as {
    id: string;
    root_compose_scene_id: string | null;
    parent_id: string | null;
  }[];

  const groups = new Map<string, string[]>();
  for (const r of rows) {
    // A compose_scene row has both null — those are their own top-level group.
    const key = `${r.root_compose_scene_id ?? ''}${r.parent_id ?? ''}`;
    const g = groups.get(key);
    if (g) g.push(r.id);
    else groups.set(key, [r.id]);
  }

  for (const ids of groups.values()) {
    const keys = keysBetween(null, null, ids.length);
    ids.forEach((id, i) =>
      db
        .prepare('UPDATE compose_layers SET order_key = ? WHERE id = ?')
        .run(keys[i], id)
    );
  }

  // --- rebuild without scene_order / camera_order --------------------------
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec(`
    CREATE TABLE compose_layers_new (
      id                     TEXT PRIMARY KEY,
      project_id             TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      root_compose_scene_id  TEXT REFERENCES compose_layers(id) ON DELETE CASCADE,
      parent_id              TEXT REFERENCES compose_layers(id) ON DELETE CASCADE,
      camera_node_id         TEXT REFERENCES scene_nodes(id) ON DELETE CASCADE,
      name                   TEXT NOT NULL,
      kind                   TEXT NOT NULL,
      asset_id               TEXT REFERENCES asset_files(id) ON DELETE SET NULL,
      config                 TEXT NOT NULL DEFAULT '{}',
      x                      REAL NOT NULL DEFAULT 0,
      y                      REAL NOT NULL DEFAULT 0,
      width                  REAL NOT NULL DEFAULT 320,
      height                 REAL NOT NULL DEFAULT 180,
      rotation               REAL NOT NULL DEFAULT 0,
      anchor_h               TEXT NOT NULL DEFAULT 'left',
      anchor_v               TEXT NOT NULL DEFAULT 'top',
      order_key              TEXT NOT NULL DEFAULT '',
      visible                INTEGER NOT NULL DEFAULT 1,
      created_at             TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at             TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO compose_layers_new
      (id, project_id, root_compose_scene_id, parent_id, camera_node_id, name,
       kind, asset_id, config, x, y, width, height, rotation, anchor_h,
       anchor_v, order_key, visible, created_at, updated_at)
    SELECT
       id, project_id, root_compose_scene_id, parent_id, camera_node_id, name,
       kind, asset_id, config, x, y, width, height, rotation, anchor_h,
       anchor_v, COALESCE(order_key, ''), visible, created_at, updated_at
      FROM compose_layers;
    DROP TABLE compose_layers;
    ALTER TABLE compose_layers_new RENAME TO compose_layers;
    CREATE INDEX IF NOT EXISTS idx_compose_layers_project    ON compose_layers(project_id);
    CREATE INDEX IF NOT EXISTS idx_compose_layers_root_scene ON compose_layers(root_compose_scene_id);
    CREATE INDEX IF NOT EXISTS idx_compose_layers_parent     ON compose_layers(parent_id);
    CREATE INDEX IF NOT EXISTS idx_compose_layers_camera_id  ON compose_layers(camera_node_id);
  `);
  db.exec('PRAGMA foreign_keys = ON');
}
