// 080_sibling_order: the mesh keeps the order of siblings
// (dev-notes/plans/mesh-0.4-implementation.md, decision 3).
//
// `compose_layers.order_key`, `themes.sort_key` and `looks.sort_key` held a
// fractional key each app type made for itself, `behaviors.sort_order` a number.
// They now hold the mesh's own order key, which counts among ALL children of a
// parent: a project's compose scenes and its themes are one list. So every list
// gets new keys here, in the order it has now (equal and missing keys too, which
// nothing could be placed between); `behaviors.order_key` takes the place of
// `sort_order`.
//
// Re-runnable: new keys from the old order are the same order.
import { keysBetween } from './orderKeys037.js';

interface Db {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}
interface Child {
  parent: string;
  id: string;
  /** Which column of which table takes the key. */
  into: string;
}

export default function run(db: Db): void {
  const rekey = (children: Child[]): void => {
    const lists = new Map<string, Child[]>();
    for (const c of children) {
      const list = lists.get(c.parent);
      if (list) list.push(c);
      else lists.set(c.parent, [c]);
    }
    for (const list of lists.values())
      keysBetween(null, null, list.length).forEach((key, i) =>
        db
          .prepare(`UPDATE ${list[i].into} = ? WHERE id = ?`)
          .run(key, list[i].id)
      );
  };
  /** The rows of `table`, each with its parent, in their present order. */
  const rows = (
    table: string,
    column: string,
    parent: string,
    order: string
  ): Child[] =>
    db
      .prepare(`SELECT ${parent} AS parent, id FROM ${table} ORDER BY ${order}`)
      .all()
      .map((r) => ({
        parent: r.parent as string,
        id: r.id as string,
        into: `${table} SET ${column}`,
      }));

  rekey([
    ...rows(
      'compose_layers',
      'order_key',
      'COALESCE(parent_id, root_compose_scene_id, project_id)',
      'order_key, id'
    ),
    ...rows('themes', 'sort_key', 'project_id', 'sort_key, id'),
  ]);
  rekey(rows('looks', 'sort_key', 'theme_id', 'sort_key, id'));

  const columns = db
    .prepare('PRAGMA table_info(behaviors)')
    .all()
    .map((c) => c.name);
  if (!columns.includes('order_key'))
    db.exec(
      "ALTER TABLE behaviors ADD COLUMN order_key TEXT NOT NULL DEFAULT ''"
    );
  if (columns.includes('sort_order')) {
    rekey(rows('behaviors', 'order_key', 'node_id', 'sort_order, rowid'));
    db.exec('ALTER TABLE behaviors DROP COLUMN sort_order');
  }
}
