/**
 * Multiplayer manager — wires this server's identity + contacts DAO to the
 * rendezvous client and the WebRTC ServerMesh. Disabled (no-op) unless a
 * rendezvous URL is configured.
 *
 * Accept policy (prompt-once → persisted session grant): an inbound offer from
 * a known contact with an active grant auto-accepts; otherwise the UI is
 * prompted and accepting grants the session. Initiating a connection implicitly
 * grants the target; manual disconnect revokes the grant.
 *
 * See dev-notes/plans/multiplayer-phase5.md.
 */
import { getIdentity, signBytes } from './identity.js';
import { getMeshPeer, setTabIceServers } from '../mesh/index.js';
import { syncCollabLinks, teardownCollabScene } from '../mesh/collab.js';
import { sceneShareOfNode } from '../mesh/mounts.js';
import { publishNodeStream } from '../mesh/streams.js';
import { setAssetTransfer } from '../mesh/assets.js';
import {
  RendezvousClient,
  type PairedPeer,
  type RvStatus,
  type TurnCreds,
} from './rendezvous_client.js';
import { ServerMesh, type MeshSignaling } from './mesh.js';
import { BrowserPeerMesh } from './browserMesh.js';
import { SharingManager, SHARE_RTYPES } from './sharing.js';
import { type MeshTransport } from './transport.js';
import { MeshRouter } from '../sync/meshRouter.js';
import { grantsForRequester } from '../sync/grants.js';
import { containmentIndex } from '../sync/containmentIndex.js';
import { getDb } from '../db/index.js';
import {
  registerCollabScene,
  removeCollabScene,
  indexCollabScene,
  indexCollabNode,
  collabSceneForNode,
  indexAllCollabScenes,
  listAllCollabScenes,
  type CollabLink,
} from './collabScene.js';
import { BlobManager, BLOB_RTYPES } from './blobTransfer.js';
import type { AssetMeta } from './blobs.js';
import {
  clientMeshRelay,
  MESH_RELAY_RTYPE,
  MESH_ROSTER_RTYPE,
} from './clientMeshRelay.js';
import {
  addShare,
  removeShare,
  listObjectGrantees,
  listSharedByMe,
  type SharedByMe,
} from './shares.js';
import { sync } from '../sync/index.js';
import {
  upsertKnownPeer,
  removeKnownPeer,
  grantSession,
  revokeSessionGrant,
  hasActiveGrant,
  getKnownPeer,
  listKnownPeers,
  touchLastSeen,
  setPeerDisplayName,
} from './peers.js';
import { isClientParticipant } from '@fennsorenn/mesh';
import type { SyncEnvelope } from '@vspark/shared/sync';
import type { ShareKind } from './shares.js';

/** Control envelope carrying a peer's current display name (the per-project
 *  name updates live, so we exchange it on connect + on change). */
const PROFILE_RTYPE = 'peer_profile';

type Broadcast = (kind: string, payload: Record<string, unknown>) => void;

interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const TURN_REFRESH_MS = 5 * 60_000;

class MultiplayerManager {
  private client: RendezvousClient | null = null;
  private mesh: ServerMesh | null = null;
  /** WebRTC edge to remote *browsers* (the client mesh's protocol). Lets this
   *  backend be a full mesh participant of remote browser tabs, not just other
   *  backends. */
  private browserMesh: BrowserPeerMesh | null = null;
  /** Live grant-gated subscription registry (object-share subscribers + the
   *  foundation for namespace pub/sub). */
  private meshRouter: MeshRouter | null = null;
  private sharing: SharingManager | null = null;
  private blob: BlobManager | null = null;
  private enabled = false;
  /** Peers we've received a profile from this connection — so the courtesy
   *  re-send (covering a raced on-connect profile) fires at most once. */
  private readonly profileExchanged = new Set<string>();
  private broadcast: Broadcast = () => {};
  private iceServers: IceServer[] = [];
  private iceFetchedAt = 0;
  private currentDisplayName = 'vspark';

