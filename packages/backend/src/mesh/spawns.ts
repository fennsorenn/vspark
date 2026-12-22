/**
 * Spawned copies as `spawn` documents on the retained `runtime` channel —
 * reliable, stamped, delivered to late joiners, never acked (so never on an
 * undo stack) and never persisted, so a restart clears every spawn. Declared in
 * `@vspark/shared/models`; written only by spawn/manager.ts. Tabs read them and
 * expand them into the copies they draw (frontend/src/mesh/spawns.ts).
 */
import type { Collection, MeshPeer } from '@vspark/mesh';
import { SPAWN_RTYPE, type SpawnDoc } from '@vspark/shared/spawn';

let _col: Collection<SpawnDoc> | null = null;

/** Register the spawn collection. Idempotent. */
export function initMeshSpawns(peer: MeshPeer): void {
  if (_col) return;
  _col = peer.collection<SpawnDoc>(SPAWN_RTYPE);
  peer.grants.grant({
    // Our tabs read them; only this server writes them.
    grantee: peer.id,
    entityRtype: SPAWN_RTYPE,
    entityId: '*',
    includeDescendants: false,
    pathPrefix: '',
    rights: { read: true },
  });
}

/** The collection, or null before the mesh is up. */
export function spawnCollection(): Collection<SpawnDoc> | null {
  return _col;
}

/** Test seam — the next init rebuilds against a fresh peer. */
export function resetMeshSpawns(): void {
  _col = null;
}
