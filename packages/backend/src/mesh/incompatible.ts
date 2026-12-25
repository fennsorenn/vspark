/**
 * Servers whose mesh link was refused for a version mismatch (the version
 * message, see @fennsorenn/mesh `VersionMsg`). The Connections window marks such a
 * contact: it is connected, but nothing is shared until one side updates.
 */
import type { MeshPeer } from '@fennsorenn/mesh';

/** Why the link to `peerId` is unused, or null when it isn't refused. */
export function incompatibleReason(
  peer: MeshPeer | null,
  peerId: string
): 'protocol' | 'models' | null {
  return (
    peer?.status().incompatible.find((i) => i.id === peerId)?.reason ?? null
  );
}

/** Tell tabs (`mp_peer`, which makes them refetch the contact list) whenever a
 *  peer enters or leaves the refused set. Returns a stop function. */
export function watchIncompatiblePeers(
  peer: MeshPeer,
  broadcast: (kind: string, payload: Record<string, unknown>) => void
): () => void {
  let known = new Set<string>();
  const check = () => {
    const now = new Set(peer.status().incompatible.map((i) => i.id));
    for (const id of now)
      if (!known.has(id)) broadcast('mp_peer', { peerId: id });
    for (const id of known)
      if (!now.has(id)) broadcast('mp_peer', { peerId: id });
    known = now;
  };
  check();
  return peer.onStatus(check);
}
