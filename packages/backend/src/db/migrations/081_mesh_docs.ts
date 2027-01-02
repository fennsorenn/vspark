// 081_mesh_docs: the mesh's storage adapter keeps this server's documents
// (dev-notes/plans/mesh-0.4-implementation.md, decisions 16, 25, 31;
// src/mesh/storage.ts).
//
// Creates its tables, with what `@fennsorenn/mesh-storage` lists as their schema,
// and moves into `mesh_docs`:
//
// - the cached copies of mounted content (`mesh_cache`) and the delete records
//   (`mesh_tombstones`), with their stamps;
// - what we share (`grants`) and what is shared with us (`mesh_shares`): the
//   mesh's own types, kept as JSON from now on.
//
// Our own documents stay in their tables; the server gives each row its entry in
// `mesh_docs` when it starts (`adoptRows`).
import { docOfRow, parentOfRow } from '@vspark/shared/models';

interface Db {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}
interface Ref {
  rtype: string;
  id: string;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS "mesh_docs" (
  id TEXT PRIMARY KEY,
  rtype TEXT NOT NULL,
  parent_type TEXT,
  parent_id TEXT,
  ord TEXT NOT NULL,
  share TEXT,
  meta TEXT NOT NULL,
  data TEXT,
  removed_at INTEGER,
  removed_by TEXT,
  ancestors TEXT
)`,
  'CREATE INDEX IF NOT EXISTS "mesh_docs_parent" ON "mesh_docs" (parent_id, ord)',
  'CREATE INDEX IF NOT EXISTS "mesh_docs_type" ON "mesh_docs" (rtype)',
  'CREATE INDEX IF NOT EXISTS "mesh_docs_share" ON "mesh_docs" (share) WHERE share IS NOT NULL',
  'CREATE INDEX IF NOT EXISTS "mesh_docs_removed" ON "mesh_docs" (removed_by) WHERE removed_by IS NOT NULL',
  `CREATE TABLE IF NOT EXISTS "mesh_mail" (
  box TEXT NOT NULL,
  seq INTEGER NOT NULL,
  mail TEXT NOT NULL,
  PRIMARY KEY (box, seq)
)`,
  `CREATE TABLE IF NOT EXISTS "mesh_mail_positions" (
  box TEXT NOT NULL,
  peer TEXT NOT NULL,
  name TEXT NOT NULL,
  seq INTEGER NOT NULL,
  PRIMARY KEY (box, peer, name)
)`,
  `CREATE TABLE IF NOT EXISTS "mesh_blob_refs" (
  id TEXT PRIMARY KEY,
  rtype TEXT NOT NULL,
  hashes TEXT NOT NULL
)`,
];

export default function run(db: Db): void {
  for (const sql of SCHEMA) db.exec(sql);

  const json = (s: unknown): any => JSON.parse(s as string);
  const put = (d: {
    id: unknown;
    rtype: unknown;
    parent?: Ref | null;
    order?: string;
    share?: unknown;
    meta: object;
    doc?: object;
    removedAt?: number;
    ancestors?: string[];
  }): void =>
    db
      .prepare(
        `INSERT OR IGNORE INTO mesh_docs
           (id, rtype, parent_type, parent_id, ord, share, meta, data, removed_at, ancestors)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.id,
        d.rtype,
        d.parent?.rtype ?? null,
        d.parent?.id ?? null,
        d.order ?? '',
        d.share ?? null,
        JSON.stringify(d.meta),
        d.doc ? JSON.stringify(d.doc) : null,
        d.removedAt ?? null,
        d.ancestors ? JSON.stringify(d.ancestors) : null
      );

  const scenes = new Set(
    db
      .prepare("SELECT id FROM mesh_cache WHERE rtype = 'scene'")
      .all()
      .map((r) => r.id as string)
  );
  for (const r of db.prepare('SELECT * FROM mesh_cache ORDER BY rowid').all()) {
    const { v, paths, place } = json(r.meta) as {
      v: object;
      paths?: object;
      place?: { parent: Ref | null; order: string; v?: object };
    };
    const rtype = r.rtype as string;
    const doc = json(r.doc) as object;
    put({
      id: r.id,
      rtype,
      // (Cached before mesh 0.4: its fields say where it sits.)
      parent: place
        ? place.parent
        : parentOfRow(rtype, doc, (id) => scenes.has(id)),
      order: place?.order,
      share: r.share_id,
      meta: {
        v,
        ...(paths ? { paths } : {}),
        ...(place?.v ? { place: place.v } : {}),
      },
      doc: docOfRow(rtype, doc),
    });
  }

  const home = db
    .prepare('SELECT peer_id FROM server_identity WHERE id = 1')
    .get()?.peer_id as string | undefined;
  if (home !== undefined) {
    const parent = { rtype: 'home', id: home };
    const stamp = (r: Record<string, unknown>) => {
      const v = { t: Number(r.ts) * 1000, c: 0, n: home };
      return { v, place: v };
    };
    for (const r of db
      .prepare("SELECT *, strftime('%s', updated_at) AS ts FROM grants")
      .all())
      put({
        id: r.id,
        rtype: 'grant',
        parent,
        meta: stamp(r),
        doc: {
          id: r.id,
          issuer: home,
          grantee: r.grantee,
          root: { rtype: r.root_rtype, id: r.root_id },
          types: json(r.types),
          rights: json(r.rights),
          ...(r.offer ? { offer: json(r.offer) } : {}),
          ...(r.key ? { key: r.key } : {}),
        },
      });
    for (const r of db
      .prepare("SELECT *, strftime('%s', updated_at) AS ts FROM mesh_shares")
      .all())
      put({
        id: r.id,
        rtype: 'share',
        parent,
        meta: stamp(r),
        doc: {
          id: r.id,
          holder: home,
          home: r.home,
          root: { rtype: r.root_rtype, id: r.root_id },
          types: json(r.types),
          rights: json(r.rights),
          grants: json(r.grants),
          ...(r.offer ? { offer: json(r.offer) } : {}),
          link: r.link,
        },
      });
  }

  for (const r of db
    .prepare("SELECT *, strftime('%s', deleted_at) AS ts FROM mesh_tombstones")
    .all())
    put({
      id: r.id,
      rtype: r.rtype,
      meta: { v: { t: r.v_t, c: r.v_c, n: r.v_n } },
      removedAt: Number(r.ts) * 1000,
      ancestors: r.ancestors ? json(r.ancestors) : [],
    });

  for (const t of ['mesh_cache', 'grants', 'mesh_shares', 'mesh_tombstones'])
    db.exec(`DROP TABLE ${t}`);
}
