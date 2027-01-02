/** Migration 078: what names a scene by mesh type names the type `scene`. */
import { it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import { oldShareTables } from './helpers/oldShareTables.js';
import m078 from '../src/db/migrations/078_scene_type.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  oldShareTables();
});
afterEach(() => closeDb());

const share = (id: string, root: string, kind: string) =>
  getDb()
    .prepare(
      `INSERT INTO mesh_shares (id, home, root_rtype, root_id, types, rights, grants, offer)
       VALUES (?, 'A', 'scene_node', ?, '["scene_node","behavior"]', '{}', ?, ?)`
    )
    .run(
      id,
      root,
      JSON.stringify([
        {
          id: 'g',
          root: { rtype: 'scene_node', id: root },
          types: ['scene_node', 'behavior'],
        },
      ]),
      JSON.stringify({ name: 'N', kind })
    );
const cache = (id: string, doc: object, parent?: object) =>
  getDb()
    .prepare(
      `INSERT INTO mesh_cache (rtype, id, share_id, doc, meta)
       VALUES ('scene_node', ?, 'sh', ?, ?)`
    )
    .run(
      id,
      JSON.stringify({ id, ...doc }),
      JSON.stringify({
        v: { t: 1, c: 0, n: 'A' },
        ...(parent ? { place: { parent, order: '' } } : {}),
      })
    );

it('migration 078: scenes get their own type, nodes and objects keep theirs', () => {
  const db = getDb();
  db.prepare("INSERT INTO projects (id, name) VALUES ('P', 'Mine')").run();
  for (const [id, kind] of [
    ['mine', 'scene'],
    ['lamp', 'light'],
  ])
    db.prepare(
      `INSERT INTO scene_nodes (id, root_scene_node_id, project_id, name, kind)
       VALUES (?, 'mine', 'P', ?, ?)`
    ).run(id, id, kind);
  for (const id of ['mine', 'lamp'])
    db.prepare(
      `INSERT INTO grants (id, grantee, root_rtype, root_id, can_read, can_update, can_create, can_delete)
       VALUES (?, 'B', 'scene_node', ?, 1, 0, 0, 0)`
    ).run('g-' + id, id);
  share('sh', 'S', 'scene');
  share('ob', 'O', 'object');
  const node = (id: string) => ({ rtype: 'scene_node', id });
  cache('S', { kind: 'scene', name: 'Shared' });
  cache('top', { kind: 'group' }, node('S'));
  cache('deep', { kind: 'light' }, node('top'));
  cache('old', { kind: 'light', rootSceneNodeId: 'S' }); // before mesh 0.4

  m078(db);

  expect(
    db.prepare('SELECT root_id, root_rtype FROM grants ORDER BY root_id').all()
  ).toEqual([
    { root_id: 'lamp', root_rtype: 'scene_node' },
    { root_id: 'mine', root_rtype: 'scene' },
  ]);
  const shares = db.prepare('SELECT * FROM mesh_shares').all() as Record<
    string,
    string
  >[];
  const of = (id: string) => shares.find((s) => s.id === id)!;
  expect(of('sh').root_rtype).toBe('scene');
  expect(JSON.parse(of('sh').grants)).toEqual([
    {
      id: 'g',
      root: { rtype: 'scene', id: 'S' },
      types: ['scene', 'scene_node', 'behavior'],
    },
  ]);
  expect(of('ob').root_rtype).toBe('scene_node');
  expect(JSON.parse(of('ob').grants)[0].root.rtype).toBe('scene_node');
  for (const s of shares)
    expect(JSON.parse(s.types)).toEqual(['scene', 'scene_node', 'behavior']);

  const cached = Object.fromEntries(
    (
      db.prepare('SELECT rtype, id, doc, meta FROM mesh_cache').all() as Record<
        string,
        string
      >[]
    ).map((r) => [
      r.id,
      [r.rtype, JSON.parse(r.doc), JSON.parse(r.meta).place?.parent],
    ])
  );
  expect(cached.S).toEqual(['scene', { id: 'S', name: 'Shared' }, undefined]);
  expect(cached.top[2]).toEqual({ rtype: 'scene', id: 'S' });
  expect(cached.deep[2]).toEqual(node('top'));
  expect(cached.old[0]).toBe('scene_node');

  // Again changes nothing.
  const dump = () =>
    JSON.stringify(
      ['grants', 'mesh_shares', 'mesh_cache'].map((t) =>
        db.prepare(`SELECT * FROM ${t}`).all()
      )
    );
  const once = dump();
  m078(db);
  expect(dump()).toBe(once);
});
