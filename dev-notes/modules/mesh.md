# Mesh — Replicated Store (@vspark/mesh, @vspark/mesh-react, @vspark/mesh-transports)

**Status:** Core package implemented (248 vitest tests across `packages/mesh/test/`); three packages (mesh / mesh-react / mesh-transports: WS pair + tab↔tab `WebRtcTransport`) shipped; tabs of different servers link directly, discovered through core rosters ([Direct links (tabs)](#direct-links-tabs)); backend hydration + persistence complete; the replica is the frontend's document store — components read it through per-type hooks on `@vspark/mesh-react`, the store feeder is deleted ([Frontend wiring](#frontend-wiring)); writes mesh-authored for every document rtype (see the per-rtype table under [Undo / redo](#undo--redo-per-peer)); whitelist grants with one egress filter ([Grants](#grants)); every tab authenticates before joining ([Tab authentication](#tab-authentication)). See [Remaining](#remaining) for the rest.

A **schema-agnostic in-memory replicated store** with symmetric read/write API on both frontend and backend, HLC last-write-wins convergence, grant-gated access control, and authority-driven ack lifecycle. No durability in the package itself; durable peers hydrate from persistent store and persist incoming mutations via observe taps. Designed to replace both the legacy sync layer and the entity-aware collab-scene sharing model.

### Which plan is which

Several plan documents describe this system and they are **not** alternatives —
they are a chain, and only reading them in order makes the code legible. Each
plan now opens with a status blockquote (shipped / live / superseded); this table
is the index into that chain:

| Plan | What it is |
|---|---|
| [plans/permissioned-sync-mesh.md](../plans/permissioned-sync-mesh.md) | A **design-alignment** doc, not an execution plan. Its §4 is where the fractional-index ordering rule first appears — as semantics only; the phasing in §6 contains no slice that adopts it, which is why `fracIndex.ts` sat written, unit-tested and *unreachable* (missing from the `@vspark/shared` exports map, the frontend tsconfig paths, and the vite/vitest aliases) until migration 037. Do not read this plan as a record of what was built. |
| [plans/mesh-sync-refactor.md](../plans/mesh-sync-refactor.md) | The plan that was actually **executed**. §8 defines the interface; the code cites §§8/9/10/11 by name. This is the spec. |
| [plans/mesh-native-undo.md](../plans/mesh-native-undo.md) | Undo/redo as a peer primitive. |
| [plans/mesh-drop-legacy-sync-and-undo.md](../plans/mesh-drop-legacy-sync-and-undo.md) → [plans/mesh-frontend-writes.md](../plans/mesh-frontend-writes.md) | Retiring the legacy envelope, then moving UI writes onto the tab peer. |
| [plans/mesh-store-surface.md](../plans/mesh-store-surface.md) | The mesh as a store: models declared once (step 1), target-less subscriptions + grants (step 2), the replica as the frontend store (step 3, done), direct links as a `mesh-transports` WebRTC transport (step 4, done). |
| [plans/mesh-structure-review-notes.md](../plans/mesh-structure-review-notes.md) → [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) | **Redesign in progress**: the structure review (requirements, current shape, decisions) and the phased plan for homes as document-tree roots and other replicas as caches. Phase 0 ([Compatibility check](#compatibility-check-version-message)), phase 1 ([Homes and the tree](#homes-and-the-tree)), phase 2 ([Grants](#grants)), phase 3 ([Authority](#authority)), phase 4 ([Caches follow their subscriptions](#caches-follow-their-subscriptions)), phase 5 ([Shares and mounts](#shares-and-mounts)) and phase 6 ([Runtime patches in the writer's tree](#runtime-patches-in-the-writers-tree); built on `feature/mesh-home-runtime`, not committed yet) are built. |

**Comments claiming a legacy path is deliberate are debt, not design.** Several
in this area ("kept on purpose", "low value", "smoothing-aware broadcast") turned
out to describe what nobody got to, and two of them had gone actively wrong when
the model underneath them changed. Judge a path by whether a mesh-native
equivalent *exists and is wired* — read the collection registration and the
read hooks (`frontend/src/mesh/`) — never by what a comment next to it asserts.

## Core principles

**Decided by the user, 2026-08-13.** These are prescriptive: they constrain what
may be built, and reversing one needs the user's agreement. Everything else in
this document describes how the code behaves today and may be changed by whoever
has a reason to.

### 1. Sync the inputs, derive the outputs

Stream only what cannot be computed — external sensor data (mocap pose,
blendshapes, IK targets). Anything derivable from documents is derived locally,
on every peer, from the same inputs.

Those three are what is left on the stream path. Everything else that used to
ride it is gone: the clip playhead (derived from the transport document), and
the drag preview for a shared object (`node_transform_preview`, which the
receiver now reads as preview-channel overlays on `scene_node` — the same ones
a local tab gets).

Worked example: animation clip playback does **not** stream evaluated
transforms. The clip document and the playback state (`state`, `startEpoch`,
`speed`) sync; every peer derives the playhead from `startEpoch` against the
wall clock and evaluates the clip itself. A "peer that can't evaluate" is a peer
that is missing an input — widen its grant, never reintroduce the stream.

### 2. A document has exactly one truth

Never deliberately different between clients. A document's content is the same
everywhere, whoever is asking. It may be in flight, or divided across
documents — it is never per-client.

If a client needs a diverging view, it takes a **local copy**, or writes a
**local patch document merged at render time**. It does not rewrite the shared
document's fields for itself.

**Held for scene documents.** Since phase 5 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md) (on `feature/mesh-home-mounts`,
not merged into `dev`) a mounted scene's documents are a cache placed under a
`share` document and stored untouched in the generic `mesh_cache` table; the
peer-owned project rows are deleted (migration 076) and a mounted scene is
found through its mount document (`mesh/nodes.ts`), see
[Shares and mounts](#shares-and-mounts). The rest of this block, up to the
`persists` item, describes the migration-040 state it replaced (*history*).

Migration 040: mounting used to copy the
author's tree into the receiver's project and rewrite `project_id` on the way
in; the feeder then had to re-preserve the local values on every incoming edit,
so the two rewrites kept each other necessary. Both are gone: a mounted tree is
stored with its author's `project_id`, and the receiver holds a **peer-owned
project row** (`projects.owner_peer_id`) so the foreign key holds. The share
link (`collab_scenes`) carries "this scene is mounted into that project", which
is where a per-peer relationship belongs — beside the documents, not inside
them.

Consequences worth knowing:

- "Everything with my project id" no longer finds a mounted scene, so the scene
  bundle unions own scenes with the links, and the frontend's node hooks
  (`mesh/nodes.ts`) admit a node when its SCENE is mounted into the open
  project (the connections store's `collabScenes[sceneId].projectId`, still
  fed from REST/`/ws`) rather than only when its project matches. *(Before
  step 3 of mesh-store-surface this was the store feeder's job.)*
- Peer-owned projects are excluded from the project list. They are places to
  keep documents, not places to author.
- `persists` for `scene_node` can no longer be "does a projects row exist" —
  peer rows exist now. Since phase 4 of
  [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) every `persists`
  predicate reads "this peer is the document's home, or the document is in a
  persisted cache" (`MeshPeer.isOwnHome`, wrapped as `homeHere` in
  `backend/src/mesh/index.ts`; it replaced `ownProject`). Since phase 5 the
  domain tables keep only documents whose home is this server; a cached
  document under a share is written to `mesh_cache` instead (`cacheShareOf`). `isOwnHome` also answers
  true for a document whose home this peer can't find at all (*inferred*: a
  set that applies a child before its parent still persists the child).

### 3. Mounting is rendering, not merging

A shared tree stays whole and unmodified — the owner's ids, the owner's parent
links. It is **not** spliced into the receiver's tree. The receiver's tree holds
a share container node, and the renderer walks into the foreign tree at that
point. Two trees, joined at display time.

The mesh transports trees; it does not merge them.

**Scope: placed objects, not collab scenes.** `sync/sharedProjection.ts`
implements this — a receiver-owned `remote_object` container carrying
`components.remoteRef`, with the owner's subtree projected under it, dropped and
restocked on (re)subscribe.

> **Decided by the user, 2026-08-15:** collab scenes deliberately do NOT take
> this shape. Migration 031 states the distinction outright — object sharing is a
> read-only ephemeral projection, while a collab scene is "a real, persisted,
> editable scene in EACH peer's project", backed by a mutual RUCD grant on the
> scene subtree (`mesh/collab.ts`). Giving them a container node would either
> nest a peer's scene inside one of yours instead of opening it, or — in the
> version that matches the placed-object path exactly — remove co-editing
> altogether. Neither is wanted, so the container is not coming to mounted
> scenes.
>
> **Decided by the user, 2026-10-04:** the grant is now one way. The author
> grants the mounting peer RUCD on the scene subtree, the mounting peer
> subscribes, and the author decides every write (see [Authority](#authority)).
> The scene is still persisted and co-edited in both projects; while the author
> is offline it is read-only for the mounting peer, and working on it without
> the author is what a local copy is for (planned).
>
> **Decided by the user, 2026-12-22 (audit P#1):** the grant keeps full rights
> inside the scene and gives only read + update on the scene root; deleting a
> mounted scene removes it from the mounting peer's project only (see
> [multiplayer.md](multiplayer.md#deleting-a-collab-scene)).
>
> **Decided by the user, 2026-12-23** ([plans/mesh-home-tree.md](../plans/mesh-home-tree.md),
> constraints and design point 2; reverses the 2026-08-15 decision above): a
> mounted scene is a local scene document (home: the mounting peer) that
> mounts a subtree of another home; placed objects work the same way.
> Deleting the mount ends it; undo recreates it. Built in phase 5, see
> [Shares and mounts](#shares-and-mounts). Co-editing stays: the mount is a
> pointer, and the cached scene under it is still edited in place and
> decided by its author. The two quotes above are kept as history.

This principle no longer carries principle 2, which is the job it was originally
written for. The field rewriting existed to force a foreign tree into the local
one; that rewriting is gone (see principle 2 above), and it went without the
container, because what principle 2 needed was for the documents to stop being
edited on the way in — not for the trees to be joined at a node.

### 4. A mount is not a reconnect

> **Phase 4 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) (user,
> 2026-12-23) replaced the mechanism below.** The concern stays: a receiver's
> old delete records must not out-stamp the author's live scene. The mount
> stamp that answered it is removed (mesh level), because caches no longer
> keep lasting delete records; see the end of this section. The text up to
> there records the stamp design as it was.

Two distinct operations, and they must not be inferred from each other:

- **Reconnect** — peers with shared history, comparable clocks. Reconcile
  normally through last-write-wins.
- **Mount** — no shared history with the incoming scene. The mount records its
  own timestamp as **local metadata on the share**, and reconciliation compares
  against `max(document write stamp, mount stamp)`.

Without this, mounting a scene whose ids you once deleted lets your tombstones
out-stamp the author's live documents and the mount lands empty. (While
collab subscriptions were mutual, they then carried those tombstones back and
deleted the author's scene.)

**The mount stamp goes on the share, never on the document.** Re-stamping the
incoming documents would work, and it would violate principle 2 — the same
document would carry a different stamp on the receiver than on its author. Two
things follow from keeping it beside the document instead:

- Nothing can leak back to the author. The document is untouched, so there are
  no receiver-authored stamps to re-publish and no way for the receiver to
  appear as the author of the owner's scene (which would put it on the wrong
  undo stack). This is structural, not a rule to remember.
- It expires by itself. Once a document's own write stamp passes the mount
  stamp, `max` is the write stamp and ordinary LWW resumes — no flag to clear,
  no state to go stale.

The mount must still be an **explicit act** rather than inferred from "we hold
no state for this": a dropped socket and a fresh mount look alike at the
transport level.

**The mesh-level mount stamp is gone (phase 4 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md)).** The plan (user,
2026-12-23) asked for a test of whether stamps were still needed once caches
keep no lasting delete records, and for their removal only if it showed they
were not. `packages/mesh/test/cacheRule.test.ts` ("mount stamps are not
needed") passed: a tab deletes the mounted scene, its server swallows the
delete and unsubscribes, the cache and the tab's tombstones go, the author
then edits under stamps *older* than the delete, and a plain `subscribe`
brings back the author's current tree on the server and the tab with no
tombstone anywhere. (Phase 5 replaced that test with "tab deletes the
mount, undo brings it back": the delete is now of the mount document, and
the swallow it relied on is gone.) So `MeshPeer.mount` / `unmount`, `mountStampFor`,
`effectiveStamp`, `PeerCore.effectiveStamp`, the stamp raise in
`Collection.applyOp` and `mount.test.ts` are deleted.

What carries this principle now is the cache rule (see [Caches follow their
subscriptions](#caches-follow-their-subscriptions)): a mounting peer's copy of
the author's scene is a cache; its delete records for it are never lasting;
and a snapshot from the author is complete for the scene, so it clears the
receiver's tombstones there and replaces what the receiver holds. The mount
is still an explicit act: it is the subscription, not something inferred from
a reconnect. A reconnect to the author renews the same subscription and is
reconciled the same way.

*History:* the stamp was `MeshPeer.mount(rootId, v?)` / `unmount(rootId)`,
persisted in `collab_scenes.mounted_at` (migration 039). `Collection.applyOp`
raised an incoming op's stamp to the mount stamp inside a mounted scope, on
the way in only, with the scope resolved from the index and from the parent
the incoming document declared. The backend side (`applyMountStamp`,
`restoreMountStamps`, `purgeMeshTombstones`) was removed with it in phase 4,
and migration 075 drops the `mounted_at` column; the backend tests in
`backend/test/mesh.collabSceneDelete.test.ts` mount again after a restart,
and over a delete record newer than the author's documents, without them.

### 5. The REST API stays — it writes THROUGH the mesh

Migrating a write off REST means changing what the endpoint does, never deleting
it. `/api` is a **public surface for outside services** (stream tooling,
automation, integrations), and it keeps working regardless of what the editor UI
does.

So a migrated endpoint becomes a thin adapter: validate, then write the
collection, exactly as a tab would. It does not touch SQLite directly and does
not broadcast its own WS message — persistence and fan-out both fall out of the
mesh write.

The one thing an external caller does not get is undo, and that is correct
rather than a gap: a REST write is authored by the SERVER, so it lands on no
peer's undo stack. Undo belongs to the peer that made the edit, and an HTTP
client is not one.

What DOES get deleted is the bespoke machinery beside the mesh — in-memory state
that duplicates a collection, WS kinds that re-send what the mesh already fanned
out, and snapshot-on-connect handlers that reimplement retention.

### 6. Seed at create

"Set this only if nobody has set it" is a read-then-write, and last-write-wins
cannot protect the gap between the read and the write — two peers can both
observe "absent" and both write. So defaults are written **when the document is
created**, where there is no gap.

If a field must be backfilled onto documents created before it existed, that is
an ordinary update, and it gets a **single owning writer** so there is no race.

### 7. The mesh is the only client↔server channel

**Decided by the user, 2026-10-04.**

The mesh carries all communication between vspark clients and servers. Its
point is to abstract away shared-state handling entirely, so every other data
stream (an app WS kind, a frontend REST call, a legacy `_share_*` / `_collab_*`
/ `_blob_*` message) is a failure to use it properly. **A reason not to use the
mesh is evidence of a missing mesh feature.** Build the feature, don't route
around it.

- Only traffic with **outside services** stays off the mesh: VMC/iFacialMocap
  UDP, obs-websocket, Twitch/StreamElements, the assistant's LLM endpoint,
  GitHub Releases. What they produce becomes mesh documents.
- **Files are a mesh matter.** A document that needs a file needs it on local
  and remote peers alike, so asset bytes travel through the mesh too.
- **New channel types are allowed** when genuinely needed, but the lossy
  `preview` channel already exists for high-frequency data. If it is too heavy,
  optimize it; don't bypass it.
- Principle 5 still holds: REST stays for outside callers and writes through
  the mesh. Only the editor stops using it.

The gap inventory and the migration order are in
[plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md).

### 8. Every subscription takes the most direct path

**Decided by the user** (an instruction from the start, first recorded in
[plans/permissioned-sync-mesh.md](../plans/permissioned-sync-mesh.md) §1;
restated 2026-10-04 after the implementation was found to have dropped it).

A subscription is served over a direct WebRTC link between the two
participants when one can be established: browser↔browser, browser↔remote
server, server↔server. One or two server hops are a **fallback only**, used
while the direct path is unavailable.

- Relays are limited to the two endpoints' own servers. Each client already
  trusts its own server as its grant source of truth, so relayed traffic is not
  end-to-end encrypted. A third server is never a relay.
- A co-located server counts as direct (tabs on one machine meet through it).
- Persisting servers subscribe to what they persist like any other participant;
  guarded writes keep one authority per document.
- When several subscribers sit behind one next hop, the op is sent once.

### 9. Authenticated participants, whitelist grants

**Decided by the user, 2026-10-04.**

- Every participant authenticates; an unauthenticated connection is refused at
  the handshake.
- Grants are a whitelist with no deny rules, granular to grantee (down to one
  tab) × root node × list of types × right. They are per document: field-level
  grants were cut (**Decided**, user, home-tree plan phase 2); every outgoing
  message passes the recipient's grants at one egress point, which lets a
  document through whole or not at all.
- Nothing is reachable without a grant, and nothing stands in for one: there
  are no collection-declared rights or exempt recipients. **Decided by the
  user, 2026-10-04:** the mesh is project-agnostic, so even a server's own tabs
  get their rights as (very permissive) grants, not as a blank check.
- Grants for a direct link are delivered by the brokering server at link setup.
- Blob grants are derived from the documents that reference the blob
  (implemented as egress-derived access, see [Blobs](#blobs)).
- Secrets are a grant pattern (own rtype, write-only, never granted to remote
  peers, encrypted at rest), not a separate channel.

## Architecture overview

### Three packages

**`@vspark/mesh`** — Core replicated store (no React, no IO, no DB):
- `MeshPeer` — peer identity + transport registry + subscription management.
- `Collection<T>` — typed id-keyed store with parent-child hierarchy (containment index), channel-tagged writes, read + write API, observe taps for durability.
- `Replica` — per-path HLC LWW storage (atomic history per key), tombstones, ephemeral overlays with composed-read cache, snapshot + apply mechanics.
- `ChannelRegistry` — named delivery channels with declared semantics (reliable/lossy, stamped/ephemeral, acking); four built in (`channels.ts`).
- `GrantStore`, subscription overlap and delegation chains (`grants.ts`) — the whitelist access model; see [Grants](#grants).
- Transport SPI + loopback implementation for testing.

**`@vspark/mesh-react`** — React hooks (useSyncExternalStore), all in `packages/mesh-react/src/index.ts`:
- `MeshProvider` (`<MeshProvider peer>`), `useMesh()`, `useCollection(rtype)` — provide the app's peer once, reach any collection by name.
- `useMeshDoc(collection, id)` — read a single document (overlay-aware).
- `useMeshSubtree(collection, rootId)` — read a subtree + descendant list.
- `useMeshChildren(collection, parentId)` — read immediate children only.
- `useMeshAll(collection)` — read all entries.
- `useMeshValue(collection, id, path)` — bind a single path value: `[value, setValue]`.
- `useMeshSelector(collection, selector, compute, opts?)` — the core helper the others are built on; serves a referentially stable derived value. `opts.skip(change)` ignores changes the value does not depend on (read once per subscription). `opts.deps` lists the values `compute` captures besides the collection (an id, a kind; strings / numbers / booleans / null); they are part of the cache key, so a selector closing over an argument recomputes when the argument changes. Before `opts.deps` (commit `8e852d37`, branch `bugfix/core-audit-bugs`) the key was `rtype|selector` only, so e.g. `useBehaviorGraph(behaviorId)` under `'**'` kept serving the previously selected behavior's graph (audit bug #3). Users: `useBehaviorGraph` (`mesh/behaviorGraphs.ts`), `useServerStatuses`, `useVisibleOverrides` (`mesh/runtime.ts`). A hook whose `compute` captures an argument passes it in `deps`.
- `useMeshField(collection, id, path, fallback, opts)` — bind one control to one field: draft while editing, throttled `preview` writes (default 33ms, `previewIntervalMs`), one commit on release; `livePreview: false` keeps the draft local until commit.
- `useMeshStatus(peer)`, `useCanWrite(peer, collection)`, `useMeshCanWrite(collection)` — connection/ack status and authority reachability.

All subscribe to the replica via `useSyncExternalStore` and auto-unsubscribe on unmount.

**`@vspark/mesh-transports`** — Transport implementations:
- `WsServerTransport` — `/mesh` route (authenticated hello handshake, participant id composition `${serverPeerId}#${tabUuid}`); see [Tab authentication](#tab-authentication).
- `WsBackendTransport` — Browser client with auto-reconnect and offline write gating; sends the token in each hello and calls `onUnauthorized` on close code 4401.
- `WebRtcTransport` (`./webrtc` export) — tab↔tab direct links, dialing from the core roster; see [Direct links (tabs)](#direct-links-tabs).
- WebRTC adapters for server↔server and tab↔remote-server edges (ServerMesh, BrowserPeerMesh wrapping) — planned.

### Core invariants

**One retained channel per collection.** Retained = what the replica stores, snapshots serialize, acks guard, durable peers persist. Ephemeral channels are transient per-key overlays (e.g., preview drag frames; never snapshots, never acked, never persisted).

**Subscribing to ephemeral auto-includes retained.** Opting out of model updates is never the intent — preview subscribers always also get the base state.

**Channels are delivery semantics, not data layers.** A channel declares transport reliability, HLC stamping, retention, and ack requirements. Composition of multiple sources driving one value (e.g., base / clip-override / runtime-override) happens via app-level conventions on sub-paths with a shared deterministic resolver, not via channels. But the channel a write arrived on *is* the authoritative statement of what the write means — see [Committed vs preview](#committed-vs-preview--the-channel-is-the-discriminator).

**One authority per document**, gated while reachable, with three-outcome acks (who it is: [Authority](#authority)):
- `acked` — applied + persisted by authority.
- `corrected` — authority applied a normalized/clamped value; the corrected value supersedes everywhere.
- `rejected` — authority refused; current value included in the nack so no refetch round-trip needed.

**Recency-gated revert on ack timeout.** Authority unreachable mid-flight: reverted *only if the current value still carries the write's HLC stamp* — a read-only check that's safe under concurrent writes. Revert is *local-only* (no compensating broadcast); reconnect reconciliation from the authority is the real repair. Brief divergence among non-authority peers during an outage is accepted.

**Legacy bridge echo guard.** The legacy sync.document ↔ mesh replica mirror taps sync.document.upsert to watch for writes from the mesh side; when a write originates from the mesh (`origin === peerId`), the bridge skips applying it back to the document (detected via `applyFromMesh` ids). This prevents echo feedback while the two layers converge.

### Authority

Who decides a committed write to a document (acks, corrects or refuses it) is
the **home of the document's tree** (`MeshPeer.deciderFor`; **Decided**, user,
phase 3 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md)). This
replaced `authorityFor`'s four steps: the collection's `authority` override,
then a tab's own server, then whoever granted this peer the write, then this
peer. The `authority` field of `CollectionConfig` is gone with them. Nothing is
configured per peer: the answer follows from where the document sits.

- **Finding the home** (`MeshPeer.homeOf(rtype, id)`). The peer walks the
  containment index up from the document. The walk ends at a `home` document,
  or at a parent this peer doesn't hold but whose declared rtype is `home`. For
  that second case the peer keeps the rtype each document names for its parent
  (`parentTypes`, next to the index). An example: a tab's projects name its
  server's home, which the tab doesn't hold. The walk finds no home at a root
  that isn't a home, at a parent the peer doesn't hold that isn't a home, at a
  document the index lacks, or on a cycle. It does not take the hop from a
  participant to its server that grant coverage takes (`outerParent`, see
  [Grants](#grants)).
- **A tab's home** (short-lived, `<server>#<tab>`) is decided by the tab
  itself, like any other home (since phase 4; `deciderFor` no longer hops
  from a participant to its server). Its server holds a cache of it while the
  tab is linked (see [Presence documents](#presence-documents)). *History:*
  in phase 3 the tab's server decided it, an interim rule (open question Q1
  of phase 3) that the old presence machinery relied on.
- **A subtree cached from another home**, such as a mounted collab scene.
  Since phase 5 the receiving peer places the shared root under its share
  document in its own index (see [Shares and mounts](#shares-and-mounts)), so
  the walk stops at the share document and the home is the share's `home`
  field (**Decided**, user, design point 2). A tab holds its server's share
  documents and walks the same way. *History:* in phase 3 and 4 the walk
  ended at the author's project, which the receiver doesn't hold, and the
  home was the issuer of the grant the subtree arrived under (`cachedHomeOf`,
  an interim fallback; removed with `cachedHomeKey` and its warn-once set).
  When two homes share the same root, the share held first places it and so
  names who decides; the other is listed and never placed, and a warning is
  logged once (*inferred*, phase 5; was open question Q4 of phase 3). Whether
  this peer may make the write at all is still the grant check
  (`grantorOfWrite`): a write to a read-only cache is `denied`.
- **No home found** (many test collections hang off nothing), and
  `canWrite()` without an id: a participant's server, else this peer.

In the two-server collab case (A authors scene S in its project P, B mounts
S, T is B's tab, TA is A's tab; tests in `packages/mesh/test/homeDecides.test.ts`):

| peer | walk from a node of S | decider |
|---|---|---|
| A | node → S → P → home A (held) | A itself |
| TA | node → S → P → `home A` (not held, parent rtype `home`) | A |
| B, T | node → S → share `share:A:S` (held; S placed under it locally) | A, the share's `home` |
| B / T, a node of B's own | … → project → home B | B |
| B / T, `vp:B#t` | → home `B#t` (a tab's home) | the tab `B#t` (on T: itself) |

**Routing is separate from deciding.** The decider is often not a link: a tab
never links to another server. A write travels hop by hop toward its decider
(`hopToward` → `nextHop`: the decider if linked, else its server, else this
peer's upstream), and each hop applies it optimistically. A server on the way
passes it on and carries the decider's ack back to the writer (`forwardAck`).
When a refused write came through such a forwarder, the deciding peer restates
the current document, or its removal, under a fresh stamp to every subscriber
(`issueCanonical`), so the forwarder and its tabs converge too. A correction
reaches the forwarder with the ack and goes on to its subscribers.

While no hop reaches the decider:

- A local guarded write is rejected where it is made (`authority-offline`).
  `Collection.canWrite(id?)` reports this ahead of time (`peer.reachable`), so
  a shared space is read-only on the other side.
- A server whose tab made the write refuses it as soon as it arrives
  (`authority-offline`), with nothing applied. *Inferred; open question Q3 of
  phase 3.* Before phase 3 such a server applied the write and the writer timed
  out.
- Any other peer that receives the write applies it without acking it, as
  before. It got the write as a subscriber, so it never nacks a write the home
  may still accept.

Tests: `packages/mesh/test/homeDecides.test.ts` (share-based deciders, the
two-issuer rule), `packages/mesh/test/sharedSpace.test.ts`,
`packages/mesh/test/shares.test.ts`.

## Homes and the tree

Phase 1 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) (design
points 1, 4, 5). **Decided** (user, 2026-12-23): every peer has a home document
matching its peer address, and every document is a child of its home or a
descendant of it — directly, or through the project its content belongs to.

**The built-in `home` type** (`packages/mesh/src/home.ts`: `HOME_RTYPE`,
`HomeDoc`, `HOME_MODEL`, exported from `@vspark/mesh`):

- **Id** = the peer's address (`MeshPeer.id`); that is the "peer id"
  standard field, so there is no separate `peerId` field (*inferred*).
- **`kind`**: `'server'` for a peer with no upstream, `'client'` for a
  participant of a server (id `<server>#<tab>`). Vocabulary chosen to match
  `makeClientParticipantId` (*inferred*).
- **`displayName`**: from `MeshPeerConfig.identity.displayName` when given.
  Neither the backend nor the tab passes one today, so homes have no display
  name yet (open question in the plan).
- **Channel** `runtime`: retained and stamped, not acked, never persisted.
  Parent: none — a home is a tree root.
- **`validate`**: a home op is accepted only from the peer it names
  (`id === origin`) and with a known `kind`.
- The `MeshPeer` constructor opens the collection itself (`collection()`
  uses `HOME_MODEL` for `rtype === 'home'`) and puts the peer's own home,
  stamped with `clock.tick()`, before any transport starts. An app that
  declares `home` in its models gets a constructor error. Accessors:
  `peer.homeId` (= `peer.id`) and `peer.home()`.
- **Lifetime and travel.** A server's home stays in its own replica: no
  grant the app issues names the `home` type. A tab's home (short-lived)
  travels to its server since phase 4: the tab grants its server read on its
  home tree itself (`issueHomeGrant`, grant id `home:<tab id>`, types `home`
  plus every retained type the tab has opened, issued again as it opens
  more), and the server caches that tree while the tab is linked (see
  [Presence documents](#presence-documents)). `HOME_MODEL.validate`
  (`id === origin`) still holds on the cache, since a relayed op keeps its
  origin. The tab's home document reaches its server and not the server's
  other tabs. Before phase 4 no home travelled (*inferred*, phase 1). Tests:
  `packages/mesh/test/home.test.ts`, `packages/mesh/test/homePresence.test.ts`.
- "Home" in `peer.ts` / `wire.ts` means only this document; the code that
  used the word for a participant's upstream server (`directLinks`,
  `announceLinks`, `nextHop`, `LinksMsg`) now says server or upstream.

**Child types.** An app hangs a type off a home by declaring
`parent: (d) => ({ rtype: 'home', id: <peer id> })`, and can add its own child
types the same way. The mesh reads the parent's `id` for containment and,
since phase 3, its rtype to recognise a home it doesn't hold (see
[Authority](#authority)). Shared code doesn't import the mesh, so `models.ts` spells the
rtype out (`const HOME = 'home'`) with the helpers `homeOf(field)`,
`inProject(field = 'projectId')` and `either(...)`.

**Where each model hangs** (`packages/shared/src/models.ts`, `MODELS_VERSION`
6 since phase 6 put writer-tree patches (`spawn` and scoped `data_field`
with `home`) under the writer's home; 5 when phase 5 added `mountOf` to
`scene_node`; 4 when phase 4 dropped the `presence` flag; test `packages/shared/test/models.parents.test.ts`):

| under | types |
|---|---|
| its home | `project` (`home`), `plugin` and `plugin_name` (`server`), `plugin_catalog`, `plugin_status`, `plugin_command`, `hotkey_command` (`home`, the server's peer id; a tab sets it on its commands to its own server); `data_field` with global scope and `server_status` without `of` (`home`, fallbacks); writer-tree patches: a `spawn` or a scoped `data_field` that carries `home` (`home` is checked first, see [Runtime patches in the writer's tree](#runtime-patches-in-the-writers-tree)); `project_archive` importing a project file (`home`, fallback); `viewer_presence` (the page's home, from its id `vp:<address>`, `viewerPresenceHome`) |
| its project | scene roots (`scene_node` whose `rootSceneNodeId` is its own id) and compose scenes (`compose_layer` roots), `action`, `logic` with `ownerKind: 'project'`, `variable`, `runtime_variable`, `emotion_profile`, `plugin_account`, `plugin_app`, `audio_settings`, `video_settings`, `audio_route`, `video_route`, `asset_file`, `theme`, project-wide `sound_cue`, `obs_command`, `theme_file`, `library_command`, `project_archive` (export / asset pack import) |
| an entity | as before: nodes, behaviors, effects, clips, graphs, playback, runtime overrides, spawns, scene-scoped data fields and sound cues, statuses with `of`, looks |
| its holder's home (built in) | `share`, see [Shares and mounts](#shares-and-mounts) |
| nothing | `home` (the root), and `node_stream`: a frame keyed by its subject node's id and routed through that node's entry, so a parent of its own would collide with the node (open question in the plan) |

Design point 4 (**decided**, user): routes and project commands under the
project; `plugin_command` and `hotkey_command` under the server home —
commands sit in the tree of the peer that receives them. The other rows follow
the review notes' table, also accepted by the user. A `parent` returns null
otherwise only for a malformed document (its field missing).

**How a project names its home** (*inferred*, no migration): the value is
derived, not stored. Only this server's own projects are documents (the
peer-owned rows of migration 040 never were, and migration 076 deletes them in
phase 5), so the project resource's `load`
(`backend/src/sync/resources.ts`) sets `home` to this server's peer id, and
`guardProject` (`backend/src/mesh/index.ts`) sets it on every write, whatever
the writer sent. A tab creating a project sends its server's peer id; on the
tab that parent is a home it doesn't hold, a dangling parent the index allows.
A mounted scene root names its author's project, which the mounting peer
doesn't hold — dangling in the document, and since phase 5 placed under its
share document in the mounting peer's index (see [Shares and
mounts](#shares-and-mounts)).

**Grants were unaffected by phase 1** (history; phase 2 replaced the grant
shape, see [Grants](#grants)). In phase 1 coverage walked down only, every
subtree grant was rooted at a scene root or scene node, and every other grant
was type-wide, so the new parents (above scene roots, or putting root-level
types under a project or home) changed no grant, subscription or
`authorityFor` answer (phase 3 replaced `authorityFor` with `deciderFor`, see
[Authority](#authority)). Tombstone ancestor chains (migration 042) now end in
`…, sceneRoot, projectId, homeId`; chains persisted before phase 1 lack the
last two and are not backfilled (see [tombstone
ancestry](#tombstone-ancestry)).

## Shares and mounts

Phase 5 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) (design point
2, **Decided**, user, 2026-12-23, unless marked *inferred*). Built on
`feature/mesh-home-mounts`, not committed yet. Code: `packages/mesh/src/share.ts`
and the "shares and mounts" block of `peer.ts`; tests
`packages/mesh/test/shares.test.ts`, `homeDecides.test.ts`,
`cacheRule.test.ts`.

```
Server B (receiving peer)                         Server A (author, home of S)
home(B)
 ├─ project L (B's)                               home(A)
 │   └─ scene_node M  kind 'scene'  ◄── mount      └─ project P
 │        components.remoteRef {A, S}                  └─ scene_node S (shared root)
 │                                                          └─ … content
 └─ share  "share:A:S"   ◄── cache root (built-in, B's own)
      home: A, root: scene_node S, grants, link
      └─ (B's index only) S  ── cached subtree, content untouched (S still names P)
```

**Share documents** (`SHARE_RTYPE = 'share'`, `ShareDoc`, `SHARE_MODEL`,
exported from `@vspark/mesh` with `shareIdFor` and `GrantOffer`):

- **What makes one.** A grant delivered from another server is an offer. A
  server keeps one share document per (issuing home, shared root): the mesh
  creates it from grant delivery, updates it as the grants change and removes
  it when they are withdrawn (`syncShares`). App code issues the grant and
  reads the share documents; it writes none. Only `yours` grants count whose
  issuer is the sender, that narrow nothing, and whose grantee is this server
  or `'*'`. Tabs don't make shares; they read their server's.
- **Fields.** `id` = `shareIdFor(home, rootId)` = `share:<home>:<rootId>`
  (deterministic, so a mount can name its share before it exists); `holder`
  (the receiving server; the share's parent is its home); `home` (the issuer:
  who decides the cached subtree); `root`; `types` and `rights` (unions of
  the grants'); `grants` (as delivered, sorted by id); `offer` (the first
  grant's `offer`); `link` (`'up'` / `'down'`, kept current as the link to
  `home` comes and goes).
- **`Grant.offer`** (`@vspark/shared/sync`, *inferred*): `{ name?, kind? }`,
  the app's description of what a grant offers. The mesh copies it onto the
  share document and never interprets it. vspark's collab grants carry
  `kind: 'scene'`, object shares `kind: 'object'`.
- **Writes.** Committed channel, written by the mesh as one local set off the
  undo stack. `validate` accepts a share only from its holder. An app model
  named `share` is a constructor error, as for `home`.
- **A link drop changes only `link`.** The grants and the share stay, as they
  do for any delivered grant (see [Caches follow their
  subscriptions](#caches-follow-their-subscriptions)).

**The local graft.** The shared root still names its author-side parent
(principle 2), but on the holder it is placed under its share document in the
containment index (`indexUpsert`, `placeByParent`, and again when a share
appears or goes). So:

- **Who decides** a write to the cached subtree: `homeOf` / `homeKey` stop at
  the share document and return its `home` (see [Authority](#authority)).
- **Coverage through a share** counts only for a grant whose grantee is the
  share's holder (`descFor` / `sharesBetween`): the holder's own tabs reach
  the cache under their ordinary grant on the holder's home, and nothing that
  was shared with a server is shared on (**Decided**, no re-sharing). The
  rule is written against the holder rather than "this peer" so it holds on a
  tab as well, where the tab grant names the server (*inferred* in the
  build). vspark's tab grants list the `share` type for this.
- **Two homes, one root.** The share held first places the root; another
  share of the same root is listed, not placed, and a warning is logged once
  (*inferred*).
- **Index entries of other types.** A document with no parent that reuses
  another type's id no longer overwrites that type's index entry, and a
  collection removes only index entries of its own type (`indexRemove(id,
  rtype)`). Removing `cachedHomeOf` exposed this: such a document had made the
  receiver "decided by itself".

**Mount documents.** A model declares `mountOf(doc) → { home, root } | null`
(`ModelDecl`). vspark's `scene_node` reads `components.remoteRef {
ownerPeerId, remoteObjectId }` (`remoteRefOf` in `@vspark/shared/models`): a
kind `'scene'` node is a mounted collab scene, a `remote_object` node a placed
object. A mount is a document of the mounting server's own home; one share
may be mounted in several places.

**Lazy subscription.** On a server, `noteMount` (called from
`Collection.applyOp`, `forgetLocal` and after rollbacks) counts the mounts of
its own home per share. A share subscribes only while it is held and at
least one mount points at it (`reconcileShare`, an internal interest not
listed in `status()`). The interest opens or closes after the current set
commits, so a refused set opens nothing. With no mount left the interest ends
through the usual unsubscribe → `forgetDocs` → `DropMsg` path: the share stays
listed and its cache goes.

**Deleting a mount** is an ordinary delete of the mounting server's own
document; undo recreates it, which subscribes again. Before phase 5 a delete
of a mounted scene root was swallowed by a `beforeTx` hook and turned into an
unlink (see [Hooks and swallowing](#hooks-and-swallowing)).

**Unsharing** removes the grant, so the share document goes and its cache is
forgotten (**Decided**, user, phase 4: no local copy is kept).

## Collection API

### Reads (synchronous, local replica)

```ts
collection.get(id)          // T | undefined (retained + ephemeral overlay)
collection.all()            // Map<id, T>
collection.children(id)     // immediate children (from containment index)
collection.subtree(rootId)  // descendants + flat array [root, ...children]
```

The containment index is maintained automatically from the `parent?(doc) → {rtype, id} | null` function declared in the collection schema.

An unstored whole-document write (an unstamped `control` / `preview` op, path
`''`) of an id the replica doesn't hold is placed in the index by the parent it
carries (`Collection.applyOp`, `packages/mesh/src/collection.ts`), so subtree
subscriptions and grants match it. Before this (fixed on `feature/mesh-blobs`)
such documents were never indexed, and a control document under a subscribed
subtree never reached the subscriber. A preview over a stored document keeps
the stored document's place. The writer places an *addressed* unstored write
(`to`) the same way before transmitting it (`MeshPeer` local write path), since
it isn't applied locally and the egress filter needs its place to let it
through. Test: `packages/mesh/test/ephemeralPlacement.test.ts`.

Since phase 1 of the home-tree plan (`placeByParent` and `dropUnstoredPlace`
in `peer.ts`; `MESH_PROTOCOL` 2, 3 since phase 2):

- **No overwrite.** The index is keyed by bare id across every type. An
  unstored document is placed only if the index has no entry for its id, or
  the entry already belongs to its own rtype; an entry of another type with
  the same id (e.g. the scene node a `node_stream` frame is about) is left
  alone. The same check guards the provisional placement of an incoming op
  and the placement of a `tx`'s creates, and a refused create's rollback
  removes only an entry that create made.
- **No lasting entry.** In a collection with no retained channel (the command
  types, `node_stream`, `sound_cue`), the entry placed for an unstored
  document exists only while the op is routed: it is removed after `fanout`
  (local write), after `transmit` (local addressed write), or once an incoming
  op has been forwarded, answered as a reply, or applied and relayed — and
  only if that write created it. Before this, every command request left one
  permanent index entry under its parent. Unstored previews over stored
  documents keep the stored document's place, as before.
- A reply to a request carries no parent of its own and is sent after the
  request's entry has gone. Every grant on a command type today is type-wide,
  so this has no effect yet; a grant scoped to a subtree would not carry such
  a reply (noted for phase 2).

### Writes (apply local → fan out → ack lifecycle)

```ts
collection.create(doc: T): WriteHandle       // new id, apply, broadcast
collection.update(id, partial: Partial<T>): WriteHandle  // path merge
collection.set(id, path: string, value): WriteHandle     // single cell
collection.remove(id): WriteHandle           // tombstone + broadcast
collection.removeTree(id): WriteHandle[]     // id + its cross-type containment subtree, one undo action
```

`WriteOpts` (last argument of every write): `channel`, `undo: false` (see
[Undo / redo](#undo--redo-per-peer)), and `to` — addressed delivery, see
[Addressing and request/reply](#addressing-and-requestreply). `to` is
only allowed on unstamped channels: a write with `to` on a stamped channel
throws (`Collection.writeChannel` → `requireUnstamped`; covered in
`control.test.ts`), because shared state is never per-recipient.

All writes are subject to:
- Reachability gating: if no link leads toward the peer that decides the write (see [Authority](#authority)), a guarded write is rejected synchronously (`authority-offline`); UIs consult `canWrite()`.
- Write-grant checks on receive, per document: a write needs the right on the whole document (see [Grants](#grants)).
- Ack lifecycle: the deciding peer applies, persists, and acks; timeout triggers recency-gated revert. A `batch` is decided whole (see [Writes that travel together](#writes-that-travel-together-tx)).

**`removeTree(id)`** (`MeshPeer.removeTree`, also on `Collection`) walks the
peer's containment index from `id` — across rtypes, so a node's behaviors,
effects, clips, graphs and animation clips are included — and removes every
document it holds, children first, inside one `batch` (one undo action). Only
document collections take part (retained channel with `ack: 'authority'`);
runtime-channel state is left to its author. Ids the peer no longer holds are
skipped, which is what lets the backend persistence tap call it on a doc that
was just removed to sweep its dependents. The removes travel as one `tx` (see
[Writes that travel together](#writes-that-travel-together-tx)). See
[Structural writes](#structural-writes--a-subtree-delete-must-remove-descendants-explicitly).

### Hydration (durable peers, boot)

```ts
collection.put(doc: T, { v: HLC }): void   // apply with HLC stamp; LWW vs live replicas
collection.putTombstone(id, v: HLC, ancestors?: string[]): void  // mark deleted
```

These apply without broadcasting and never trigger acks (the source of truth for the stamps — the persistent store — is already responsible for ordering).

`ancestors` (nearest first) is the chain persisted from the remove's
`AppliedChange.ancestors`; it restores where the deleted entity sat, so
subtree-scoped grants can still decide who may receive the tombstone (see
[Tombstone ancestry](#tombstone-ancestry)). The backend stores it in
`mesh_tombstones.ancestors` (migration 042).

### Observation

```ts
collection.observe(selector, callback): Unsubscribe
//   selector: id | { subtree: id } | '**' (all changes)
//   Change<T> = { op: 'upsert' | 'patch' | 'remove', id, path?, doc?, v?, origin, channel }

collection.onCommitted(callback): Unsubscribe
//   sugar: only remote-origin, retained-channel changes
//   (for durable peers' persist taps)
```

### Status & authority

```ts
collection.canWrite(id?): boolean  // false while no link leads toward whoever decides (see Authority)
```

### Config

Document types are declared once and handed to every peer:
`createMeshPeer({ models, channels })`. A `ModelDecl`
(`packages/mesh/src/collection.ts`) holds what every peer knows about a type:
`parent`, `validate`, `channels`, `clockFields`, and since phase 5 `mountOf`
(a mount document names the subtree of another home it mounts; see [Shares and
mounts](#shares-and-mounts)). (The `presence` flag went in phase 4, see
[Presence documents](#presence-documents).) vspark's declarations live in
`@vspark/shared/models` (`MODELS`, plus `TAB_MODELS`, the types a tab opens),
so backend and frontend can't disagree on a parent or a channel list.
`peer.collection(rtype, local)` opens a declared type, and `local` adds what
only this peer contributes. A local `validate` runs after the declared one, on
its result.

`CollectionConfig` is a type alias of `ModelDecl` since phase 5: its one
peer-local field, `beforeTx` (a hook that saw each set of committed writes
before any of it was applied), went with the `scene_node` hook that was its
last user (see [Hooks and swallowing](#hooks-and-swallowing)). Who decides
writes is not config: it is the home of the document's tree (see
[Authority](#authority); the `authority` override went in phase 3). What other
participants may do is not collection config at all: it is grants (see
[Grants](#grants)).

Peer-wide config (`MeshPeerConfig` in `peer.ts`) includes
`clockHandshakeTimeoutMs` (see [Clock fields](#clock-fields)) and `now`, the
wall-clock source. `now` drives both the peer-clock sampler and the HLC write
stamps, so a test can give a peer a skewed clock.

## Undo / redo (per peer)

Undo/redo is a **first-class primitive of the peer** (`MeshPeer`, in
`packages/mesh/src/peer.ts`), so any client that mutates through the mesh gets
it for free, collaboration-safe by construction.

- **Logging.** In `localWrite`, every committed (retained-channel, non-hydrate)
  write this peer *authors* pushes a `{ rtype, id, op, before, after }` entry —
  `before`/`after` read from the replica (`raw(id)`, overlay-free) around the
  apply. **Preview/ephemeral writes are never logged**: the commit is the action
  boundary, so gizmo-drag coalescing is a non-issue. Remote-authority writes are
  logged only once the authority confirms (acked / corrected value); a rejected
  or timed-out optimistic write leaves no entry. Depth-capped (default 100).
- **Opting out.** `WriteOpts.undo: false` keeps a committed write off the stack.
  It suppresses the entry only — the write applies, replicates, persists and acks
  like any other. For changes that are not document edits: **Decided:** transport
  controls (play / pause / stop, and scrub-release) pass `undo: false`, because
  otherwise pressing Play makes the next Ctrl+Z un-pause rather than undo the
  user's last edit.

  Sharp edge worth knowing before using it on a doc users also edit: the guarded
  policy skips an inverse when the doc changed since the entry was logged, and it
  compares values — so it cannot tell a collaborator's edit from a non-undoable
  one. An `undo: false` write therefore **guards the doc against its own earlier
  entries**, and an undo that would otherwise apply is skipped. That is the
  conservative direction (skip rather than clobber), and transport state does not
  hit it because it lives in its own collection with no undoable writes. Pinned
  by "SHARP EDGE: an opted-out write blocks a later undo of the same doc" in
  `packages/mesh/test/undo.test.ts`.
- **Replay.** `peer.undo()` re-emits the inverse as a fresh committed write
  (`created→remove`, `removed`/`modified`→restore prior doc); `redo()` re-applies
  the forward direction. Because the inverse is a normal write, propagation,
  persistence, and LWW convergence all fall out of the standard path — no bespoke
  protocol. A new committed write clears redo.
- **Per-peer stacks.** Undo only ever replays *this peer's* own actions (the
  agent loopback peer, once it exists, has its own stack).
- **Grouping (`peer.batch`).** `batch(fn)` groups every committed write `fn`
  *issues* into one `UndoGroup`, undone and redone as a unit; a write outside a
  batch is its own group of one, and nested batches join the outer one. The
  batch's writes also travel as one `tx` per recipient, and an undo or redo of
  the group goes back the same way (see
  [Writes that travel together](#writes-that-travel-together-tx)). Two
  properties matter and are easy to break:
  - **Membership is bound at ISSUE time, not at log time.** With a remote
    authority the entry is only pushed on ack, by which point the batch has long
    since closed — so `localWrite` captures `this.currentGroup` alongside the
    pending ack (`peer.ts`, `undoGroup`). The consequence for callers: **issue
    every write inside the batch and await the acks afterwards.** Awaiting one
    write's ack before issuing the next puts them in different actions. See
    `commitPromoteLayerToNode` in `frontend/src/mesh/layerWrites.ts`, which
    creates the 3D node and removes the 2D layer in one `meshBatch` for exactly
    this reason — grouped wrongly, undo leaves the node behind while the layer
    returns, a state the user never authored.
  - **A group reaches the stack on its first CONFIRMED write** (`pushUndo`), so a
    batch whose writes are all rejected leaves no action behind, and later
    confirmations append to the group already placed. Undo is all-or-nothing
    across the group and replays entries in reverse issue order (children were
    removed before their parent, so the parent must come back first).
- **Recorded steps (`peer.recordUndoStep({undo, redo})`, type `UndoStep`).** For an
  action that is not a document write — e.g. a server-side file copy over a control
  command — the caller records its own step. It joins the open batch's undo group (or
  forms its own group outside a batch). Undo runs recorded steps after the group's
  document inverses, in reverse order; redo runs them in forward order. The guarded
  policy never checks them. Frontend wrapper: `meshRecordUndoStep` in
  `frontend/src/mesh/peer.ts`; first user is the Assets dock batch copy
  ([asset-management.md](asset-management.md#selecting-several-files)). **Decided**
  (user, 2026-12-17): a custom undo step in mesh rather than tab-authored asset docs.
  Tests: "recorded steps" in `packages/mesh/test/undo.test.ts`.
- **Concurrency policy** (`MeshPeerConfig.undo.policy`): `guarded` (default)
  skips an inverse when the doc's current committed value diverged from what this
  peer left it at (a collaborator edited it since); `naive` is last-writer-wins.
- **API:** `undo()`, `redo()`, `canUndo()`, `canRedo()`, `undoStatus()`,
  `clearUndoHistory()`, `onUndoChange(cb)`, `recordUndoStep(step)`. Test matrix in
  `packages/mesh/test/undo.test.ts`. Design:
  [plans/mesh-native-undo.md](../plans/mesh-native-undo.md).

**Who authors decides who can undo.** Undo logs on the peer that *authors* the
committed write, and nowhere else. A UI write that travels over REST is authored
by the **server** peer — it lands on the backend's process-global stack (shared
across every tab) and on nobody's tab stack, so the user cannot undo it. This is
the single reason the write migration matters beyond tidiness.

Current state, per rtype:

| rtype | UI write path | Undoable in the tab |
|---|---|---|
| `scene_node` | tab peer (`frontend/src/mesh/writes.ts`) | yes |
| `compose_layer` | tab peer (`frontend/src/mesh/layerWrites.ts`) | yes |
| `behavior` | tab peer (`frontend/src/mesh/behaviorWrites.ts`) | yes |
| `camera_effect` | tab peer (`frontend/src/mesh/effectWrites.ts`) | yes |
| `track_clip` | tab peer (`frontend/src/mesh/clipWrites.ts`, per element) | yes |
| `logic` | tab peer (`frontend/src/mesh/logicWrites.ts`) | yes |
| `clip_playback` | tab peer (`frontend/src/mesh/playbackWrites.ts`), `undo: false` | no — deliberately; transport is a view action, not a document edit |
| `project` | tab peer (`frontend/src/mesh/projects.ts`), `undo: false` | no — **Decided** (user, 2026-12-14): not an edit inside a project, and the undo stack spans pages ([projects.md](projects.md)) |

Tab writes are mesh-only: the REST fallback ladder that used to live in
`writes.ts` is gone (mesh-store-surface step 3). A write while offline or
without a grant fails and is reported ([Write outcomes](#write-outcomes-are-visible)).
The one REST path left is a **projected remote node** (a Phase-6 placed
object, owner-authoritative): `commitNodePath` / `commitNodePatch` / the node
delete in `writes.ts` send it through `api.updateNode` / `api.deleteNode`,
until mesh-sole-channel W7. Those writes are not undoable, since the tab never
authored them.

Frontend plumbing (`meshUndo` / `meshRedo` / `meshBatch` / `onMeshUndoChange` in
`frontend/src/mesh/peer.ts`, keybindings, TopBar buttons, i18n, help) is in place
and lights up per write path as it migrates. A dedicated **agent loopback peer**
for assistant undo is not yet built.

**Commit granularity is a UI decision, and it is part of the undo model.** Every
committed write is one undo step, so a control that commits per keystroke makes
undo useless. `frontend/src/hooks/useMeshField.ts` owns that split for bound
controls (`onChange` previews on the `preview` channel, throttled to 33ms,
`onBlur` commits once; `set()` for
discrete controls that have no gesture); call the imperative helpers directly
only from call sites that can't obey hook rules.

## Channel mechanics

A collection's channels come from its declaration (or the local config):

```ts
const mesh = createMeshPeer({ identity, models: MODELS, transports });
const nodes = mesh.collection<Node>('scene_node', {
  validate?: (doc: unknown, ctx: ValidateContext<Node>) => Node,  // runs after the declared one
});
// ModelDecl: { parent?, validate?, channels? (default ['committed', 'preview']), clockFields? }
```

Four channels are built in (`BUILTIN_CHANNELS` in `packages/mesh/src/channels.ts`),
so every peer shares them without declaring anything:

| channel | transport | stamped | retained | ack | used for |
|---|---|---|---|---|---|
| `committed` | reliable | yes | yes | `authority` | document state: persisted by durable peers, acked, undoable |
| `preview` | lossy | no | no | — | high-frequency latest-wins data (gestures, sensor streams) |
| `runtime` | reliable | yes | yes | — | retained state that lives only while its author runs (server status, runtime overrides, data fields) — see [Runtime state](#runtime-state-the-runtime-channel). Kept like any cached document: a complete snapshot drops what it lacks, see [Caches follow their subscriptions](#caches-follow-their-subscriptions) |
| `control` | reliable | no | no | — | commands: delivered once, never retained (media commands, collab runtime events) |

`ChannelRegistry.define` still accepts app channels; nothing in the app defines
one today.

A write targets a channel via `set(id, path, value, { channel: 'preview' })`. Writes to the retained channel flow through ack authority; ephemeral writes always flow (no authority gating).

### Unstamped ops are applied once

Unstamped ops (`preview`, `control`) carry no HLC, so LWW cannot discard a
duplicate. Each one carries an `(epoch, seq)` identity instead (`qe` / `q` on
the envelope): `epoch` is fixed per `MeshPeer` instance, `seq` counts up. A
receiver keeps, per origin, the current epoch and a window of seen sequence
numbers (`alreadySeen` in `peer.ts`; window 1024, at most 4096 origins tracked)
and drops an op it has already applied or one from an older epoch of that
origin. This is what lets the same op arrive over more than one path.

### Addressing and request/reply

`WriteOpts.to` addresses an unstamped write to one participant. The author does
not apply it; it sends it to `nextHop(to)` and resolves `unguarded` (or
`rejected: 'unreachable'` when there is no hop). A peer that receives an op
addressed to someone else forwards it to its own next hop and applies nothing;
only the addressee applies it.

`nextHop` is the **routing seam**: it picks the first linked candidate of the
participant itself (a direct link), its server (`participantServer`), then this
peer's own server when it is a participant (a tab).

On top of addressing:

```ts
collection.request(id, data, { to, channel?: 'control', timeoutMs?: 5000 }): Promise<RequestOutcome>
collection.reply(change, data): void   // change.request is set on the receiver
// RequestOutcome: { status: 'replied', data } | 'timeout' | 'unreachable' | { status: 'error', reason }
```

`request` throws on a stamped channel. The receiver sees an applied change with
`change.request = { mid, from }` and answers with `reply`. A hop that cannot
forward a request answers `unreachable` on the addressee's behalf; any other
reply is accepted only from the addressee. Delivery is at most once, so a lost
request or reply ends in `timeout`. Tests: `packages/mesh/test/control.test.ts`.

App-level users (each a tab → own-server command, answered by the server, granted to
the server's own tabs only): `plugin_command` (Settings → Plugins tab, see
[plugins.md](plugins.md)) and `obs_command` (Add to OBS, see
[obs.md](obs.md#3-tab--obs-commands--obs_command); branch
`feature/obs-add-compose-scene`, not yet in `dev`) and `project_archive` (project
export / import, see [project-archive.md](project-archive.md)).

### Subscriptions and grant delivery

```ts
const sub = await mesh.subscribe({ types, root?, channels? });
sub.sources();      // the peers currently serving it
sub.unsubscribe();
```

A subscription names **what**, never **from whom**: documents of `types`, at
or below `root` if one is given (`Subscription` in `@vspark/shared/sync`;
`subscriptionMatches`). Without a root it means every document of those types
the source lets the subscriber read; the source filters each document at
egress. The peer serves it from every linked peer that granted it read
overlapping it (`sourcesFor`), plus that issuer's own participants over a
direct link, who serve on their server's behalf. It never subscribes to another
tab of its own server: those meet through the server. The set of sources
follows grants and links as they change (`reconcileInterest`), and the caller
keeps one handle throughout, across reconnects. `subscribe()` resolves when the
first source has sent its snapshot. `subscribe(sub, { signal })` ends the
interest when the `AbortSignal` aborts, also while it still waits for its first
source (the handle only exists once the promise resolves): a snapshot that
arrives later is not applied, and the promise resolves with the ended handle
(`packages/mesh/test/subscribeSignal.test.ts`). Until phase 5 the collab link
used it for a mounted scene removed while its author was offline; a share's
subscription is now internal to the mesh (see [Shares and
mounts](#shares-and-mounts)).

A peer learns its sources from **grant delivery**: when a link comes up, and on
every change, each peer sends the other a `grants` message (`GrantsMsg` in
`wire.ts`) with the grants that concern it, each with its `issuer` and a `kind`
(`DeliveredGrant`):
- `yours`: the grants it issued that cover the recipient (the recipient or its
  server is the grantee); to its own participants (its tabs) also the grants
  it *received* that cover them, so a tab knows that the scene another server
  shared with its server is readable at that server;
- `delegated`: to its own participants, the grants it issued to others, so a
  tab can check and serve those peers on its server's behalf over a direct
  link;
- `chain`: to a server, the grants it issued its own tabs that narrow a grant
  that server issued it (see [delegation chains](#delegation-chains)); to its
  own participants, every chain grant it received, so a tab can check the
  peers that write to it directly.

Only `yours` grants count as what others let this peer do (`receivedGrants`:
sources, write grantors, rosters). A chain grant is accepted
only from its issuer or from the peer's own server, which forwards it. On a
server, the `yours` grants another server delivers also make its share
documents (`syncShares`, see [Shares and mounts](#shares-and-mounts)).

Delivered grants outlive a dropped link: a space someone shared with us stays
theirs while they are away. The next delivery replaces them.

A subscription that reaches a source before the source's grant covers it is
**held**, not refused: the source answers `sub_wait` and admits it (`sub_ok` with
the snapshot) when a grant appears. That replaced the retry loops collab, shares
and the tab used to need. Revoking a grant drops what it no longer covers: the
source ends the subscription leg, and the subscriber forgets the documents
no received grant covers any more (see [Caches follow their
subscriptions](#caches-follow-their-subscriptions)).

### Link state

A tab tells its own server which participants it gets data from directly: a
`links` message (`LinksMsg` in `wire.ts`) listing the peers it holds an active
subscription leg with. The server records it per sender (`directLinks`) and,
when relaying a **lossy** op, skips recipients that reach the op's origin
directly — they already have it first-hand. Reliable ops are still relayed, as
the path that survives a direct link dropping silently; the receiver's dedup
(or LWW, for a stamped op) absorbs the second copy. Tests:
`packages/mesh/test/links.test.ts`.

### Compatibility check (version message)

**Decided** (user, 2026-12-23; [plans/mesh-home-tree.md](../plans/mesh-home-tree.md)
design point 3): peers upgrade together, and compatibility is checked as a mesh
concept. It replaced the `caps` capability negotiation (`tx`, `evict`) and the
model types kept declared only for older peers (`media_control`,
`runtime_control`).

How it is built (`packages/mesh/src/peer.ts`, `wire.ts`; tests in
`packages/mesh/test/compat.test.ts`):

- **Wire.** `VersionMsg { t: 'version', protocol: number, models: string }`.
  `protocol` is `MESH_PROTOCOL` (exported from `@vspark/mesh`, currently `6`:
  phases 1 to 5 of the home-tree plan bumped it; phase 4 replaced
  `EvictMsg` with `DropMsg` and added `SubOkMsg.complete`; phase 5 added the
  built-in `share` type and `Grant.offer`);
  `models` is `MeshPeerConfig.modelsVersion` (string or number, compared as a
  string, default `'0'`). The app passes `MODELS_VERSION` from
  `@vspark/shared/models` (backend `backend/src/mesh/index.ts`, tab
  `frontend/src/mesh/peer.ts`).
- **Link setup.** On a new link each side first sends its version message on
  the raw link. The link enters `links` — and clock sync, grant delivery,
  rosters, link state and interests start (`openLink`) — only once the other
  side's message matches both versions. A version message that arrives before
  the transport reports the link is kept (`earlyVersion`) and checked then.
- **Refusal.** A mismatch, or any other message arriving before the version
  message (an older peer that sends none), leaves the link unused
  (`refuseLink`): a `console.warn` and an entry in
  `MeshStatus.incompatible: MeshIncompatible[]` (`{ id, reason: 'protocol' |
  'models', theirs? }`). The entry goes when the link drops; a reconnect runs
  the check again.
- **Stale tab.** `frontend/src/mesh/staleTab.tsx` `watchStaleTab(peer,
  serverPeerId)`, started in `main.tsx` right after `initMeshPeer`: when the
  tab's own server is in `incompatible`, a full-page "This page is out of date"
  notice with a Reload button (`vs-stale-tab-reload`) and a help link
  (`vs-stale-tab-help`, `/docs/multiplayer#versions`) renders in its own React
  root. Strings `common:staleTab.*`; test `frontend/test/staleTab.test.tsx`.
- **Bumping `MODELS_VERSION`.** The comment beside it in `models.ts` asks for a
  bump whenever a change to the declarations (a type, a parent, a channel, a
  document shape another peer relies on) would be misread by a peer on the
  previous version. A hash of the declarations was not used because it can't
  cover parent functions (plan, design point 3).

### Direct links (tabs)

A tab links over WebRTC to tabs of **other** servers through `WebRtcTransport`
(`packages/mesh-transports/src/webrtc.ts`, export
`@vspark/mesh-transports/webrtc`), which `frontend/src/mesh/peer.ts` passes to
the tab's peer next to the WS transport (step 4 of
[plans/mesh-store-surface.md](../plans/mesh-store-surface.md)). Nothing in the
app wires a link up: once it is there, the subscriptions the tab already holds
gain the other tab as a source if its server granted ours read. All channels
travel it, committed ones included, since the deciding peer restates what
stands after a refusal.

*Historical:* before step 4 this was `DirectTransport` in
`frontend/src/mesh/directTransport.ts`, carried as mesh frames inside the legacy
`clientMesh.ts`. Both are gone from that path; `clientMesh.ts` now carries only
object-share and blob envelopes until mesh-sole-channel W7, so a tab pair holds
two WebRTC connections until then.

**Discovery (rosters).** **Decided (user, 2026-10-04):** discovery is a core
mesh feature. A server sends each server it shares with (a grant in either
direction, `sharesWith`) a `roster` message (`RosterMsg {t:'roster', peers}` in
`wire.ts`) listing its connected participants, and sends its own participants
the participants it heard about from those servers (`rosterFor`,
`sendRosters`, `handleRoster`). A tab's `wanted()` is the roster its upstream
server last sent. This replaces the legacy `/ws` `mesh_roster` for the mesh
peer (the legacy roster still drives `clientMesh`).

**Transport SPI hook.** `TransportHandlers` carries a `directory: PeerDirectory`
(`transport.ts`): `self`, `wanted()`, `onWanted(cb)`, `signal(to, data)`,
`onSignal(cb)`. A dialing transport dials and accepts only the peers in
`wanted()`, and exchanges link-setup data through `signal`.

**Signaling.** Link setup travels as a core `signal` message
(`SignalMsg {t:'signal', to, from, data}`), not as an op on a declared model
(that would need write grants on a signaling rtype across servers — a call made
in step 4, recorded for review). `routeSignal` forwards it by `nextHop`; a hop
accepts it only from the participant named in `from`, that participant's own
server, or (on a tab) its upstream.

**`WebRtcTransport` behaviour** (current, recorded for review): the smaller id
dials, the larger only answers; a dialer whose link fails redials after
`redialMs` (2s) while the peer is still wanted. Two data channels per link:
`mesh` (reliable, ordered) and `mesh-lossy` (unordered, no retransmits) for
`sendLossy`. ICE servers come from the tab's own server: the backend fetches
STUN/TURN (short-lived TURN credentials, 10 min) from the rendezvous every five
minutes and when the rendezvous becomes ready (`multiplayer/manager.ts`
`ensureIce`), and hands them to its authenticated tabs in the `/mesh` welcome
and as `{ t:'info', iceServers }` frames (`WsServerTransport.push`,
`WsBackendTransport` `onInfo`, `setTabIceServers` in `backend/src/mesh/index.ts`).
`WebRtcTransport` reads `iceServers` per connection (it may be a function), so a
new link always gets current credentials; links already up keep theirs. The
legacy client mesh still gets none. ICE arriving before
the remote description is buffered. Tests:
`packages/mesh-transports/test/webrtc.test.ts` (fake `RTCPeerConnection`) and
`packages/mesh/test/roster.test.ts`.

**Path reporting.** `MeshStatus.subscriptions` lists each subscription with the
peers serving it (its path); `MeshStatus.direct` (on a server) maps each of its
participants to whom it gets data from first-hand (from `links` messages). The
backend exposes the latter as `GET /api/mesh/status` → `{peers, direct}`, which
`e2e/tests-mp/collab.spec.ts` uses to assert the direct path.

- A participant (a tab) is an endpoint: it forwards nothing it receives, so a
  direct subscriber gets from it only what it authored.
- It admits a direct subscriber with the grants its server delegated to it,
  and a revoke at the server reaches it as the next delivery.
- **Asymmetry:** with a space shared one way, the author's tabs serve the
  mounting server's tabs directly, but not the other way round — the mounting
  server granted the author nothing. Previews from a mounting tab reach the
  author's tabs through the two servers. Rosters are symmetric, so both tabs
  still link; only the mounting side's tab uses the link as a source. Left as
  is in step 4.

### Snapshot & apply

On subscription with an unmet grant, the subscriber receives:
1. Snapshot of the retained channel's current state (all entries + their HLC stamps).
2. A watermark (HLC timestamp) bounding the snapshot's consistency.
3. Live ops after the watermark.

Applying a remote op checks the origin's write grants ([Grants](#grants)), translates declared clock fields, and runs the collection's `validate` before touching the replica. The snapshot and every later op pass the subscriber's read grants on the way out, document by document.

What the receiver does with what the snapshot lacks, and with its own
tombstones there, depends on whether the sender answers for that part
completely: see the next section.

### Caches follow their subscriptions

<a id="resubscribe-drops-runtime-documents"></a>
**Decided** (user, 2026-12-23; phase 4 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md), from the review notes'
"everywhere else the replica is a cache"):

1. A peer holds a document if it is the document's home or a subscription
   covers it.
2. A snapshot from the home, or from a cache whose subscription to the home
   is current, is complete for its scope. What it lacks is dropped locally,
   with no delete record, except this peer's own pending writes. A snapshot
   over a direct link (tab to tab) is never complete. (*Inferred* in the
   build: except for the sending tab's own home, which that tab is the home
   of.)
3. Unsubscribing, or losing a grant, drops what nothing else covers.
4. A cache keeps no lasting delete records for documents of other homes.
5. `persists` is "this peer is the home, or the document is in a persisted
   cache" (see principle 2 above).
6. A cache of a short-lived home (a tab's) goes when the link to that tab
   drops (see [Presence documents](#presence-documents)).

*History:* this replaced "Resubscribe drops runtime documents" (**Decided**,
user, 2026-12-22, audit round 2, P#2 "stale copies after a server restart",
option A, marked for observation), where a tab dropped *runtime* documents a
resubscribe snapshot lacked under seven conditions (`dropAbsentRuntime`,
`yieldStaleRuntime`, `heldFromSender`, `isRuntimeIn`, `servedElsewhere`,
`OutSub.sentAt`), and committed documents were only ever upserted and
tombstoned. Round 4 item 7 decision A ("a snapshot from your own server is
complete") is also superseded by rule 2. The rule now covers every retained
channel, committed included. The goal of the 2026-12-22 decision still
holds and is now met by rule 2: after a server restart an open tab keeps no
stale runtime state, because the restarted server is the home of that state
and its snapshot is complete (`frontend/test/spawns.restart.test.tsx`).

How it is built (`packages/mesh/src/peer.ts`, the "caches" block, and
`wire.ts`; tests `packages/mesh/test/cacheRule.test.ts`,
`homePresence.test.ts`):

**Wire.** `SubOkMsg.complete: SnapshotScope[]`, with `SnapshotScope { home,
root }`: the parts of the snapshot the sender answers for completely, where
every document it holds is in `docs`. `root: null` means the whole tree of
`home`. `SubOkMsg.tombstones` lists only documents outside every complete
scope: inside one, a document's absence says enough. `DropMsg { t: 'drop',
docs: {rtype, id}[] }` tells a subscriber that the sender stopped holding
those documents (they are not deleted). It replaced `EvictMsg`.

**Sender side** (`completeScopes`). Every peer lists its own home
(`{ home: this.id, root: null }`). On a server that scope also covers its
participants' homes, which it caches while they are linked. A server also
lists `{ home: H, root: R }` for each subscription of its own rooted at `R`
whose leg to `R`'s home `H` is active (a mounted scene, a placed object).
While that leg is not active (the author is offline), the server vouches for
nothing there, and its tabs keep what they hold. A tab lists only its own
home: it relays nothing, so it never vouches for the caches it holds.

**Receiver side** (`handleSubOk`). `acceptedScopes` takes a whole-home scope
only from that home itself, and a rooted scope from whoever sends it. A held
document is *inside* a scope when it sits at or below the scope's root (also
by its tombstone ancestry), or, for a whole-home scope, when its home
(`homeKey`) is that home or a participant of it. Then, in order:

1. Tombstones this peer holds inside a complete scope (and the leg's
   subscription) are forgotten (`forgetDocs`): the snapshot answers for those
   documents. This is the reset that mount stamps and `purgeMeshTombstones`
   used to do.
2. The snapshot's documents apply as before (clocks localized, `validate`
   with `decides: false`, upsert, then field patches). New: where a held
   copy inside a complete scope is stamped newer than the snapshot's (the
   sender restarted with its clock behind), its stamps are forgotten
   (`Replica.forgetStamps`) so the snapshot's copy applies; a server first
   sends its own subscribers a `DropMsg` for that document, so their newer
   copies don't block the relayed one. This is what `yieldStaleRuntime` did,
   for every channel.
3. Tombstones outside the complete scopes apply as before.
4. Held documents inside a complete scope that the snapshot lacks are
   forgotten.

A document is **kept** whatever the snapshot says when:

- this peer is its home (`isKept`, via `homeKey`);
- a write of ours to it awaits its decider's ack: our own (`pendingAcks`) or
  one this server forwarded for a tab (`forwardedAcks`, which now carries the
  key);
- it changed here after the leg's `sub` went out (`OutSub.touched`, which
  replaced `sentAt`): every change applied here (local write, op, drop) is
  noted on each leg that is not active yet (`noteTouched`), and the set
  clears when the leg becomes active. This covers relayed ops in flight and
  an op that arrived over a direct link before the server's older snapshot.

There is no runtime exception (since phase 6; before, `authoredHere` kept
runtime documents a server or its tabs had written inside another home's
scope). A home's complete snapshot governs everything under that home,
runtime documents included. Runtime state a server writes about another
home's documents is in its own tree (see [Runtime patches in the writer's
tree](#runtime-patches-in-the-writers-tree)), so the first rule keeps it.
Under the home of one of the server's own tabs the tab decides, and the
server's cache of its home takes the tab's snapshot as it is (a presence the
tab removed while the server's interest in its home was getting a new leg
goes).

A write that places a document provisionally (`placeByParent`: a create not
applied yet, an unstored command) leaves a removed document's recorded place
(`tombChains`, `tombHomes`) alone; applying the write clears it. Otherwise a
write that loses to a tombstone (a hydrate `put` older than the delete
record) would take the tombstone out of its scope, and a complete snapshot
could no longer reset it. Since phase 5 a write that does clear them and is
then rolled back (a refused set, a reverted pending write) puts them back:
`SetEntry` and `PendingAck` record the tombstone's prior chain and home, and
`restoreEntry` / `revertPending` restore them and place or un-place the
index entry again. Tests in `packages/mesh/test/cacheRule.test.ts`.

**Finding the home for these decisions** (`homeKey`). It walks like
`homeOf` and stops at a share document, returning its `home` (since phase 5;
before, a grant-issuer fallback, `cachedHomeKey`, found the home of a cached
subtree). For a removed document, the home recorded at the removal
(`tombHomes`) or found from its tombstone ancestry; when no ancestor in the
chain is held, the top of the chain is taken as the home (*inferred*, phase
5: needed for hydrated tombstones).

**One local drop** (`forgetDocs`, private). Each document (or bare
tombstone) is forgotten, children before parents: `Collection.forgetLocal` →
`Replica.forget` removes the document, its stamps, overlays, parked patches
and its tombstone, and the index and tombstone-chain entries go. It writes no
tombstone and sends nothing toward the home. Observers get a `remove` with
`dropped: true`, `origin` = the peer that caused it, no `v`. Unlike the old
`dropLocal`, the persistence taps run too, so a durable peer deletes its
stored copy. When only a tombstone was held, observers see nothing and the
taps get `{ op: 'remove', tombstoneCleared: true }` (documented on
`Collection.onCommitted`). Before forgetting, a server sends each subscriber
that its subscription served and that may read the document a `DropMsg`
(`announceDrops`); a tab sends none. Undo history is left alone.

**Receiving a drop** (`handleDrop`). Accepted only from a peer this peer has a
subscription leg to. Each listed document that a leg to that peer selects is
forgotten, and relayed on by the same path, unless this peer keeps it (own
home, pending write) or an active leg to the document's home itself still
serves it. A document already gone still has its tombstone cleared (until
phase 5 that was how a tab lost the tombstones of its own optimistic delete
of a mounted scene; see [Hooks and swallowing](#hooks-and-swallowing)).

**Unsubscribe** (`forgetUncovered`). When an interest ends, what it selected
is forgotten unless this peer keeps it or another interest selects it and a
received read grant covers it. It forgets exactly what the subscription
selected; it doesn't expand to subtrees (*inferred*).

**Grant loss** (`handleGrants` → `forgetUnreadable`). On a grant delivery over
a live link, the documents that were readable through that peer's old grants
and that no received read grant covers any more are forgotten (keeping own
home and pending writes). This runs before the share documents are brought in
line (`syncShares`), so tabs get the `DropMsg` while the share document still
places the cache. Narrowing counts: what the narrower grant no longer
covers goes. *Inferred:* a link drop is not a grant loss: the delivered
grants and the caches they cover stay until the next delivery or snapshot, so
a persisted cache survives its author's restart. The short-lived home is the
exception (rule 6).

**Delete records only for this peer's home** (rule 4). A remove change of a
document whose home is another peer carries `AppliedChange.cached: true`. Its
in-memory tombstone stays, so LWW is right against ops still in flight, but it
is not lasting: a restart forgets it, a complete snapshot for its scope
clears it, and so does a drop. The backend persistence tap stores a tombstone
only for a change without `cached` (see [tombstone
ancestry](#tombstone-ancestry)).

Known limits (descriptive):

- *History:* the old "not re-sent to the restarted author" limit (runtime
  documents a mounting server had written in the author's scope were kept
  on the mounting server by `authoredHere`, but never sent to the restarted
  author) is gone with phase 6: the author never holds the writer's patches,
  so nothing needs re-sending.
- *History:* the old "not relayed" limit (a server that dropped a collab
  author's runtime documents didn't tell its tabs) is gone: drops are relayed
  as `DropMsg`. The old "overlapping sources keep" limit is replaced by the
  home check in `handleDrop` and by direct legs never vouching for another
  home.

Inventory of the runtime collections (`packages/shared/src/models.ts`; plugins
add none: `packages/plugin-sdk` declares no collections or channels, and
`plugins/` holds only the registry), as assessed for the 2026-12-22 rule
(inferred, 2026-12-23), not a user decision. Under the phase 4 rule the
behaviour after a server restart is the same for each row: the restarted
server is the home of this state, its snapshot is complete, and what it no
longer holds goes. Rows marked **watch** have a visible effect worth
checking:

| rtype | written by | after the server restarts, an open tab… | right? |
|---|---|---|---|
| `spawn` | server graphs (`spawn_clip`) | stops drawing the old copies | yes, the target case |
| *writer-tree patches: a `spawn` of a mounted scene's clip (with the `runtime_override`s and `media_playback` written on its copy, which hang off the spawn) and a `data_field` scoped to a mounted node or layer* | the mounting server's own graphs (project logic, its own scenes, actions) addressing mounted content | when the **author** restarts, nothing changes: the patches are in the mounting server's home, which the author never held; when the **mounting server** restarts, its tabs drop them (its snapshot is complete for its home) | yes — the only runtime state written about another home's documents. A mounting server writes no `server_status` there (behaviors of a mounted scene run at its author: `projects/activeSql.ts` reads SQLite rows, and cached documents live in `mesh_cache`) and no `runtime_override` on a mounted real node (refused, see [runtime-overrides.md](runtime-overrides.md)) |
| `runtime_override` | server graphs | shows the saved values until graphs override again | yes — **watch**: an element a one-shot graph hid/moved before the restart shows its saved state on an OBS source |
| `data_field` | server graphs | loses the published fields until republished | yes — **watch**: feed templates/widgets show their empty state until the graph fires again |
| `server_status` | server producers | loses statuses until producers publish again (capabilities come at boot) | yes; statuses of things that no longer run go away |
| `runtime_variable` | server graphs, tab controls (Start / Pause, goal) | loses short-lived variables the server lost; a tab write after the resubscribe went out is kept | yes — **watch**: timers/counts read their defaults |
| `viewer_presence` | each page, in its own home | keeps its own (its home); other pages' presence comes back from their snapshots as they re-link to the new server | yes; pages closed during the restart don't come back |
| `audio_route` | server | loses the route until the new server publishes one | yes — **watch**: with no route every page plays everything (`audio/output.ts` `outputFor`), so audio may double briefly if the route comes later than the snapshot |
| `video_route` | server | loses the route until republished | yes; no route means no off-air cap (full rate) |
| `plugin` | server (per loaded plugin) | loses plugin docs until the server loads its plugins again | yes; the editor loader is idempotent per version, so kinds aren't re-registered. **watch**: plugin help/locales/status may blink |
| `plugin_catalog` | server | loses the Plugins tab rows until republished | yes |
| `plugin_status` | plugins (server) | loses field statuses (download progress) | yes |

### Runtime patches in the writer's tree

Phase 6 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md). Built on
`feature/mesh-home-runtime`, not committed yet.

**Decided** (user, 2026-12-23): runtime documents a peer writes about another
home's documents live in the writer's own tree, as a local patch merged at
render time (principle 2: diverging views are local copies or local patch
documents). The writer decides and keeps them; the author restarting does not
touch them.

How it is built (*inferred*, the spec's choices, refinable):

- **Parent.** A patch hangs off the writer's home document: it carries
  `home` = the writer's peer id, and its model's parent is
  `either(homeOf('home'), …)` with `home` checked first (`spawn` and
  `data_field` in `models.ts`). Not the mount document (one share can be
  mounted several times, and `spawn_clip` / `set_data` have no project
  context) and not the share document (its children resolve to the author's
  home in `homeKey`).
- **Target by field.** Mounted content keeps the author's ids, so a patch
  names its target in a field: `sceneId` / `source` for a spawn, `scope` for a
  data field. Readers merge every patch on a target whatever mount shows it;
  two mounts of one scene show the same cached content, so they share the
  patch.
- **Ids.** A spawn id is a fresh `__spawn:<uuid>` either way. A data-field
  patch is `~<writer>:<scope>:<field>` (`dataFieldPatchKey`,
  `backend/src/mesh/runtime.ts`), so it never shares an id with the author's
  own `<scope>:<field>` document.
- **Kept** by the home rule (`isKept`, `homeKey === this.id`), with no
  exception. The writer's tabs read them through the existing `tabs:*` read
  grants rooted at `home:<server>` (`mesh/runtime.ts`, `mesh/spawns.ts`); no
  new grant.
- **Cleanup** is the owning manager's: when the target leaves the writer's
  replica (the author deletes it, or the cache is dropped because the last
  mount went, the share was withdrawn or access was lost), the collection's
  `onCommitted` reports `op: 'remove'` (`dropped: true` for a forget) and the
  manager ends its patches of that target (`SpawnManager` for `source` /
  `sceneId` / `clip`; `DataChannelManager` for `scope`). When the writer
  restarts, its runtime documents are gone, and its peers forget them from
  its complete snapshot.
- **Precedence.** On the writer's side a data-field patch overrides the
  author's document for the same field (`fieldsOfScope`,
  `frontend/src/mesh/runtime.ts`).
- **Visibility.** Only the writer and its tabs hold the patches; the author,
  its tabs and other mounters don't (open question Q1 in the plan).

The mesh itself is unchanged by this (no wire change, `MESH_PROTOCOL` 6): a
runtime write into another home's tree is still routed (pinned by
`homeDecides.test.ts`, "runtime writes beside a set"), but it is a cached
document like any other and the home's snapshot decides it. `MODELS_VERSION`
6 refuses a link to a peer that would parent cross-home spawns and fields to
the author. Tests: `packages/mesh/test/cacheRule.test.ts` ("runtime state in
the writer's own tree survives the author's restart", "runtime state this
server wrote into the home gives way to its snapshot"),
`packages/shared/test/models.parents.test.ts`.

### Validation: one check, on the composed document

`validate(doc, ctx)` always receives the **whole document a
committed write would leave behind**, whatever shape the write had: a create, a
whole-document upsert, a merge-patch or a single-path `set`. The peer composes
the patch onto its current copy first (`MeshPeer.composeCandidate`), so a check
can't be bypassed by editing one field. It runs on every peer, for local writes
(fail fast), incoming ops and snapshot documents. Previews aren't checked.
The context (`ValidateContext`: `origin`, `prev`, `decides`, `store`,
`afterCommit`) is described under [Writes that travel
together](#validate-in-a-set-store-decides-aftercommit).

- Throwing rejects. On the authority this nacks the author, who rolls back.
- Returning a different document corrects. A corrected write is applied as an
  upsert of the corrected document; on the authority it is issued with a fresh
  stamp as its own write, and the `corrected` ack carries the whole document,
  which the author applies in place of its write.
- A patch to a document this peer doesn't hold yet isn't checked: the replica
  parks it until the document arrives.

Before this, `validate` ran on whole-document upserts only and the backend had a
second hook, `guard`, on the composed document in the persistence tap. A check
in the wrong one was skipped by field edits (a scene instance could be made to
embed its own scene by setting `properties.sourceSceneId`). `guard` is gone.

### Clock fields

A declaration's `clockFields` lists top-level wall-clock timestamps (ms) that a
writer sets on its own clock (`startEpoch` on `scheduled_animation` and
`clip_playback`). Each peer translates them onto its own clock as data arrives,
using the measured offset to the peer that **sent** it (`toLocalTime(senderId,
t)`): ops, snapshot documents, and the documents carried by correction and
rejection acks. Translation is per hop, so data on a link is always on its
sender's clock, and a relay forwards it already translated. Local writes keep
the writer's frame. A browser tab translates too: it reads `startEpoch`
against its own `Date.now()`, whatever the clock of the machine its server
runs on.

**Connect handshake.** A new link subscribes only after its first clock
sample has landed (`ClockState.ready` in `peer.ts`; `sourcesFor` skips links
that are not ready), or after `clockHandshakeTimeoutMs` (default 1000 ms) for a
peer that never answers pings. So the clock fields in the first snapshot over a
link are translated with a measured offset, not the 0 fallback used before.
After that, a document already delivered is not translated again when the
offset estimate moves. **Decided** (user, 2026-12-11): the backend's clock is
the reference for shared playback (`startEpoch` written in backend time).
Re-translating documents when a link's offset estimate jumps is a possible
later follow-up, not built.

This used to live inside the backend's `validate` hooks. Run on the composed
document, that would have translated again on every field edit, and it used
the author's id, which has no measured offset when the op was relayed.

### Presence documents

**Decided** (user, design point 5 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md)): presence is a
document in the tree of the page's own home. Since phase 4 there is no
presence mechanism of its own: per-participant state that lasts only while
its writer is connected is a cache of a short-lived home (rule 6 of [Caches
follow their subscriptions](#caches-follow-their-subscriptions)). Tests:
`packages/mesh/test/homePresence.test.ts`.

- **The tab decides it.** A document under a tab's home (`<server>#<tab>`) is
  decided by the tab (see [Authority](#authority)), which applies it locally.
- **The server caches it.** Each tab grants its server read on its home tree
  (`issueHomeGrant`, see [Homes and the tree](#homes-and-the-tree)). For each
  linked tab with such a grant the server keeps an internal interest rooted
  at that tab's home (`tabHomes`, `syncTabHome`), in the grant's types that
  the server has open. That interest has no handle and is not listed in
  `status().subscriptions` (*inferred*). The tab's writes fan out to it, and
  the server relays them to its own subscribers under its grants, so a
  sibling tab sees them through the server. *Inferred:* the tab's home grant
  is not passed on to the server's other tabs, and the server's own
  subscriptions add no legs to tabs because of it; it serves only the
  tab-home interest.
- **The cache goes with the link.** When a link to a participant drops
  (`onPeerDisconnected` → `forgetShortLivedHome`), its server ends the
  tab-home interest and forgets that tab's whole home tree, with no tombstone,
  and tells its subscribers in a `DropMsg`. Any other peer holding it (a
  direct-link tab) forgets what no active subscription to someone else still
  serves, and waits for that peer's `DropMsg` for the rest (*inferred*).
- **Server restart.** The new server subscribes to each tab's home when the
  tab links again, and the tab's snapshot (complete for its own home) brings
  the presence back. Nothing republishes, and no clock move is needed, since
  the server holds no lasting tombstone for it.

*History:* until phase 4 a model declared `presence: true`
(`ModelDecl.presence`), the deciding server recorded each presence
document's writer (`presenceOwners`) and removed its documents with a real,
tombstoned remove when the link dropped (`dropPresenceOf`), and the writer
kept its own (`heldPresence`) and published them again after each
reconnect, first moving its clock up to the server's (`republishPresence`).
All of it, and `packages/mesh/test/presence.test.ts`, is deleted.

User: `viewer_presence` (runtime channel, `MODELS_VERSION` 4 dropped its
`presence` flag) — each viewer and audio page publishes one under its own
home (its id `vp:<address>` names it, `viewerPresenceHome`), and the backend
routes the project's audio from them. A page may publish only its own
(`guardPresence`, which now runs on the server's cache: `decides: false`,
origin = the tab). The server's grant to its tabs on `viewer_presence` is
read only: tabs don't write it through the server. See
[audio-output.md](audio-output.md).

## Grants

Implements principle 9's whitelist (`packages/mesh/src/grants.ts`, wired in
`peer.ts`). Tests: `packages/mesh/test/grants.test.ts` (core),
`packages/mesh/test/links.test.ts` (delegation chains) and
`packages/backend/test/mesh.grants.test.ts` (backend bindings). Plan:
[mesh-home-tree.md](../plans/mesh-home-tree.md) phase 2.

**Shape.** A `Grant` (from `@vspark/shared/sync`) is `{ id, issuer, grantee,
root, types, rights, narrows? }`: `grantee` may do `rights` (`read` /
`update` / `create` / `delete`) on documents of `types` at or below the node
`root`. The root may be any node of the tree, a [home](#homes-and-the-tree)
included; `types` is an explicit list, the root's own type included when the
root is to be covered. There is no "any id" and no "any type": grants are
explicit whitelists (**Decided**, user, plan design points). `id` is unique per
issuer; issuing a grant with an id already issued replaces it, so callers that
others refer to (a `narrows`, a stored share) pass deterministic ids. A
participant's access is the union of every grant that names it or its server
(`granteeCandidates`: itself, for a tab its server, and `'*'`). A `'*'`
grantee is a grant to everyone: the object share "Everyone connected" stores
one (`addShare(…, '*')`). It reaches every participant directly, not through
delegation chains. *Inferred* (open question for the user): phase 2 keeps it
as it was; whether it stays, or becomes per-contact grants, is not decided.
There are no deny
rules. API: `peer.grants.grant(input) → id` (`GrantInput`: the grant without
`issuer`, id optional), `revoke(id)` (re-checks admitted subscriptions and
drops those no grant overlaps any more), `list()`, `observe(cb)`. Grants reach
the participants they concern by
[grant delivery](#subscriptions-and-grant-delivery).

**The root rule** (**Decided**, user, phase 2): `read` and `update` cover the
root itself and everything below it; `create` covers children of the root and
anything below it; `delete` covers everything below the root and never the
root itself. There is no flag for it (`grantAllows` in `@vspark/shared/sync`).
So a collab grant on a scene lets the mounting peer edit everything in it and
create and delete inside it, but not delete the scene. The root match compares
ids: a document of another type that reuses its node's id (`node_stream`)
counts as at the node, so it can be read and updated but not deleted under a
grant rooted at that node.

**A participant's home sits under its server's home.** For coverage only, a
containment walk that reaches a participant address (`<server>#<tab>`) the
index does not hold, or holds as a root, goes on at the server's address
(`ContainmentIndex.outerParent`, set by `MeshPeer`). So a grant rooted at a
server's home covers documents hanging off its tabs' homes (`viewer_presence`).
*Inferred* (spec for phase 2, open question): a pure function of the
address, so every peer applies it the same way. The walk that finds who
decides a write (`homeOf`) doesn't take this hop: it ends at the tab's home.
Since phase 4 the tab decides its own home (see [Authority](#authority)).

**Per document.** There are no field-level grants (**Decided**, user, phase 2:
cut). Every message a peer sends goes through `MeshPeer.transmit` → `egress`,
which passes a document whole or not at all (`readable`: a read right on the
document). Ops, the docs and tombstones of subscription snapshots (`sub_ok`)
and ack values all pass through it; a `tx` goes out with the ops the recipient
may read. A nack's `value` is kept only for a recipient that may read the
document, so a rejected writer does not learn a value it cannot read. A reply
to a request sits in no tree: it passes egress toward its addressee (to it, its
server, or the sender's own server) without a grant. The one field-level read
there was, the plugin `name` peers read, is its own type now: `plugin_name`
(`@vspark/shared/models`), written by the server next to its `plugin`
document.

**Writes go to whoever granted them.** A write may go, whole, to a peer that
granted us a write on the document (`grantorOfWrite`): a tab's write to its
server, a mounting server's write to the author. Whether the write is allowed
is the grantor's check. A write no grant allows fails fast with
`rejected: 'denied'` and never leaves the peer.

**Subscription admission.** A subscription is admitted when any read grant
*overlaps* it (`grantOverlapsSubscription`: the types intersect, and the roots
are nested either way), not only when one covers it. A subscription rooted at a
document the peer doesn't hold yet can't be placed, so a read grant on its
types admits it; egress decides per document as always. What it receives is
what its grants let it read, document by document. One that no grant covers yet
is held until one does.

**Admission of writes.** `admitOp` accepts what a **source** sends: the issuer
of a read grant we hold on the document, or one of its own participants
(`isSourceFor`). Anything else must pass the origin's grants on the whole
document: a remove needs `delete`; an upsert of an unknown id needs `create`;
any other write (an upsert of an existing document, a patch, a merge-patch)
needs `update`. A new document is placed provisionally by the parent it
declares before admission, which is what makes `create` cover "children of the
root and below". A refused guarded write is nacked with `reason: 'denied'`.
Replies to requests are handled before admission: they never touch the
replica, and the requester accepts only its addressee's answer.

<a id="delegation-chains"></a>
**Delegation chains** (**Decided**, user, design point 7). A grant to a server
covers its participants, but what each of them may do at the issuer goes
through the grants the server issued them under it. A grant names the grant it
narrows (`narrows`). A server delivers to the issuer of a grant it holds the
grants it issued its own tabs under that grant (`chain`), over their link; the
issuer checks each chain (`applyChains` in `grants.ts`, from `grantsFor`): a
chain grant counts for a participant when its issuer is the participant's
server, its grantee covers the participant, the grant it names is one this
peer applies for the participant, and it is at or inside that grant in root,
types and rights (`grantNarrows`). The grant to the server is then replaced,
for that participant, by the valid chain grants naming it; invalid ones are
ignored. Trust comes from the connection: there are no signatures. There is no
re-sharing (**Decided**, user, design point 7): a chain grant to a participant
of another server is ignored, and coverage through a share document counts
only for a grant to the share's holder (see [Shares and
mounts](#shares-and-mounts)). A
peer's own tabs receive the chain grants it received, so a tab checks a direct
writer the same way.

So that a grant to a server still covers its tabs without app code doing
anything, a server keeps, for each grant another server issued it, a grant of
the same scope to its own tabs that narrows it: id `via:<issuer>:<grant id>`,
grantee the server itself (`narrowForTabs` in `peer.ts`). It is revoked when the
grant it narrows goes. Since phase 5 what these grants are for is the
issuer's chain check: the author checks a tab's write into the shared subtree
through them. What the server's tabs may *read* of the cache there they reach
under their ordinary grant on the server's home, through the share document
(*inferred*, design point 2, confirmed while building phase 5; see [Shares
and mounts](#shares-and-mounts)). The delete-only `mounted:` tab grant the
collab link issued in phase 4 is gone with the mount documents. *Inferred* (spec for phase 2): when app code issues its
own grant naming a received grant in `narrows`, the server decides for its tabs
itself and keeps no `via:` grant for that grant.

**Where grants come from.** Tab rights: the backend grants its own id (which
covers its tabs) grants rooted at its home with lists of types, per binding and
per runtime collection (`packages/backend/src/mesh/index.ts` and the modules it
wires). Collab scenes (`mesh/collab.ts`): the author issues the mounting peer
one grant rooted at the scene with the scene-subtree types
(`SCENE_TREE_TYPES` in `@vspark/shared/models`) and every right; by the root
rule that leaves out deleting the scene (**Decided**, user, 2026-12-22, audit
P#1). Object shares (`mesh/shares.ts`): the owner mirrors each stored share as
a grant rooted at the shared object. Since phase 5 both carry `offer: { name,
kind }` (`'scene'` / `'object'`), which the receiving server copies onto its
share document. The per-module details are in the module
docs of those bindings.

<a id="tombstone-ancestry"></a>
**Tombstone ancestry.** Whether a rooted grant covers a deleted document
depends on where it sat, which the containment index forgets on removal. The
peer keeps each removed id's chain (`tombChains`, consulted by
`isDescendantOrWas`, also for a document placed under a parent removed in the
same set), `AppliedChange.ancestors` carries it to observers, the backend
persists it with the tombstone (`mesh_tombstones.ancestors`, migration 042) and
rehydrates it via `putTombstone(id, v, ancestors)`. Snapshot tombstones are
filtered by subscription scope with it, then by egress. A tombstone without a
chain (written before migration 042), or with a chain written before phase 1
(no project or home ids), matches only grants rooted at or below an id the chain
holds; with no type-wide grants left, a tombstone without a chain reaches
nobody (*inferred*, no backfill).

Since phase 4 only documents of this peer's own home get a lasting
tombstone: a remove of a cached document (another home's) is marked
`AppliedChange.cached` and the backend tap stores no `mesh_tombstones` row
for it (see [Caches follow their
subscriptions](#caches-follow-their-subscriptions)). Ancestry therefore
matters for the tombstones a peer sends of its own home's documents.

Blob access is not a stored grant: it is derived from the documents that
reference the blob, at egress — see [Blobs](#blobs).

## Blobs

**Status: Implemented** (released in vspark v0.17.0; W5 core of
[plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md), plan
[plans/mesh-blobs.md](../plans/mesh-blobs.md)). Streaming, disk-backed blobs
implemented on branch `feature/streaming-blobs-export` (plan
[plans/project-export-import.md](../plans/project-export-import.md) Part 1). Code: `packages/mesh/src/blobs.ts`
(`BlobService`), wired into `MeshPeer` (`peer.ts`) and the wire (`wire.ts`).

Content-addressed bytes on the mesh links. A document references bytes with a
**`BlobRef`** value anywhere in its body: `{ $blob: <sha256 lowercase hex>, mime, size }`
(`isBlobRef`, `collectBlobRefs`; shared mirror type `BlobRefValue` in
`packages/shared/src/types.ts`).

```ts
peer.blobs.put(bytes, mime, { ttlMs })             // async: hashes → BlobRef (small blobs)
peer.blobs.putHashed(hash, bytes, mime, { ttlMs })  // sync: caller already hashed (e.g. node:crypto)
peer.blobs.putStream(source, mime, { ttlMs, onProgress }) // large: reads `source` in ranges, hashes as it goes
peer.blobs.ensure(ref | hash, { onProgress }): Promise<BlobStat> // stream into the local store, no whole-buffer load
peer.blobs.fetch(ref | hash): Promise<StoredBlob>   // whole bytes, ≤ 256 MB (MAX_INLINE_BLOB_BYTES)
peer.blobs.stat(hash): BlobStat | undefined         // local only
peer.blobs.read(hash, offset, length): Promise<Uint8Array> // a range of a local blob
```

The synchronous `get()` was removed (stores may be async / disk-backed).
`blobSource(Blob)` / `bytesSource(Uint8Array)` build a `BlobSource`.

**Access — derived at egress.** **Decided (user, 2026-12-07).** In
`MeshPeer.transmit`, after the egress filter, a non-lossy message whose content
references a blob grants the recipient fetch access to it (`noteEgress`):
- a document on a **retained** channel: for as long as the recipient can still
  read that document, or is the document's write grantor (writes go to it whole);
- an **unretained** (`control`) message: for 10 minutes (`UNRETAINED_ACCESS_MS`).

**Routing.** Sources are noted at ingress (`noteIngress`, on `op` and `sub_ok`):
a peer fetches a hash from the peers that sent it a reference, most recent first,
then from its upstream. A peer asked for a blob it doesn't hold fetches it in its
own name and serves it from its cache (**pull-through**), so bytes only pass the
two endpoints' servers (principle 8). The hash is verified before caching. Idle
timeout per source 15 s (`BLOB_IDLE_TIMEOUT_MS`), then the next source.

**Hashing.** Incremental SHA-256 (`createSha256`, `@noble/hashes`, a dependency
of `@vspark/mesh`), updated chunk by chunk; injectable via `MeshPeerConfig.hasher`.
The backend passes `node:crypto` (`nodeSha256`).

**Stores.** `BlobStore` is ranged: `stat` / `read(offset, len)` / `put` (small) /
`writer(size, mime)` → `BlobWriter` (`write` / `commit` / `abort`). Bytes are
written as they arrive, never preallocated. `LruStore` is the exported base
(TTL per entry, default 10 min `DEFAULT_BLOB_TTL_MS`, LRU cap, `dropped()` hook).
Pluggable via `MeshPeerConfig.blobStore`.
- `MemoryBlobStore` — default, 256 MB cap.
- `BlobObjectStore` — holds `Blob` / `File` objects (the browser keeps big Blobs
  on disk itself); `putBlob`, `blobOf`. Tabs use it, exposed as
  `MeshHandles.blobStore` (`frontend/src/mesh/peer.ts`).
- `DiskBlobStore` (backend, `packages/backend/src/mesh/diskBlobStore.ts`) —
  `<install>/blob-cache/<pid>/` (base overridable with `VSPARK_BLOBS_DIR`; vitest
  points it at a tmp dir), one folder per process. On start it empties its own
  folder and removes folders of dead pids (`removeStaleBlobDirs`). Blobs ≤ 1 MB
  stay in memory; larger ones go to a temp file renamed on commit. LRU cap 16 GiB
  (`VSPARK_BLOB_CACHE_BYTES`); `writer()` refuses a blob that would leave less than
  512 MB of free disk. `blob-cache/` is gitignored.

**Limits.** `MAX_BLOB_BYTES` 4 GiB, configurable (`MeshPeerConfig.maxBlobBytes`).
A store without room throws `too_large` from `writer()`; that fetch does not
retry other sources.

**Decided (user, 2026-12-13)** ([plans/project-export-import.md](../plans/project-export-import.md)):
a ranged / streaming `BlobStore`, a backend disk store, browser blobs as `Blob` /
`File` objects (not OPFS), incremental hashing via `@noble/hashes` (Node may use
`node:crypto`), windowed flow control, a 4 GB configurable cap with a free-space
check before receiving.

**Wire.** JSON `blob_get {rid, hash, offset, window}` / `blob_more {rid, upTo}` /
`blob_cancel {rid}` / `blob_err {rid, reason}` plus binary frames
`[u32 BE header length][JSON header {t:'blob_chunk', rid, i, n, size, mime}][payload]`
(`encodeFrame` / `decodeFrame`), 32 KB chunks (`BLOB_CHUNK_BYTES`, under the
WebRTC 64 KB message limit).

**Flow control.** The receiver grants a window of chunks (`BLOB_WINDOW_CHUNKS` =
64, 2 MB) and re-grants credit with `blob_more` after half a window is written, so
the sender never queues the whole blob. `offset` lets a fetch resume from where it
stopped. A `blob_get` without `window` (older peers) gets every chunk at once.
Measured: 67 MB tab → server over ws at ~93 MB/s (`mesh-transports` ws test).

**Transport SPI.** `PeerLink.sendBinary?(frame)` and
`TransportHandlers.binary?(peerId, frame)` (`transport.ts`). Implemented in the
loopback transport, `WsServerTransport` / `WsBackendTransport` (ws binary
frames, `binaryType = 'arraybuffer'`), `WebRtcTransport` (paced by
`BinaryPacer` on `bufferedAmount`, `packages/mesh-transports/src/pacing.ts`,
export `@vspark/mesh-transports/pacing`) and the backend's server↔server
`ServerMesh` (see [multiplayer.md](multiplayer.md#transport-topology)). Binary
frames are not ordered relative to JSON messages (the pacer may hold them); the
blob protocol doesn't depend on that ordering.

**Consumers.** Generated audio on sound cues
([media.md](media.md#generated-audio-plugin-generated-sound)), including the
scene-scoped copies for collaborators; project export / import (the `.vspark`
file travels as one streaming blob, see [project-archive.md](project-archive.md)).

**Remaining gaps.** Pull-through still fetches a blob fully before serving it (not
progressive). Uploads, thumbnails, screenshots and local sound assets are still on
`/uploads`, and the legacy `_blob_*` asset transfer remains (W7).

Tests: `packages/mesh/test/blobs.test.ts` (incl. streaming, flow control, compat),
`packages/mesh-transports/test/{ws,webrtc,pacing}.test.ts`,
`packages/backend/test/multiplayer.meshBinary.test.ts`, `packages/backend/test/mesh.diskBlobStore.test.ts`.

## Tab authentication

Every tab authenticates before it joins its server's mesh (principle 9).

- **Handshake** (`mesh-transports`): the tab sends
  `{ t: 'hello', participantId, token }`; the server answers `{ t: 'welcome' }`
  or closes with code **4401**. No mesh message is handled before the welcome,
  and the client announces the backend as a peer only after it. The backend's
  `authenticate` callback is `verifyClientToken` (`initBackendMesh`).
- **Credentials** (`packages/backend/src/auth/clients.ts`): a browser enrolls
  once and keeps a random bearer token; the server stores only its SHA-256 in
  `client_credentials` (migration 043, with `last_seen` / `revoked_at`;
  `revokeClient` locks a browser out at its next connection).
- **Enrollment** (`packages/backend/src/auth/routes.ts`):
  `POST /api/mesh/enroll { label?, code? }` issues a token directly to a
  caller on a trusted network; any other caller must send the current pairing
  code or gets 403 `PAIRING_REQUIRED`. Two network lists
  (`packages/backend/src/localAccess.ts`), loopback always included:
  `VSPARK_ALLOW_LAN` — who may connect at all (`remoteAllowed`, used by the
  HTTP guard and the `/ws` / `/mesh` upgrades); unset or empty means `self`,
  `0` loopback only. `VSPARK_TRUSTED_NETWORKS` — who enrolls without the code
  (`trustedNetworkAddress`); unset or empty means the same value as
  `VSPARK_ALLOW_LAN`, `0` loopback only. Entries: `self` (this machine's own
  interface addresses, read from `os.networkInterfaces()` and re-read every
  5 s), `1` / `lan` (private and link-local ranges: RFC 1918, 169.254/16,
  fc00::/7, fe80::/10), `tailscale` (100.64/10, fd7a:115c:a1e0::/48), `any`,
  CIDRs and single addresses. Unknown entries are ignored with a startup
  warning naming the setting. **Decided** (the user, 2026-11-08): "who may
  connect" and "who skips the code" are separate settings, the trust list
  defaulting to the allow list; a connection from this machine's own address
  (e.g. the Docker bridge link the dev server prints) is a configurable entry,
  `self`, on by default. This replaces the earlier decision of one switch for
  both, defaulting to the local network. Note the behaviour change: a list in
  `VSPARK_ALLOW_LAN` now restricts who may connect (before, any value let
  every address connect); `any` gives the old reach. `GET
  /api/mesh/pairing-code` answers this machine (`isThisMachine`: loopback or
  an own address, independent of the settings) only. The code is six digits, single-use, rotates after five wrong guesses,
  and is printed to the server log at start and on every rotation. `browserAddress` reads
  `X-Forwarded-For` only when the socket itself is loopback (the Vite proxy,
  which `vite.config.ts` sets to `xfwd`) and then only its last entry.
- **Frontend** (`packages/frontend/src/mesh/peer.ts`): the token lives in
  `localStorage` (`vspark.mesh.token`); a missing or refused token triggers
  `enroll()`, which asks for the pairing code through the prompt registered with
  `setPairingPrompt` (`Editor.tsx`). `ConnectionsWindow` shows the code to a
  local user; help: `multiplayer.md#device-code`.
- Servers authenticate to each other through the rendezvous (Ed25519) as before.

## Committed vs preview — the channel is the discriminator

Every user-visible edit exists in two forms and they ride two different channels.
Getting the split right is what makes gestures smooth *and* keeps a cold page
load from animating.

| | `committed` | `preview` |
|---|---|---|
| transport / stamping | reliable, HLC-stamped | lossy, unstamped |
| replica | retained: stored, snapshotted, tombstoned | per-key **overlay** composed over the retained doc |
| authority | guarded — ack / correct / nack | ungated, always flows |
| durability | persisted by the backend `onCommitted` tap | never persisted |
| undo | one entry on the authoring peer | never logged |
| meaning | model state | an in-flight gesture |

**The channel is the discriminator — do not re-derive intent from the payload.**
`Replica.get()` composes overlays over the retained doc, and the change handed to
`observe()` carries its `op` and `channel`. So in
`frontend/src/previewSmoother.ts` (`startPreviewSmoothing`, started from
`main.tsx`) an `op === 'ephemeral'` change from another peer *is* an in-flight
gesture by construction and is routed into the tween (`smoothComposeLayer`,
`applyNodePreview`), while a retained op is model state and the read hooks show
it straight from the replica. *(Before mesh-store-surface step 3 this split
lived in the store feeder, `sync/meshStoreFeeder.ts`, now deleted.)* Two
things fall out of that for free:

- **A cold page load cannot animate.** Snapshots only carry retained channels
  (`Replica`/`peer.ts` skip collections with no retained channel on both the send
  and apply side), so nothing arriving at mount can be mistaken for a gesture and
  tween in from wherever the store happened to sit.
- **Nodes play back from a short buffer** (`previewSmoother.ts`): each node
  keeps its recent preview samples, spaced evenly in time (half to one and a
  half sample intervals apart, as close to arrival as that allows), and is
  shown `playbackDelay()` (~2.5 intervals, 60–160ms) behind them, interpolated
  between the two samples around that moment (rotation by quaternion slerp).
  A tween restarted per sample made the speed jump with every uneven arrival
  and stop in every long gap (choppy remote drags, 2026-10-04). Compose layers
  play back the same way (x/y/width/height linear, rotation in degrees along
  the shortest arc); when a layer's playback ends its `liveLayers` entry is
  dropped and the composed document, which holds the last preview, shows.
- **Mid-gesture the committed value retargets the running tween** rather than
  snapping, because the preview channel is lossy and the last preview frame may
  never have landed (the `hasLayerTween` / `hasNodeTween` branches in
  `startPreviewSmoothing`). The tween shows through the view-only `liveLayers`
  / `liveNodes` store slices until it ends. A node's `liveNodes` entry stays
  after its tween ends and is cleared by the next committed transform (any
  origin), because the node lists do not show transform previews (below).

**Overlays are cleared by the committed write itself.** A retained upsert deletes
the doc's overlay map (`Replica.upsert` → `overlays.delete(id)`), so a gesture
needs no explicit "clear preview" message: committing ends it.

### One overlay per field

An ephemeral write with an **empty path is a ROOT overlay**: `Replica.ephemeral`
clears every per-path overlay for that id and the composed read then returns the
root value *instead of* the retained doc — not merged with it. So a pathless
preview of `{x: 400}` composes to a doc that is only `{x: 400}`, losing the `id`
and everything else with it.

Therefore: **write previews one overlay per field**, as
`previewLayerFields` does —

```ts
for (const [field, value] of Object.entries(patch))
  col.set(id, field, value, { channel: 'preview' });
```

The root form is only correct when the whole document really is the unit being
previewed (a pure-stream collection like `node_stream`, where each frame replaces
the last).

## Writes that travel together (`tx`)

**Decided** (user, 2026-12-22; audit P#1, option 3 — see
`dev-notes/audits/2026-12-22-surfaces-dead-options-drift.md`): multi-document
writes made inside one `peer.batch()` travel as ONE wire message, a `tx` is
checked and applied all or nothing, the server hands collection hooks the
whole set before applying or relaying anything. *(Originally peers that
didn't support `tx` got single ops; that fallback went with the `caps`
negotiation when the version check replaced it — see
[Compatibility check](#compatibility-check-version-message).)*

**Decided** (user, phase 3 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md), accepted as
direction): a batch goes to its home as one message and is decided whole by
it; a batch across two homes is refused when it is written. Before phase 3,
all or nothing held only per deciding peer: a set whose writes two peers
decided could be accepted by one and refused by the other, and a
persistence-tap failure refused only its own op. Both are gone.

How it is built (`packages/mesh/src/peer.ts`, `wire.ts`; tests in
`packages/mesh/test/tx.test.ts` and `homeDecides.test.ts`):

- **Wire.** `TxMsg { t: 'tx', ops: OpEnvelope[] }`. Each op keeps its own
  `ack`, so every write still has its own `WriteHandle` and outcome; app code
  calls `batch` / `removeTree` as before. Since `MESH_PROTOCOL` 4 a tx's
  guarded writes have one home, which decides the set whole and gives every
  op the same verdict.
- **No capability gate.** Every linked peer is sent `tx` messages; a link is
  only used once both sides run the same protocol and models version (see
  [Compatibility check](#compatibility-check-version-message)).
- **What a set is** (`OpenSet` in `peer.ts`). A set is what one `batch`
  issues (also `removeTree`, an undo or a redo), one incoming `tx`, or a
  single committed write, which is a set of one. Only guarded writes take
  part in the decision: a retained channel with `ack: 'authority'`, and not
  hydration. *Inferred:* runtime-channel writes, hydration and unstamped ops
  (previews, commands) in a batch are routed op by op and go out as they are
  issued. A refusal of the set neither refuses them nor rolls them back.
  Their `afterCommit` callbacks run at once.

### Sending a set (`batch`, `txScope`)

- **Holding the ops.** `batch` opens a set inside a tx scope (nested batches
  join the outer one). Writes still apply locally as they are issued. The
  stamped ops they send are held per recipient (`deliver`) and go out when
  the scope closes: as one `tx` when a recipient gets several, as single ops
  otherwise. Unstamped ops go out at once. Only what `fn` issues
  synchronously is held: a write after an `await` inside the batch is a set
  of its own. Egress filters each op of a `tx` as it would filter it alone
  and drops the ops the recipient may not see.
- **One home.** The set's first guarded write fixes its decider
  (`deciderFor`, see [Authority](#authority)). A later write whose decider
  differs refuses the set at once (`cross-home`):
  - every write of the set applied so far is rolled back here, newest first
    (`restoreState`, observers notified);
  - its pending acks are dropped;
  - what it queued in `txOut` is taken back out, so nothing stamped of it is
    sent;
  - every handle of it settles `rejected` with that reason.

  Later writes in the same set are rejected at once and not applied.
  Unstamped ops of the set that were already sent can't be recalled.
- **Any refusal refuses the set.** *Inferred* (the spec named only
  `cross-home` and tap failures): the same roll-back follows any refusal of
  one of the set's guarded writes on this peer. That covers a `validate`
  throw, `denied`, `authority-offline`, and a tap throw where this peer
  decides.
- **Where this peer decides** (a server's own documents, a REST write):
  1. `MeshPeerConfig.commitSet(apply)` wraps the whole set, and the taps
     (persistence) run as each write applies.
  2. A tap that throws refuses the set. The throw out of `apply` rolls back
     the host's store transaction, and `batch` catches it.
  3. When the set closes, the handles settle together (`acked` /
     `corrected`) and the undo entries are logged.
  4. Then the `afterCommit` callbacks run.
- **Where another home decides** (a tab's writes, a mounted scene):
  1. The writes are applied optimistically, with one pending ack per op.
  2. The set goes out toward the home as one `tx`.
  3. The home acks or refuses every op of it with one verdict.
- **`fn` throws.** What it issued before the throw is committed as a set,
  then the error is rethrown.
- **Writes issued while a set commits.**
  - Writes a tap issues while a set this peer decides is committing join that
    set. An example is the backend persistence tap's `removeTree` of a
    removed document's dependents. They are rolled back with the set and
    settle with it.
  - On a peer that doesn't decide the set, a tap's writes are sets of their
    own (*inferred*).
  - Writes from an `afterCommit` callback are a set of their own: the set
    that queued the callback is already in.

### Receiving a set (`handleTx` → `applySet` → `applyTx`)

Only a set of stamped, retained-channel, unaddressed ops is taken as a `tx`;
anything else in one is handled op by op. A stamped op that arrives alone
takes the same path as a set of one (`handleOp` → `applySet`). Then:

1. *Who decides.* This is worked out before anything is applied, because a
   remove's place in the index is gone afterwards. Creates are placed in the
   containment index by the parent they declare, so who decides them and the
   subtree grants can see where they sit. The guarded ops must share one
   decider, else the whole set is refused (`cross-home`). *Inferred:* the
   guarded ops here are the ones that carry an ack.
2. *Check.* For every op in order, the peer runs:
   - admission (grants, `admitOp`);
   - clock fields;
   - `validate` on the document the **earlier ops of the set** leave behind.
     A field edit of a document the same set creates is checked on the
     composed document. `ctx.store` shows the set's earlier ops, and
     `ctx.decides` is true only where this peer decides (see
     [Validate in a set](#validate-in-a-set-store-decides-aftercommit)).
3. *Not ours to decide.* The set is passed on toward its decider
   (`hopToward`).
   - If this peer is the writer's own server and no link leads toward the
     decider, it refuses the whole set (`authority-offline`) with nothing
     applied. *Inferred; open question Q3* (see [Authority](#authority)).
   - Otherwise every op is applied optimistically and its taps run. A tap
     failure is logged: a peer that doesn't decide can't nack. The acks are
     forwarded, and what is passed on goes out as a `tx` again.
4. *Ours to decide.* The set commits inside `commitSet`: each op is applied
   and its taps run.
   - If a tap of a guarded op (or `commitSet` itself) throws, every applied
     op is restored in reverse order and the whole set is refused with that
     reason.
   - On success every op is acked (`acked` / `corrected`) and the set is
     relayed.

A refusal at any step (a denied op, a `validate` or tap throw,
`cross-home`, `authority-offline`) nacks every op of the set with one
reason. Where a forwarder may already hold the set, the deciding peer
restates what stands for each document (`issueCanonical`). Observers are
notified once the whole set is in (`notifyLater`). The `afterCommit`
callbacks run after the set has gone out and observers have been notified.

### Validate in a set: store, decides, afterCommit

`ValidateContext` (`collection.ts`) is `{ origin, prev, decides, store,
afterCommit }`. It replaces `ctx.tx` / `TxView`, which phase 3 removed.

- **`store`** (`StoreView { get(rtype, id), descendants(rootId, rtype?) }`)
  is the store as the write finds it. A check that looks up another document
  reads it here, for example whether a behavior's node exists.
  - On a local write it is the replica. The earlier writes of a local set
    are already applied there.
  - In an incoming set, `get` returns the set's staged documents over the
    replica (undefined for a document the set removes). `descendants` reads
    the containment index, which includes the set's creates (placed
    provisionally) and leaves out its removes.
  - `get` returns the committed document, not the one with previews composed
    over it (*inferred*).
  - `MeshPeer.store()` gives code outside `validate` the same view of the
    replica.

  Nothing of an incoming set is stored while it is checked. So a check that
  read only the replica would refuse a set that creates a node and its
  behaviors together, the way the undo of a subtree delete does.
- **`decides`** is true where this peer decides the write. Checks that only
  the home makes test it (the backend's checks on tab writes). Corrections
  every peer applies don't (localizing a file path). Snapshot documents are
  validated with `decides: false` (*inferred*).
- **`afterCommit(fn)`** runs `fn` once the write has committed on this peer
  (for a set: once all of it is in). It is dropped when the write or its set
  is refused, or when the write loses last-write-wins.
  - It also runs on a peer that doesn't decide the write, where "commit"
    means the local apply and its taps.
  - A hydration write runs it right after the apply.
  - `MeshPeer.afterCommit(fn)` does the same for code outside `validate`,
    such as a persistence tap: it queues `fn` on the set being committed, or
    runs it at once outside a set.

**Decided** (user, phase 3): `validate` only checks and corrects, and side
effects go after commit. One rewrite remains: localizing a file path. A path
names a file on the sender's disk, so each server keeps its own. That goes
when documents reference blobs by hash (P#13).

The backend side (`backend/src/mesh/index.ts`, `docGuards.ts`) has three
parts:

- **Store transaction.** `commitSet` runs a decided set inside an SQLite
  savepoint, so a tap failure on its second op takes the first op's row back
  too.
- **Guards read the store.** The guards on tab writes read `ctx.store`, not
  SQLite. That includes the instance-cycle walk in `assertSceneInstanceValid`
  (`store.descendants`).
- **Side effects after commit.** The collab asset follow-up and
  `queueAnimationAssetFollowUp` are queued through `afterCommit`. The tap's
  `onSaved` / `onRemoved` and the legacy echo are queued through
  `peer.afterCommit`. *History:* `ensurePeerProject`, the FK row a mounted
  scene's project needed, ran in the binding's `beforeSave` from phase 3; it
  goes in phase 5, since cached scenes are stored in `mesh_cache`, not in
  `scene_nodes`, and no peer-owned project rows remain.

### Hooks and swallowing

Removed in phase 5 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md):
`CollectionConfig.beforeTx`, `TxOp`, `TxVerdict` and its `swallow`, with all
the plumbing that acked swallowed writes (`ackSwallowed`). Their last user, the
backend `scene_node` hook, turned a delete of a mounted scene root into a local
unlink. A mount is now a document of the mounting peer's own home, so removing
it is an ordinary delete this peer decides, and the share's subscription ends
when no mount points at it (see [Shares and mounts](#shares-and-mounts)).

*History:* `beforeTx` saw each set of committed writes before any of it was
applied: incoming sets, single committed ops, local writes and a local
`removeTree` (hydration skipped it). `tx.swallow(rootId)` (phase 4, interim)
acked a set's writes at or below `rootId` to their writers without applying,
relaying or forwarding them; before phase 4 it was `tx.evict(rootId)`, which
also evicted the subtree (`MeshPeer.evict`, see [Dropping a
subtree](#evicting-a-subtree-meshpeerevict)).

### Current behaviour worth knowing (descriptive, not decided)

- A correction is the deciding peer's own, newer write. A correction in the
  middle of a set wins over the later ops of the set on the same document —
  as it does when the ops arrive one by one.
- A `tx` refused by a peer that doesn't decide it (a check fails there) is
  dropped whole there.
- On a refusal a forwarder may already have applied the creates of the set.
  The deciding peer places every create of a refused set in the containment
  index (not only those checked before the failing op), so the restated
  removal reaches every subtree subscriber.
- A set refused for `cross-home` can come from app actions that touch two
  homes in one batch. Examples are theme from elements in a mounted scene,
  removing a look together with element writes, and a multi-edit across a
  mounted scene and an own scene. Such an action is refused whole now.
  Whether it should split into one batch per home is open (question Q2 of
  phase 3).

<a id="evicting-a-subtree-meshpeerevict"></a>
## Dropping a subtree (formerly `MeshPeer.evict`)

`MeshPeer.evict`, `evictDocs`, `handleEvict`, `Replica.evict`,
`AppliedChange.evicted` and `EvictMsg` were removed in phase 4 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md). A peer stops holding a
subtree when nothing covers it any more: an unsubscribe, a lost grant, a
complete snapshot that lacks it, a `DropMsg` from its source, or the link to
its short-lived home dropping. All of these go through one private
primitive, `forgetDocs`, described under [Caches follow their
subscriptions](#caches-follow-their-subscriptions). Observers and taps see a
`remove` with `dropped: true` where they used to see `evicted: true`.

The old eviction had two known limits: a write from the home already on its
way when the subscription ended could re-create one document after the
eviction, and `EvictMsg` reached only the tabs linked at that moment. Phase 4
relays drops to every linked subscriber and runs the same rule on every
snapshot, but neither case has a test of its own under the cache rule.
*Inferred* from the code: a tab that is disconnected while its server forgets
a cache, and that reconnects while that cache's author is offline (or after
the server stopped caching it), gets no complete scope for those documents
from its server and keeps its copy until a later snapshot or drop covers it.

## Structural writes — a subtree delete must remove descendants explicitly

Deleting a document that has children is **not** one write. `commitDocDelete`
in `frontend/src/mesh/writes.ts` calls `col.removeTree(id)` (see
[Collection API](#writes-apply-local--fan-out--ack-lifecycle)), which removes
every document in the cross-type containment subtree — child docs and the
behaviors, effects, clips, graphs and animation clips hanging off them — each
before its own parent, as one undo action:

```ts
const outcomes = await Promise.all(col.removeTree(id).map((h) => h.ack));
```

The server side follows the same rule: the backend persistence tap calls
`peer.removeTree(c.id)` on every committed remove before deleting the row, so a
delete from REST, a tab, an undo or a collab peer sweeps dependents through
their collections (each with a tombstone). The node and scene DELETE routes
call `removeTree` too. A tab's subtree delete reaches its server as one `tx`
(see [Writes that travel together](#writes-that-travel-together-tx)).

Leaving the children to the server's SQL foreign-key cascade **looks** correct —
the rows do disappear — but only the root gets a `col.remove`, so only the root
gets a tombstone and only the root gets an undo entry. Undo would then restore a
parent whose children are gone from the database for good, and gone from every
other peer's replica with no tombstone to explain it. The same rule covers the
"delete but keep children" variant (`commitDocDeleteKeepChildren`): reparent the
children, then remove the doc, all in one batch so the reparents don't unwind
separately.

**Deleting a project goes through the mesh** since phase 1 of the home-tree
plan. A project's content now hangs off the project document, so the tap's
`removeTree(projectId)` walks its whole subtree — scene roots with their
subtrees, compose scenes, actions and their graphs, project logic, variables,
emotion profiles, plugin accounts and apps, settings — besides the files,
themes and looks it reached before. Each is removed through its own
collection (taps, a tombstone each), so tabs and collaborators drop them; a collaborator mounting one of
the project's shared scenes sees it removed, as when the author deletes that
scene. Runtime documents (`runtime_variable`, routes) are skipped, as for any
`removeTree`. Before, SQLite's `ON DELETE CASCADE` removed those rows with no
mesh removes, and their documents stayed alive in every replica until reload.
The whole subtree is one transaction; its cost on large projects is not
measured yet.

Ordering matters in both directions: depth-first preorder puts a parent ahead of
its descendants, so *reversing* it gives the bottom-up removal order, and undo —
which replays a group in reverse — restores parents first.

## Data shapes

### Document collection (e.g., scene nodes)

```ts
const nodes = mesh.collection<SceneNode>('scene_node', {
  parent: (doc) => doc.sceneRootId ? { rtype: 'scene', id: doc.sceneRootId } : null,
  channels: ['committed', 'preview'],
});  // normally declared once in `models` and opened with mesh.collection('scene_node')

nodes.create({ name, transform, ... });
nodes.update(id, { name: 'new' });
nodes.remove(id);
nodes.observe('**', (change) => console.log(change));

// React hook
const node = useMeshDoc(nodes, id);
const tree = useMeshSubtree(nodes, rootId);
const [pos, setPos] = useMeshValue(nodes, id, 'transform.position');
```

### Stream collection (e.g., pose frames)

```ts
const pose = mesh.collection<PoseFrame>('vmc_pose', {
  channels: ['frames'],  // only ephemeral, no retention
});

pose.set(avatarId, '', frame, { channel: 'frames' });
pose.observe({ subtree: avatarId }, (change) => applyPoseFrame(change));
```

## Backend parallel-run wiring

Location: `packages/backend/src/mesh/index.ts`.

**Collection definitions (BINDINGS):**
- `scene_node` (parent: owning scene)
- `behavior` (parent: owning node)
- `camera_effect` (parent: owning scene)
- `compose_layer` (parent: owning scene)
- `track_clip` (parent: owning scene)
- `scheduled_animation` (parent: owning avatar `scene_node`) — per-avatar clip timeline; see [animation.md](animation.md). `startEpoch` is a declared clock field, translated onto each receiver's clock (see [Clock fields](#clock-fields)).
- `asset_file` (parent: its `project` document) — a project's files, server-written (`assets/store.ts`), tabs read only; `file_mtime` stays a server-only column outside the document. See [asset-management.md](asset-management.md#the-file-list-is-a-mesh-document-type-asset_file).

**Hydration (boot):**
```ts
for (const row of db.allSceneNodes()) {
  nodes.put(rowToNode(row), { v: HLC.parse(row.syncV) });
}
for (const t of db.tombstones('scene_node')) {
  nodes.putTombstone(t.id, HLC.parse(t.v));
}
```

**Persistence tap (replaces per-rtype `applyClipDto` / etc.):**
```ts
nodes.onCommitted(({ op, id, doc, v }) => {
  if (op === 'remove') {
    db.deleteSceneNode(id);
    db.tombstone('scene_node', id, v);
  } else {
    db.saveSceneNode(doc, v);  // v stored as syncV column
  }
});
```

**Shares and mounts (phase 5).** The built-in `share` type is persisted
like any other binding: table `mesh_shares` (migration 076; `holder` is not
stored, it is this server's peer id), hydrated before `scene_node` so mounts
find their share, and readable by tabs. Mounted caches persist (**Decided**,
user, 2026-12-23): the domain tables hold only documents of this server's
home, and the tap writes a cached document (one whose tree ends at a share
document, `cacheShareOf`) to the generic `mesh_cache` table with its root and
field stamps; its row goes when the mesh drops or removes it, and all rows of
a share go with the share. `hydrateCaches` puts the rows of held, mounted
shares back after every binding has hydrated, as cached documents
(`Collection.put(doc, { v, paths })` restores the field stamps,
`Replica.restorePathStamps`); rows of a share that is gone or unmounted are
deleted then. A dropped cached document runs `onRemoving(id, true)`, so the
`scene_node` binding keeps our camera views of a dropped camera
(*inferred*). The binding's former
`beforeTx` hook (which swallowed a delete of a mounted root and unlinked the
scene), its `onRemoved` unlink and the `ensurePeerProject` `beforeSave` are
gone: a mount is an ordinary `scene_node` row of this server's project. See
[Shares and mounts](#shares-and-mounts) and
[multiplayer.md](multiplayer.md#deleting-a-collab-scene).

All collections are wired identically (`scene_node`, `behavior`, `camera_effect`, `compose_layer`, `track_clip`, `animation_clip`, `scheduled_animation`). A generic `(rtype, id, hlc)` tombstone table replaces the legacy `collab_tombstones`; tombstones are GC'd by age (offline peer may resurrect a deletion — accepted policy). Since phase 4 only documents of this server's own home get a row there; removes of cached documents (`AppliedChange.cached`, e.g. inside a mounted scene) store none, and a dropped document's stored tombstone is deleted (see [Caches follow their subscriptions](#caches-follow-their-subscriptions)).

## Frontend wiring

Location: `packages/frontend/src/mesh/peer.ts` — one peer per tab, created once by
`initMeshPeer()` (idempotent). `packages/frontend/src/main.tsx` awaits it
**before the first render** (retrying with a "connecting" message until the
server's identity answers), starts `startPreviewSmoothing(peer)` and
`startMediaCommands(peer)`, and wraps `<App>` in `<MeshProvider peer>`. So every
component reaches a collection that exists, and there is no load window to
guard. (`Editor.tsx` and `meshProjection.ts` still call `initMeshPeer()`; with
the peer already up that is a no-op.) The peer is created with the shared
`MODELS`, opens a collection per rtype in `TAB_MODELS`
(`@vspark/shared/models`) with no further config, and subscribes to each once
(`{ types: [rtype] }`, no root). The mesh serves those subscriptions — from the server, and
over direct links from tabs of servers that shared with ours — and renews them
after a reconnect.

**Participant ID:** `${serverPeerId}#${tabUuid}`, new on every page load and
never stored. **Decided (user, 2026-10-04):** it used to live in sessionStorage
to survive reloads, but browsers copy sessionStorage into a duplicated tab, and
two tabs under one id shared one server link (the newer tab got the older one's
acks, so the older one's writes reverted). The server also keeps one socket per
participant: a hello for a connected id replaces the older socket, closed with
4409, and a client closed that way does not reconnect. The id is
also what makes the peer an endpoint: its server decides its writes, it
forwards nothing, and it reaches everyone else through the server (see
[Authority](#authority)). It connects with a stored token — see
[Tab authentication](#tab-authentication).

**Vite proxy:** `/mesh` route proxied to backend during dev.

### The replica is the store

Done in step 3 of [plans/mesh-store-surface.md](../plans/mesh-store-surface.md).
The tab's replica *is* the document store: there is no mirror. The store feeder
(`sync/meshStoreFeeder.ts`) is deleted, and `editorStore` no longer holds the
synced slices (nodes, scenes, behaviors, camera effects, compose layers/scenes,
track clips, logic, clip playback, schedules, animation clips, statuses,
runtime overrides, data channels). The editor no longer loads documents from
the REST scene bundle; it renders what the subscription delivers.

**Reads** — per-type hook modules in `packages/frontend/src/mesh/`, built on the
generic `@vspark/mesh-react` hooks (`useCollection`, `useMeshDoc`,
`useMeshChildren`, `useMeshAll`, `useMeshSelector`). `compose.ts` and
`nodes.ts` also export `*Now()` twins for non-React callers (actions, event
handlers); elsewhere non-React code reads through `mesh/docs.ts`
(`collectionOf` / `readDoc`):

| Module | Reads |
|---|---|
| `mesh/hooks.ts` | behaviors (`useNodeBehaviors`, `useAllBehaviors`), camera effects, `useComposeLayer`, clip playback, animation clips, schedules, logic records, track clips (+ the `logicRecordOf` / `trackClipRecordOf` doc→record mappers), tracking statuses; re-exports `useSceneNode` |
| `mesh/compose.ts` | `useComposeLayers` / `useComposeScenes` / `useComposeAll` + `composeLayersNow` / `composeScenesNow` / `composeAllNow` / `composeDocNow` |
| `mesh/nodes.ts` | `useSceneNodes` / `useScenes` / `useSceneNode` + `sceneNodesNow` / `scenesNow` / `sceneNodeNow` |
| `mesh/runtime.ts` | `useRuntimeOverrides`, `useVisibleOverrides(kind)` / `useSceneNodeVisibleOverrides` + `visibleOverrideNow(kind, id)` (graph-driven `visible`, see [runtime-overrides.md](runtime-overrides.md#visibility)), `useDataFields`, `useServerStatus` / `useServerStatuses` (+ `withLiveStatus`) |

The tab subscribes server-wide, so the compose and node hooks filter to the open
project. The node filter also admits scenes mounted into the open project:
mounted collab scenes keep their author's `projectId`, so `mesh/nodes.ts` checks
`useConnectionsStore` `collabScenes[sceneId]` (`role: 'mounted'`, its
`projectId`) — that mount list still comes from REST/`/ws`.

Granularity is why reads are per-document where they can be: `useMeshDoc(col,
id)` re-renders when THAT document changes, a whole-collection hook on any
change in it.

**Primitives** — `mesh/docs.ts`, the imperative side: `collectionOf(rtype)`,
`readDoc`, `setField` (one undo step), `previewField` (lossy `preview`
channel, throttled to one per 33ms per field), `patchDoc` (merge-patch, one
undo step), `createDoc`, `removeDoc` (the doc and everything contained in it,
via `peer.removeTree`, as one undo action). Refusals are reported through
`writeFeedback.ts`.

**Writes** — `mesh/writes.ts` (scene nodes), `layerWrites.ts`, `clipWrites.ts`,
`logicWrites.ts`, `effectWrites.ts`, `behaviorWrites.ts`, `playbackWrites.ts`;
see the Undo/redo table. Mesh-only, no REST fallback; the exception is
projected remote nodes, which still go through `api.updateNode` /
`api.deleteNode` (Phase 6, until W7). Domain operations that span documents
(promoting a layer to a node, pasting a graph, sibling order keys) stay as app
functions over a batch.

**Forms** — `hooks/useMeshField.ts` wraps the generic mesh-react `useMeshField`:
`useMeshField(nodeId, path, fallback, opts)` on `scene_node`, `useLayerField`
on `compose_layer`. Preview while editing (33ms throttle), commit on release —
one undo step per commit. `livePreview: false` (browser URL, feed
template/CSS) keeps the edit local until blur.

**View-only store slices** that remain in `editorStore`:

- `liveLayers` / `liveNodes` — what a local gesture or a received preview's
  tween shows on top of the committed document. Written by
  `previewSmoother.ts`, the compose interactions, and (for this tab's own
  transform previews) `previewNodeTransform`. Display state, never written
  back. `liveNodes` changes every animation frame of a drag, so it is merged
  **per node** — `useSceneNode(id)`, `useLiveTransform(node)` in the Viewport's
  node renderers, `sceneNodesNow()` — and never into the `useSceneNodes()`
  list. The lists also skip transform preview ops (`useMeshSelector`'s `skip`
  option): the list has ~20 readers, and recomputing it per preview op or per
  tween frame re-rendered the whole editor while another tab dragged (choppy,
  delayed motion; fixed 2026-10-04). Non-transform previews
  (`previewNodePath`) still show through the composed documents.
- `projectedNodes` — placed remote objects (Phase-6 projection,
  `sync/sharedProjection.ts` + `sync/meshProjection.ts`), appended by
  `useSceneNodes`. Kept until mesh-sole-channel W7.

These three were calls made during step 3 and are recorded in the plan "for
review" — descriptive, not a user decision. Two behaviour changes from the same
step, also recorded there: `previewNodePath` now fans out to other tabs
(throttled, 33ms) like every other preview write, and placed objects' global
data fields are no longer delivered to the tab (data fields are read from the
replica only).

**Tests** — `packages/frontend/test/helpers/mesh.ts` gives each test a local,
network-free peer (`testPeer`, `testHandles`, reset after each test);
`seedEditor` puts the document keys of a state object into it and the rest into
zustand; `docsOf`, `seedClip`, `clipDoc` help with read-back and clip docs.
`test/setup.ts` mocks `src/mesh/peer` (`getMeshHandles`, `meshBatch`) onto the
test peer, and `renderWithProviders` (`test/helpers/render.tsx`) wraps
`<MeshProvider>`. See [testing.md](testing.md).

## Extending: adding a new synced rtype

**Every step is load-bearing, and a missed one fails SILENTLY** — this is the
`fracIndex` failure mode: a module with passing unit tests that nothing can
reach. The list below was re-derived by adding `clip_playback` end to end;
the previous version of this section named three steps that do not exist
(`load`/`save`/`remove` on `BINDINGS`, a per-table `syncV` column, manual
hydration) and omitted three that do.

Two failures worth knowing in advance, because neither announces itself:

- An rtype registered on only ONE peer: the receiving side drops the op and
  sends no ack, so the write reverts ~4s later with nothing logged.
- A collection missing from `TAB_MODELS`: `peer.collection(rtype)` still
  opens it lazily when a hook asks, but the tab never subscribed to it, so it
  stays empty. The panel renders nothing, not an error. *(Before
  mesh-store-surface step 3 the failure was the feeder throwing on `.observe`
  and silently skipping every later observer.)*

### Backend

1. **Migration** — a `.sql` file in `packages/backend/src/db/migrations/`, then
   `node packages/backend/scripts/buildMigrations.mjs` for its `.ts` mirror.
2. **Register the migration** in the `MIGRATIONS` array in
   `packages/backend/src/db/index.ts` (import + list entry). Easy to miss: the
   generated mirror existing is not the same as it running.
3. **Resource descriptor** — `defineResource({ rtype, cls: 'document', load,
   save, remove })` in `packages/backend/src/sync/resources.ts`. This is where
   row ⇄ DTO mapping lives (snake_case ⇄ camelCase). Persistence, hydration and
   tombstone rehydration are all driven from it; `bindCollection` returns early
   without one, leaving a replicate-only collection.
4. **Binding** — a row in `BINDINGS` in `packages/backend/src/mesh/index.ts`:
   `rtype`, `table`, `clients` (the tab rights — `TAB_AUTHORED`,
   `TAB_READ_DELETE`, or narrower; required by the type, and without a read
   right the tab's subscription is denied), optional `validate` (checks that
   need this server's data; it sees the composed document of every write, see
   [Validation](#validation-one-check-on-the-composed-document)), and
   `persists` (which gates SQLite only — a doc that fails it still fans out to
   every replica). Parent, channels and clock fields come from the shared
   declaration (step 5).

### Frontend

5. **Declaration** in `@vspark/shared/models` (`packages/shared/src/models.ts`):
   `parent`, `channels` if not the default pair, `clockFields`. Backend and
   frontend both read it, so the two containment indexes can't diverge.
   Declare a `parent` for every type: the entity it describes, else its
   project (`inProject()`), else the home of the peer it belongs to
   (`homeOf(field)`) — see [Homes and the tree](#homes-and-the-tree). Since
   phase 1 of the home-tree plan no declared type is left without one except
   `node_stream`; a parentless type sits outside every tree, and later phases
   decide and grant per tree.
6. **`TAB_MODELS`** in the same file, if tabs should open and subscribe to the
   type.
7. **Bump `MODELS_VERSION`** in the same file. A peer on the previous version
   doesn't know the new type (it drops its ops unacked), so peers on different
   versions refuse to link instead — see
   [Compatibility check](#compatibility-check-version-message). The same goes
   for a changed parent, channel or document shape another peer relies on.
   `MESH_PROTOCOL` (`packages/mesh/src/wire.ts`) is the mesh package's own
   version: bump it for a change in the mesh itself (a wire message, a
   built-in type such as `home`, how ops are indexed or routed), not for an
   app type.
8. **Read hooks** — a hook in
   `packages/frontend/src/mesh/hooks.ts`, or a module of its own like
   `compose.ts` / `nodes.ts` / `runtime.ts`, built on `@vspark/mesh-react`.
   No `editorStore` slice: the replica is the store. If received `ephemeral`
   ops need smoothing for this rtype, that goes in `previewSmoother.ts`.
9. **Writes** — a `mesh/<name>Writes.ts` module over the `mesh/docs.ts`
   primitives (`setField`, `patchDoc`, `createDoc`, `removeDoc`), rather than
   REST calls, so the write is authored by the tab and lands on its undo stack.
   Bound form controls use `useMeshField` (generic, from mesh-react).

### Three constraints on the doc shape

- **A list of things is a keyed map, never an array.** An array field is ONE
  path, so two peers editing different elements write the same path and LWW
  throws one edit away whole. Key by id and each element is its own path
  (`lanes.<laneId>.keyframes.<kfId>`). See `@vspark/shared/idMap` for the read
  helpers and the two consequences: a deleted element is present as `null`
  (`set` writes a key, it cannot remove one), and a map has no order, so order
  must come from the data (`t`) or a field (a fractional index). Persistence
  writes rows for the live elements only, so tombstones never reach SQLite.
- **Ids are globally unique across rtypes.** The `ContainmentIndex`
  (`packages/shared/src/containment.ts`) keys by id alone, so a doc must not
  reuse its parent's id — carry the parent as a field instead. `clip_playback`
  has its own uuid plus a `clipId`, precisely for this.
- **Only the declaration in `packages/shared/src/models.ts` changes in
  shared.** `SyncEnvelope.rtype` is a free-form string; there is no rtype union
  or zod schema to extend. Nor is
  `backend/src/sync/containmentIndex.ts` a registration point — that index
  serves the legacy object-share code, and `MeshPeer` keeps its own private one.

### Gate it

Add a backend test asserting `getMeshCollection('<rtype>')` is defined after
init, that a committed write reaches SQLite, and that the containment parent is
what you intended — see `packages/backend/test/mesh.clipPlayback.test.ts`. Those
three catch every wiring break above; behaviour tests do not.

## Integration roadmap

**Completed (through collab live-ops migration):**
- Core package (@vspark/mesh) — 29 tests at the time (143 now), all APIs. New: snapshot relay topology + one-way place isolation tests + pure-stream containment routing test. `handleSubOk` now relays snapshot-applied docs/tombstones onward to the peer's own subscribers (tabs subscribed before a reconcile were previously blind to snapshot state).
- React hooks (@vspark/mesh-react) — all hooks.
- Transports (@vspark/mesh-transports) — WS pair shipped; tab↔tab `WebRtcTransport` shipped (mesh-store-surface step 4); server-side WebRTC pending.
- Backend hydration + persistence (five collections, generic onCommitted taps).
- Frontend per-tab peer + auto-subscribe (wired, mounted in Editor).
- **Collab-scene LIVE OPS + RECONCILE:** standing RUCD mesh grant on scene subtree, mutual subscription re-armed per connect, snapshot-on-subscribe replaces reconcile. Verified 8/8 two-backend live.
- **Legacy bridge:** sync.document ↔ mesh replica mirror (`packages/backend/src/mesh/index.ts`) with echo guard.
- **ServerMeshTransport:** mesh over legacy WebRTC channels namespaced `_mesh2` (`packages/backend/src/mesh/serverMeshTransport.ts`).
- **Grants + subscription arming:** `packages/backend/src/mesh/collab.ts`.
- **Tombstone persistence:** `mesh_tombstones` table (migration 032), HLC storage, 30-day prune.
- **Object-share document plane (step D) — DONE, verified 8/8 two-backend live** (commits ccbfa80 + 8d6bda5). See [plans/mesh-sync-refactor.md §9 status](../plans/mesh-sync-refactor.md) for the full verification log.
  - `packages/backend/src/mesh/shares.ts` — new: mirrors legacy share grants into the mesh grant store (cross-type subtree grants); revoke evicts the receiver's subscription. `initMeshShares()` wired into index.ts boot.
  - `packages/backend/src/mesh/index.ts` — per-rtype `persists(dto)` predicates: foreign docs (mismatched owner projectId or missing parent rows) skip the persistence tap entirely — replica-only fan-out to tabs, never touching SQLite. Only removes persist/tombstone if a local row existed.
  - `packages/backend/src/multiplayer/sharing.ts` — `forwardDocOp` and the `_share_update` relay deleted; `_share_snapshot` demoted to asset manifest + stream-routing registration (broadcast now includes `assetUrls: ownerPath→localURL`); `_share_unshared` also drops the receiver's placed mesh subscription. `subscribeShared(peerId, objectId, streams)` — mesh sub always; legacy subscribe only when `streams=true`. REST `/connections/peers/:peerId/subscribe` gained the `streams` flag. Pre-existing bug fixed in `shares.ts listSharesForPeer`: reused PreparedStatement (single-use wrapper finalizes after first `.get()`) caused advertise 500 once a peer held ≥2 share grants; replaced with a single batched IN query.
  - `packages/frontend/src/sync/meshProjection.ts` — new: feeds the existing `sharedProjection` store from the mesh `scene_node` collection (observes `'**'`, projects subtrees of placed containers gated on `connectionsStore.subscribed`, incremental `applyUpdate` with Phase-6 stale-drop/pending-write reconciliation, `registerAssetUrls()` localizes file paths and re-projects). `useWsSync`'s `mp_shared_snapshot` handler now only records `assetUrls` + subscribed state; `mp_shared_update` handler removed. Started from Editor.tsx alongside `initMeshPeer`.
  - `packages/frontend/src/sync/shareDirect.ts` — now carries only streams + blob fetches.
- **Collab live streams (b4d55c5, 2530c3f) — DONE, verified 5/5 two-backend live:**
  - `packages/backend/src/mesh/streams.ts` (new) — `node_stream` pure-stream collection (no retained channel; lossy `preview` channel keyed by node id) for pose/blendshape/IK/drag-preview frames on collab-scene nodes. Existing collab `'*'`-subtree subscriptions route frames via cross-type containment (`collabSceneForNode()` gates sender + bridge). Receiving backends bridge remote frames onto `/ws` under the original kind. `_collab_stream` + `forwardCollabStream` deleted. Object-share streams stay on legacy `_share_stream` (direct browser edges).
- **Collab clip playback (b4d55c5, 2530c3f) — DONE, verified 5/5 two-backend live:**
  - `clip_control` collection (also in `streams.ts`) on a new `control` channel (reliable, unstamped, unretained — events not state), keyed by clip id (containment: clip → owning node → scene). Receiver applies on its local `TrackClipPlaybackManager` via an injected applier. `_collab_playback` + `forwardClipPlayback` deleted. *(Superseded: clip playback is now the `clip_playback` document, and the `clip_control` collection was removed in 604b776.)*
- **Collab runtime events (e181d9d) — DONE, verified 4/4 two-backend live:**
  - `runtime_control` collection (also in `streams.ts`) on the `control` channel, one publish per shared collab scene id (no containment anchor for global/spawn scopes), deduped per receiver by `eventId`. Set Data / runtime overrides / media control / spawn broadcasts now ride this path. `_collab_runtime` + `forwardCollabRuntime` + `allCollabPeers` deleted. `COLLAB_RELAY_KINDS` stays as sender whitelist. Legacy collab protocol is now only `_collab_subscribe`/`_collab_snapshot` (mount + asset transfer).
- **Werift stale-slot reconnect wedge — FIXED, verified 4/4.** `ServerMesh.onSignal` tears down a connected slot when that peer sends a fresh offer (a live peer never re-dials), then answers. See [plans/mesh-sync-refactor.md §9](../plans/mesh-sync-refactor.md).

- **REST write-through — DONE, verified live (commits 768ea2d, bfa3839, 27be0b2, 86a6e8c):** all five mutation rtypes (behaviors, camera-effects, scene-nodes, compose-layers, track-clips) now call `collection.set(id, '', dto)` / `collection.remove(id)` in their REST routes. Routes keep all validation, ordering, and side effects, and build the canonical camelCase DTO before writing. The `onCommitted` tap persists via the resource registry (`sync/resources.ts` `save`/`remove`) and emits `sync.document.upsert/remove` for legacy tabs. Direct SQL writes and route-side `sync.document` emissions are deleted — one write path, one HLC stamp. Track clips are a single aggregate doc: routes mutate the replica DTO in memory (lanes/keyframes/events) and `set` the whole doc; the save is delete-then-reinsert with `created_at` falling back DTO → prior row → now (86a6e8c). Bug fixes shipped: behavior PUT previously emitted no sync event; behavior `sortOrder` now rides the DTO; scene-node collab `validate` fires only for foreign docs (projectId differs from the collab link) so local model swaps on collab-author scenes are not reverted; lane routes 404 on unknown clip/lane instead of FK 500s. Replica docs lack DB-generated created/updated timestamps (display-only; the tap's sync envelopes re-load the row so legacy tabs get them). The legacy bridge's remaining job is read-side compatibility only (template bulk creation and any remaining `sync.document` callers still mirror into the mesh via the bridge).
- Frontend behavior sync binding — fixed (09cca24): remote updates were being skipped when the id already existed in the store (the recurring add-dedupes-then-drops-updates class noted in §8.8). *Historical:* the file it lived in, `packages/frontend/src/sync/resources.ts`, has since been deleted along with the rest of the `'sync'`-envelope bindings.

- **Frontend mesh store feeder — ALL document rtypes DONE, verified browser-live** (commits 0d21329, c4e4f04, a0d4da0, ed47972; 5/5 then 6/6 with Playwright across live tabs):
  - `packages/frontend/src/sync/meshStoreFeeder.ts` (new) — observes each collection via `collection.observe('**')` and writes changes into the editorStore's synced slices: `scene_node`, `behavior`, `camera_effect`, `compose_layer` (incl. the `compose_scene` kind branch) and `track_clip`. The whole `'sync'`-envelope bindings file (`sync/resources.ts`) is deleted; no tab reads the envelope. The replica does HLC LWW internally, so `observe()` only ever fires for applied changes and the client-side stale-drop (`lastVersion`) is obsolete.
  - Foreign docs riding placed-object subscriptions are filtered by the parent node's `remote` flag (projections stay inert and remain owned by `sync/meshProjection.ts`).
  - ViewerPage starts the mesh peer + feeder alongside the editor, since it renders the same live state.
  - *(Since deleted: mesh-store-surface step 3 made the replica the store and removed the feeder; see [The replica is the store](#the-replica-is-the-store).)*
  - The migration re-points the store's TRANSPORT (envelope → replica observation); components still read the Zustand store (mesh-react hooks remain open). Its file header still says "Smoothing-sensitive patches … still ride their dedicated /ws messages" — true at the time for `node_transform_preview` and `node_updated`, **stale for `compose_layer_preview`**, which now rides the mesh `preview` channel a few lines below. (`node_transform_preview` has since been deleted outright.)
- **Compose containment scope DONE** (a0d4da0): top-level compose layers anchor to their compose scene via `rootComposeSceneId` (scene_node-style fallback) in both backend BINDINGS (`packages/backend/src/mesh/index.ts`) and frontend PARENTS (`packages/frontend/src/mesh/peer.ts`). Closes the 'compose layers need a containment scope' deferred item from §9 status; compose subtrees are now correctly grant-routed.
  - See [plans/mesh-sync-refactor.md §11](../plans/mesh-sync-refactor.md) for the full slice spec and verification log.

- **Mid-session mesh asset transfer — DONE, verified 4/4** (commits c756b77 + two fixes). Closes the model-swap/first-assign gap for both the COLLAB and PLACE paths.
  - `packages/backend/src/mesh/assets.ts` (new) — `initMeshAssets()` wired from `packages/backend/src/index.ts` after `initMeshStreams`. Inert without multiplayer (blob access and `/ws` broadcast injected via `setAssetTransfer` by the multiplayer manager). Two paths:
    - **COLLAB path**: triggered from the `scene_node` collection's `validate` transform in `packages/backend/src/mesh/index.ts` (since phase 3 of the home-tree plan queued through `ctx.afterCommit`, see [Validate in a set](#validate-in-a-set-store-decides-aftercommit)). When a foreign collab doc arrives with a `filePath` the local server can't resolve, `assets.ts` queues a follow-up; after the blob is cached, the node is written back through the mesh store (so the COLLAB persistence tap records the `/uploads/_shared/<hash><ext>` URL) and an `asset_files` row is recorded (`recordCollabAsset`).
    - **PLACE path**: a scene_node observer (`initMeshAssets`) watches foreign (placed-projection) docs inside placed subtrees; after caching it broadcasts `mp_shared_assets {peerId, assetUrls:{ownerPath: localUrl}}` on `/ws`, and the frontend projection feeder (`sync/meshProjection.ts` `registerAssetUrls`) re-projects.
  - **`_blob_meta` / `_blob_meta_ok`** protocol addition in `packages/backend/src/multiplayer/blobTransfer.ts`: a receiver→owner "resolve this owner file PATH to asset metadata (hash/ext/mime/size)" round-trip (`BlobManager.metaForPath`). The blob itself then rides the existing chunked `_blob_*` transfer into `uploads/_shared/<hash><ext>`.
  - **Content-hash guard** (`alreadyHaveContent`): the author recognises a peer's `_shared/<hash>` write-back as content it already holds (matched by hash under any path), so it doesn't re-fetch or re-point its own local path. Net: paths stay per-server, content converges, no ping-pong.
  - Covers both mid-session **model swap** (a node that had a previous model gets a new one) and **first assignment** (a node that had no model receives its first). Nodes present at mount time still localize via the existing snapshot path (`persistCollabAssets`); `assets.ts` is the live mid-session complement.
  - Frontend handler: `mp_shared_assets` case in `packages/frontend/src/hooks/useWsSync.ts`.

- **Frontend writes, `scene_node` + `compose_layer` — DONE.** UI edits, creates,
  deletes, reparents and compose sibling ordering are authored by the **tab**
  peer: `frontend/src/mesh/writes.ts` (generic over rtype via `MeshDocAdapter`)
  plus the compose-specific half in `mesh/layerWrites.ts`, bound to controls
  through `hooks/useMeshField.ts`. Dotted-path writes are native, so an edit
  stamps exactly its own path and two clients editing different fields of one doc
  no longer clobber each other the way the whole-doc REST `PUT` did. REST survives
  only as the fallback ladder. Compose-layer **drag previews** ride the mesh
  `preview` channel, replacing the bespoke `compose_layer_preview` WS kind.
- **Sibling ordering — DONE (compose layers).** Order is a string fractional
  `orderKey` (`packages/shared/src/fracIndex.ts`, migration 037); sort
  `(orderKey, id)` ascending = back-to-front, per sibling set scoped to
  `(rootComposeSceneId, parentId)`. This is a convergence property, not a UI
  detail: a move writes ONE row, so concurrent moves commute under LWW. The
  integer scheme it replaced renumbered every sibling per drag, which LWW merged
  into a stack neither peer asked for.

### Runtime state: the `runtime` channel

Graph-driven param overrides, published data fields and server status are
**state**, not events, and they never touch SQLite. They live on the built-in
`runtime` channel (collections registered in
`packages/backend/src/mesh/runtime.ts` and `mesh/status.ts`):

```
runtime : reliable, stamped, retained, NO ack
```

Both halves are load-bearing:

- **retained** — a tab that connects an hour later must see the current
  override, so the subscription snapshot carries it. This is what replaced the
  hand-rolled `runtime_override_snapshot` / `data_channel_snapshot` messages
  that were replayed per WS connect. The `control` channel is
  `retained: false` and would have dropped that guarantee silently.
- **no `ack`** — only `ch.ack === 'authority'` writes are logged for undo, so an
  unacked channel keeps a graph firing overrides at frame rate off the authoring
  tab's undo stack. That is a deliberate use of the ack flag, not a default.

Collections on it, parented to the entity they describe (where there is one) so
existing scene-subtree grants route them cross-type:

| rtype | key | notes |
|---|---|---|
| `runtime_override` | `${targetKind}:${targetId}:${paramPath}` | one document per overridden path, so two graphs overriding different params of one node cannot clobber each other; a clear is a `remove` |
| `data_field` | `${scope}:${field}` | one document per published field, which is what makes `set`'s merge structural; carries `scopeKind` so both peers derive the same parent without a DB lookup. Scope `''` is global and hangs off the home of the publishing server (`home`, its peer id). A field scoped to another home's entity (a mounted node or layer) is a writer-tree patch `~${writer}:${scope}:${field}` with `home` set, under the writer's home (see [Runtime patches in the writer's tree](#runtime-patches-in-the-writers-tree)) |
| `server_status` | `${kind}:${key}` | server-authored status (`mesh/status.ts`), see below |
| `runtime_variable` | `rvar:${projectId}:${scope}:${name}` (scope/name URI-encoded) | short-lived graph variables (`mesh/variables.ts`); the persistent ones are the committed `variable` collection. Hangs off its project — variables are project-wide. See [variables.md](variables.md) |
| `plugin` | `${serverPeerId}:${pluginId}` | a loaded plugin (server-written, runtime): status, locales, help, providers. Own tabs read it. Hangs off the server's home (`server`). See [plugins.md](plugins.md) |
| `plugin_name` | `pn:${serverPeerId}:${pluginId}` (`pluginNameId`) | a loaded plugin's localized names only (server-written, runtime, next to its `plugin` document): what peers we share content with read. Hangs off the server's home (`server`) directly |
| `plugin_catalog` | plugin id | Settings → Plugins tab rows (server-written, runtime); commands are `plugin_command` requests on the control channel, answered by the server. Both hang off the server's home (`home`) |

The backend grants its tabs `{ read: true }` on all of them: tabs read them, only
the server writes them.

**Server status** (`packages/backend/src/mesh/status.ts`) replaces the
`vmc_status`, `vmc_tracking_state`, `obs_connection_status`,
`output_window_status` and `overlive_account_status` WS messages and their
per-producer "send current state to each new client" handlers. Kinds:
`tracking` (mocap receivers — VMC, iFacialMocap, MediaPipe — keyed by behavior
id; also a lipsync behavior's server-side PipeWire capture, see
[lipsync.md](lipsync.md#capture-status)), `capabilities` (key `main`: what this
server can do, published once at boot — currently `pipewireLipsync`; read with
`useServerCapabilities` in `mesh/hooks.ts`), `obs_connection`,
`overlive_account`, `output_window` (key `main`), `emotion` (an Emotion Detection
behavior, keyed by behavior id: capture state, fit report, live strengths; released in
v0.18.0, see [emotion-detection.md](emotion-detection.md#status-server_status-kind-emotion)).
Producers call `publishStatus(kind, key, fields, of?)` (merges into the existing
doc) or `publishTracking({ behaviorId, ... })`, and `clearStatus(kind, key)` to
drop one. A status about a document names it in `of`, which becomes its
containment parent: it is visible wherever that document is, and
`clearStatusOf(id)` — called from the persistence tap on every remove — drops it
with the document. All of these no-op before the mesh is up. The frontend reads
them straight from the replica: `useServerStatus` / `useServerStatuses` in
`mesh/runtime.ts`, `useTrackingStatuses` in `mesh/hooks.ts`. *(Formerly mapped
into store slices by `applyStatus` in the deleted `sync/meshStoreFeeder.ts`.)*

**One-shot sound cues are the counter-example.** They are events, so they stay on
the unretained `control` channel (`sound_cue`). A project-wide cue hangs off its
project under the id `sc:<projectId>` (`soundCueId` in `@vspark/shared/types`;
before phase 1 of the home-tree plan its id was the project id, which would now
collide with the project's index entry); a collaborator copy keeps
`${sceneId}:sound` and hangs off that scene. Retaining them would replay every
past cue to each new tab — the opposite of what a late joiner wants. *(Media
commands used to be this example as `media_control` events; playback is now a
retained `media_playback` document, see [media.md](media.md#shared-media-playback),
and the `media_control` collection is gone.)*

### Write outcomes are visible

A committed write is optimistic — the value is in the replica, the store and on
screen before the authority has agreed to it — and a refusal makes the peer
restore the pre-write state. So a rejected edit reads as a field reverting on its
own, which is indistinguishable from a bug.

Every write path used to drop the outcome, each in its own way: `commitDocPath`
(the bound-field path, and the most common write in the app) never read the ack
at all; the create/delete helpers threw into callers that caught and ignored it;
the REST fallback ended in `.catch(() => {})`.

`frontend/src/mesh/writeFeedback.ts` is the one place an outcome becomes a
message, and the write helpers call it so no call site has to remember:

- `settled(outcome, subject)` where the outcome is already awaited;
- `watch(handle.ack, subject)` for a fire-and-forget write — the bound-field
  path cannot await, since a control commits synchronously from the UI's side;
- `reportRejected` / `reportFailed` at the sites that still throw, called
  *before* the throw so a caller's `catch` cannot swallow the notice.

Only refusals surface. An accepted write says nothing (a toast per
keystroke-commit would be worse than silence), and a **preview-channel write is
unguarded by construction** — its outcome is never `rejected`, so a gesture never
raises one.

### Reading a document directly

*Historical:* `@vspark/mesh-react` first shipped imported by nothing, because
its hooks take a `Collection` and the tab's collections only existed once
`initMeshPeer()` resolved. A bridge in `frontend/src/mesh/hooks.ts`
(`useMeshCollection`, `onMeshReady`, a store fallback in `useSceneNode` while
the REST scene bundle was the load path) covered that window. Step 3 of
mesh-store-surface removed the window — the peer is created before the first
render — and with it the bridge, the fallback and the store feeder. Every
document read now goes through the per-type hooks; see
[The replica is the store](#the-replica-is-the-store).

<a id="remaining"></a>

**Remaining:**

The open work — making the mesh the only client↔server channel (principles
7–9) — is inventoried and ordered in
[plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md); that plan is the
source of truth for what is left, so it is not copied here. In short: a general
per-subscription path choice and direct links (foundation items F4/F6),
unmigrated resources (W1), high-rate streams on `preview` (W3), commands on
`control` (W4, incl. `server_update`), blobs (W5), the snapshot as the load path
(W6) and the multiplayer legacy protocol (W7, incl. Phase-6 guarded writes and
the advertise/offer flow; phase 5 of the home-tree plan replaced the offer
list with share documents and removed the advertise sending).

Outside that plan:

- The tab pair's second WebRTC connection (legacy `clientMesh`, object-share and
  blob envelopes) goes with W7.
- `projectedNodes` and the projected-node REST writes go with W7.

**Closed, not done:** principle 3's share container for mounted scenes. It was
on this list; it is now a decision instead — see principle 3 above. Collab
scenes stay scenes because they are co-edited by design (migration 031), and the
container belongs to the placed-object path, which already has it.

**Done since this list was first written** (kept short deliberately — the
details live in the sections above): component reads moved onto mesh-react
hooks and the store feeder deleted (mesh-store-surface step 3); direct links
as `WebRtcTransport` with core rosters and signaling, replacing
`directTransport.ts` and the mesh frames in `clientMesh.ts` (step 4); writes are mesh-authored for every document
rtype; `logic` has a collection and no polls; clip playback is a document and
the backend playhead is gone; node and clip previews ride the `preview` channel,
including for object-share subscribers, so `node_transform_preview` is deleted;
scene deletion cascades through the collection; list-shaped document fields
(clip lanes/keyframes/events, graph nodes/edges) are keyed by id; preset
instantiation commits its documents rather than inserting rows; runtime
overrides, published data fields and media commands are collections rather than
WS kinds; the document WS kinds that duplicated a collection write are deleted.
On `feature/mesh-foundation`: whitelist grants with one egress filter, the
`control` channel's dedup / addressing / request-reply, `removeTree`, tab
authentication, link state, server status as `server_status` documents, and the
last editor document writes (compose layer fields and toggles, scene-tree hide,
`PUT /scenes/:id`) moved onto the mesh — with `scene_updated` / `scene_removed`
and the dead `camera_effect_added` / `camera_effect_removed` handlers removed
from the frontend. Also: a collection with no retained channel delivers its ops
to observers without keeping them (commands and stream frames are not stored);
a peer renews its stale subscriptions when a link returns; and snapshots carry
per-field stamps, so a field edit a subscriber missed while offline is no longer
lost to its own copy of the document.

## Key files

- `packages/mesh/src/` — core implementation (MeshPeer, Collection, Replica, ChannelRegistry).
- `packages/mesh-react/src/` — hooks.
- `packages/mesh-transports/src/` — WsServerTransport, WsBackendTransport, WebRtcTransport (`webrtc.ts`).
- `packages/backend/src/mesh/index.ts` — backend bindings, hydration, persistence.
- `packages/backend/src/mesh/docGuards.ts` — the checks the backend makes on tab writes it decides (`ctx.decides`), reading the mesh store (`ctx.store`).
- `packages/mesh/src/grants.ts` — `GrantStore`, `grantOverlapsSubscription`, `applyChains`.
- `packages/mesh/src/home.ts`, `share.ts` — the built-in `home` and `share` document types (see [Homes and the tree](#homes-and-the-tree), [Shares and mounts](#shares-and-mounts)).
- `packages/mesh/src/channels.ts` — the four built-in channels.
- `packages/backend/src/mesh/streams.ts` — the `node_stream` collection (server-to-server only); collab live-ops bridging helpers. (The `runtime_control` collection was removed with the spawn relay, 2026-12-22; see [spawn.md](spawn.md).)
- `packages/backend/src/mesh/runtime.ts` — the `runtime_override`, `data_field` and `sound_cue` collections. Registered from `initBackendMesh` so a mesh peer cannot exist without them.
- `packages/backend/src/mesh/status.ts` — the `server_status` collection and its `publishStatus` / `publishTracking` / `clearStatus` / `clearStatusOf` helpers.
- `packages/backend/src/mesh/variables.ts` — the `runtime_variable` collection (short-lived graph variables); read/write through `variables/store.ts`.
- `packages/backend/src/auth/clients.ts`, `auth/routes.ts` — tab credentials, pairing code, enrollment routes.
- `packages/backend/src/mesh/diskBlobStore.ts` — the backend's disk-backed `BlobStore` (see [Blobs](#blobs)).
- `packages/backend/src/mesh/assets.ts` — `initMeshAssets()`: mid-session asset fetch for mesh docs with unresolvable file paths (COLLAB + PLACE paths; inert without multiplayer).
- `packages/frontend/src/mesh/peer.ts` — frontend peer creation + wiring, the containment schema (`PARENTS`) and the subscribed rtype list (`RTYPES`), plus `meshUndo` / `meshRedo` / `meshBatch`.
- `packages/frontend/src/mesh/docs.ts` — imperative primitives over the tab's collections (`collectionOf`, `readDoc`, `setField`, `previewField`, `patchDoc`, `createDoc`, `removeDoc`).
- `packages/frontend/src/mesh/hooks.ts`, `compose.ts`, `nodes.ts`, `runtime.ts` — the per-type read hooks (compose/nodes with `*Now()` twins); the replica is the store.
- `packages/frontend/src/mesh/writes.ts` — the `scene_node` writes (mesh-only; projected remote nodes still via REST).
- `packages/frontend/src/mesh/layerWrites.ts` — the compose-layer half: fractional `orderKey` generation and the one-overlay-per-field `preview` write.
- `packages/frontend/src/hooks/useMeshField.ts` — binds one control to one field; owns the preview/commit split that makes undo usable.
- `packages/frontend/src/previewSmoother.ts` — `startPreviewSmoothing(peer)`: received `preview` ops → tweens shown through `liveLayers` / `liveNodes`; where the committed/ephemeral channel discrimination is applied. (Replaces the deleted `sync/meshStoreFeeder.ts`.)
- `packages/frontend/test/helpers/mesh.ts` — the test peer and `seedEditor`.
- [plans/mesh-sync-refactor.md](../plans/mesh-sync-refactor.md) — full design spec (§8). See [Which plan is which](#which-plan-is-which) before reading the other plan docs.
