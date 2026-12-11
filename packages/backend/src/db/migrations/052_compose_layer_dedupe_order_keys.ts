// 052_compose_layer_dedupe_order_keys: give every compose-layer sibling group
// distinct order keys again.
//
// Why: the editor sorted order keys with `localeCompare`, which folds case, so
// "the last sibling" was not the one with the largest key. With siblings 'V'
// and 'k' it appended after 'V' and minted 'k' a second time. Two siblings with
// the same key still have a total order (the id breaks the tie), but nothing
// can be placed BETWEEN them — `keyBetween` throws, and a drag onto that gap
// silently did nothing.
//
// Only groups that contain a duplicate are touched. Their new keys keep the
// order the fixed editor paints them in — (order_key, id) in byte order, which
// is SQLite's BINARY collation — so nothing visibly moves.
//
// Groups are (project_id, root_compose_scene_id, parent_id); the project's
// compose scenes themselves are the group with both ids null.
import { keysBetween } from '@vspark/shared/fracIndex';

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}

export default function run(db: Db): void {
  const dupGroups = db
    .prepare(
      `SELECT project_id AS p, root_compose_scene_id AS r, parent_id AS pa
         FROM compose_layers
        GROUP BY project_id, root_compose_scene_id, parent_id, order_key
       HAVING COUNT(*) > 1`
    )
    .all() as unknown as { p: string; r: string | null; pa: string | null }[];
  const seen = new Set<string>();
  for (const g of dupGroups) {
    const key = JSON.stringify([g.p, g.r, g.pa]);
    if (seen.has(key)) continue;
    seen.add(key);
    const rows = db
      .prepare(
        `SELECT id FROM compose_layers
          WHERE project_id = ? AND root_compose_scene_id IS ? AND parent_id IS ?
          ORDER BY order_key ASC, id ASC`
      )
      .all(g.p, g.r, g.pa) as unknown as { id: string }[];
    const keys = keysBetween(null, null, rows.length);
    rows.forEach((row, i) =>
      db
        .prepare('UPDATE compose_layers SET order_key = ? WHERE id = ?')
        .run(keys[i], row.id)
    );
  }
}
