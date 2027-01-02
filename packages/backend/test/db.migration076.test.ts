/**
 * Migration 076: mounted collab_scenes rows become share rows (mesh_shares)
 * plus mount documents (kind 'scene' scene nodes with components.remoteRef);
 * the cached scenes and the peer-owned projects that held them go, their
 * asset rows move to the mounting project, and compose camera views keep
 * naming a camera that is no longer a row (the foreign key is dropped).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import { oldShareTables } from './helpers/oldShareTables.js';
import m076 from '../src/db/migrations/076_mesh_shares.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  oldShareTables();
});
afterEach(() => closeDb());

const insertNode = (
  id: string,
  root: string,
  project: string,
  kind: string,
  name = id
) =>
  getDb()
    .prepare(
      `INSERT INTO scene_nodes (id, root_scene_node_id, project_id, parent_id, name, kind)
       VALUES (?, ?, ?, NULL, ?, ?)`
    )
    .run(id, root, project, name, kind);

/** The state 076 migrates: a scene S mounted from peer A into our project L,
 *  cached under A's project P (migration 040), plus a scene we author. */
function seed() {
  const db = getDb();
  db.prepare("INSERT INTO projects (id, name) VALUES ('L', 'Mine')").run();
  db.prepare(
    "INSERT INTO projects (id, name, owner_peer_id) VALUES ('P', 'Peer A', 'A')"
  ).run();
  insertNode('S', 'S', 'P', 'scene', 'Shared');
  insertNode('cam', 'S', 'P', 'camera');
  insertNode('ours', 'ours', 'L', 'scene', 'Ours');
  db.prepare(
    `INSERT INTO collab_scenes (scene_id, peer_id, role, project_id)
     VALUES ('S', 'A', 'mounted', 'L'), ('ours', 'B', 'author', 'L')`
  ).run();
  db.prepare(
    `INSERT INTO asset_files (id, project_id, original_name, stored_path, mime_type, size, hash)
     VALUES ('asset', 'P', 'avatar.vrm', '/uploads/_shared/h.vrm', 'model/vrm', 1, 'h')`
  ).run();
  db.prepare(
    `INSERT INTO compose_layers (id, project_id, name, kind, camera_node_id)
     VALUES ('view', 'L', 'Camera view', 'camera', 'cam')`
  ).run();
}

describe('migration 076: share and mount documents', () => {
  it('turns a mounted scene into a share row and a mount of its project', () => {
    seed();
    m076(getDb());
    const db = getDb();
    const share = db.prepare('SELECT * FROM mesh_shares').all() as Record<
      string,
      string
    >[];
    expect(share).toHaveLength(1);
    expect(share[0]).toMatchObject({
      id: 'share:A:S',
      home: 'A',
      root_rtype: 'scene_node',
      root_id: 'S',
      grants: '[]',
      link: 'down',
    });
    expect(JSON.parse(share[0].offer)).toEqual({ name: 'Shared', kind: 'scene' });
    expect(JSON.parse(share[0].rights)).toEqual({
      read: true,
      update: true,
      create: true,
      delete: true,
    });
    expect(JSON.parse(share[0].types)).toContain('scene_node');

    const mounts = db
      .prepare(
        "SELECT * FROM scene_nodes WHERE kind = 'scene' AND project_id = 'L' AND id != 'ours'"
      )
      .all() as Record<string, string>[];
    expect(mounts).toHaveLength(1);
    const m = mounts[0];
    expect(m.root_scene_node_id).toBe(m.id);
    expect(m.parent_id).toBeNull();
    expect(m.name).toBe('Shared');
    expect(JSON.parse(m.components)).toEqual({
      remoteRef: { ownerPeerId: 'A', remoteObjectId: 'S', name: 'Shared' },
    });
  });

  it('drops the cached scene and the peer project, moves its assets, keeps what is ours', () => {
    seed();
    m076(getDb());
    const db = getDb();
    const ids = (sql: string) =>
      (db.prepare(sql).all() as { id: string }[]).map((r) => r.id);
    expect(ids("SELECT id FROM scene_nodes WHERE id IN ('S', 'cam')")).toEqual(
      []
    );
    expect(ids('SELECT id FROM projects ORDER BY id')).toEqual(['L']);
    expect(ids("SELECT id FROM scene_nodes WHERE id = 'ours'")).toEqual([
      'ours',
    ]);
    expect(
      db.prepare("SELECT project_id FROM asset_files WHERE id = 'asset'").get()
    ).toEqual({ project_id: 'L' });
    expect(
      db.prepare('SELECT scene_id, peer_id, role FROM collab_scenes').all()
    ).toEqual([{ scene_id: 'ours', peer_id: 'B', role: 'author' }]);
    // The camera view of the mounted scene still names its camera.
    expect(
      db
        .prepare("SELECT camera_node_id FROM compose_layers WHERE id = 'view'")
        .get()
    ).toEqual({ camera_node_id: 'cam' });
    // mesh_cache exists and is left empty: the cached rows are not copied
    // (the share's subscription fills it once the author is online).
    expect(db.prepare('SELECT * FROM mesh_cache').all()).toEqual([]);
  });

  it('compose camera views no longer need their camera as a row', () => {
    const db = getDb();
    const sql = (
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'compose_layers'"
        )
        .get() as { sql: string }
    ).sql;
    expect(sql).not.toMatch(/camera_node_id\s+TEXT\s+REFERENCES/i);
    expect(
      (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'compose_layers' AND sql IS NOT NULL ORDER BY name"
          )
          .all() as { name: string }[]
      ).map((r) => r.name)
    ).toEqual([
      'idx_compose_layers_camera_id',
      'idx_compose_layers_parent',
      'idx_compose_layers_project',
      'idx_compose_layers_root_scene',
    ]);
    db.prepare("INSERT INTO projects (id, name) VALUES ('L', 'Mine')").run();
    db.prepare(
      `INSERT INTO compose_layers (id, project_id, name, kind, camera_node_id)
       VALUES ('view', 'L', 'Camera view', 'camera', 'remote-camera')`
    ).run();
    // Other keys still hold: the layer goes with its project.
    db.prepare("DELETE FROM projects WHERE id = 'L'").run();
    expect(db.prepare('SELECT id FROM compose_layers').all()).toEqual([]);
  });

  it('rebuilds a compose_layers table that still has the key, keeping its rows and the mounted scene\'s views', () => {
    const db = getDb();
    const current = (
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'compose_layers'"
        )
        .get() as { sql: string }
    ).sql;
    const old = current.replace(
      /camera_node_id(\s+)TEXT/,
      'camera_node_id$1TEXT REFERENCES scene_nodes(id) ON DELETE CASCADE'
    );
    expect(old).not.toBe(current);
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('DROP TABLE compose_layers');
    db.exec(old);
    db.exec('PRAGMA foreign_keys = ON');
    seed();
    m076(db);
    expect(
      db
        .prepare("SELECT id, camera_node_id FROM compose_layers")
        .all()
    ).toEqual([{ id: 'view', camera_node_id: 'cam' }]);
    expect(
      (
        db
          .prepare(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'compose_layers'"
          )
          .get() as { sql: string }
      ).sql
    ).not.toMatch(/camera_node_id\s+TEXT\s+REFERENCES/i);
  });

  it('runs again without change (no mounted rows left)', () => {
    seed();
    m076(getDb());
    const before = getDb().prepare('SELECT id FROM scene_nodes ORDER BY id').all();
    m076(getDb());
    expect(getDb().prepare('SELECT id FROM scene_nodes ORDER BY id').all()).toEqual(
      before
    );
  });
});
