/**
 * Grant store (server side) — the `grants` table DAO + source-side admission.
 *
 * Holds this server's stored share grants and answers
 * `canAccess(requester, target, need)` by evaluating the requester's grants
 * (its own + its server's) against the pure grant model in
 * `@vspark/shared/sync`. The containment (descendants) axis is injected so the
 * store stays agnostic of the concrete tree.
 *
 * A stored row is (grantee, root node, rights); since migration 073 it carries
 * no types. Every stored row is a share grant on a scene subtree, so the DAO
 * gives each one `SCENE_TREE_TYPES`. The mesh mirror of a row has the id
 * `'share:' + row.id` (mesh/shares.ts), so it stays the same across restarts.
 */
import { randomUUID } from 'crypto';
import { getDb } from '../db/index.js';
import { getMeshPeer } from '../mesh/index.js';
import { SCENE_TREE_TYPES } from '@vspark/shared/models';
import {
  evaluateAccess,
  granteeCandidates,
  type IsDescendant,
} from '@vspark/shared/legacyMesh';
import type {
  Grant,
  GrantTarget,
  NodeRef,
  Right,
  Rights,
} from '@fennsorenn/mesh';

interface GrantRow {
  id: string;
  grantee: string;
  root_rtype: string;
  root_id: string;
  can_read: number;
  can_update: number;
  can_create: number;
  can_delete: number;
}

export interface StoredGrantRow {
  id: string;
  grantee: string;
  rootRtype: string;
  rootId: string;
  rights: Rights;
}

function rowRights(r: GrantRow): Rights {
  return {
    read: r.can_read === 1,
    update: r.can_update === 1,
    create: r.can_create === 1,
    delete: r.can_delete === 1,
  };
}

/** The issuer recorded on a stored grant: this server's mesh peer id, or ''
 *  before the mesh is up (the legacy checks never read it). */
function issuer(): string {
  return getMeshPeer()?.id ?? '';
}

function rowToGrant(r: GrantRow): Grant {
  return {
    id: r.id,
    issuer: issuer(),
    grantee: r.grantee,
    root: { rtype: r.root_rtype, id: r.root_id },
    types: SCENE_TREE_TYPES,
    rights: rowRights(r),
  };
}

/** Upsert a grant on (grantee, root): the rights are replaced, the row id is
 *  kept. Returns the row id. */
export function addGrant(g: {
  grantee: string;
  root: NodeRef;
  rights: Rights;
}): string {
  const db = getDb();
  db.prepare(
    `INSERT INTO grants
       (id, grantee, root_rtype, root_id, can_read, can_update, can_create, can_delete)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT (grantee, root_rtype, root_id)
     DO UPDATE SET can_read=excluded.can_read, can_update=excluded.can_update,
                   can_create=excluded.can_create, can_delete=excluded.can_delete`
  ).run(
    randomUUID(),
    g.grantee,
    g.root.rtype,
    g.root.id,
    g.rights.read ? 1 : 0,
    g.rights.update ? 1 : 0,
    g.rights.create ? 1 : 0,
    g.rights.delete ? 1 : 0
  );
  const row = db
    .prepare(
      'SELECT id FROM grants WHERE grantee = ? AND root_rtype = ? AND root_id = ?'
    )
    .get(g.grantee, g.root.rtype, g.root.id) as { id: string };
  return row.id;
}

/** Revoke the grant for a grantee on a root. */
export function removeGrant(grantee: string, root: NodeRef): void {
  getDb()
    .prepare(
      'DELETE FROM grants WHERE grantee = ? AND root_rtype = ? AND root_id = ?'
    )
    .run(grantee, root.rtype, root.id);
}

/** The stored row for a grantee on a root, if any. */
export function storedGrant(
  grantee: string,
  root: NodeRef
): StoredGrantRow | undefined {
  const r = getDb()
    .prepare(
      'SELECT * FROM grants WHERE grantee = ? AND root_rtype = ? AND root_id = ?'
    )
    .get(grantee, root.rtype, root.id) as unknown as GrantRow | undefined;
  return r
    ? {
        id: r.id,
        grantee: r.grantee,
        rootRtype: r.root_rtype,
        rootId: r.root_id,
        rights: rowRights(r),
      }
    : undefined;
}

/** All grants whose grantee covers `requester` (itself / its server). */
export function grantsForRequester(requester: string): Grant[] {
  const cands = granteeCandidates(requester);
  const placeholders = cands.map(() => '?').join(',');
  return (
    getDb()
      .prepare(`SELECT * FROM grants WHERE grantee IN (${placeholders})`)
      .all(...cands) as unknown as GrantRow[]
  ).map(rowToGrant);
}

/** Every grant this server has issued (for the "shared by me" list). */
export function listAllGrants(): Grant[] {
  return (
    getDb().prepare('SELECT * FROM grants').all() as unknown as GrantRow[]
  ).map(rowToGrant);
}

/** All grants rooted at a node (for "who is this shared with" UIs). */
export function grantsForEntity(root: NodeRef): Grant[] {
  return (
    getDb()
      .prepare('SELECT * FROM grants WHERE root_rtype = ? AND root_id = ?')
      .all(root.rtype, root.id) as unknown as GrantRow[]
  ).map(rowToGrant);
}

/** Source-side admission: may `requester` perform `need` on the target?
 *  `isDescendant` resolves the containment (descendants) axis. */
export function canAccess(
  requester: string,
  t: GrantTarget,
  need: Right,
  isDescendant: IsDescendant
): boolean {
  return evaluateAccess(grantsForRequester(requester), t, need, isDescendant);
}
