# Multiplayer / Mesh

> **WIP: REST/frontend bindings.** Collab-scene LIVE OPS + RECONCILE, object-share document plane (steps A–D), and all collab live-ops (pose/blendshape/IK/drag-preview streams, clip playback controls, runtime events) have moved onto `@fennsorenn/mesh` grants + subscriptions. `_collab_stream`, `_collab_playback`, and `_collab_runtime` and their forwarding helpers are deleted; the legacy collab protocol was then only `_collab_subscribe`/`_collab_snapshot`, and phase 5 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) removes those too (mounts are documents, see [Collab mount flow](#collab-mount-flow)). Mid-session mesh asset transfer is DONE: mesh doc arrivals with unresolvable file paths trigger `_blob_meta` + `_blob_*` fetch via `mesh/assets.ts` (see below). See [mesh.md](mesh.md) and [plans/mesh-sync-refactor.md §9](../plans/mesh-sync-refactor.md). Remaining work: REST mutation routes writing through the mesh store, frontend store migration to mesh-react bindings. Phase-6 write tier remains on the legacy protocol; since phase 5 of the home-tree plan "Shared with you" lists the mesh's share documents instead of the advertised offers.

Peer-to-peer connectivity between vspark instances: server↔server WebRTC, a
signaling relay for browser clients, object sharing over the mesh, a
**backend↔remote-browser WebRTC edge** so backends can be full mesh participants
of remote browser tabs (not just other backends), and **direct-edge P2P
object-share delivery** — snapshot, live updates, and asset blobs stream straight
from owner to a remote browser when an edge exists, skipping the relay hop. Asset
transfer is a **symmetric mesh capability** (same `_blob_*` protocol for backend
and browser receivers; only the sink differs).

Source: `packages/backend/src/multiplayer/` + `packages/frontend/src/mesh/clientMesh.ts`.
Design context: [plans/multiplayer-phase5.md](../plans/multiplayer-phase5.md),
[plans/live-mesh.md](../plans/live-mesh.md), and the target architecture in
[plans/permissioned-sync-mesh.md](../plans/permissioned-sync-mesh.md).

## Source layout

| File | Role |
|------|------|
| `identity.ts` | Per-install Ed25519 identity; `peerId` (also the HLC `origin`), `signBytes`. Also holds the mesh's own key pair (`getMeshKeys`, migration 077; see [mesh.md](mesh.md#signing-key)). |
| `peers.ts` | Known-peers DAO + prompt-once session grants (`grantSession`/`hasActiveGrant`/`revokeSessionGrant`). |
| `nodeEd25519.ts` | The mesh's Ed25519 signatures through `node:crypto`. |
| `rendezvous_client.ts` | Pairing + presence + TURN creds against the rendezvous server. |
| `mesh.ts` | `ServerMesh` — server↔server WebRTC. Opens `doc`+`stream` channels, waits for `doc`. Events: `incomingOffer`, `peerConnected`, `peerDisconnected`, `streamFrame`, `envelope`. |
| `browserMesh.ts` | **`BrowserPeerMesh`** — backend↔remote-browser WebRTC edge (see below). |
| `clientMeshRelay.ts` | Signaling relay (browser↔browser + browser↔backend) and the cross-server participant roster. |
| `transport.ts` | The neutral `MeshTransport` interface (`sendEnvelope` / `sendStream`). Both object-share **and** blob transfer ride it, so neither couples to a concrete mesh. |
| `sharing.ts` | `SharingManager` — object-share protocol (`_share_*`), transport-agnostic via `MeshTransport`. |
| `shares.ts` | Object and scene shares for the REST API, over the grant documents ([mesh.md](mesh.md#grants)), + `gatherObjectSnapshot` / `findOwningRoot`. |
| `blobs.ts`, `blobTransfer.ts` | Content-addressed asset transfer (`BlobManager`, `_blob_*` rtypes) over any `MeshTransport` — symmetric across server and browser receivers. |
| `manager.ts` | `MultiplayerManager` singleton — wires identity → rendezvous → meshes → sharing; accept policy; broadcasts `mp_*` WS events; dispatches inbound `_blob_*` from browsers into the owner's `BlobManager`. |
| `frontend .../mesh/clientMesh.ts` | Browser-side WebRTC mesh participant; envelope send/sink (`sendEnvelope` / `onEnvelope` / `isConnected`). Legacy: carries only object-share and blob envelopes; the `@fennsorenn/mesh` peer's direct links use `WebRtcTransport` instead (see [mesh.md → Direct links](mesh.md#direct-links-tabs)). Goes with mesh-sole-channel W7. |
| `frontend .../mesh/blobReceiver.ts` | Browser-side mirror of the backend blob receiver — same `_blob_*` protocol, caches to object URLs. |
| `frontend .../sync/shareDirect.ts` | Receiver-side consumption of `_share_*` over the direct edge (mirrors the WS `mp_shared_*` path); browser-side asset localization via `blobReceiver`. |

Participant ids: backends use the Ed25519 `peerId`; browser tabs use
`${serverPeerId}#${tabUuid}` (`isClientParticipant` = has a `#tab` suffix,
`participantServer(id)` strips it).

## Rendezvous URL config (`config.ts`)

Which rendezvous a server uses is resolved by `resolveRendezvousUrl()` in
`multiplayer/config.ts`, called once at boot in `index.ts` and passed to
`manager.init` (which treats an empty/undefined url as "multiplayer disabled"):

- `MULTIPLAYER_RENDEZVOUS_URL` **unset** → `DEFAULT_RENDEZVOUS_URL`
  (`wss://vspark-rdv.fennsorenn.com`) — the shipped public default, on by default.
- `MULTIPLAYER_RENDEZVOUS_URL=<url>` → override (point at your own rendezvous).
- `MULTIPLAYER_RENDEZVOUS_URL=` (empty) → disabled (explicit opt-out; the `??`
  only falls back on `undefined`, so an empty string passes through and disables).

The default is intentionally a DNS name we control, so the public default can be
repointed or retired in DNS without a client release. Operator-facing docs:
[deploy/multiplayer/README.md](../../deploy/multiplayer/README.md); end-user
framing in the in-app help (`help/content/{en,de}/multiplayer.md`).

## Transport topology

Every participant has a logical edge to every other; only the per-edge transport
varies:

- **co-located client↔own-server** → WebSocket (never WebRTC). A browser reaches
  its own backend over WS, so the frontend skips its own server id when dialing.
- **server↔server** → `ServerMesh` WebRTC. Also carries `@fennsorenn/mesh` binary
  frames (blob chunks, see [mesh.md](mesh.md#blobs)) on the `doc` data channel:
  a frame is told apart from JSON as a Buffer whose first byte isn't `{`; sends
  are paced, and `ServerMeshTransport` forwards them as `'binaryFrame'`.
- **client↔remote-browser** → browser-to-browser WebRTC (`clientMesh`, legacy
  envelopes only). The `@fennsorenn/mesh` peer has its own tab↔tab links
  (`WebRtcTransport`), discovered through core `roster` messages and signaled
  through the mesh, not through `clientMeshRelay` or the `/ws` `mesh_roster`
  (mesh-store-surface step 4; see [mesh.md](mesh.md#direct-links-tabs)).
- **client↔remote-server** → `BrowserPeerMesh` WebRTC (new).

Signaling for all WebRTC edges is relayed through backends (`clientMeshRelay`);
browsers never get rendezvous credentials.

## Backend↔remote-browser edge (`BrowserPeerMesh`) — IMPLEMENTED

The full mesh requires FrontA↔BackB links: a backend must accept WebRTC from
*remote browsers*. `ServerMesh` can't serve this — it opens `doc`+`stream`
channels and waits for `doc`, whereas a browser opens a single `mesh` channel.
So `BrowserPeerMesh` speaks the **client mesh's wire protocol** instead:

- one ordered `mesh` data channel carrying JSON;
- `__ping`/`__pong` clock-sync via `makeOffsetTracker` (symmetric with
  `clientMesh`, so each side learns its offset to the other);
- bare `SyncEnvelope`s (anything with an `rtype` field) for data.

Key properties:

- **Answer-only.** Browsers always *dial* the backend (the frontend treats
  backend peer ids — those without `#tab` — as always-initiate), so this mesh
  only ever answers. An unexpected inbound `answer` is ignored.
- **Auto-accepts inbound offers.** Trust comes from the signaling relay per the
  connection-based trust model (a backend only relays for its own clients and the
  `serverId#tab` prefix is server-assigned). Source-side grant admission still
  gates what actually flows. A re-dial after reconnect replaces the stale slot.
- ICE that arrives before the remote description is buffered (`pendingIce`) and
  flushed after `setRemoteDescription`.

Public API: `send(participant, env): boolean` (false, never throws, if the
channel isn't open), `isConnected`, `connectedParticipants`, `offsetFor`,
`disconnect`, `close`. Events: `peerConnected(participantId)`,
`peerDisconnected(participantId)`, `envelope({from, env})`. Signaling is injected
(`MeshSignaling`) so the mesh is loopback-testable; headless-verified 13/13.

### Manager wiring (`manager.ts`)

- Instantiates `BrowserPeerMesh` with a signaling adapter onto `clientMeshRelay`:
  `send → clientMeshRelay.sendFromBackend`, `onSignal → clientMeshRelay.onBackendSignal`;
  and calls `clientMeshRelay.setSelfPeerId(id.peerId)` so signaling addressed to
  this backend's own peer id is dispatched to the browser-facing mesh instead of
  being treated as a client relay target.
- On `peerConnected`/`peerDisconnected` it broadcasts `mp_browser_peer`
  (`{participant, connected}`) over WS.
- Inbound `_share_*` envelopes from a browser dispatch into
  `SharingManager.handleEnvelope` — a remote browser can subscribe/unsubscribe
  directly to the owning backend over this edge; replies route back over the same
  channel via the transport facade.
- Inbound `_blob_*` envelopes from a browser dispatch into the owner's
  `BlobManager` — the owner serves a content-addressed asset to a browser exactly
  as it serves another backend (see *Asset transfer* below).

### Signaling relay extension (`clientMeshRelay.ts`)

The relay gained a backend-as-endpoint role: `setSelfPeerId`, `onBackendSignal`
(sink for SDP/ICE addressed to this backend), and `sendFromBackend` (the
backend's own SDP/ICE to a local or remote browser). `onSignal`/`onServerRelay`
recognise `to === selfPeerId` and hand it to the backend mesh. `fullRoster()` now
includes connected remote backends so clients learn to dial them.

### Frontend dialing (`clientMesh.ts`)

`setRoster` now dials **remote backend** participants (ids without a `#tab`
suffix) as always-initiator, skipping the browser's own server (reached over WS).
Browser↔browser keeps the deterministic smaller-id-initiates glare rule.

## `MeshTransport` (`transport.ts`)

Both object-share and blob transfer ride a single neutral interface, extracted to
its own module so nothing couples to a concrete mesh:

```ts
interface MeshTransport {
  sendEnvelope(participant, env): boolean;   // reliable
  sendStream(participant, frame): void;      // lossy (reliable on the browser edge)
}
```

`SharingManager` no longer holds a `ServerMesh`; the manager supplies a facade
that resolves a participant id to its link via `isClientParticipant`: browser
participants (`serverId#tab`) go over `BrowserPeerMesh`, servers over
`ServerMesh`. The existing server-relay path is behaviour-preserving.

## Object sharing (`SharingManager`) — transport-agnostic

**Not the same thing as a collab scene, on purpose.** An object share is a
read-only ephemeral projection: the receiver holds a container node and the
owner's subtree renders under it, dropped and restocked on (re)subscribe
(`sync/sharedProjection.ts`). A collab scene is a real, persisted, **co-edited**
scene in each peer's project, backed by a grant from the author (full rights
inside the scene, read + update on its root — see
[Deleting a collab scene](#deleting-a-collab-scene); one way
since 2026-10-04: the author decides every write, see mesh.md
[Authority](mesh.md#authority)). Migration 031 drew
that line. Phase 5 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md)
(user, 2026-12-23) reverses the 2026-08-15 decision recorded in principle 3 of
[mesh.md](mesh.md): a mounted collab scene is now a mount document too (a
`scene` of the mounting project, like the `remote_object` container of
a placed object), and the author's scene is still co-edited under it. See
[Collab mount flow](#collab-mount-flow).

**Who decides a collab scene's writes** (phase 3 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md)). The author's server
does, because the scene sits in the author's tree (see mesh.md
[Authority](mesh.md#authority)).

- **How the mounting side finds the author.** The mounting server and its tabs
  don't hold the author's project; there the scene root's parent is the share
  document (`share:<author>:<scene>`), and who decides is that share's `home` (phase 5; see
  mesh.md [Shares and mounts](mesh.md#shares-and-mounts)). In phases 3–4 it
  was the issuer of the grant the scene arrived under (interim).
- **The path of a write.** A collaborator tab's write goes from the tab to
  its server and on to the author's server. Each hop applies it
  optimistically, and the author acks it.
- **Author offline.** The collaborator's server refuses the write
  (`authority-offline`), and its `canWrite` is false for the scene.
- **Two homes in one batch.** A batch that touches the mounted scene and the
  collaborator's own project at once is refused when it is written
  (`cross-home`).
- **Checks.** The checks on tab writes (`guardClientSceneNode` and the other
  `docGuards.ts` guards) run only where `ctx.decides` is true. For a mounted
  scene that is the author's server.
- **The author's project row** (*history*). Until phase 5 the mounting
  server held a row for the author's project so the foreign keys of the
  cached scene's rows held (`ensurePeerProject`, migration 040, created from
  the `scene_node` binding's `beforeSave` since phase 3). Since phase 5 a
  cached scene is persisted in the generic `mesh_cache` table instead, and
  migration 076 deletes these peer-owned project rows (the `owner_peer_id` column stays; dropping it needs a table
  rebuild).

Protocol rtypes (`SHARE_RTYPES`): `_share_advertise` / `_subscribe` /
`_unsubscribe` / `_snapshot` / `_unshared` / `_write` / `_write_nak`, plus
`_share_stream` on the lossy path. The owner tracks subscribers and sends the
snapshot on subscribe. Since phase 5 of the home-tree plan nothing sends
`_share_advertise`: the offer is the mesh grant, listed on the receiver as a
share document; a received advertise (an older peer) is ignored, and the
`mp_shares` relay to tabs, `reAdvertiseAll` and `listSharesForPeer` are gone.
`_share_update`
is gone (the document plane rides the mesh — step D below), and so are
`_share_override` / `_share_datachannel`: runtime overrides and published data
fields are mesh collections parented to their target, so an object-share subtree
grant already routes them.

## Asset transfer is a symmetric mesh capability — IMPLEMENTED

Content-addressed blob transfer (`BlobManager`, `_blob_*` rtypes: REQUEST →
BEGIN / CHUNK… / END / ERROR) now rides the `MeshTransport`, not a `ServerMesh`.
The owner serves an asset by sha256 hash identically to **any** participant — a
remote backend's disk cache or a remote browser's object-URL cache. The sink is
the only difference, never the protocol:

- **Backend receiver** (`blobTransfer.ts`): reassembles → verifies sha256 →
  writes to the shared `uploads/_shared/<hash><ext>` disk cache.
- **Browser receiver** (`frontend .../mesh/blobReceiver.ts`): the mirror image —
  reassembles base64 chunks → verifies sha256 via Web Crypto → caches as
  `URL.createObjectURL`. Deduped per hash, `ensureBlob(owner, meta)` resolves to
  an object URL, 60 s fetch timeout, 256 MB cap.

`manager.ts` dispatches inbound `_blob_*` from a browser into the owner's
`BlobManager`. Headless-verified: the owner serves a browser-participant id and
the browser-style assembler reproduces the bytes with a matching sha256 (4/4).
Server↔server behaviour is preserved.

### `_blob_meta` / `_blob_meta_ok` — path-to-metadata lookup (new)

An additional two-message exchange in `blobTransfer.ts` added alongside the chunked transfer:

- **`_blob_meta`** (receiver → owner): "resolve this owner file **path** to asset metadata (hash / ext / mime / size)".
- **`_blob_meta_ok`** (owner → receiver): carries the resolved `BlobMeta` from `BlobManager.metaForPath`.

This is needed when a receiver learns an asset by its owner-local *file path* (from a mesh doc) but doesn't yet have the content-hash required to issue a `_blob_*` REQUEST. The `_blob_meta` round-trip fetches the hash and size first; the full blob then rides the normal chunked transfer. The blob is cached under `uploads/_shared/<hash><ext>` as usual.

### Mesh doc arrivals as asset triggers — `mesh/assets.ts`

`packages/backend/src/mesh/assets.ts` (`initMeshAssets`) is the integration point between incoming mesh documents and the blob transfer layer. When a `scene_node` doc arrives over the mesh with a `filePath` the local server cannot resolve, `assets.ts` issues a `_blob_meta` + `_blob_*` sequence to fetch the content, then:

- **COLLAB path**: re-points the node through the mesh store with the cached `/uploads/_shared/<hash><ext>` URL and records an `asset_files` row (queued from the `scene_node` `validate` in `packages/backend/src/scene/stored.ts` through `ctx.afterCommit`, so it runs only once the write is in; the same `validate` keeps this server's own path for the node from `prev`, the one rewrite left until documents reference blobs by hash, P#13).
- **PLACE path**: broadcasts `mp_shared_assets {peerId, assetUrls:{ownerPath: localUrl}}` over `/ws` so the frontend projection feeder (`sync/meshProjection.ts` `registerAssetUrls`) can re-project with the localized path (wired as a collection observer in `initMeshAssets`).

Blob access and the `/ws` broadcast are injected by the multiplayer manager (`setAssetTransfer`), so `mesh/assets.ts` is inert if multiplayer is not initialized. Wired at boot from `packages/backend/src/index.ts` after `initMeshStreams`. See [mesh.md](mesh.md) for the full invariant description (per-server paths, content-converges, no ping-pong).

## Direct-edge object-share delivery (P2P) — IMPLEMENTED

When a browser holds a direct mesh edge to a remote owner, the heavy data —
snapshot, live `scene_node` updates, pose/blendshape/IK stream, runtime
overrides, data channels, and asset blobs — flows **peer-to-peer** over that
edge, skipping the relay hop through the receiver's own server. Offers are
share documents of the receiver's mesh (phase 5); they don't go direct.

- **`clientMesh.ts`** gained `sendEnvelope(id, env)`, an `onEnvelope` sink, and
  `isConnected(id)`; inbound rtype messages route to the sink (`ping`/`pong`
  stays internal).
- **`shareDirect.ts`** is the receiver-side consumer of `_share_*` over the edge,
  mirroring the WS `mp_shared_*` path (it calls the same `sharedProjection` /
  pose / override / data-channel store methods). Because there is **no receiver
  backend in the path**, it does browser-side asset localization itself: fetch
  each asset by hash via `blobReceiver` → object URL → rewrite node `filePath`s
  (the browser equivalent of the backend's relaySnapshot/relayUpdate). On a fetch
  failure it keeps the owner path (still resolves when both servers share an
  uploads dir). Exports `subscribeDirect` / `unsubscribeDirect` / `hasDirectEdge`.
- **`useClientMesh.ts`** wires a mesh-envelope dispatcher into
  `clientMesh.configure`: `_blob_*` → `blobReceiver.handleBlobEnvelope`,
  `_share_*` → `shareDirect.handleShareEnvelope`.
- **`useSharedSubscriptions.ts`** prefers the direct edge (`subscribeDirect`) when
  the owner is mesh-connected, falling back to the server relay (`peerSubscribe`)
  otherwise. **Exactly one path subscribes** → no double-delivery.
  `ConnectionsWindow.tsx` unsubscribes over **both** paths on container removal
  (the owner ignores an unheld subscription).

**Direct-edge drop → relay fallback.** `shareDirect` tracks which subscriptions
are served over the edge; when an owner leaves the mesh (`onDirectEdgeGone`, wired
from `useClientMesh`'s connection-change diff), it drops exactly those projections
and marks them unsubscribed, so `useSharedSubscriptions` re-subscribes over the
server relay (the server link may still be up). Relay-path subscriptions to the
same owner are untouched; a full disconnect still uses the `mp_shared_gone`
teardown without a spurious re-subscribe.

**Unshare eviction.** `unshare` calls `SharingManager.revokeUnauthorized(objectId)`,
which notifies every current subscriber that can no longer read it — server peers
**and** direct-edge browser participants — and only those actually revoked (a
surviving `'*'` grant keeps a peer subscribed).

## Step D — Object-share document plane on the mesh — IMPLEMENTED

The object-share **document plane** (placed shares: snapshot docs + live
updates) rides `@fennsorenn/mesh` grants + subscriptions; live-verified 8/8 with
two backends (see [plans/mesh-sync-refactor.md §9](../plans/mesh-sync-refactor.md)).
Asset transfer, Phase-6 writes and streams stay on the legacy protocol for
now; the offers are share documents since phase 5.

- **Owner:** a share is one grant document over the object's subtree
  ([mesh.md](mesh.md#grants)); revoking (unshare) evicts the
  receiver's incoming subscription, so fan-out stops immediately.
- **Receiver backend:** arms a one-way mesh subscription per placed object
  (deny-retried; pruned on owner disconnect). Foreign docs skip the
  persistence tap via per-rtype `persists()` predicates — replica-only,
  fanned out to this server's tabs over `/mesh`, never touching SQLite.
  *(Superseded by phase 5: the placed container is a mount document that
  keeps the share subscribed, and the cache is persisted in `mesh_cache`.)*
- **Frontend:** `sync/meshProjection.ts` projects shared objects from mesh
  collection observation; `_share_snapshot` is now only the asset manifest
  (`assetUrls`) + stream-routing registration; the `_share_update` relay and
  owner-side `forwardDocOp` are deleted.
- **Phase-6 writes still legacy:** the receiver edits optimistically and
  sends `_share_write`; the owner persists and the authoritative echo
  returns over the placed mesh subscription (via the sync.document bridge).

## Phase 6 — owner-authoritative multi-writer (write tier) — IMPLEMENTED

The read/live-preview tier above makes a remote projection read-only and
ephemeral. Phase 6 adds the **write tier**: a granted remote peer can EDIT a
shared Object and have the change **persist at the owner** and propagate to all
subscribers, staying **owner-authoritative** — the owner's SQLite is the single
source of truth; a remote write is a *request* the owner validates, applies, and
echoes. Implemented + user-verified end-to-end on both transports (direct WebRTC
edge and server relay). Design context: [plans/multiplayer-phase6.md](../plans/multiplayer-phase6.md).

### `_share_write` / `_share_write_nak` protocol

Two new rtypes added to `SHARE_RTYPES`:

- **`_share_write`** (receiver → owner): carries a `scene_node` env — an `upsert`
  (create or update) or a `remove` (delete, with the owner-ancestor `route` hint
  like the read tier).
- **`_share_write_nak`** (owner → receiver): carries the rejected entity id so the
  writer rolls its optimistic edit back. Sent on a denied write (no grant) or a
  failed/malformed apply.

### Owner side — AuthZ + persistence

Owner `handleWrite` (`sharing.ts`) authorizes the write against the grant store
via `canAccess`, with the `need` and the checked key derived from the op:

- **create** → authorize against the **parent** id (the new node's own id isn't in
  the tree yet), `need = create`;
- **update** → the node id, `need = update`;
- **delete** → the node id, `need = delete`.

Writes outside a granted subtree are rejected, and so is a create or
update whose record has the kind `scene`. A collab link's grant counts here too, so
its peer may create and delete inside the scene on this path as well. The whole apply is wrapped in
try/catch: a malformed or failing write sends a NAK (rollback) instead of crashing
the owner process.

Persistence lives in `sceneNodeWrite.ts` (new):

- **`applySceneNodeUpdate`** — **content-only** UPDATE (name / kind / file_path /
  components / properties / hidden). It deliberately **preserves**
  `project_id` / `root_scene_node_id` / `parent_id`, which are
  owner-authoritative and **NOT trusted from the wire**.
- **`applySceneNodeCreate`** — derives `project_id` / `root_scene_node_id` from the
  parent row; returns `false` (→ NAK) if the parent is gone.
- **`applySceneNodeRemove`**, **`sceneNodeExists`** — delete + existence check.

All emit via `sync.document.upsert/remove`, so the existing `forwardDocOp` echoes
the authoritative result to **every** subscriber (including the owner's own
clients), exactly as the read tier's live updates do.

### Write shares — grant

A single **"can edit"** toggle grants `update + create + delete` together (on a scene
shared this way: `update` only). It is
threaded `addShare(canWrite)` → `manager.share` → the
`/connections/objects/:id/share` REST route (`canWrite` body field). The
receiver reads it from the share document's rights:
`canWriteObject(owner, objectId)` in `connectionsStore` (phase 5; before, it
came from the advertised offer).

### Receiver side — routing seam + optimism/rollback

- **Central routing seam** (`frontend/src/api/client.ts`): `setRemoteWriteRouter`
  lets `updateNode` / `deleteNode` of a writable-remote node divert to the owner
  with **no commit-site changes** (the gizmo/Properties/scene-graph call sites are
  untouched).
- **`frontend/src/sync/remoteEdit.ts`** (new) is the router: it confirms
  `node.remote` + `canWriteObject`, builds the `scene_node` env, records a pending
  write, and sends.
- **Transport.** `shareDirect.ts` `sendShareWriteDirect` is the direct edge; the
  **relay fallback** goes via a `setShareWriteRelay` hook registered by
  `useWsSync` (posts `mp_share_write` → backend `index.ts` handler →
  `manager.relayWrite` → `SharingManager.relayWrite`, which forwards to the owner
  over the mesh).
- **Reconciliation** (`sync/sharedProjection.ts`): an authoritative-DTO map; an
  **HLC stale-drop guard** in `applyUpdate` (so a late echo can't clobber a newer
  one, and an owner echo always beats a peer's stale optimistic state); a
  pending-write log; and `rollbackWrite` (update → re-apply the DTO, create →
  delete, delete → re-add). A `_share_write_nak` (direct via `shareDirect`; relay
  via `mp_shared_write_nak` in `useWsSync`) rolls the optimistic edit back.

### Writable-subtree un-hide + share toggle (UI)

Read-only projections stay hidden under their opaque container. For an object the
local user has **edit rights** on (`isWritableRemote` = remote + `canWriteObject`),
`SceneGraph.tsx` now **shows** the projected subtree so its inner nodes are
selectable and edited with the existing gizmo / Properties panel — coordinates are
node-local (the container's placement is not baked in). The share submenu gained an
**"Allow editing"** toggle (en/de i18n added in `sceneGraph.json`).

### Known gap — create-routing unwired (frontend)

Adding a **new child** under a writable remote node still hits local REST and
fails with an alert (no corruption). The **backend** create path exists and is
tested; only the frontend `createNode` seam is unwired. This is the one remaining
piece before the write tier is feature-complete.

### Verified (user)

Gizmo move on a subscriber persists at the owner and survives an owner reload;
coordinates are node-local; delete persists; read-only shares keep the subtree
hidden and reject writes; denied/malformed writes NAK without crashing the owner.

## Collab mount flow

Phase 5 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) (design point
2, **Decided**, user, 2026-12-23, unless marked *inferred*). Built on
`feature/mesh-home-mounts`, not committed yet. The mesh side is in mesh.md
[Shares and mounts](mesh.md#shares-and-mounts).

1. **Share.** The author shares a scene with a peer
   (`POST /api/connections/scenes/:sceneId/share-collab`). `shareCollabScene`
   (`mesh/collab.ts`) issues the link's one grant, rooted at the scene, with
   `offer: { name: <scene name>, kind: 'scene' }`. That grant document is the
   link; nothing else records it ([mesh.md](mesh.md#grants)).
2. **Offer.** Grant delivery makes a share document on the receiving server
   (`share:<author>:<scene>`). "Shared with you" in the Connections window
   lists these share documents (the tab reads them from its replica); the
   collab-scene mounted rows and the offers list over REST / WebSocket are
   gone.
3. **Mount.** The receiver adds the scene to a project: the tab writes a mount
   document (a `scene` in that project with
   `components.remoteRef { ownerPeerId, remoteObjectId, name }`), or REST does
   (`POST /api/connections/collab/mount { ownerPeerId, sceneId, projectId }`,
   kept as an edge adapter, answers `{ mountId }`). A mount can be written
   before the share has arrived. One share can be mounted in several
   projects.
4. **Content.** While at least one mount points at the share, the receiving
   server subscribes to the author's scene; the content is cached in its mesh
   replica and persisted in `mesh_cache` (see below). Opening the mount in the editor opens the
   author's scene as the scene's content: the scene list id is the mount id,
   and scene lists, scene instances, camera views and the project filter
   resolve it to the content root (`frontend/src/mesh/nodes.ts`,
   *inferred*). REST reads of the author's scene id on the receiving server
   (`GET /api/scenes/:id/nodes`) read that replica.
5. **Unmount.** Deleting the mount is an ordinary delete of the receiver's own
   document; undo recreates it, which subscribes again. With no mount left the
   share stays listed and its cache goes.
6. **Unshare.** The author withdraws the grant: the share document goes and the
   receiver's cached copy is dropped (**Decided**, user, phase 4: no local
   copy is kept). A mount of it stays in the project, marked as no longer
   shared (*inferred*).

**Mounted caches persist** (**Decided**, user, 2026-12-23: so a mounted scene
can be shown, e.g. streamed, while its author is offline). It is still a
cache: dropped when the share ends or when no mount points at it any more.
The domain tables (`scene_nodes`, …) hold only documents of this server's
home; a cached document is written by the persistence tap to the generic
`mesh_cache` table (`rtype, id, share_id, doc, meta` with its root and field
stamps), and its row goes when the mesh drops or removes it, and with its
share. At boot the rows of shares that are held and mounted are put back into
the replica as cached documents (after the share and mount documents); the
author's next complete snapshot brings them in line. REST reads of cached
content read the replica. Dropping a cache does not remove our camera views
of its cameras (`onRemoving(id, dropped)`); a camera removed at its home does
(*inferred*).

**Migration 076** (`076_mesh_shares`): creates `mesh_shares` (the persisted
share documents) and moves each `collab_scenes` row with role `mounted` into a
share row (link `'down'`, reconciled by the author's next grant delivery) and
a mount `scene_nodes` row in the mounting project. It re-points the peer-owned
project's `asset_files` rows to the mounting project (*inferred*: the first
mounting project per author project), then deletes the mounted
`collab_scenes` rows and the peer-owned projects (which cascades the cached
rows). It also creates `mesh_cache`, but copies nothing into it: turning the
cached rows into the documents the bindings produce needs the resource
loaders, which read the current schema rather than the one the migration runs
against (*inferred* fallback). Known loss: right after the upgrade a mounted
scene is empty until its author is online and the subscription fills the
cache; from then on it persists. It left the author-side `collab_scenes` rows;
migration 079 turned those into grant documents and dropped the table.

## Deleting a collab scene

**Decided** (user, 2026-12-22; audit P#1, see
`dev-notes/audits/2026-12-22-surfaces-dead-options-drift.md` on branch
`feature/runtime-layer-plan`, "Round 2
decisions"): deleting a scene this server mounted only removes it from the
local project. The author's grant stays, and the collaborator can add the
scene again for as long as the author doesn't withdraw the grant. The collab
grant gives full rights inside the scene and only read + update on the scene
root. The author's own delete stays a real delete and reaches the mounted
side. **Decided** (user, 2026-12-23, plan constraints): deleting the mount
ends it; undo recreates it.

How it is built since phase 5 (tests in the mesh repo's `packages/mesh/test/shares.test.ts` and
`packages/mesh/test/cacheRule.test.ts`, the backend mounts tests, the frontend
mount-document tests and `e2e/tests-mp/collab.spec.ts`):

- **Grants.** `collabSceneGrant` issues one mesh grant per link, rooted at
  the scene over `SCENE_TREE_TYPES` with read, update, create and delete; by
  the rights rule delete never covers a grant's root, so the collaborator
  may edit the scene root and do anything inside the scene but not delete
  the scene (see [mesh.md](mesh.md#grants)). The mounting server's
  delete-only `mounted:` tab grant (`letTabsRemoveMountedScene`) is gone: a
  tab removes its server's mount document under its ordinary grant.
- **A scene we mounted, deleted here.** The tab deletes the mount
  (`commitSceneDelete` → one `meshBatch`: remove the mount, plus the
  camera views in our compose layers that use cameras of the mounted scene,
  when no other mount in the project points at the same share —
  *inferred*). Our server decides it like any own document. The mesh sees
  the last mount of the share go and ends the share's subscription, which
  forgets the cached scene here and sends our tabs a `DropMsg`. Nothing
  reaches the author. The share stays under "Shared with you". The confirm
  dialog says the author keeps the scene (`scenes.confirmRemoveMounted`).
- **Undo** is the ordinary mesh undo: it recreates the mount (and the camera
  views), the share subscribes again and the author's snapshot brings the
  content back when the author is reachable. Offline, the mount is back at
  once and the content follows when the author connects.
- **A delete of the author's scene root from our side** (REST `DELETE` of
  the author's scene id) is refused by the author (`denied`, no delete right
  on the grant's root); removes inside the scene go to the author as edits.
- **A scene we mounted, deleted by its author.** The removal is applied and
  passed on to our tabs. Our mount document stays in the project.
- **A scene we author, deleted here** (tab, REST or undo): the removal is
  applied and passed on as usual — the peers that mount it lose their copies
  — and the link stays: our grants to those peers are kept, so an undo of the delete re-creates the scene at those
  peers too. (Inferred, not decided: the grants of a deleted authored scene
  stay until the scene is unshared.)

*History (phase 4):* a delete of a mounted scene root was seen whole by the
`scene_node` `beforeTx` hook, which swallowed it (`tx.swallow`: acked, not
applied or forwarded) and queued `unlinkCollabScene` (`collab_scenes` rows
removed, subscription ended). The tab's undo was a custom step that called the
REST mount route again (`remountScene`, `REMOUNT_TIMEOUT_MS`, toasts
`scenes.undoRemoveOffline/NotShared/Failed`) and recreated the camera views
once their cameras arrived. A scene removed by its author ended the link from
`onRemoved`. All of this is removed in phase 5.

## Status

| Concern | Status |
|---------|--------|
| Server↔server `ServerMesh` + pairing/rendezvous | Implemented (Phase 5) |
| Object share over server mesh (snapshot + live doc updates + assets) | Implemented |
| Browser↔browser `clientMesh` (channel + clock offset) | Implemented (live-mesh slice 2) |
| Signaling relay backend-as-endpoint + cross-server roster | Implemented |
| Backend↔remote-browser WebRTC edge (transport/connectivity) | Implemented |
| **Symmetric blob transfer over `MeshTransport` (server + browser receivers)** | **Implemented** |
| **Direct-edge P2P object-share delivery (snapshot + live updates + asset blobs)** | **Implemented** |
| **Frontend consumption of `_share_*` over the direct WebRTC channel** | **Implemented** |
| `MeshRouter` as the live grant-gated subscription registry (object-share subscribers) | **Implemented** |
| `router.publish()` / `publishStream()` fan-out — overrides, data channels, pose, clip transforms | **Implemented** |
| `_share_update` doc op (needs per-subscriber owning-root) | Stays on the custom path (see below) |
| Live config-sync of behaviours/effects | **Non-goal** (output-synced; see below) |
| Track-clip animation of a shared object (root + child subtree transforms) | **Implemented** |
| **Phase 6 — owner-authoritative write tier: `update`/`delete` of a shared `scene_node`** | **Implemented + user-verified** (`_share_write`/NAK, owner AuthZ + content-only-update / parent-derived-create persistence, both transports, optimistic + rollback, crash-safe) |
| **Phase 6 — `create` of a new child under a writable remote node** | Backend implemented + tested; **frontend `createNode` seam unwired** (hits local REST, alerts, no corruption) |

### Known issue — intermittent receiver→author collab-scene sync stall (OPEN, not reliably reproducible)

**Symptom.** In a shared (collab-mounted) scene, edits made on the *receiver*
(mounted side) sometimes stop propagating back to the *author* (sharer):
move/update/create/delete all fail in that direction at once, while
**author→receiver keeps working**. It is intermittent — it clears and recurs
across sessions, and we do not yet have a reliable repro.

**Already ruled out (don't re-investigate these — verified working).** A faithful
two-box test reproduces the *topology* but not the bug:
- Two backends (separate `VSPARK_DB_PATH`, `PORT`) over real `werift` WebRTC via a
  local rendezvous (`PORT=8787` on `@vspark/rendezvous`), paired
  (`pair/create`→`pair/join`→`connect`→`accept`), `share-collab` + `collab/mount`.
- Two frontends (`VITE_BACKEND_PORT=3001/3002`), edits driven through the real UI.
- Result: receiver→author propagated correctly for **all** of move / update /
  create / delete, end-to-end (sharer's backend **and** its rendered UI).
- The backend mesh channel and the `validate()` of scene nodes
  ([mesh/index.ts](../../packages/backend/src/mesh/index.ts) scene_node binding) are
  fine. Note the transform lives in `components.transform` (`x,y,z,…`), **not**
  `properties.transform` — check the right field when verifying a "move".

So this is almost certainly a **state/timing** fault, not a deterministic code
path. Receiver→author for a collab scene rides the **mesh subscription** (the
author subscribes to the receiver's scene subtree), *not* the `_share_write`
path (mounted nodes are local on the receiver, not
`remote`-tagged — so `routeRemoteWrite` falls through to local REST → the
receiver's mesh collection → fan-out).

*The hypothesis and the log lines below are from before the author decided every write:
then each side granted and subscribed to the other. `armLink`, the two handlers, the
retry and the second grant no longer exist; a receiver's write now goes to the author
under the link's one grant. Of the tracing, only the `onDocument` line in `manager.ts` is
left.*

**Leading hypothesis (then).** The author's subscription to the receiver
(`armLink` in [mesh/collab.ts](../../packages/backend/src/mesh/collab.ts)) gets
stuck un-established. It is **DENIED on attempt 0** (the author subscribes in
`handleCollabSubscribe` *before* the receiver grants it in `handleCollabSnapshot`)
and only succeeds on a retry once the receiver's `grantCollabScene` lands. Suspect
a stuck state where it never recovers: the module-level `subscribed`/`granted`
maps left stale across a reconnect/re-share so the link never re-arms, the retry
giving up after `SUBSCRIBE_MAX_RETRIES` (40 × 3s ≈ 2 min), or the grant racing a
teardown. Asymmetry that makes *this* direction the fragile one: author→receiver
is admitted by **two** grants (the `addShare` share-grant + the collab grant),
receiver→author by the collab grant alone — so a single broken collab grant kills
only receiver→author.

**How to diagnose when it recurs.** Set `COLLAB_DEBUG=1` on **both** backends
(see the `[collab-dbg]` traces in collab.ts + manager.ts `sync.onDocument`). On the
**sharer** when the receiver edits:
- `subscribed … receiver→author ops can now flow` should appear (one
  `DENIED (attempt 0)` first is normal). If you only ever see `DENIED`, the
  subscription never established → that's the break.
- `onDocument … origin=<receiver-id>` should fire on each receiver edit. Present but
  no UI update ⇒ display side; absent ⇒ delivery/subscription side.

Tracing is intentionally left in (flag-gated, off by default) until we catch it.

### Resolved — asset transport to a remote browser

The earlier blocker (no receiver backend in a direct browser edge) is resolved by
the user's choice: **blobs stream P2P over the data channel into browser-side
object URLs**, via the symmetric `_blob_*` protocol (see *Asset transfer*). Asset
transfer is now a mesh capability shared by backend and browser receivers; only
the sink differs (disk vs object URL). See
[plans/permissioned-sync-mesh.md](../plans/permissioned-sync-mesh.md).

### Non-goal — live config-sync of behaviours/effects

A behaviour (signal graph) runs only on the **owner's** backend; the receiver's
projection is frontend-only, `remote: true`, inert (the receiver's backend never
instantiates graphs for projected nodes — graphs come from its own
`node_components`). Everything a graph produces that affects rendered state exits
through the **pose / runtime-override / data-channel** buses, all of which are
forwarded to subscribers (`forwardStream` / `forwardOverride` /
`forwardDataChannel`). So a shared behaviour is synced **by its output, not its
config** — forwarding behaviour config edits live would change nothing on an
output-driven receiver. Config rides the initial snapshot for completeness only.

**Track-clip animation of shared objects — IMPLEMENTED.** Clip evaluation runs on
the **frontend** (`useTrackClipEvaluator`) and writes local override slots — no
graph output, no persisted edit — so it can't ride the override/doc forwarders.
Instead the evaluator forwards clip-driven transforms over the
`node_transform_preview` stream: each frame it emits the live transform for
animated nodes (throttled ~30 Hz, gated on a connected contact), and re-emits the
**base** transform for a few frames when a node stops so the receiver smooths back
(the preview path has no auto-clear; repeating guards the revert against a dropped
frame on the lossy channel). A forward-only `shared_node_transform` WS kind
forwards to subscribers **without** the local co-editor broadcast (co-editors
evaluate the same clip themselves and would otherwise double-apply); the backend
reuses the `node_transform_preview` stream kind toward subscribers, so the
receiver applies it via the existing `smoothNodeTransform` on the projected node.

Children inside the subtree are covered: `shared_node_transform` routes through
`SharingManager.forwardNodeTransform`, which resolves the owning root via
`findOwningRoot` (so a clip animating a child of the shared object forwards too,
not just the root). Remaining boundary: **opacity** isn't carried by the transform
preview (would need a separate field on the frame) — a later refinement if needed.
Note the live drag path (`node_transform_preview`) is still root-only by design.

### `MeshRouter` — live subscription registry

The `MeshRouter` (grant store + `SubscriptionHub` + per-participant link
registry) is now the **live** source of truth for object-share subscriptions:

- **Admit-on-subscribe.** `SUBSCRIBE` → `router.subscribe(participant, {root:
  sceneOrNode(objectId), types: SCENE_TREE_TYPES})` (a `scene` or a `scene_node`), admitted iff a read grant
  overlaps it (evaluated against the real grant store + the containment index's
  `isDescendant`). Replaces the bespoke `subscribers` Map + `isSharedWith` check.
- **Evict-on-revoke.** `unshare` → `revokeUnauthorized` → `router.revalidate` per
  participant drops + notifies exactly the subscriptions a grant change unseats
  (a surviving `'*'` grant keeps a peer).
- **Forwarding** queries `router.participants()` + `subscriptionsOf` for each
  subscriber's owned roots; the `_share_*` wire protocol + receiver are unchanged.
- **Links + live fan-out.** The manager attaches per-participant links on connect
  (a reliable link + a lossy `streamLink`; servers via `ServerMesh`
  `sendEnvelope`/`sendStream`, browsers via `BrowserPeerMesh` — one ordered
  channel, so both links are the same send) and `detach`es on disconnect. The
  router is now the **single grant-gated fan-out** for every namespace-keyed
  class, routing by `env.key` (`subscriptionMatches` ≡ the old `findOwningRoot`
  membership):
  - `router.publish(env)` (reliable) — **runtime overrides**, **data channels**
    (`forwardOverride`/`forwardDataChannel`, keyed `scene_node:<targetId>`).
  - `router.publishStream(key, frame)` (lossy) — **pose/blendshape/IK**
    (`forwardStream`, keyed at the root) and **clip transforms**
    (`forwardNodeTransform`, keyed at the node, subtree-matched).
- **What stays on the custom path:** only the `_share_update` doc op, because it
  needs a *per-subscriber* `objectId` (the subscriber's own subscribed root
  containing the changed node) in its payload, which a single broadcast frame
  can't carry. It keeps querying `participants()` + `rootsOf` and sends via the
  transport facade. Generalising it is the collab-editing tier's job (it'll likely
  move the per-subscriber root resolution to the receiver).
