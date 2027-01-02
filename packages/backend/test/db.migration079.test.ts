/** Migration 079: stored shares and collab links become grant documents. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { closeDb, getDb, runMigrations } from '../src/db/index.js';
import { oldShareTables } from './helpers/oldShareTables.js';
import m079 from '../src/db/migrations/079_grant_documents.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  oldShareTables();
});
afterEach(() => closeDb());

it('migration 079: one document per share, and no second one for a link', () => {
  const db = getDb();
  db.prepare("INSERT INTO projects (id, name) VALUES ('P', 'Mine')").run();
  for (const [id, kind] of [
    ['S', 'scene'],
    ['T', 'scene'],
    ['lamp', 'light'],
  ])
    db.prepare(
      `INSERT INTO scene_nodes (id, root_scene_node_id, project_id, name, kind)
       VALUES (?, 'S', 'P', ?, ?)`
    ).run(id, `${id}-name`, kind);
  const grant = (...row: unknown[]) =>
    db
      .prepare(
        `INSERT INTO grants (id, grantee, root_rtype, root_id, can_read, can_update, can_create, can_delete)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(...(row as never[]));
  grant('1', 'B', 'scene', 'S', 1, 1, 0, 0); // the link's own row
  grant('2', 'C', 'scene', 'S', 1, 0, 0, 0);
  grant('3', '*', 'scene_node', 'lamp', 1, 1, 1, 1);
  grant('4', 'B', 'scene_node', 'gone', 1, 0, 0, 0);
  grant('5', 'D', 'scene_node', 'lamp', 0, 0, 0, 0); // lets D read nothing
  const link = (scene: string, sounds: number) =>
    db
      .prepare(
        `INSERT INTO collab_scenes (scene_id, peer_id, role, project_id, share_sounds)
         VALUES (?, 'B', 'author', 'P', ?)`
      )
      .run(scene, sounds);
  link('S', 1);
  link('T', 0);

  m079(db as never);

  const rows = (
    db.prepare('SELECT * FROM grants ORDER BY id').all() as Record<
      string,
      string
    >[]
  ).map((r) => ({
    id: r.id,
    to: r.grantee,
    root: `${r.root_rtype}:${r.root_id}`,
    types: (JSON.parse(r.types) as string[]).length > 1 ? 'tree' : r.types,
    rights: Object.entries(JSON.parse(r.rights) as object)
      .filter(([, v]) => v)
      .map(([k]) => k[0])
      .join(''),
    offer: JSON.parse(r.offer ?? 'null'),
  }));
  expect(rows).toEqual([
    {
      id: 'collab-sounds:B:S',
      to: 'B',
      root: 'scene:S',
      types: '["sound_cue"]',
      rights: 'r',
      offer: null,
    },
    {
      id: 'collab:B:S',
      to: 'B',
      root: 'scene:S',
      types: 'tree',
      rights: 'rucd',
      offer: { name: 'S-name', kind: 'scene' },
    },
    {
      id: 'collab:B:T',
      to: 'B',
      root: 'scene:T',
      types: 'tree',
      rights: 'rucd',
      offer: { name: 'T-name', kind: 'scene' },
    },
    {
      id: 'share:*:lamp',
      to: '*',
      root: 'scene_node:lamp',
      types: 'tree',
      rights: 'rucd',
      offer: { name: 'lamp-name', kind: 'object' },
    },
    {
      id: 'share:B:gone',
      to: 'B',
      root: 'scene_node:gone',
      types: 'tree',
      rights: 'r',
      offer: { kind: 'object' },
    },
    {
      id: 'share:C:S',
      to: 'C',
      root: 'scene:S',
      types: 'tree',
      rights: 'r',
      offer: { name: 'S-name', kind: 'scene' },
    },
  ]);
  expect(
    db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'collab_scenes'").get()
  ).toBeFalsy();
});
