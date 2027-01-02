/** Migration 081: the storage adapter's tables, and what moves into them. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { jsonStorage } from '@fennsorenn/mesh-storage/json';
import { closeDb, getDb, runMigrations } from '../src/db/index.js';
import { getIdentity, initIdentity } from '../src/multiplayer/identity.js';
import { oldShareTables } from './helpers/oldShareTables.js';
import m079 from '../src/db/migrations/079_grant_documents.js';
import m081 from '../src/db/migrations/081_mesh_docs.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});
afterEach(() => closeDb());

const schema = () =>
  getDb()
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE name LIKE 'mesh_%' ORDER BY name"
    )
    .all();

it('makes the tables the adapter asks for', () => {
  const made = schema();
  const db = getDb();
  for (const t of ['docs', 'mail', 'mail_positions', 'blob_refs'])
    db.exec(`DROP TABLE mesh_${t}`);
  const noDb = { sync: true as const, run: () => {}, query: () => [] };
  for (const sql of jsonStorage(noDb).schema()) db.exec(sql);
  expect(made).toEqual(schema());
});

it('moves shares, cached copies and delete records', () => {
  const db = getDb();
  initIdentity();
  const me = getIdentity().peerId;
  db.exec('DROP TABLE mesh_docs');
  oldShareTables();
  m079(db as never); // grants as documents
  db.prepare(
    `INSERT INTO grants (id, grantee, root_rtype, root_id, types, rights, offer, updated_at)
     VALUES ('share:B:lamp', 'B', 'scene_node', 'lamp', '["scene_node"]', '{"read":true}',
       '{"name":"Lamp"}', '2026-01-02 03:04:05')`
  ).run();
  db.prepare(
    `INSERT INTO mesh_shares (id, home, root_rtype, root_id, types, rights, offer, link)
     VALUES ('share:A:S', 'A', 'scene', 'S', '["scene"]', '{"read":true}', NULL, 'up')`
  ).run();
  const v = { t: 5, c: 1, n: 'A' };
  const cache = (rtype: string, id: string, doc: object, meta: object) =>
    db
      .prepare(
        `INSERT INTO mesh_cache (rtype, id, share_id, doc, meta)
         VALUES (?, ?, 'share:A:S', ?, ?)`
      )
      .run(rtype, id, JSON.stringify({ id, ...doc }), JSON.stringify(meta));
  const parent = { rtype: 'scene', id: 'S' };
  cache('scene', 'S', { name: 'Shared' }, { v });
  cache(
    'scene_node',
    'top',
    { name: 'Top' },
    { v, paths: { name: v }, place: { parent, order: 'a1', v } }
  );
  // Cached by mesh 0.3: its fields say where it sits.
  cache(
    'scene_node',
    'old',
    { name: 'Old', parentId: null, rootSceneNodeId: 'S', projectId: 'P' },
    { v }
  );
  db.prepare(
    `INSERT INTO mesh_tombstones (rtype, id, v_t, v_c, v_n, ancestors, deleted_at)
     VALUES ('scene_node', 'dead', 7, 2, 'x', '["S"]', '1970-01-01 00:00:09')`
  ).run();

  m081(db as never);

  const t = Date.UTC(2026, 0, 2, 3, 4, 5);
  const rows = Object.fromEntries(
    db
      .prepare('SELECT * FROM mesh_docs')
      .all()
      .map((r) => [
        r.id,
        {
          at: `${r.parent_type}:${r.parent_id}:${r.ord}`,
          share: r.share,
          meta: JSON.parse(r.meta as string),
          doc: JSON.parse((r.data as string) ?? 'null'),
          removed: [r.removed_at, r.ancestors],
        },
      ])
  );
  const live = [null, null];
  expect(rows).toEqual({
    'share:B:lamp': {
      at: `home:${me}:`,
      share: null,
      meta: { v: { t, c: 0, n: me }, place: { t, c: 0, n: me } },
      doc: {
        id: 'share:B:lamp',
        issuer: me,
        grantee: 'B',
        root: { rtype: 'scene_node', id: 'lamp' },
        types: ['scene_node'],
        rights: { read: true },
        offer: { name: 'Lamp' },
      },
      removed: live,
    },
    'share:A:S': {
      at: `home:${me}:`,
      share: null,
      meta: expect.any(Object),
      doc: {
        id: 'share:A:S',
        holder: me,
        home: 'A',
        root: parent,
        types: ['scene'],
        rights: { read: true },
        grants: [],
        link: 'up',
      },
      removed: live,
    },
    S: {
      at: 'null:null:',
      share: 'share:A:S',
      meta: { v },
      doc: { id: 'S', name: 'Shared' },
      removed: live,
    },
    top: {
      at: 'scene:S:a1',
      share: 'share:A:S',
      meta: { v, paths: { name: v }, place: v },
      doc: { id: 'top', name: 'Top' },
      removed: live,
    },
    old: {
      at: 'scene:S:',
      share: 'share:A:S',
      meta: { v },
      doc: { id: 'old', name: 'Old' },
      removed: live,
    },
    dead: {
      at: 'null:null:',
      share: null,
      meta: { v: { t: 7, c: 2, n: 'x' } },
      doc: null,
      removed: [9000, '["S"]'],
    },
  });
  expect(
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE name IN ('grants', 'mesh_shares', 'mesh_cache', 'mesh_tombstones')"
      )
      .all()
  ).toEqual([]);
});
