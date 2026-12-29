/**
 * Multiplayer connections state (Phase 5) — a store of its own, like the
 * other editor stores. Holds this server's identity, rendezvous status, the contacts
 * list, who's currently connected, and pending inbound prompts.
 *
 * Two consumers: the Connections window (full peer list) and the TopBar button
 * (connected count/names + incoming badge). WS messages (mp_*) patch it for
 * instant feedback and bump `revision` so the window refetches the list.
 *
 * See dev-notes/plans/multiplayer-phase5.md.
 */
import { create } from 'zustand';
import type { CollabSceneLink, ConnectionPeer } from '../api/client';
import { shareOf } from '../mesh/shares';

export interface IncomingRequest {
  peerId: string;
  displayName: string;
}

interface ConnectionsState {
  enabled: boolean;
  status: 'idle' | 'connecting' | 'ready' | 'closed';
  identityPeerId: string | null;
  peers: ConnectionPeer[];
  /** Peer ids with a live mesh connection (button + window, kept current by WS). */
  connectedIds: string[];
  /** peerId → display name (for the button tooltip without the full list). */
  nameById: Record<string, string>;
  incoming: IncomingRequest[];
  /** peerId → objectIds whose streams and assets we've subscribed to (placed
   *  in our scene; the legacy stream path, W7). What other servers share with
   *  ours is read from the mesh's share documents (mesh/shares.ts). */
  subscribed: Record<string, string[]>;
  /** Participant ids we hold a live direct (client-mesh) data channel to. */
  meshConnected: string[];
  /** Scenes of ours this server shares as collab scenes: sceneId → the peers
   *  it shares them with (the scene graph's blue chain badge). Mounted scenes
   *  are read from their mount documents instead. */
  sharingScenes: Record<string, string[]>;
  /** Bumped by WS events so the window refetches the peer list. */
  revision: number;

  setMeta: (m: {
    enabled: boolean;
    status: ConnectionsState['status'];
    identityPeerId: string | null;
  }) => void;
  setStatus: (status: ConnectionsState['status']) => void;
  setPeers: (peers: ConnectionPeer[]) => void;
  setConnected: (peerId: string, connected: boolean, name?: string) => void;
  addIncoming: (req: IncomingRequest) => void;
  removeIncoming: (peerId: string) => void;
  setSubscribed: (peerId: string, objectId: string, on: boolean) => void;
  clearPeerSharing: (peerId: string) => void;
  setMeshConnected: (ids: string[]) => void;
  /** From GET /connections/collab-scenes (author rows). */
  setSharingScenes: (links: CollabSceneLink[]) => void;
  bumpRevision: () => void;
}

export const useConnectionsStore = create<ConnectionsState>((set) => ({
  enabled: false,
  status: 'idle',
  identityPeerId: null,
  peers: [],
  connectedIds: [],
  nameById: {},
  incoming: [],
  subscribed: {},
  meshConnected: [],
  sharingScenes: {},
  revision: 0,

  setMeta: (m) => set(m),
  setStatus: (status) => set({ status }),
  setPeers: (peers) =>
    set({
      peers,
      connectedIds: peers.filter((p) => p.connected).map((p) => p.peerId),
      nameById: Object.fromEntries(
        peers.map((p) => [p.peerId, p.displayName || p.peerId.slice(0, 8)])
      ),
    }),
  setConnected: (peerId, connected, name) =>
    set((s) => ({
      connectedIds: connected
        ? s.connectedIds.includes(peerId)
          ? s.connectedIds
          : [...s.connectedIds, peerId]
        : s.connectedIds.filter((id) => id !== peerId),
      nameById: name ? { ...s.nameById, [peerId]: name } : s.nameById,
    })),
  addIncoming: (req) =>
    set((s) =>
      s.incoming.some((r) => r.peerId === req.peerId)
        ? {}
        : { incoming: [...s.incoming, req] }
    ),
  removeIncoming: (peerId) =>
    set((s) => ({ incoming: s.incoming.filter((r) => r.peerId !== peerId) })),
  setSubscribed: (peerId, objectId, on) =>
    set((s) => {
      const cur = s.subscribed[peerId] ?? [];
      const next = on
        ? cur.includes(objectId)
          ? cur
          : [...cur, objectId]
        : cur.filter((id) => id !== objectId);
      return { subscribed: { ...s.subscribed, [peerId]: next } };
    }),
  clearPeerSharing: (peerId) =>
    set((s) => {
      const subscribed = { ...s.subscribed };
      delete subscribed[peerId];
      return { subscribed };
    }),
  setMeshConnected: (ids) => set({ meshConnected: ids }),
  setSharingScenes: (links) => {
    const sharing: Record<string, string[]> = {};
    for (const l of links)
      if (l.role === 'author') (sharing[l.sceneId] ??= []).push(l.peerId);
    set({ sharingScenes: sharing });
  },
  bumpRevision: () => set((s) => ({ revision: s.revision + 1 })),
}));

/** Whether the owner granted us edit rights on a shared object (Phase 6): the
 *  rights of its share document. Read outside React (edit-commit paths call it
 *  imperatively). */
export function canWriteObject(ownerPeerId: string, objectId: string): boolean {
  return !!shareOf(ownerPeerId, objectId)?.rights.update;
}
