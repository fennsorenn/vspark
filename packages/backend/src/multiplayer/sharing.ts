/**
 * Object-share protocol over the legacy mesh (Phase 5, Strategy A) — now only
 * the parts that have NOT migrated to @fennsorenn/mesh (§9 step D migrated the
 * document plane: snapshot docs + live updates ride a one-way mesh
 * subscription admitted by the share's grant document; the frontend projects
 * them from its mesh replica; the offer itself is the mesh grant, listed as a
 * share document on the receiver). What remains here: the legacy unshared
 * message, the legacy SUBSCRIBE (which registers stream routing AND answers with the
 * snapshot as the ASSET manifest — its docs are ignored by current
 * receivers), live pose/blendshape/IK + overrides + data channels, Phase-6
 * writes (WRITE/WRITE_NAK), and content-addressed blobs over `_blob_*`.
 *
 * Behaviours/effects are *not* config-synced live, by design: a behaviour (signal
 * graph) runs only on the owner; whatever it produces that affects rendered state
 * exits through the pose / runtime-override / data-channel buses — all forwarded
 * here — so the receiver's inert, output-driven projection needs no behaviour
 * execution. Their config rides the initial snapshot for completeness only.
 * (Track-clip animation is the one frontend-evaluated case that *is* forwarded —
 * as a preview overlay on the mesh, not config.)
 *
 * Subscriptions are held in the live grant-gated {@link MeshRouter} (admit-on-
 * subscribe against the real grant store + containment index), not a bespoke map;
 * forwarding queries it for each subscriber's owned roots. Control messages ride
 * the mesh `doc` channel as SyncEnvelopes with reserved `_share_*` rtypes. See
 * dev-notes/plans/permissioned-sync-mesh.md.
 */
import {
  gatherObjectSnapshot,
  sharedRoots,
  type ObjectSnapshot,
} from './shares.js';
import { BlobManager } from './blobTransfer.js';
import { type MeshTransport } from './transport.js';
import type { MeshRouter } from '../sync/meshRouter.js';
import { sceneOrNode } from '../mesh/stored.js';
import { canAccess } from '../mesh/grants.js';
import { SCENE_TREE_TYPES } from '@vspark/shared/models';
import { containmentIndex } from '../sync/containmentIndex.js';
import {
  applySceneNodeUpdate,
  applySceneNodeCreate,
  applySceneNodeRemove,
  sceneNodeExists,
  type SceneNodeDto,
} from './sceneNodeWrite.js';
import type { NodeRef, Right, Subscription } from '@fennsorenn/mesh';
import type { SyncEnvelope } from '@vspark/shared/sync';

/** The legacy offer list. Offers are mesh grants now (listed as share
 *  documents); kept as a known rtype so an older peer's advertise is routed
 *  here and ignored. */
const ADVERTISE = '_share_advertise';
const SUBSCRIBE = '_share_subscribe';
const UNSUBSCRIBE = '_share_unsubscribe';
/** Asset manifest + stream-routing registration reply. The embedded node docs
 *  are vestigial — the document plane rides @fennsorenn/mesh since §9 step D. */
const SNAPSHOT = '_share_snapshot';
const UNSHARED = '_share_unshared';
/** Live pose/blendshape frame for a shared avatar (rides the lossy stream channel). */
const STREAM = '_share_stream';
/** Receiver → owner: a remote write request on a shared subtree node (Phase 6). */
const WRITE = '_share_write';
/** Owner → receiver: a write was rejected (no grant), so roll back the optimism. */
const WRITE_NAK = '_share_write_nak';

/** rtypes the sharing manager owns (so the mesh dispatcher routes them here). */
export const SHARE_RTYPES = new Set([
  ADVERTISE,
  SUBSCRIBE,
  UNSUBSCRIBE,
  SNAPSHOT,
  UNSHARED,
  WRITE,
  WRITE_NAK,
]);

type Broadcast = (kind: string, payload: Record<string, unknown>) => void;

/** Re-exported for call sites that build the facade (the manager). */
export type { MeshTransport };

export class SharingManager {
  constructor(
    private readonly transport: MeshTransport,
    private readonly broadcast: Broadcast,
    private readonly blob: BlobManager,
    /** Live grant-gated subscription registry (admit-on-subscribe + the owned
     *  roots each subscriber pulls). */
    private readonly router: MeshRouter
  ) {}

