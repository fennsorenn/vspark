import { getDb } from '../../src/db/index.js';
import m030 from '../../src/db/migrations/030_grants.js';
import m031 from '../../src/db/migrations/031_collab_scenes.js';
import m032 from '../../src/db/migrations/032_mesh_tombstones.js';
import m042 from '../../src/db/migrations/042_mesh_tombstone_ancestors.js';
import m050 from '../../src/db/migrations/050_collab_share_sounds.js';
import m073 from '../../src/db/migrations/073_grants_rooted.js';

/** The tables for what is shared, cached and deleted as migration 079 found them,
 *  empty: for tests of it and of the ones before. (081 dropped them.) */
export function oldShareTables(): void {
  const db = getDb();
  for (const t of ['grants', 'mesh_shares', 'mesh_cache', 'mesh_tombstones'])
    db.exec(`DROP TABLE IF EXISTS ${t}`);
  for (const sql of [m030, m031, m032, m042, m050, m073]) db.exec(sql);
  db.exec(`
    CREATE TABLE mesh_shares (
      id          TEXT PRIMARY KEY,
      home        TEXT NOT NULL,
      root_rtype  TEXT NOT NULL,
      root_id     TEXT NOT NULL,
      types       TEXT NOT NULL,
      rights      TEXT NOT NULL,
      grants      TEXT NOT NULL DEFAULT '[]',
      offer       TEXT,
      link        TEXT NOT NULL DEFAULT 'down',
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE mesh_cache (
      rtype     TEXT NOT NULL,
      id        TEXT NOT NULL,
      share_id  TEXT NOT NULL,
      doc       TEXT NOT NULL,
      meta      TEXT NOT NULL,
      PRIMARY KEY (rtype, id)
    )`);
}
