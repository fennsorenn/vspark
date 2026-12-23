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
 * Receiver side: placing a shared object arms a one-way mesh subscription
 * on the owner. Nothing is persisted from it: the docs are a cache of the
 * owner's home, which `persists` (./index.ts) leaves out, so they live only
 * in the replica and fan out to this server's tabs, which project them. The
 * mesh keeps the subscription across reconnects; unsubscribing, or losing
 * the owner's grant, drops the docs here and at our tabs.
 *
 * Streams (pose/preview), asset transfer, Phase-6 writes, and the
 * advertise/unshared offer flow stay on the legacy `_share_*` protocol.
 */
import type { MeshPeer, MeshSubscription, Rights } from '@vspark/mesh';
import { SCENE_TREE_TYPES } from '@vspark/shared/models';
import { holdPluginNameGrant, releasePluginNameGrant } from './plugins.js';
import { listAllGrants, storedGrant } from '../sync/grants.js';
import { getMeshPeer } from './index.js';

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
  gids.set(
    k,
    peer.grants.grant({
      id: gid,
      grantee,
      root,
      types: SCENE_TREE_TYPES,
      rights,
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

// --- receiver: placed-object subscriptions -----------------------------------

const placed = new Map<string, Promise<MeshSubscription>>(); // `${owner}\0${objectId}`

/** Receiver: subscribe to a peer's shared object over the mesh (idempotent).
 *  The mesh serves it from the owner — who granted it — and holds it while
 *  the grant is still on its way. The snapshot seeds the replica; live ops
 *  follow. */
export function subscribeSharedObject(owner: string, objectId: string): void {
  const peer = getMeshPeer();
  if (!peer) return;
  const k = key(owner, objectId);
  if (placed.has(k)) return;
  placed.set(
    k,
    peer.subscribe({
      root: { rtype: 'scene_node', id: objectId },
      types: SCENE_TREE_TYPES,
    })
  );
}

/** Receiver: drop a placed subscription (container removed / unshared).
 *  The mesh drops the docs it carried that nothing else covers. */
export function unsubscribeSharedObject(owner: string, objectId: string): void {
  const k = key(owner, objectId);
  const sub = placed.get(k);
  placed.delete(k);
  void sub?.then((s) => s.unsubscribe());
}

/** The owner peer of the placed object whose subtree contains `nodeId`, if
 *  any — used by the asset follow-up to know whom to fetch a foreign doc's
 *  asset from. */
export function placedOwnerOf(
  nodeId: string,
  isDescendant: (childId: string, ancestorId: string) => boolean
): string | undefined {
  for (const k of placed.keys()) {
    const [owner, objectId] = k.split('\0');
    if (nodeId === objectId || isDescendant(nodeId, objectId)) return owner;
  }
  return undefined;
}

/** Wire share grants to the mesh peer. */
export function initMeshShares(peer: MeshPeer): void {
  hydrateShareGrants(peer);
}