  /** A subscription to an Object = its scene or scene node and its subtree. */
  private subFor(root: NodeRef): Subscription {
    return {
      root,
      types: SCENE_TREE_TYPES,
    };
  }

  onPeerDisconnected(peerId: string): void {
    // Subscriptions are dropped by the manager's router.detach(peerId). Receiver
    // side: drop every projection from this peer.
    this.broadcast('mp_shared_gone', { peerId });
  }

  /** Owner: a grant was revoked → drop the subscription + tell the peer. */
  notifyUnshared(peerId: string, objectId: string): void {
    for (const root of sharedRoots(objectId))
      this.router.unsubscribe(peerId, this.subFor(root));
    this.transport.sendEnvelope(peerId, {
      rtype: UNSHARED,
      op: 'event',
      key: objectId,
      data: { objectId },
    });
  }

  /** Owner: a grant changed — re-validate every subscriber against the current
   *  grants and notify those whose subscriptions were evicted. Covers remote
   *  *server* peers and *browser* participants alike (the router holds both), and
   *  only drops the now-uncovered ones (a surviving server-wide grant keeps a
   *  peer). */
  revokeUnauthorized(_objectId: string): void {
    for (const participant of this.router.participants())
      for (const sub of this.router.revalidate(participant)) {
        const objectId = sub.root?.id ?? '';
        this.transport.sendEnvelope(participant, {
          rtype: UNSHARED,
          op: 'event',
          key: objectId,
          data: { objectId },
        });
      }
  }

  /** Receiver: subscribe to a peer's object (the frontend placed a wrapper). */
  subscribe(peerId: string, objectId: string): void {
    this.transport.sendEnvelope(peerId, {
      rtype: SUBSCRIBE,
      op: 'event',
      key: objectId,
      data: { objectId },
    });
  }

  unsubscribe(peerId: string, objectId: string): void {
    this.transport.sendEnvelope(peerId, {
      rtype: UNSUBSCRIBE,
      op: 'event',
      key: objectId,
      data: { objectId },
    });
  }

  /** Receiver-side relay: forward one of our frontend's write requests to the
   *  owning peer (used when the browser has no direct edge to the owner). */
  relayWrite(owner: string, env: SyncEnvelope): void {
    this.transport.sendEnvelope(owner, {
      rtype: WRITE,
      op: 'event',
      key: env.key,
      data: { env },
    });
  }

  /** Dispatch a `_share_*` control envelope. */
  handleEnvelope(from: string, env: SyncEnvelope): void {
    const data = (env.data ?? {}) as Record<string, unknown>;
    switch (env.rtype) {
      case SUBSCRIBE: {
        const objectId = data.objectId as string;
        // Admit iff a read grant covers it (source-side admission). Returns false
        // when not granted — ignore.
        if (!this.router.subscribe(from, this.subFor(sceneOrNode(objectId))))
          return;
        const snapshot = gatherObjectSnapshot(objectId);
        if (snapshot)
          this.transport.sendEnvelope(from, {
            rtype: SNAPSHOT,
            op: 'event',
            key: objectId,
            data: { snapshot },
          });
        break;
      }
      case UNSUBSCRIBE:
        for (const root of sharedRoots(data.objectId as string))
          this.router.unsubscribe(from, this.subFor(root));
        break;
      // --- receiver side: relay to the frontend ---
      case ADVERTISE:
        // An older peer's offer list: the offers are its mesh grants.
        break;
      case SNAPSHOT:
        void this.relaySnapshot(from, data.snapshot as ObjectSnapshot);
        break;
      case UNSHARED: {
        const objectId = data.objectId as string;
        // The document plane needs nothing here: the owner's revoked grants
        // make our mesh remove the share document and drop the cached copy.
        this.broadcast('mp_shared_unshared', {
          peerId: from,
          objectId,
        });
        break;
      }
      // --- owner side: a granted remote peer's write request ---
      case WRITE:
        this.handleWrite(from, data.env as SyncEnvelope);
        break;
      // --- receiver side: the owner rejected our write → roll back ---
      case WRITE_NAK:
        this.broadcast('mp_shared_write_nak', {
          peerId: from,
          objectId: data.objectId,
          id: data.id,
        });
        break;
    }
  }

