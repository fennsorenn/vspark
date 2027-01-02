import { getDb } from '../../src/db/index.js';
import m030 from '../../src/db/migrations/030_grants.js';
import m031 from '../../src/db/migrations/031_collab_scenes.js';
import m050 from '../../src/db/migrations/050_collab_share_sounds.js';
import m073 from '../../src/db/migrations/073_grants_rooted.js';

/** `grants` and `collab_scenes` as migration 079 found them, empty: for tests of
 *  it and of the ones before. */
export function oldShareTables(): void {
  const db = getDb();
  db.exec('DROP TABLE grants');
  for (const sql of [m030, m031, m050, m073]) db.exec(sql);
}
