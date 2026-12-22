import { useEffect } from 'react';
import { getConnectionStatus, getConnectionPeers } from '../api/client';
import { useConnectionsStore } from '../store/connectionsStore';

/**
 * Seed the multiplayer state (enabled / status / own peer id, and the peer
 * list with who is connected) once on mount; WS `mp_*` events keep it live
 * afterwards (useWsSync). The editor's top bar uses it so its button reflects
 * connections without opening the window; the output page uses it so placed
 * shared objects subscribe to owners that were already connected.
 */
export function useConnectionsSeed(): void {
  const setMeta = useConnectionsStore((s) => s.setMeta);
  const setPeers = useConnectionsStore((s) => s.setPeers);
  useEffect(() => {
    void getConnectionStatus()
      .then((st) => {
        setMeta({
          enabled: st.enabled,
          status: st.status,
          identityPeerId: st.peerId,
        });
        if (st.enabled)
          void getConnectionPeers()
            .then(setPeers)
            .catch(() => {});
      })
      .catch(() => {});
  }, [setMeta, setPeers]);
}