  init(
    url: string | undefined,
    displayName?: string,
    broadcast?: Broadcast
  ): void {
    if (!url) return;
    const id = getIdentity();
    this.enabled = true;
    this.currentDisplayName = displayName || 'vspark';
    // Rebuild the collab node→scene index from the persisted (author) links
    // so pose/preview streams of our shared scenes go out after a restart.
    indexAllCollabScenes();
    if (broadcast) this.broadcast = broadcast;

    this.client = new RendezvousClient(
      url,
      {
        peerId: id.peerId,
        publicKey: id.publicKey,
        sign: signBytes,
        displayName: displayName || 'vspark',
      },
      () =>
        listKnownPeers()
          .filter((p) => !p.blocked)
          .map((p) => p.peerId)
    );

    const signaling: MeshSignaling = {
      send: (to, data) => this.client?.sendSignal(to, data),
      onSignal: (cb) =>
        this.client?.on(
          'signal',
          ({ from, data }: { from: string; data: never }) => cb(from, data)
        ),
    };
    this.mesh = new ServerMesh(signaling, () => this.iceServers);
    // Our tabs' direct links need current ICE servers too, whether or not a
    // server link is being set up: TURN credentials live ten minutes. The
    // first fetch happens once the rendezvous is ready (see 'status' below).
    setInterval(() => void this.ensureIce(true), TURN_REFRESH_MS).unref();
    // Transport facade: resolve a participant id to its link — remote browsers
    // (`serverId#tab`) go over the WebRTC browser edge, remote servers over the
    // ServerMesh. Read lazily so `browserMesh` (built just below) is in place by
    // the time anything actually sends. Both sharing and blob transfer ride it,
    // so the owner serves the same protocol to a browser or a server alike.
    const transport: MeshTransport = {
      sendEnvelope: (participant, env) =>
        isClientParticipant(participant)
          ? (this.browserMesh?.send(participant, env) ?? false)
          : (this.mesh?.sendEnvelope(participant, env) ?? false),
      sendStream: (participant, frame) => {
        if (isClientParticipant(participant))
          this.browserMesh?.send(participant, frame as unknown as SyncEnvelope);
        else this.mesh?.sendStream(participant, frame);
      },
    };
    this.blob = new BlobManager(transport);
    // Mesh asset follow-up (mesh/assets.ts) fetches blobs for doc-carried
    // paths through this manager's BlobManager.
    setAssetTransfer({
      metaForPath: (p, path) => this.blob!.metaForPath(p, path),
      ensure: (p, meta) => this.blob!.ensure(p, meta),
      broadcast: (kind, payload) => this.broadcast(kind, payload),
    });
    // Live grant-gated subscription registry: admit-on-subscribe against this
    // server's real grant store + the containment index. The object-share path
    // holds its subscribers here (replacing a bespoke map); links are attached on
    // connect so `publish()` is ready for the future namespace-pub/sub tier.
    const meshRouter = new MeshRouter(grantsForRequester, (rtype, id2, anc) =>
      containmentIndex.isDescendant(rtype, id2, anc)
    );
    this.meshRouter = meshRouter;
    this.sharing = new SharingManager(
      transport,
      this.broadcast,
      this.blob,
      meshRouter
    );
    // Document fan-out (collab AND object-share) rides the @fennsorenn/mesh peer:
    // the legacy bridge in backend/src/mesh mirrors every sync.document op
    // into it, and subscriptions (collab links / placed objects) route it.
    sync.onDocument((env) => {
      // [collab-dbg] Set COLLAB_DEBUG=1 to trace which scene_node ops this
      // server actually applies, and where they came from (env.origin). On the
      // sharer this reveals whether a receiver's edit reaches it at all.
      if (process.env.COLLAB_DEBUG) {
        const pid = (env.data as { projectId?: string } | undefined)?.projectId;
        console.log(
          `[collab-dbg] onDocument rtype=${env.rtype} op=${env.op} id=${env.key} origin=${env.origin ?? '(local)'} projectId=${pid ?? '-'}`
        );
      }
      // Keep the collab stream-routing map (nodeScene) current for nodes
      // added to a scene we share: forwardStream publishes their frames.
      if (env.rtype === 'scene_node' && env.op === 'upsert') {
        const root = (env.data as { rootSceneNodeId?: string } | undefined)
          ?.rootSceneNodeId;
        if (root) indexCollabNode(env.key, root);
      }
    });
    // Bridge the client-mesh signaling relay onto the server mesh.
    clientMeshRelay.attachBridge({
      send: (server, env) => this.mesh?.sendEnvelope(server, env),
      connectedServers: () => this.mesh?.connectedPeers() ?? [],
    });

    // Browser-facing WebRTC edge: this backend answers offers from remote
    // browsers, signaled through the relay (which dispatches signaling addressed
    // to our own peer id to `onBackendSignal`). Browsers always dial us.
    clientMeshRelay.setSelfPeerId(id.peerId);
    const browserSignaling: MeshSignaling = {
      send: (to, data) => clientMeshRelay.sendFromBackend(to, data),
      onSignal: (cb) =>
        clientMeshRelay.onBackendSignal((from, data) =>
          cb(from, data as never)
        ),
    };
    this.browserMesh = new BrowserPeerMesh(
      browserSignaling,
      () => this.iceServers
    );
    this.browserMesh.on('peerConnected', (participant: string) => {
      // Browser edge: single ordered channel, so the lossy link is the same send.
      meshRouter.attach(
        participant,
        (env) => this.browserMesh?.send(participant, env),
        (frame) =>
          this.browserMesh?.send(participant, frame as unknown as SyncEnvelope)
      );
      this.broadcast('mp_browser_peer', { participant, connected: true });
    });
    this.browserMesh.on('peerDisconnected', (participant: string) => {
      this.sharing?.onPeerDisconnected(participant);
      meshRouter.detach(participant); // drops its link + subscriptions
      this.broadcast('mp_browser_peer', { participant, connected: false });
    });
    this.browserMesh.on(
      'envelope',
      ({ from, env }: { from: string; env: SyncEnvelope }) => {
        // A remote browser talks the `_share_*` protocol directly to the owning
        // backend over this edge (subscribe / unsubscribe), and requests asset
        // blobs over the same `_blob_*` protocol a server would. The transport
        // facade routes our replies back over the same WebRTC channel; source-
        // side grant admission still gates what flows.
        if (SHARE_RTYPES.has(env?.rtype))
          this.sharing?.handleEnvelope(from, env);
        else if (BLOB_RTYPES.has(env?.rtype))
          this.blob?.handleEnvelope(from, env);
      }
    );

    // Accept policy on inbound offers.
    this.mesh.on('incomingOffer', (peerId: string) => {
      const p = getKnownPeer(peerId);
      if (!p || p.blocked) {
        this.mesh?.rejectOffer(peerId);
        return;
      }
      if (hasActiveGrant(peerId)) {
        void this.mesh?.acceptOffer(peerId);
      } else {
        // Prompt the UI; accept() will grant + acceptOffer.
        this.broadcast('mp_connect_request', {
          peerId,
          displayName: p.displayName,
        });
      }
    });
    this.mesh.on('peerConnected', (peerId: string) => {
      touchLastSeen(peerId);
      meshRouter.attach(
        peerId,
        (env) => this.mesh?.sendEnvelope(peerId, env),
        (frame) => this.mesh?.sendStream(peerId, frame)
      );
      this.broadcast('mp_peer', { peerId, connected: true });
      // Exchange display names so each side shows the other's live (per-project) name.
      this.sendProfile(peerId);
      clientMeshRelay.onServerConnected(peerId);
    });
    this.mesh.on('peerDisconnected', (peerId: string) => {
      this.profileExchanged.delete(peerId);
      this.broadcast('mp_peer', { peerId, connected: false });
      this.sharing?.onPeerDisconnected(peerId);
      meshRouter.detach(peerId); // drops its link + subscriptions
      clientMeshRelay.onServerDisconnected(peerId);
    });
    // Lossy stream frames (shared-avatar pose/blendshapes/drag previews).
    // Collab-scene frames now arrive over the mesh preview channel (bridged
    // to /ws in mesh/streams.ts); only the object-share stream remains here.
    this.mesh.on(
      'streamFrame',
      ({ from, frame }: { from: string; frame: Record<string, unknown> }) => {
        this.sharing?.handleStreamFrame(from, frame);
      }
    );
    // Inbound control envelopes: live display name + the sharing protocol.
    this.mesh.on(
      'envelope',
      ({ from, env }: { from: string; env: SyncEnvelope }) => {
        if (env?.rtype === PROFILE_RTYPE) {
          const name =
            (env.data as { displayName?: string })?.displayName ?? '';
          if (name) setPeerDisplayName(from, name);
          this.broadcast('mp_peer', {
            peerId: from,
            connected: true,
            displayName: name,
          });
          // The profile arrives once the peer's channel is fully live; our
          // own on-connect sendProfile may have raced the channel setup and
          // never reached them — re-send it once (the first receipt per
          // connection) so names converge both ways.
          if (!this.profileExchanged.has(from)) {
            this.profileExchanged.add(from);
            this.sendProfile(from);
          }
        } else if (SHARE_RTYPES.has(env?.rtype)) {
          this.sharing?.handleEnvelope(from, env);
        } else if (BLOB_RTYPES.has(env?.rtype)) {
          this.blob?.handleEnvelope(from, env);
        } else if (env?.rtype === MESH_RELAY_RTYPE) {
          clientMeshRelay.onServerRelay(env);
        } else if (env?.rtype === MESH_ROSTER_RTYPE) {
          clientMeshRelay.onServerRoster(from, env);
        }
      }
    );

    // Pairing stores the contact only; the first connection still prompts.
    this.client.on('pairRequest', (peer: PairedPeer) => {
      upsertKnownPeer(peer);
      this.client?.refreshPresence();
      this.broadcast('mp_peer', { peerId: peer.peerId, paired: true });
    });
    // The peer removed us as a contact — drop it on our side too + refetch.
    this.client.on('unpairRequest', ({ from }: { from: string }) => {
      revokeSessionGrant(from);
      this.mesh?.disconnect(from);
      removeKnownPeer(from);
      this.broadcast('mp_peer', { peerId: from, connected: false });
    });
    this.client.on(
      'presence',
      ({ peerId, online }: { peerId: string; online: boolean }) => {
        if (online) touchLastSeen(peerId);
        this.broadcast('mp_presence', { peerId, online });
      }
    );
    this.client.on('status', (s: RvStatus) => {
      this.broadcast('mp_status', { status: s });
      if (s === 'ready') void this.ensureIce(true);
    });

    this.client.start();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  status(): {
    enabled: boolean;
    status: RvStatus;
    peerId: string | null;
    connected: string[];
  } {
    return {
      enabled: this.enabled,
      status: this.client?.status ?? 'idle',
      peerId: this.enabled ? getIdentity().peerId : null,
      connected: this.mesh?.connectedPeers() ?? [],
    };
  }

  isConnected(peerId: string): boolean {
    return this.mesh?.isConnected(peerId) ?? false;
  }

  /** The WebRTC server mesh (null until init). The new @fennsorenn/mesh peer rides
   *  it via ServerMeshTransport during the parallel-run. */
  getServerMesh(): ServerMesh | null {
    return this.mesh;
  }

  async pairCreate(): Promise<string> {
    if (!this.client) throw new Error('multiplayer is not enabled');
    return this.client.pairCreate();
  }

  async pairJoin(code: string): Promise<PairedPeer> {
    if (!this.client) throw new Error('multiplayer is not enabled');
    const peer = await this.client.pairJoin(code);
    upsertKnownPeer(peer);
    this.client.refreshPresence();
    // Symmetric with the creator's `pairRequest` path: tell our own clients a new
    // contact landed so the Connections window refetches live (otherwise the
    // joiner only sees the new contact after a reload).
    this.broadcast('mp_peer', { peerId: peer.peerId, paired: true });
    return peer;
  }

  /** Initiate a connection to a contact (implicitly grants them the session). */
  async connect(peerId: string): Promise<void> {
    if (!this.client || !this.mesh)
      throw new Error('multiplayer is not enabled');
    const p = getKnownPeer(peerId);
    if (!p) throw new Error('unknown peer');
    if (p.blocked) throw new Error('peer is blocked');
    grantSession(peerId);
    await this.ensureIce();
    await this.mesh.connect(peerId);
  }

  /** Accept a prompted inbound connection (grants the session). */
  async accept(peerId: string): Promise<void> {
    if (!this.mesh) throw new Error('multiplayer is not enabled');
    grantSession(peerId);
    await this.ensureIce();
    await this.mesh.acceptOffer(peerId);
  }

  reject(peerId: string): void {
    this.mesh?.rejectOffer(peerId);
  }

  /** Update the name peers see (per-project; the caller persists it). Pushes the
   *  new name to the rendezvous (future pairs) and to all connected peers live. */
  setDisplayName(name: string): void {
    this.currentDisplayName = name;
    this.client?.setDisplayName(name);
    for (const peerId of this.mesh?.connectedPeers() ?? [])
      this.sendProfile(peerId);
  }

  private sendProfile(peerId: string): void {
    this.mesh?.sendEnvelope(peerId, {
      rtype: PROFILE_RTYPE,
      op: 'event',
      key: getIdentity().peerId,
      data: { displayName: this.currentDisplayName },
    });
  }

  /** Send our full state for every collab scene we share with `peerId`, so a
   *  reconnect re-converges edits made on either side while disconnected. The
   *  doc channel can still be opening when the first profile arrives (dialer and
   *  answerer open asymmetrically), so retry with backoff until it accepts the
   *  send — reconcile is idempotent, so a retried/duplicate send is harmless. */
  /** Manual disconnect — revokes the session grant (next inbound re-prompts).
   *  Sends a graceful `bye` so the peer tears down its side (and drops our
   *  shared-object projections) immediately rather than hanging until a
   *  transport timeout. */
  disconnect(peerId: string): void {
    this.mesh?.disconnectGraceful(peerId);
    revokeSessionGrant(peerId);
  }

  /** Remove a contact (unpair). Notifies the peer (rendezvous-relayed, so it
   *  lands even with no mesh edge — unpair almost always happens from the
   *  disconnected Contacts list) so it drops us too, tears down any connection,
   *  forgets the pairing, and tells our own clients so the Connections window
   *  refetches (it otherwise stayed stale). */
  removePeer(peerId: string): void {
    this.client?.sendUnpair(peerId);
    this.disconnect(peerId);
    removeKnownPeer(peerId);
    this.broadcast('mp_peer', { peerId, connected: false });
  }

  // --- sharing ---------------------------------------------------------------

  /** Grant a peer ('*' = all) access to one of my objects (its mesh mirror
   *  is the offer: the peer lists it as a share document). */
  share(
    objectId: string,
    granteePeerId: string,
    shareKind: ShareKind,
    canWrite = false
  ): void {
    addShare(shareKind, objectId, granteePeerId, canWrite);
  }

  /** Relay one of this server's browser clients' Phase 6 write requests to the
   *  owning peer over the mesh (used when the browser has no direct edge). */
  relayWrite(owner: string, env: SyncEnvelope): void {
    this.sharing?.relayWrite(owner, env);
  }

  /** Revoke a grant + tell every affected subscriber (server peers and direct
   *  browser participants alike) to drop it. Also ends a collaborative-scene
   *  link to that peer: with the grants gone, the peer's mesh removes its
   *  share document and drops its cached copy (phase 4 decision: unsharing
   *  leaves no local copy); its mount stays, marked as no longer shared. */
  unshare(objectId: string, granteePeerId: string): void {
    removeShare(objectId, granteePeerId); // legacy grant + its mesh mirror
    // Collab link (if this was a shared scene): revoke the collab mesh grant
    // too. No-op for object shares.
    const mp = getMeshPeer();
    if (mp && granteePeerId !== '*')
      teardownCollabScene(mp, granteePeerId, objectId);
    removeCollabScene(objectId, granteePeerId);
    this.sharing?.revokeUnauthorized(objectId);
    // Tell the grantee explicitly over the legacy protocol (its streams);
    // the mesh side follows from the revoked grants.
    if (granteePeerId !== '*')
      this.sharing?.notifyUnshared(granteePeerId, objectId);
  }

  /** Grantees of an object (for the "Share with" UI). */
  grantees(objectId: string): string[] {
    return listObjectGrantees(objectId);
  }

  /** Stop sharing an object with everyone (Connections-window unshare button). */
  unshareAll(objectId: string): void {
    for (const grantee of listObjectGrantees(objectId))
      this.unshare(objectId, grantee);
  }

  /** Everything this server currently shares with others. */
  sharedByMe(): SharedByMe[] {
    return listSharedByMe();
  }

  /** The scenes this server shares for collaboration (author links, for the
   *  scene-graph "sharing" badge). What is shared WITH us is listed from the
   *  mesh's share documents. */
  collabScenes(): CollabLink[] {
    return listAllCollabScenes().filter((l) => l.role === 'author');
  }

  // --- collaborative scene sharing (peer-to-peer, persisted on both) ---------

  /** Owner: offer a scene for collaborative editing. Grants the peer read+write
   *  (the grant is the offer: the peer's mesh lists it as a share it can
   *  mount) and records our 'author' link + indexes the scene for fan-out. */
  shareCollabScene(sceneId: string, granteePeerId: string): void {
    const row = getDb()
      .prepare(
        "SELECT project_id, name FROM scene_nodes WHERE id = ? AND kind = 'scene'"
      )
      .get(sceneId) as { project_id: string; name: string } | undefined;
    if (!row) return;
    addShare('scene', sceneId, granteePeerId, true);
    registerCollabScene(sceneId, granteePeerId, 'author', row.project_id);
    indexCollabScene(sceneId);
    // Mesh: the standing RUCD grant for the new link (one way: we decide).
    const mp = getMeshPeer();
    if (mp) syncCollabLinks(mp);
  }

  /** Forward a live pose/blendshape/preview frame for a node — to object-share
   *  subscribers AND to collaborative-scene peers (called by the broadcast bus
   *  for every emitted frame, so the collab check is O(1) cache-only). */
  forwardStream(
    kind: string,
    nodeId: string,
    payload: Record<string, unknown>
  ): void {
    this.sharing?.forwardStream(kind, nodeId, payload);
    // Collab-scene frames ride the mesh preview channel (mesh/streams.ts);
    // the subscriptions (rooted at the scene, SCENE_TREE_TYPES) route them
    // by node id: frames of a scene we share, and of a node in a scene
    // shared with us (they reach its author, and through it its peers).
    if (collabSceneForNode(nodeId)) publishNodeStream(nodeId, kind, payload);
    else {
      const mp = getMeshPeer();
      if (mp && sceneShareOfNode(mp, nodeId))
        publishNodeStream(nodeId, kind, payload);
    }
  }

  /** Receiver: (un)subscribe to a peer's shared object's streams and assets
   *  over the legacy `_share_subscribe` (frontend wrapper place/remove;
   *  `streams=false` when the browser holds a direct edge to the owner and
   *  serves those itself). The document plane is the mesh's: the placed
   *  container is a mount document, and the mesh keeps the share subscribed
   *  while it exists (mesh/mounts.ts). */
  subscribeShared(peerId: string, objectId: string, streams = true): void {
    if (streams) this.sharing?.subscribe(peerId, objectId);
  }
  unsubscribeShared(peerId: string, objectId: string): void {
    this.sharing?.unsubscribe(peerId, objectId);
  }

  private async ensureIce(force = false): Promise<void> {
    if (!this.client) return;
    if (
      !force &&
      Date.now() - this.iceFetchedAt < TURN_REFRESH_MS &&
      this.iceServers.length
    )
      return;
    try {
      const creds: TurnCreds = await this.client.requestTurnCreds();
      const ice: IceServer[] = creds.stunUrls.map((u) => ({ urls: u }));
      if (creds.urls.length && creds.username && creds.credential)
        ice.push({
          urls: creds.urls,
          username: creds.username,
          credential: creds.credential,
        });
      this.iceServers = ice;
      this.iceFetchedAt = Date.now();
      setTabIceServers(ice);
    } catch {
      /* keep whatever we had; host candidates still work on a LAN/loopback */
    }
  }
}

export const multiplayerManager = new MultiplayerManager();
