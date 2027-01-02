/**
 * Where this server's documents are kept: the mesh's own storage adapter
 * (`@fennsorenn/mesh-storage`) over SQLite, with each type's fields in the table
 * vspark always had for it.
 *
 * - `mesh_docs` (migration 081) has a row per document: where it sits, its
 *   stamps, when it started to mount what it mounts. Also, as JSON, the cached
 *   copies of mounted content, what was removed (a day, for an undo; the fact
 *   alone for 30 days), and the types without a table: shares and grants.
 * - The table of a type (`@stored({ table })`, ./stored.ts) has the fields of our
 *   own documents, written through the row mapping in ../sync/resources.ts. Its
 *   parent columns and order key are for the SQL that reads them, the REST API
 *   and project archives; the mesh reads only `mesh_docs`. A field a document
 *   leaves out comes back from its row as that column's default (mostly null).
 */
import { HOME_RTYPE, type ModelClass, type NodeRef } from '@fennsorenn/mesh';
import {
  typedStorage,
  type OwnMapping,
  type Row,
  type SyncDatabase,
  type SyncStorage,
} from '@fennsorenn/mesh-storage/typed';
import {
  docOfRow,
  orderOfRow,
  parentOfRow,
  rowOfDoc,
} from '@vspark/shared/models';
import { getDb } from '../db/index.js';
import { getResource, type ResourceDescriptor } from '../sync/registry.js';
import '../sync/resources.js'; // side effect: register the descriptors
import {
  type Dto,
  isSceneId,
  type StoredBinding,
  storedPeer,
} from './stored.js';

const database: SyncDatabase = {
  sync: true,
  run: (sql, params) =>
    getDb()
      .prepare(sql)
      .run(...params),
  query: (sql, params) =>
    getDb()
      .prepare(sql)
      .all(...params) as Row[],
};

/** How a type's rows are read and written. */
function rowsOf(rtype: string): Required<ResourceDescriptor> {
  const r = getResource(rtype);
  if (!r?.load || !r.save || !r.remove)
    throw new Error(`no row mapping for '${rtype}' (sync/resources.ts)`);
  return r as Required<ResourceDescriptor>;
}

const mappingOf = (b: StoredBinding): OwnMapping => {
  const { rtype } = b;
  const rows = rowsOf(rtype);
  return {
    model: b.model,
    load: (id) => {
      const row = rows.load(id);
      return row && docOfRow<Dto>(rtype, row as object);
    },
    save: (doc, { parent, order }) => {
      const chain = parent
        ? [parent, ...(storedPeer()?.tree.ancestors(parent.id) ?? [])]
        : [];
      rows.save(rowOfDoc(rtype, doc, chain, order));
    },
    remove: (id) => rows.remove(id),
  };
};

/** The storage of a peer with `models`, for the types in `bindings`. */
export const openStorage = (
  models: readonly ModelClass[],
  bindings: readonly StoredBinding[]
): SyncStorage =>
  typedStorage(database, { models, tables: bindings.map(mappingOf) });

/** A document made from a row. */
export interface Adopted {
  rtype: string;
  id: string;
}

/**
 * Give every row that has no document yet one: rows of a database from before
 * migration 081, and those of an imported project (projectArchive/archive.ts).
 * Its stamp is the row's time. The peer knows them once it loads
 * ({@link openStorage}) or is given them (./index.ts, `takeInRows`).
 */
export function adoptRows(
  bindings: readonly StoredBinding[],
  home: string
): Adopted[] {
  const db = getDb();
  const out: Adopted[] = [];
  db.exec('SAVEPOINT adopt_rows');
  try {
    for (const { rtype, table } of bindings) {
      const columns = (
        db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
      ).map((c) => c.name);
      const time = ['updated_at', 'created_at'].find((c) =>
        columns.includes(c)
      );
      const rows = rowsOf(rtype);
      for (const { id, ts } of db
        .prepare(
          `SELECT id, ${time ? `strftime('%s', ${time})` : '0'} AS ts FROM ${table} t
           WHERE NOT EXISTS (SELECT 1 FROM mesh_docs d
             WHERE d.id = t.id AND d.share IS NULL AND d.removed_at IS NULL)`
        )
        .all() as { id: string; ts: string | number | null }[]) {
        const row = rows.load(id) as object | undefined;
        // (Scenes and nodes share a table.)
        if (!row) continue;
        const parent: NodeRef | null =
          rtype === 'project'
            ? { rtype: HOME_RTYPE, id: home }
            : parentOfRow(rtype, row, isSceneId);
        const v = { t: ts ? Number(ts) * 1000 : 0, c: 0, n: home };
        db.prepare(
          `INSERT OR REPLACE INTO mesh_docs (id, rtype, parent_type, parent_id, ord, meta)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          rtype,
          parent?.rtype ?? null,
          parent?.id ?? null,
          orderOfRow(rtype, row),
          JSON.stringify({ v, place: v })
        );
        out.push({ rtype, id });
      }
    }
    db.exec('RELEASE adopt_rows');
  } catch (e) {
    db.exec('ROLLBACK TO adopt_rows');
    db.exec('RELEASE adopt_rows');
    throw e;
  }
  return out;
}
