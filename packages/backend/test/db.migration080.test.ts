/** Migration 080: the lists the mesh orders get its keys, in the order they had. */
import { it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import m080 from '../src/db/migrations/080_sibling_order.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  getDb().prepare("INSERT INTO projects (id, name) VALUES ('p', 'P')").run();
});
afterEach(() => closeDb());

const layer = (
  id: string,
  scene: string | null,
  up: string | null,
  k: string
) =>
  getDb()
    .prepare(
      `INSERT INTO compose_layers (id, project_id, root_compose_scene_id, parent_id, name, kind, order_key)
       VALUES (?, 'p', ?, ?, ?, 'group', ?)`
    )
    .run(id, scene, up, id, k);
const theme = (id: string, k: string) =>
  getDb()
    .prepare(
      "INSERT INTO themes (id, project_id, name, sort_key) VALUES (?, 'p', ?, ?)"
    )
    .run(id, id, k);
const keys = (sql: string) =>
  getDb().prepare(sql).all() as unknown as { id: string; k: string }[];
const inOrder = (rows: { id: string; k: string }[]) => {
  const ks = rows.map((r) => r.k);
  expect(ks.every(Boolean)).toBe(true);
  expect(new Set(ks).size).toBe(ks.length);
  return [...rows].sort((a, b) => (a.k < b.k ? -1 : 1)).map((r) => r.id);
};

it('keys every list anew in its order, scenes and themes of a project as one', () => {
  layer('s2', null, null, 'k');
  layer('s1', null, null, 'V');
  theme('t2', 'V');
  theme('t1', '');
  for (const [id, k] of [
    ['c', 'k'],
    ['b', 'k'],
    ['a', 'V'],
  ])
    layer(id, 's1', null, k);
  layer('in', 's1', 'a', '');
  for (const [id, k] of [
    ['l2', 'b'],
    ['l1', ''],
  ])
    getDb()
      .prepare(
        "INSERT INTO looks (id, project_id, theme_id, kind, name, sort_key) VALUES (?, 'p', 't1', 'text', ?, ?)"
      )
      .run(id, id, k);

  m080(getDb() as never);

  const scenes = keys(
    "SELECT id, order_key AS k FROM compose_layers WHERE kind = 'group' AND root_compose_scene_id IS NULL"
  );
  const themes = keys('SELECT id, sort_key AS k FROM themes');
  // One list for the mesh: no key twice.
  const all = inOrder([...scenes, ...themes]);
  expect(all.filter((id) => id.startsWith('s'))).toEqual(['s1', 's2']);
  expect(all.filter((id) => id.startsWith('t'))).toEqual(['t1', 't2']);
  expect(
    inOrder(
      keys(
        "SELECT id, order_key AS k FROM compose_layers WHERE root_compose_scene_id = 's1' AND parent_id IS NULL"
      )
    )
  ).toEqual(['a', 'b', 'c']);
  expect(
    keys("SELECT id, order_key AS k FROM compose_layers WHERE id = 'in'")[0].k
  ).toBeTruthy();
  expect(inOrder(keys('SELECT id, sort_key AS k FROM looks'))).toEqual([
    'l1',
    'l2',
  ]);
});

it("turns behaviors' numbers into keys: by number, then as they were added", () => {
  const db = getDb();
  db.exec('ALTER TABLE behaviors DROP COLUMN order_key');
  db.exec(
    'ALTER TABLE behaviors ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0'
  );
  for (const id of ['n1', 'n2'])
    db.prepare(
      "INSERT INTO scene_nodes (id, root_scene_node_id, project_id, name, kind) VALUES (?, ?, 'p', ?, 'vrm')"
    ).run(id, id, id);
  for (const [id, node, n] of [
    ['z', 'n1', 0],
    ['a', 'n1', 0],
    ['first', 'n1', -1],
    ['other', 'n2', 7],
  ] as const)
    db.prepare(
      "INSERT INTO behaviors (id, node_id, kind, sort_order) VALUES (?, ?, 'breathing', ?)"
    ).run(id, node, n);

  m080(db as never);
  const read = () =>
    keys("SELECT id, order_key AS k FROM behaviors WHERE node_id = 'n1'");
  expect(inOrder(read())).toEqual(['first', 'z', 'a']);
  const columns = (
    db.prepare('PRAGMA table_info(behaviors)').all() as { name: string }[]
  ).map((c) => c.name);
  expect(columns).toContain('order_key');
  expect(columns).not.toContain('sort_order');

  // Run again (a run that broke off later): nothing moves.
  const before = read();
  m080(db as never);
  expect(read()).toEqual(before);
});
