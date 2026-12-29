/**
 * Object shares ("place") over the mesh (§9 step D).
 *
 * Owner side: every stored share grant (sync/grants store, the persistent
 * source of truth) is mirrored into the mesh peer's grant store as a grant
 * rooted at the shared object with `SCENE_TREE_TYPES` (nodes plus the
 * behaviors, effects, clips ... below them), so a receiver's one-way
 * subscribe is admitted and snapshot-on-subscribe carries the object's
 * document plane. The mirror's id is `'share:' + row id`, the same across
 * restarts, so a receiving server's `via:` grant keeps naming a live grant.
 * Revoking the stored grant revokes the mirror, which evicts the receiver's
 * incoming subscription (fan-out stops).
 *
 * Each mirror carries an `offer` (the object's name, kind 'scene' for a
 * scene root and 'object' otherwise): the grant is what the receiving
 * server's mesh lists as a share document.
 *
 * Receiver side: the mesh keeps a share document per offer (persisted in
 * mesh_shares: `StoredShare` below),
 * and the placed container (a `remote_object` scene node with
 * components.remoteRef) is a mount document: while it exists the mesh keeps
 * the share subscribed (mesh/mounts.ts). The docs are a cache of the owner's
 * home, fanned out to this server's tabs and persisted in mesh_cache
 * (mesh/index.ts) while a mount points at the share.
 *
 * Streams (pose/preview), asset transfer, Phase-6 writes, and the
 * legacy unshared message stay on the `_share_*` protocol.
 */
import { type MeshPeer, type Rights, SHARE_RTYPE } from '@fennsorenn/mesh';
import { getDb } from '../db/index.js';
import { SCENE_TREE_TYPES } from '@vspark/shared/models';
import { holdPluginNameGrant, releasePluginNameGrant } from './plugins.js';
import { listAllGrants, storedGrant } from '../sync/grants.js';
import { getMeshPeer } from './index.js';
import { stored } from './stored.js';

/** What other homes share with this server (the built-in mesh `share`
 *  document, @fennsorenn/mesh share.ts). The mesh writes them from grant
 *  delivery; tabs read them ("Shared with you"). Every one is kept. */
@stored({ rtype: SHARE_RTYPE, table: 'mesh_shares', clients: { read: true } })
export class StoredShare {
  static persists(): boolean {
    return true;
  }
}

const gids = new Map<string, string>(); // `${grantee}\0${objectId}` → mesh gid

function key(grantee: string, objectId: string): string {
  return `${grantee}\0${objectId}`;
}

/** The mesh id of the mirror of a stored share grant. */
export function shareGrantId(rowId: string): string {
  return `share:${rowId}`;
}

/** Owner: mirror one stored share grant into the mesh, an upsert by id (a
 *  canWrite toggle replaces the mirror's rights). `rowId` is the stored row's
 *  id; it is looked up when not given. */
export function mirrorShareGrant(
  grantee: string,
  objectId: string,
  rights: Rights,
  peer: MeshPeer | null = getMeshPeer(),
  rowId?: string
): void {
  if (!peer) return;
  const root = { rtype: 'scene_node', id: objectId };
  const id = rowId ?? storedGrant(grantee, root)?.id;
  if (!id) return;
  const k = key(grantee, objectId);
  const prior = gids.get(k);
  const gid = shareGrantId(id);
  if (prior && prior !== gid) peer.grants.revoke(prior);
  const row = getDb()
    .prepare('SELECT name, kind FROM scene_nodes WHERE id = ?')
    .get(objectId) as { name: string; kind: string } | undefined;
  gids.set(
    k,
    peer.grants.grant({
      id: gid,
      grantee,
      root,
      types: SCENE_TREE_TYPES,
      rights,
      offer: {
        ...(row ? { name: row.name } : {}),
        kind: row?.kind === 'scene' ? 'scene' : 'object',
      },
    })
  );
  // The peer may lack a plugin the object uses: let it read our plugins' names.
  holdPluginNameGrant(peer, grantee, `share:${objectId}`);
}

/** Owner: drop the mesh mirror of a revoked stored share grant. */
export function dropShareGrant(grantee: string, objectId: string): void {
  const peer = getMeshPeer();
  const gid = gids.get(key(grantee, objectId));
  if (!peer || !gid) return;
  gids.delete(key(grantee, objectId));
  peer.grants.revoke(gid);
  releasePluginNameGrant(peer, grantee, `share:${objectId}`);
}

/** Hydrate mirrors for every stored share grant (boot). Collab-scene shares
 *  are mirrored too — duplicating collab.ts's link grant is harmless (both
 *  admit the same traffic) and keeps revocation uniform. */
export function hydrateShareGrants(peer: MeshPeer): void {
  for (const g of listAllGrants()) {
    if (g.root.rtype !== 'scene_node' || !g.rights.read) continue;
    mirrorShareGrant(g.grantee, g.root.id, g.rights, peer, g.id);
  }
}

/** Wire share grants to the mesh peer. */
export function initMeshShares(peer: MeshPeer): void {
  hydrateShareGrants(peer);
}