  /** Owner: authorize + apply a remote scene_node write, or NAK it. Create is
   *  checked on the new node with its parentId (the new id isn't in the tree
   *  yet); update and delete on the node id. AuthZ via the grant store, so writes outside a
   *  granted subtree are rejected. On success the persist emits sync.document,
   *  whose mesh bridge mirrors it — the authoritative echo reaches every
   *  subscriber over their placed mesh subscription. */
  private handleWrite(from: string, env: SyncEnvelope): void {
    if (env?.rtype !== 'scene_node') return;
    const id = env.key;
    // Reject → tell the subscriber to roll its optimistic edit back.
    const nak = (): void => {
      this.transport.sendEnvelope(from, {
        rtype: WRITE_NAK,
        op: 'event',
        key: id,
        data: { objectId: id, id },
      });
    };
    // A malformed/failed write must NAK (rollback), never crash the owner —
    // this handles untrusted input from any granted peer.
    try {
      const isDesc = containmentIndex.isDescendant;
      const isRemove = env.op === 'remove';
      const isCreate = !isRemove && !sceneNodeExists(id);
      // Not through this path: a scene, or a node turned into one.
      if ((env.data as { kind?: string } | undefined)?.kind === 'scene')
        return nak();
      const need: Right = isRemove ? 'delete' : isCreate ? 'create' : 'update';
      // Create is checked on the new node with its parentId (the new id isn't
      // in the tree yet); update/delete on the node. AuthZ scopes writes to
      // granted subtrees.
      const target = isCreate
        ? {
            rtype: 'scene_node',
            id,
            parentId:
              (env.data as { parentId?: string | null } | undefined)
                ?.parentId ?? null,
          }
        : { rtype: 'scene_node', id };
      if (!canAccess(from, target, need, isDesc)) return nak();
      if (isRemove) applySceneNodeRemove(id, env.scope, env.route);
      else if (isCreate) {
        if (!applySceneNodeCreate(env.data as SceneNodeDto)) return nak();
      } else applySceneNodeUpdate(env.data as SceneNodeDto);
    } catch (e) {
      console.error('[sharing] remote write failed', id, e);
      nak();
    }
  }

  /** Owner: forward a live pose/blendshape frame for a shared avatar to its
   *  subscribers over the lossy `stream` channel. Pose is keyed by the avatar's
   *  scene-node id, which is the shared-object root, so a direct set membership
   *  test suffices (no parent walk on the hot path). */
  forwardStream(
    kind: string,
    nodeId: string,
    payload: Record<string, unknown>
  ): void {
    // Pose is keyed at the shared-object root; routing by `scene_node:<root>`
    // reaches exactly its subscribers over their lossy links.
    this.router.publishStream(`scene_node:${nodeId}`, {
      rtype: STREAM,
      objectId: nodeId,
      kind,
      payload,
    });
  }

  /** Receiver: a forwarded live frame arrived on the stream channel → relay to
   *  the frontend, which applies it to the projected avatar (owner node ids are
   *  preserved in the projection, so the frame's nodeId maps directly). */
  handleStreamFrame(from: string, frame: Record<string, unknown>): void {
    if (frame?.rtype !== STREAM) return;
    this.broadcast('mp_shared_stream', {
      peerId: from,
      objectId: frame.objectId,
      kind: frame.kind,
      payload: frame.payload,
    });
  }

  // --- receiver-side asset localization ------------------------------------

  /** Fetch the snapshot's assets into the local cache, then relay the
   *  owner-path → local-URL map to the frontend (which rewrites file paths
   *  when projecting mesh docs). On a fetch failure the owner path is kept —
   *  which still resolves when both servers share an uploads dir. The
   *  snapshot's node docs are vestigial (the doc plane rides @fennsorenn/mesh)
   *  but are still broadcast for older tabs. */
  private async relaySnapshot(
    from: string,
    snapshot: ObjectSnapshot
  ): Promise<void> {
    const urlByPath = new Map<string, string>();
    await Promise.all(
      (snapshot.assets ?? []).map(async (a) => {
        try {
          urlByPath.set(a.filePath, await this.blob.ensure(from, a));
        } catch {
          /* keep the owner path */
        }
      })
    );
    if (urlByPath.size > 0)
      for (const n of snapshot.nodes) {
        const fp = (n as { filePath?: string }).filePath;
        if (fp && urlByPath.has(fp))
          (n as { filePath?: string }).filePath = urlByPath.get(fp);
      }
    this.broadcast('mp_shared_snapshot', {
      peerId: from,
      snapshot,
      assetUrls: Object.fromEntries(urlByPath),
    });
  }
}
