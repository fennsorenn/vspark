// 076_mesh_shares: share documents and mount documents replace mounted
// collab_scenes rows (phase 5 of dev-notes/plans/mesh-home-tree.md, "Cache
// roots and mounts are documents").
//
// 1. `mesh_shares` persists the built-in mesh `share` documents
//    (@fennsorenn/mesh share.ts): one per (remote home, shared root) this server
//    was granted. The mesh writes them from grant delivery; the backend
//    binding (mesh/index.ts) stores them here. `holder` is not stored: it is
//    this server.
//
// 2. Every mounted collab_scenes row (scene S from peer A, mounted into local
//    project L) becomes
//    - a share row `share:A:S` (types SCENE_TREE_TYPES, the collab rights,
//      no grants yet, link 'down'): A's next grant delivery reconciles it, and
//      removes it when A withdrew the share meanwhile;
//    - a mount document: a kind 'scene' scene node of L with
//      components.remoteRef { ownerPeerId: A, remoteObjectId: S, name }.
//      The frontend resolves it to S (*inferred*: scene instances and
//      camera views that name S keep naming S).
//    The cached scene's rows go, and with them the peer-owned projects that
//    held them (migration 040). They are not copied into `mesh_cache` (4.):
//    turning a scene's rows and their dependants into the documents the
//    bindings would produce needs the resource loaders, which read the
//    current schema, not the one this migration runs against (*inferred*
//    fallback of the persisted-cache decision). So right after this upgrade
//    a mounted scene is empty until A is online and the share's
//    subscription fills the cache again; from then on it persists. The asset rows
//    recorded under such a project move to the project the scene was mounted
//    into (*inferred*: the first one, when one author project was mounted
//    into several). The owner_peer_id column stays (dropping it needs a table
//    rebuild); no row sets it any more.
//
// 3. compose_layers.camera_node_id loses its foreign key (*inferred*): a
//    camera view of a mounted scene names a camera that is no longer a row
//    here, so the key would both cascade-delete the existing views in step 2
//    and refuse new ones. The mesh removes the views of a removed camera
//    itself (`removeCameraViewsOf`, mesh/index.ts).
//
// 4. `mesh_cache` persists the cached documents of mounted shares (Decided
//    by the user, 2026-12-23: mounted caches persist, so a mounted scene can
//    be shown while its author is offline). Generic, not domain tables: one
//    row per cached document with its JSON and its stamps, and the share it
//    is cached under. Written by the persistence tap (mesh/index.ts), read
//    back at boot as cached documents; a share's rows go with its cache.
import { randomUUID } from 'crypto';
import { SCENE_TREE_TYPES } from '@vspark/shared/models';
import { shareIdFor } from '@vspark/shared/sync';

interface Db {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
    run(...params: unknown[]): void;
  };
}

const COLLAB_RIGHTS = { read: true, update: true, create: true, delete: true };

/** Rebuild compose_layers without the foreign key on camera_node_id (the
 *  12-step table rebuild; foreign keys off around it). */
function dropCameraNodeForeignKey(db: Db): void {
  const table = db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'compose_layers'"
    )
    .get() as { sql: string } | undefined;
  const re =
    /(camera_node_id\s+TEXT)\s+REFERENCES\s+scene_nodes\s*\(\s*id\s*\)(\s+ON\s+DELETE\s+CASCADE)?/i;
  if (!table || !re.test(table.sql)) return;
  const indexes = (
    db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'compose_layers' AND sql IS NOT NULL"
      )
      .all() as { sql: string }[]
  ).map((r) => r.sql);
  const create = table.sql
    .replace(re, '$1')
    .replace(
      /^CREATE TABLE\s+("?)compose_layers\1/i,
      'CREATE TABLE compose_layers__new'
    );
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec(create);
    db.exec('INSERT INTO compose_layers__new SELECT * FROM compose_layers');
    db.exec('DROP TABLE compose_layers');
    db.exec('ALTER TABLE compose_layers__new RENAME TO compose_layers');
    for (const sql of indexes) db.exec(sql);
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

export default function run(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mesh_shares (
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
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS mesh_cache (
      rtype     TEXT NOT NULL,
      id        TEXT NOT NULL,
      share_id  TEXT NOT NULL,
      doc       TEXT NOT NULL,
      meta      TEXT NOT NULL,
      PRIMARY KEY (rtype, id)
    )
  `);
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_mesh_cache_share ON mesh_cache(share_id)'
  );

  dropCameraNodeForeignKey(db);

  const mounted = db
    .prepare(
      "SELECT scene_id, peer_id, project_id FROM collab_scenes WHERE role = 'mounted'"
    )
    .all() as { scene_id: string; peer_id: string; project_id: string }[];

  /** Author project → the local project its assets move to. */
  const assetTarget = new Map<string, string>();
  for (const m of mounted) {
    const scene = db
      .prepare('SELECT name, project_id FROM scene_nodes WHERE id = ?')
      .get(m.scene_id) as
      | { name: string; project_id: string | null }
      | undefined;
    const name = scene?.name ?? m.scene_id;
    if (
      scene?.project_id &&
      scene.project_id !== m.project_id &&
      !assetTarget.has(scene.project_id)
    )
      assetTarget.set(scene.project_id, m.project_id);

    db.prepare(
      `INSERT INTO mesh_shares (id, home, root_rtype, root_id, types, rights, grants, offer, link)
       VALUES (?, ?, 'scene_node', ?, ?, ?, '[]', ?, 'down')
       ON CONFLICT(id) DO NOTHING`
    ).run(
      shareIdFor(m.peer_id, m.scene_id),
      m.peer_id,
      m.scene_id,
      JSON.stringify(SCENE_TREE_TYPES),
      JSON.stringify(COLLAB_RIGHTS),
      JSON.stringify({ name, kind: 'scene' })
    );

    // The mount needs its project to be one of ours.
    if (
      !db
        .prepare(
          'SELECT 1 FROM projects WHERE id = ? AND owner_peer_id IS NULL'
        )
        .get(m.project_id)
    )
      continue;
    const mountId = randomUUID();
    db.prepare(
      `INSERT INTO scene_nodes
         (id, project_id, root_scene_node_id, parent_id, bone_attachment,
          name, kind, file_path, components, properties, hidden)
       VALUES (?, ?, ?, NULL, NULL, ?, 'scene', NULL, ?, '{}', 0)`
    ).run(
      mountId,
      m.project_id,
      mountId,
      name,
      JSON.stringify({
        remoteRef: {
          ownerPeerId: m.peer_id,
          remoteObjectId: m.scene_id,
          name,
        },
      })
    );
  }

  for (const [authorProject, local] of assetTarget)
    db.prepare(
      'UPDATE asset_files SET project_id = ? WHERE project_id = ?'
    ).run(local, authorProject);

  // The cached scenes go: wherever their rows sit (a peer-owned project, or
  // the local project of a mount made before migration 040).
  for (const m of mounted)
    db.prepare('DELETE FROM scene_nodes WHERE root_scene_node_id = ?').run(
      m.scene_id
    );
  db.prepare("DELETE FROM collab_scenes WHERE role = 'mounted'").run();
  db.prepare('DELETE FROM projects WHERE owner_peer_id IS NOT NULL').run();
}
