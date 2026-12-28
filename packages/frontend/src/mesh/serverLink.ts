/**
 * Whether this tab's mesh peer has its link to its own vspark server: what the
 * top bar's "Server online / offline" shows. The link reconnects by itself
 * (WsBackendTransport); this only watches it, through the peer's status
 * observers, the same way `staleTab.tsx` watches for a refused link.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { MeshPeer } from '@fennsorenn/mesh';
import { getMeshHandles } from './peer';

/**
 * - `online`: linked to the server,
 * - `offline`: no link right now; the transport keeps trying,
 * - `refused`: the server refused the link because the versions differ
 *   (the stale-tab notice covers the page; reloading is the way back).
 */
export type ServerLink = 'online' | 'offline' | 'refused';

export function serverLinkOf(peer: MeshPeer, serverPeerId: string): ServerLink {
  if (peer.status().incompatible.some((i) => i.id === serverPeerId))
    return 'refused';
  return peer.connected(serverPeerId) ? 'online' : 'offline';
}

/** The link of `peer` (default: this tab's) to its server, kept current. */
export function useServerLink(
  handles: { peer: MeshPeer; serverPeerId: string } | null = getMeshHandles()
): ServerLink {
  const peer = handles?.peer;
  const serverPeerId = handles?.serverPeerId ?? '';
  const subscribe = useCallback(
    (cb: () => void) => (peer ? peer.onStatus(() => cb()) : () => {}),
    [peer]
  );
  return useSyncExternalStore(subscribe, () =>
    peer ? serverLinkOf(peer, serverPeerId) : 'offline'
  );
}
