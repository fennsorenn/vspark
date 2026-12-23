/**
 * Keeps placed remote-object containers subscribed to their owner's streams
 * and assets (Phase 5 multiplayer; the legacy tiers, W7). A `remote_object`
 * container persists in the receiver's project; it is a mount of the share,
 * so our server's mesh subscribes to the object's documents while it exists
 * (sync/meshProjection.ts projects them). Whenever the owning peer is
 * connected and we haven't subscribed yet, (re)subscribe the legacy tiers so
 * the owner sends the asset manifest and streams — covering page reload while
 * connected and peer reconnects.
 *
 * See dev-notes/plans/multiplayer-phase5.md.
 */
import { useEffect } from 'react';
import { useConnectionsStore } from '../store/connectionsStore';
import { peerSubscribe } from '../api/client';
import { REMOTE_OBJECT_KIND } from '../sync/sharedProjection';
import { hasDirectEdge, subscribeDirect } from '../sync/shareDirect';
import { useSceneNodes } from '../mesh/nodes';

interface RemoteRef {
  ownerPeerId?: string;
  remoteObjectId?: string;
}

export function useSharedSubscriptions(): void {
  const nodes = useSceneNodes();
  const connectedIds = useConnectionsStore((s) => s.connectedIds);
  const meshConnected = useConnectionsStore((s) => s.meshConnected);
  const subscribed = useConnectionsStore((s) => s.subscribed);
  const setSubscribed = useConnectionsStore((s) => s.setSubscribed);

  useEffect(() => {
    for (const n of nodes) {
      if (n.kind !== REMOTE_OBJECT_KIND) continue;
      const ref = (n.components as { remoteRef?: RemoteRef } | undefined)
        ?.remoteRef;
      const owner = ref?.ownerPeerId;
      const objectId = ref?.remoteObjectId;
      if (!owner || !objectId) continue;
      if (!connectedIds.includes(owner)) continue;
      if (subscribed[owner]?.includes(objectId)) continue;
      // Mark first so this effect doesn't re-fire a duplicate before the
      // snapshot round-trips; the owner ignores SUBSCRIBE if no longer granted.
      setSubscribed(owner, objectId, true);
      // Documents come through the mesh (the container is a mount). Streams
      // + assets stay legacy: served over the direct WebRTC edge when one is up,
      // otherwise relayed by our server (streams=true) — one path each. Our
      // server relays to every tab, so once a tab without an edge (an output
      // page) subscribes over it, a direct-edge tab drops the relayed copy
      // (shareDirect.relayDuplicatesDirect).
      const direct = hasDirectEdge(owner) && subscribeDirect(owner, objectId);
      void peerSubscribe(owner, objectId, !direct).catch(() => {});
    }
  }, [nodes, connectedIds, meshConnected, subscribed, setSubscribed]);
}
