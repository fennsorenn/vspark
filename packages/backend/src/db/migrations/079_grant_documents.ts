// 079_grant_documents: what this server shares is its mesh `grant` documents
// (mesh/grants.ts; dev-notes/plans/mesh-0.4-implementation.md, decision 13).
//
// `grants` held (grantee, root, rights) rows a mesh grant was made from at every
// start, and `collab_scenes` the collab links, each with a second mesh grant.
// Now `grants` keeps the documents themselves, one per share:
//
// - `collab:<peer>:<scene>` for a collab link (author rows; the `mounted` ones
//   went with migration 076), and `collab-sounds:<peer>:<scene>` while its
//   sounds are on;
// - `share:<peer>:<object>` for every other stored grant that lets its peer
//   read. A link's own row is covered by the link's grant.
//
// The server brings the types and the offered name up to date when it starts.

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined | null;
    run(...params: unknown[]): unknown;
  };
}

/** SCENE_TREE_TYPES as they were. */
const SCENE_TREE = [
  'scene',
  'scene_node',
  'behavior',
  'camera_effect',
  'compose_layer',
  'track_clip',
  'animation_clip',
  'scheduled_animation',
  'clip_playback',
  'logic',
  'runtime_override',
  'spawn',
  'data_field',
  'media_playback',
  'server_status',
  'node_stream',
];

export default function run(db: Db): void {
  const rows = db
    .prepare('SELECT * FROM grants WHERE can_read = 1')
    .all() as unknown as {
    grantee: string;
    root_rtype: string;
    root_id: string;
    can_update: number;
    can_create: number;
    can_delete: number;
  }[];
  const links = db
    .prepare("SELECT * FROM collab_scenes WHERE role = 'author'")
    .all() as unknown as {
    scene_id: string;
    peer_id: string;
    share_sounds: number;
  }[];
  db.prepare('DROP TABLE grants').run();
  db.prepare('DROP TABLE collab_scenes').run();
  db.prepare(
    `CREATE TABLE grants (
       id         TEXT PRIMARY KEY,
       grantee    TEXT NOT NULL,
       root_rtype TEXT NOT NULL,
       root_id    TEXT NOT NULL,
       types      TEXT NOT NULL,
       rights     TEXT NOT NULL,
       offer      TEXT,
       key        TEXT,
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       updated_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`
  ).run();

  const put = (
    kind: string,
    grantee: string,
    root: { rtype: string; id: string },
    types: string[],
    rights: Record<string, boolean>,
    offered = true
  ): void => {
    const name = db
      .prepare('SELECT name FROM scene_nodes WHERE id = ?')
      .get(root.id)?.name;
    const offer = {
      ...(name != null ? { name } : {}),
      kind: root.rtype === 'scene' ? 'scene' : 'object',
    };
    db.prepare(
      `INSERT OR IGNORE INTO grants (id, grantee, root_rtype, root_id, types, rights, offer)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `${kind}:${grantee}:${root.id}`,
      grantee,
      root.rtype,
      root.id,
      JSON.stringify(types),
      JSON.stringify(rights),
      offered ? JSON.stringify(offer) : null
    );
  };

  const linked = new Set<string>();
  for (const l of links) {
    linked.add(`${l.peer_id}:${l.scene_id}`);
    const root = { rtype: 'scene', id: l.scene_id };
    put('collab', l.peer_id, root, SCENE_TREE, {
      read: true,
      update: true,
      create: true,
      delete: true,
    });
    if (l.share_sounds)
      put(
        'collab-sounds',
        l.peer_id,
        root,
        ['sound_cue'],
        { read: true },
        false
      );
  }
  for (const g of rows) {
    if (linked.has(`${g.grantee}:${g.root_id}`)) continue;
    put(
      'share',
      g.grantee,
      { rtype: g.root_rtype, id: g.root_id },
      SCENE_TREE,
      {
        read: true,
        update: g.can_update === 1,
        create: g.can_create === 1,
        delete: g.can_delete === 1,
      }
    );
  }
}
