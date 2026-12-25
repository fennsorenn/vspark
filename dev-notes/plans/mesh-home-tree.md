# Plan: The mesh as home trees and caches

> **Status:** phases 0–6 implemented, one stacked branch each, all pushed, none merged
> into `dev` (waits for `bugfix/audit-r3`; the user decides): 0 compatibility check
> `feature/mesh-home-compat` (`8180e372`, + `72a2ecd5` version-mismatch notice in
> Connections); 1 every document in a tree `feature/mesh-home-parents` (`4229e353`; one
> Removes item open: `node_stream` has no parent); 2 grants `feature/mesh-home-grants`
> (`2e69e824`); 3 the home decides `feature/mesh-home-decides` (`b68e1568`); 4 caches
> follow their subscriptions `feature/mesh-home-caches` (`b9292e36`); 5 share and mount
> documents `feature/mesh-home-mounts` (`42dfcefe`, + `36916167` fix); 6 runtime patches
> in the writer's tree `feature/mesh-home-runtime` (`e2a781d7`). Phase 7 (offline queue)
> not started. Open questions remain per phase (below).

> Branch: one `feature/mesh-home-<phase>` branch per phase, stacked on
> `feature/mesh-review` (which sits on `bugfix/audit-r3`, not merged into dev yet).
> This plan is the seed context for a worker. It is a starting point, not an airtight
> spec — the worker is interactive and asks when something isn't covered.

## Goal

Bring the mesh back to "used like a store" now that it serves several users. Two
primitives replace the per-bug mechanisms the audit rounds added: **a home is the root of
a document tree**, and **every other peer's replica is a cache of its subscriptions**.
Grants become (root node, types, rights); mounted scenes become local mount documents.
The analysis and every decision behind this are in
[`mesh-structure-review-notes.md`](./mesh-structure-review-notes.md) — read it first.

## Constraints

- **[decided]** (user, 2026-10-04) The store vision is the acceptance test: put a
  document, bind a field, declare models / channels / grants once. App code knows no
  peers, paths, roles or transports. `mesh-store-surface.md`.
- **[decided]** (user, 2026-12-23) A home is the root of a document tree; every document is
  a child of its home or a descendant of it. Types with no parent today get one: the home
  root, or the project where the document belongs to a project's content. No collection
  document in between.
- **[decided]** (user, 2026-12-23) A grant is (root node, types, rights); the root may be any
  node. Grants are explicit whitelists. Field-level grants are cut — restricted fields move
  into a child document of a more restrictive type.
- **[decided]** (user, 2026-12-23) Read and update cover the grant root; create means
  children of the root or below; delete never covers the grant root. No flag for now.
- **[decided]** (user, 2026-12-23) A mounted scene is a local scene document (home: the
  mounting peer) that mounts a subtree of another home; placed objects work the same way.
  Deleting the mount ends it; undo recreates it. Reverses the 2026-08-15 decision in
  `modules/mesh.md` principle 3.
- **[decided]** (user, 2026-12-23) Runtime state a peer writes about another home's
  documents lives in the writer's own tree, as a local patch merged at render time.
- **[decided]** (user, 2026-12-23) Offline: the mesh offers gate and queue. Which one vspark
  uses, and whether the queue is persisted, are deferred. Building the queue is out of
  scope here (phase 7 is a placeholder).
- **[decided]** (user, 2026-12-23) This redesign is built independently of the audit
  round-4 work on `bugfix/audit-r4`; its item 7 (decision A) may later be replaced by
  phase 4.
- **[decided]** Principles 1, 2, 4–8 of `modules/mesh.md`, per-path LWW, one deciding peer
  per document, three-outcome acks, per-peer undo, REST as an edge adapter.
- **[observed]** `MeshPeer` is ~3,400 lines (`packages/mesh/src/peer.ts`). Who decides is
  `authorityFor` (line ~1482): config override → own server → write grantor → self.
- **[observed]** `Grant` (`packages/shared/src/sync.ts:261`) is grantee × entityRtype ×
  entityId × includeDescendants × descendantsOnly × pathPrefix × rights. ~18 call sites
  issue grants (`backend/src/mesh/*.ts`, `audio_output`, `video_output`); persisted
  share grants live in the `grants` / `shares` tables (migrations 029, 030), collab links
  in `collab_scenes` (with `mounted_at`, migration 039).
- **[observed]** The only path-level grant is `backend/src/mesh/plugins.ts:157`
  (`pathPrefix: 'name'`).
- **[observed]** About 20 of the 42 declared types in `packages/shared/src/models.ts` have
  no parent.
- **[observed]** Placed objects already have a receiver-owned container (`remote_object`
  with `components.remoteRef`, `frontend/src/sync/sharedProjection.ts`); their streams,
  assets and writes still partly ride the legacy `_share_*` protocol (W7).
- **[observed]** Hydration stamps come from `updated_at` / `created_at`, not stored HLCs
  (`backend/src/mesh/index.ts` `bindCollection`).

## Design points (settled with the user 2026-12-23 unless marked open)

1. **Every peer has a home document matching its peer address** (**decided**, user). That
   includes tabs; an application may leave a home unused, or use it for state the client
   owns. A tab's home lives as long as the tab: a *short-lived home*. Peers holding a
   cache of a short-lived home drop it when the link to it drops (*inferred* rule, part of
   the presence decision below).
2. **Where a cached subtree comes from: a cache root** (**decided**, user). A built-in
   mesh document per share on the receiving peer — what "Shared with you" shows — carrying
   the remote home, the shared root, the grant and link state. A mount document (e.g. a
   scene in a project) only *points* at a cached subtree; one cached subtree can be mounted
   in several places. The cached subtree's own content is untouched (it still names its
   author-side parent, principle 2); the receiving peer places it under the cache root in
   its local index only.
   - *Who decides* stops at the cache root and reads its remote home. *Grant coverage*
     continues to the receiving peer's own home, so its tabs reach the cache under their
     ordinary grant; the remote grant still limits what the receiving peer can do
     (*inferred*, to confirm while building).
   - **Decided** (user, 2026-12-23): the share exists on its own and carries the grant;
     it requests the documents lazily, only while at least one mount points at it. With
     no mount left, it stays listed under "Shared with you" and its cache goes. This
     implies one cache root per share (peer id as a field) — *inferred* from the answer.
   - **Decided** (user, 2026-12-23): the mesh creates the share document from grant
     delivery — a grant delivered from another home is an offer — and removes it when the
     grant is withdrawn. Sharing needs no app wiring beyond issuing the grant. Replaces the
     legacy advertise/offer flow (W7) for this purpose.
   - Replaces: ancestor stubs (not needed), peer-owned project rows (migration 040), the
     subscription bookkeeping in `backend/src/mesh/collab.ts` / `shares.ts`, the mount list
     over REST.
3. **Upgrade together; compatibility is a mesh concept** (**decided**, user). On link
   setup each side states its wire protocol version (mesh package) and a models version
   (declared by the app next to `MODELS`, bumped by hand; a hash of the declarations
   can't cover parent functions). A mismatch refuses the link and shows in `MeshStatus`;
   a stale tab can ask the user to reload. Replaces `caps` (`tx`, `evict`) and the types
   kept declared only for older peers (`media_control`, `runtime_control`).
4. **Placement per type** (**decided**, user, with the table in the review notes):
   routes (`audio_route`, `video_route`) and project commands (`obs_command`,
   `project_archive`, `theme_file`, `library_command`) under the project;
   `plugin_command`, `hotkey_command` under the server home. Commands sit in the tree of
   the peer that receives them. The rest of the table is accepted too (user, 2026-12-23).
5. **Presence is the home document** (**decided**, user). The mesh has a built-in `home`
   type with standard fields (peer id, display name, kind), extensible by the app with
   child types; `viewer_presence` becomes a child of the page's home. Replaces the
   `presence: true` flag, `presenceOwners`, `dropPresenceOf`, `republishPresence`.
   *Idea, not checked:* rosters as cached home documents of the participants of servers
   we share with.
6. **Shared roots** (**decided**, user: leave room, build later). A root with no home, for
   short-lived state nobody owns (e.g. a game match that exists while any player holds
   it). Who decides may be *everyone*: any member may refuse a change; how that reconciles
   is deferred to when the case is built. The redesign must not assume every root has a
   home. Not built here.
7. **Grants form delegation chains, trusted by connection** (**decided**, user,
   2026-12-23). A grant carries its issuer and the id of the grant it narrows. Example: A
   grants server B (root S, types, rights); B grants its tab T a narrower grant (root S or
   below, a subset of types and rights) naming A's grant. A tab's write may reach A
   directly (principle 8), so A checks the chain: its own grant still stands, and each
   link is narrower than the one it names. A grant to a server covers its participants,
   as today.
   - Now: B delivers its narrowing grants to A over their authenticated link. A knows a
     direct link is T because the link's identity comes from signaling relayed by B
     (`mesh-transports/src/webrtc.ts`, the SDP carrying T's DTLS fingerprint); B is
     trusted for its own tabs, which it can act as anyway.
   - Deferred: signed grants (B signs, A verifies with B's Ed25519 key), short-lived tab
     tokens renewed by B, tab keys. Recorded uses: shared roots (no issuer's connection
     vouches), checking a grant whose issuer was never reachable, untrusted relays (ruled
     out by principle 8). Shape stays the same when signatures arrive.
   - Out of scope, noted (*inferred*, not checked): the weakest link is a tab's
     authentication to its own server — a bearer token in `localStorage`
     (`vspark.mesh.token`) sent in the `/mesh` hello, sniffable over plain `ws`. A
     non-extractable WebCrypto key per tab would harden it more than signed grants.
   - No re-sharing: coverage through a share document reaches the receiving server's own
     tabs only, never other servers (principle 8).

## Phases

Each phase lists what it removes. A phase is done when that code is gone, not merely
unused. Order matters: each phase relies on the ones before it.

### 0. Compatibility check

- Protocol and models versions on link setup (design point 3), before the wire changes
  of later phases, so mismatched peers are refused visibly.
- Removes: `CapsMsg`, the `caps` branches, `media_control` / `runtime_control`.

### 1. Every document in a tree

- A built-in `home` document per peer, named by its address (design points 1, 5); every
  model in `models.ts` gets a `parent` (design point 4).
- Migrations for the documents that gain a parent field, where the parent isn't already
  derivable (e.g. `projectId` already present on most project-wide types).
- Removes: the "no parent" cases in `models.ts`; the stale `logic` comment.
- **Built** (`feature/mesh-home-parents`, commit `4229e353`; `MESH_PROTOCOL` 2, `MODELS_VERSION` 2); one
  Removes item open: `node_stream` (see open questions).
  What was built is in [`modules/mesh.md` § Homes and the tree](../modules/mesh.md#homes-and-the-tree):
  - Built-in `home` type in `packages/mesh/src/home.ts` (id = peer address, `kind`
    `'server' | 'client'`, optional `displayName`, runtime channel). In this phase a
    home exists only in its own peer's replica; nothing subscribes to or grants it
    (*inferred*).
  - Every model has a `parent`; null is left only for `home` itself, `node_stream`
    (see open questions) and malformed documents.
  - No migration (*inferred*): every persisted type that gained a parent already has
    `project_id`; the new `home` fields are on runtime and control documents. A
    project's `home` is derived (resource `load` and `guardProject` set this server's
    peer id), not stored.
  - Mesh hygiene (*inferred*): unstored documents no longer leave lasting
    containment-index entries and never overwrite another type's entry with the
    same id.
  - The project-wide `sound_cue` id is now `sc:<projectId>` (`soundCueId`).
  - Behaviour change: deleting a project now removes its contents through the mesh
    (`removeTree` over the project subtree, a tombstone each), where SQLite's cascade
    used to remove them without mesh removes.
- Open questions from phase 1:
  - `node_stream` has no parent. Its frames are keyed by the subject scene node's id
    and routed through that node's index entry, so any parent would collide with the
    node. Giving frames ids of their own is the user's call.
  - The home's `displayName` has no source: neither the backend nor the tab passes
    `identity.displayName` to its `MeshPeer`.
  - Deleting a project through the mesh (above) is kept as built; reverting it would be
    an exclusion in the backend persistence tap. The user hasn't confirmed it yet.
    Kept because the tap already sweeps a removed document's dependents through
    their collections for the stated reason that a database cascade leaves their
    documents alive in every replica, and the documented old behaviour (contents
    lingering in the replica until restart) was listed as an open follow-up in
    `modules/projects.md` (*inferred* reasoning). Cost not measured: one
    transaction and one tombstone per document of the project.

### 2. Grants as (root, types, rights)

- Notes carried over from phase 1:
  - Tombstone ancestor chains (migration 042) written since phase 1 end in
    `…, sceneRoot, projectId, homeId` — also for the dependents a project delete sweeps
    after the project itself left the index (`Collection.ancestorChain` continues
    through a removed ancestor's recorded chain); chains persisted before phase 1 lack the
    project and home ancestors. Harmless while no grant is rooted at a project or a
    home; once grants can be, those old tombstones won't match them.
  - `parseKey` (`shared/src/sync.ts`) assumes ids contain no `:`: it takes the rtype
    up to the first `:` and the id up to the next one. A plugin document's id is
    `${serverPeerId}:${pluginId}`, so `parseKey('plugin:<serverPeerId>:<pluginId>')`
    yields id `<serverPeerId>` and sub-path `<pluginId>`. That matters once grants are
    rooted at home ids (peer ids) and keys are matched against them.
  - A command reply carries no parent and is sent after its request's index entry is
    removed; today every command grant is type-wide, so a subtree-scoped grant on a
    command type would not carry replies.

- New `Grant` shape in `@vspark/shared/sync`; `GrantStore`, `grantSelects`, egress and
  admission in `packages/mesh/src/grants.ts` / `peer.ts` follow.
- Rights semantics per the decided root rule.
- Egress projection becomes per document, not per path.
- Split the plugin document so peers read a `name`-only child type.
- Grants carry issuer and the grant they narrow (design point 7); servers deliver the
  grants they issue their tabs under a share to the share's home, which checks chains.
- Rewrite every grant call site; migrate stored share grants.
- Removes: `entityId '*'`, `includeDescendants`, `descendantsOnly`, `pathPrefix`,
  `readScope` / `projectValue` path projection, merge-patch-of-writable-leaves in
  `admitOp`.

### 3. The home decides

- Who decides = the home of the document's tree, replacing `authorityFor`'s four steps
  and the `authority` override.
- A batch goes to its home as one message and is decided whole; a batch across homes is
  refused when written.
- `validate` gets a store view that includes the earlier ops of the batch; backend guards
  (`backend/src/mesh/docGuards.ts`) read the store, not SQLite.
- `validate` only checks and corrects. Side effects move after commit (`onCommitted`):
  `ensurePeerProject`, asset follow-ups. File-path localizing stays until documents
  reference blobs by hash (P#13); note it as the one remaining rewrite.
- Removes: `ValidateContext.tx`, the `caps`-negotiated partial atomicity ("all or nothing
  per deciding peer"), `isOurs` / `ownProject` style checks that stand in for "whose is
  this".

- Status (2026-12-23, `feature/mesh-home-decides`, commit `b68e1568`). Built:
  - `MeshPeer.homeOf` / `deciderFor` replace `authorityFor` and the `authority`
    override.
  - Writes travel toward their decider hop by hop (`hopToward`).
  - Sets are decided whole, persistence included (`MeshPeerConfig.commitSet`,
    an SQLite savepoint on the backend), and a batch across homes is refused
    when written (`cross-home`).
  - `ValidateContext` is `{ origin, prev, decides, store, afterCommit }`, and
    `ctx.tx` / `TxView` are gone.
  - The backend guards read the mesh store.
  - `ensurePeerProject` moved to `beforeSave`, and the asset follow-ups to
    `afterCommit`.
  - `MESH_PROTOCOL` is 4.

  Interim, *inferred* parts:
  - A tab's home is decided by its server. (Ended in phase 4: the tab
    decides its own home.)
  - A cached subtree's home is the issuer of the grant it arrived under.

  Both are described in `modules/mesh.md` (Authority).
- Open questions from phase 3, for the user:
  - Q1 (resolved by phase 4): a tab's home was decided by its server
    (presence relied on it). Phase 4 made the tab decide its own home, since
    presence is now a home document.
  - Q2: actions whose batch may span two homes are now refused whole. These
    are theme from elements in a mounted scene, look removal with element
    writes, and multi-edit across a mounted and an own scene. Should they
    split into one batch per home?
  - Q3: a server that is its tab's way to the home and can't reach it
    refuses the write at once. Before, it applied the write and the writer
    timed out.
  - Q4: two grants from different homes cover one cached document. The
    first wins, with a warning. Should the write be refused instead?
- Left for later phases at the end of phase 3 (since removed, except the last):
  - `isOurs` in the `scene_node` `beforeTx` hook (`backend/src/mesh/index.ts`):
    removed in phase 5 with the hook.
  - `ownProject` in the `persists` predicates: removed in phase 4.
  - The `collab_scenes` reads in the `scene_node` `validate` / `beforeSave`:
    removed in phase 5 (links became documents).
  - Still in the code: file-path localizing in the `scene_node` `validate`, until
    documents reference blobs by hash (P#13).

### 4. Caches follow their subscriptions

- A peer holds a document if it is its home or a subscription covers it.
- A snapshot from the home (or from a cache whose subscription to the home is current) is
  complete for its scope; what it lacks is dropped locally, no delete record, except this
  peer's own pending writes. Direct-link snapshots are never complete.
- Unsubscribing or losing a grant drops what nothing else covers.
- Caches keep no lasting delete records for other homes' documents. Verify with a test
  that mount stamps are then unnecessary (re-mount after a local delete).
- `persists` becomes "home here, or a persisted cache".
- Short-lived homes: a cache of a tab's home goes when the link drops; presence moves
  onto home documents (design point 5).
- Removes: `MeshPeer.evict`, `EvictMsg`, `TxVerdict.evict`, `dropAbsentRuntime` /
  `yieldStaleRuntime` and their conditions, mount stamps (`mount` / `unmount`,
  `collab_scenes.mounted_at`) if the test confirms, the presence machinery
  (`presenceOwners`, `dropPresenceOf`, `republishPresence`).

- Status (2026-12-23, `feature/mesh-home-caches`, commit `b9292e36`). Built in
  `packages/mesh` and `packages/shared`, with the backend and frontend
  follow-ups. Described in
  `modules/mesh.md` (Caches follow their subscriptions, Presence documents,
  Hooks and swallowing).
  - Snapshots say where they are complete: `SubOkMsg.complete`
    (`SnapshotScope { home, root }`). A peer vouches for its own home (a
    server with its tabs' homes); a server also vouches for each cached
    subtree whose leg to that subtree's home is active; a tab vouches for
    nothing else. Tombstones are sent only outside complete scopes.
  - The receiver clears its tombstones in a complete scope, lets the
    snapshot's copy replace a held copy stamped newer, and forgets what the
    snapshot lacks. Kept: its own home, its pending writes (`pendingAcks`,
    `forwardedAcks`), what changed since the leg went out (`OutSub.touched`),
    and `authoredHere` (runtime only; removed in phase 6).
  - One local drop, `forgetDocs` (`Collection.forgetLocal` →
    `Replica.forget`): no tombstone, taps see `dropped: true`. `DropMsg`
    tells subscribers. Drops on unsubscribe, on grant withdrawal or
    narrowing (live link only), and for a tab's home when its link drops.
  - Removes of other homes' documents carry `AppliedChange.cached`; durable
    peers store no tombstone for them.
  - Presence is a cache of the tab's home: the tab decides it (`deciderFor`
    no longer hops to the server), grants its server read on its home tree
    (`home:<id>`), and the server caches it per linked tab (`tabHomes`).
    `ModelDecl.presence` and the presence machinery are gone.
  - Mount stamps are gone, mesh and backend side: `cacheRule.test.ts`
    ("mount stamps are not needed") and the backend tests in
    `mesh.collabSceneDelete.test.ts` (mounting again after a restart, and
    mounting again over a delete record of this server's that is newer than
    the author's documents) pass without them. That last test also found a
    placement bug, fixed: a write that lost to a tombstone took away the
    tombstone's recorded place (`placeByParent` no longer clears it).
  - Removed: `MeshPeer.evict`, `EvictMsg`, `TxVerdict.evict`,
    `dropAbsentRuntime` / `yieldStaleRuntime` and their conditions, the
    presence machinery, `mount` / `unmount`, and on the backend
    `applyMountStamp`, `restoreMountStamps`, `purgeMeshTombstones` and
    `collab_scenes.mounted_at` (migration 075; migration 074 drops the
    lasting delete records kept for mounted scenes). `MESH_PROTOCOL` is 5,
    `MODELS_VERSION` 4.

  Interim pieces left after phase 4 (both since removed):
  - `TxVerdict.swallow(rootId)` (*inferred*; removed in phase 5 with
    `beforeTx`): acks a set's writes in a
    subtree without applying or forwarding them, and drops nothing. The
    `scene_node` `beforeTx` hook uses it for a tab's delete of a mounted
    scene, then unlinks (which unsubscribes, which drops the cache). Phase 5
    (mount documents) is expected to remove it with the hook.
  - `authoredHere` (runtime channel only; removed in phase 6): a server kept runtime documents
    it or its tabs wrote inside another home's scope against that home's
    snapshot — never under the home of one of its own tabs (the tab's
    snapshot decides the tab's presence). Removed in phase 6 (runtime
    patches in the writer's tree), together with the "not re-sent to the
    restarted author" limit.

  *Inferred* choices made while building (refinable):
  - `DropMsg` is a generalized `EvictMsg`: any source sends it to the
    subscribers it served, and no hook triggers it (see Q1).
  - A whole-home scope is accepted only from that home itself.
  - The home used for keep/drop decisions (`homeKey`) prefers a grant from
    someone other than our own server (`cachedHomeKey`), and is recorded
    when a document is removed (`tombHomes`).
  - When a server replaces its newer-stamped copy from a complete snapshot,
    it first sends its subscribers a `DropMsg` for it, so their newer copies
    don't block the relayed one.
  - Unsubscribe forgets exactly what the subscription selected, without
    expanding to subtrees; only the tab-home link drop expands to the whole
    tree.
  - A link drop is not a grant loss: delivered grants and the caches they
    cover stay until the next delivery or snapshot (so a persisted cache
    survives its author's restart). The short-lived home is the exception.
  - On a tab's link drop, peers other than its server keep its home
    documents while another active subscription still serves them, and wait
    for the server's `DropMsg`.
  - The tab's home grant is hidden from its server's other tabs, server
    subscriptions add no legs to tabs because of it, and the tab-home
    interest is not listed in `status().subscriptions`.
  - The tombstone-reset signal for durable peers is a tap-only change
    `{ op: 'remove', tombstoneCleared: true }` (observers never see it).
  - `isOwnHome` answers true when no home is found at all, so a set that
    applies a child before its parent still persists it.

- Open questions from phase 4, for the user:
  - Q1: the plan removes `EvictMsg` without saying what tells a cache's own
    subscribers that the cache was dropped. Phase 4 adds `DropMsg` for that
    (without it the editor tab never learns that a sibling page closed,
    since it has no link to that page). Is a wire-level drop message the
    shape you want?
  - Q2 (answered, user, 2026-12-23): unsharing or unlinking a mounted scene
    drops the receiver's cached copy, like any cache, instead of keeping a
    detached local scene; placed objects behave the same. "Create local copy"
    stays parked with phase 7 (`mesh-structure-review-notes.md`, Caches).
  - Noted, not tested (*inferred* from the code): a tab that is disconnected
    while its server forgets a cache, and reconnects while that cache's
    author is offline (or after the server stopped caching it), gets no
    complete scope for those documents and keeps its copy until a later
    snapshot or drop covers it.

### 5. Cache roots and mounts are documents

- A share document per share (design point 2), created by the mesh from grant delivery,
  carries the grant; "Shared with you" lists
  them. It subscribes while at least one mount points at it, and drops its cache when
  the last mount goes.
- A mount document (kind `scene` for collab scenes; the existing `remote_object` container
  for placed objects) points at a cached subtree. Opening it opens the remote subtree as
  the scene's content.
- Deleting a mount is an ordinary delete of our own document, and undo recreates it
  (which subscribes again). The share stays offered until the author withdraws the grant.
- Migrate `collab_scenes` rows into cache roots and mount documents; the lists are read
  from the mesh.
- Scene lists, scene instances, camera views and the project filter in
  `frontend/src/mesh/nodes.ts` resolve through the mount.
- Removes: the `scene_node` `beforeTx` hook, `unlinkCollabScene` as a delete side effect,
  `removeMountedScene` / `remountScene` and the REST re-mount undo step in
  `frontend/src/mesh/writes.ts`, the mounted-scenes list over REST in
  `connectionsStore`, peer-owned project rows (migration 040), the subscription
  bookkeeping in `collab.ts` / `shares.ts`.

- Status (2026-12-23, `feature/mesh-home-mounts`, commit `42dfcefe`, plus
  `36916167` "REST nodes of a mounted scene are the committed documents").
  Described in `modules/mesh.md` (Shares and mounts) and
  `modules/multiplayer.md` (Collab mount flow, Deleting a collab scene).
  - Mesh: built-in `share` type (`packages/mesh/src/share.ts`), one share
    document per (issuing home, root) made from grant delivery
    (`syncShares`), `Grant.offer { name?, kind? }`, `shareIdFor`. The shared
    root is placed under its share document in the holder's index; `homeOf`
    / `homeKey` stop there. Coverage through a share counts only for grants to
    its holder (no re-sharing). `ModelDecl.mountOf` (vspark: `scene_node`
    `components.remoteRef`), mounts counted per share (`noteMount`), the
    share subscribes while a mount points at it.
  - Removed in the mesh: `TxOp`, `TxVerdict` (with `swallow`), `beforeTx`,
    `cachedHomeOf` / `cachedHomeKey`. `CollectionConfig` is now an alias of
    `ModelDecl`. `via:` grants stay (the author's chain check of a tab's
    writes). `MESH_PROTOCOL` 6, `MODELS_VERSION` 5.
  - Phase-4 leftover fixed: a write that cleared a tombstone's recorded place
    and is then rolled back puts the chain and home back.
  - Backend: migration 076 (`mesh_shares`, `collab_scenes` mounted rows →
    share rows + mount rows, peer-owned projects deleted), mounted caches
    persisted in `mesh_cache` (Decided, user, 2026-12-23; 076 copies no
    cached rows into it: a mounted scene is empty after the upgrade until its
    author is online), the `scene_node` hook / unlink / `ensurePeerProject` and the
    collab subscription bookkeeping gone, `POST /connections/collab/mount`
    writes a mount document and answers `{ mountId }`.
  - Frontend: "Shared with you" reads share documents, mounts resolve to
    their content root in `nodes.ts`, mount / unmount / undo are ordinary
    mesh writes (`removeMountedScene` / `remountScene` gone).
  - e2e (`e2e/tests-mp/collab.spec.ts`, run: 7 of 7 pass (after fix `36916167`)): removing the
    mount over REST, tab delete + undo of a mounted scene, unshare drops the
    receiver's copy.

  *Inferred* choices made while building (refinable):
  - The no-re-sharing rule compares a grant's grantee with the share's
    holder (not with "this peer"), so it holds on a tab too, whose tab grant
    names its server.
  - When two homes share the same root, the share held first places it (and
    so names who decides); the other is listed, never placed, with a warning.
  - A document with no parent that reuses another type's id no longer
    overwrites that type's index entry, and collections remove only index
    entries of their own type.
  - A tombstone whose chain holds no ancestor here takes the top of its chain
    as its home (hydrated tombstones).
  - Grant loss forgets the cache before the share documents are updated, so
    tabs get the `DropMsg` while the share still places the cache.
  - A `'*'` grant from another server also makes a share document.
  - Migration 076 re-points a peer-owned project's files to the first
    project that mounts its scenes, and does not rewrite camera views or
    scene instances that name the author's scene id (the frontend resolvers
    accept both ids).

- Open questions from phase 5, for the user:
  - Q1 (answered, user, 2026-12-23): mounted caches persist, in a generic
    `mesh_cache` table, so a mounted scene shows while its author is
    offline; still dropped with the share or its last mount.
  - Q2: a mounted scene's id in the scene list is the mount's id, not the
    author's scene id; scene instances and camera views accept either. Fine?
  - Q3: the scene's runtime settings shown for a mount are the author's
    (when cached), else the mount's own. Fine?
  - Q4: "Shared with you" is still shown per connected contact, so a share
    from a contact who is offline is not listed although its share document
    exists. Should offline shares be listed too?
  - Q5: sound cues of a shared scene mounted in two projects are relayed to
    both projects. Fine?
  - Q6: deleting a mount also removes the camera views that use its cameras,
    unless another mount of the same share is in the project. Fine?
  - Q7: after the author unshares, the mount stays in the project, marked
    "no longer shared" and empty. Should it be removed instead?
  - Q8: a shared object can't be placed into a mounted scene (Place is
    disabled there, with a hint): its container is a mount, which is a
    document of the receiver's own home, while a mounted scene's content is
    the author's. Before phase 5 placing there worked. Fine, or should the
    container go somewhere of ours (e.g. under the mount document)?
  - Q9: dropping a cache (share withdrawn, last mount removed over REST)
    keeps our camera views of its cameras; only a camera removed by its
    author removes them. A tab's delete of a mount still removes them, undoably
    (Q6). Fine?

### 6. Runtime patches in the writer's tree

- Runtime documents a peer writes about another home's documents (graph overrides,
  spawns, data fields on a mounted scene) live under the writer's own tree, e.g. under its
  mount document or cache root, and are merged at render time.
- Removes: the `authoredHere` exception and the "not re-sent to the restarted author"
  limit.

Built on `feature/mesh-home-runtime` (commit `e2a781d7`). Docs: mesh.md
[Runtime patches in the writer's tree](../modules/mesh.md#runtime-patches-in-the-writers-tree),
[spawn.md](../modules/spawn.md#collab), [data-channels.md](../modules/data-channels.md),
[runtime-overrides.md](../modules/runtime-overrides.md).

- **Decided** (user, 2026-12-23): runtime documents a peer writes about another
  home's documents live in the writer's own tree and are merged at render time as a
  local patch (principle 2). The mounting server decides and keeps them; the author
  restarting never drops them.
- What was written cross-home before (inventory, verified in code): only `spawn` of a
  mounted clip (with the `runtime_override`s and `media_playback` on its copy, which
  hang off the spawn) and `data_field` scoped to a mounted node or layer. Behaviors and
  logic of a mounted scene run at its author (they read SQLite rows, and cached
  documents live in `mesh_cache`), so no `server_status` is written cross-home.
  Overrides on mounted real nodes are refused (`_resolveSceneId` reads SQLite).
  `sound_cue` was already rewritten into the receiver's projects. Tabs write no
  runtime documents about another home.
- Mesh: `authoredHere` and `isRuntime` deleted; `handleSubOk` keeps by `isKept` and
  `touched` only, so a home's complete snapshot governs everything under it. No wire
  change, `MESH_PROTOCOL` stays 6. A runtime write into another home's tree is still
  routed by the mesh (`homeDecides.test.ts`), but is now a cached document like any
  other.
- Shared: `spawn.parent` and `data_field.parent` are `either(homeOf('home'), …)`,
  `home` checked first; `SpawnDoc.home`; `MODELS_VERSION` 6.
- Backend: `SpawnManager.spawn` sets `home` when the scene is not its own home;
  `DataChannelManager` writes `~<writer>:<scope>:<field>` patches with `home` for
  mounted scopes, removes them when the target leaves the replica (`init()` taps
  `scene_node` / `compose_layer` removes), and `clear` / `clearAll` touch only its
  own documents. Frontend: `useDataFields` merges a patch over the author's field
  (`fieldsOfScope`).
- Tests: `cacheRule.test.ts` (the interim keep test now expects the home's snapshot
  to drop it; a new test pins that a patch in the writer's own tree survives the
  author's restart — it would also pass on the old code, since the writer's own home
  was always kept), `models.parents.test.ts`, backend
  `mesh.runtimePatches.test.ts`, frontend `dataFields.patch.test.ts`.

*Inferred* choices made while building (refinable):
- A patch hangs off the writer's **home**, not its mount document or share document:
  a share's children resolve to the author's home, one share can be mounted several
  times, and `spawn_clip` / `set_data` have no project context. Readers merge every
  patch on a target whatever mount shows it.
- A patch names its target by field (`sceneId` / `source` for a spawn, `scope` for a
  data field); data-field patch id `~<writer>:<scope>:<field>`.
- Cleanup is the owning manager's, from the `onCommitted` remove (including
  `dropped` forgets) of the target; the writer's restart ends them through the
  ordinary home rule.
- No migration: runtime documents are not persisted; an old cross-home runtime
  document restored from `mesh_cache` is dropped by the author's next complete
  snapshot.

Open questions from phase 6, for the user:
- Q1 (answered for now, flagged for review; user, 2026-12-23): writer and its tabs
  only, no reverse share; recorded in `mesh-structure-review-notes.md` (Runtime
  documents) as to be reviewed. Background: before phase 6 the author (its server, tabs, OBS sources) and other
  mounters saw a collaborator's spawns and scoped data fields, because they sat in the
  author's tree. Now only the writer and its tabs see them, unless the author caches
  the writer's patch tree (a reverse share: the writer grants the author read on its
  patches and the author subscribes without a mount, which `reconcileShare` does not
  do today). No test or e2e pins the old visibility.
- Q2: patch parent = the writer's home, merged on every mount of the target (chosen),
  or the mount document (per-mount patches; needs a project context in
  `spawn_clip` / `set_data` and cleanup when a mount is deleted)?
- Q3: should graphs be able to override params of a mounted real node (refused
  today)? It would be a writer-tree `runtime_override` with id
  `~<writer>:<kind>:<target>:<path>` plus merged readers. Not built.
- Q4: `media_playback` / `clip_playback` on mounted content stay committed shared
  transport, decided and persisted by the author (chosen), rather than per-writer
  patches. Fine?

### 7. Offline queue (placeholder, not in this plan)

- Gate stays the behaviour throughout phases 1–6. The queue option — a channel property
  whether a write can queue, possibly a per-grant setting whether a cache may — gets its
  own plan when the user takes it up. Until then, don't build "Create local copy" or more
  read-only UI for mounted scenes.

## Files in scope

- `packages/mesh/src/` — `peer.ts`, `grants.ts`, `collection.ts`, `replica.ts`, `wire.ts`
  and tests in `packages/mesh/test/`.
- `packages/shared/src/sync.ts` (`Grant`), `packages/shared/src/models.ts`.
- `packages/backend/src/mesh/` — `index.ts`, `collab.ts`, `shares.ts`, `docGuards.ts`,
  `plugins.ts`, every grant call site; `backend/src/multiplayer/collabScene.ts`;
  migrations.
- `packages/frontend/src/mesh/` — `peer.ts`, `nodes.ts`, `writes.ts`; `sync/`
  projection code for placed objects.
- `dev-notes/modules/mesh.md`, `multiplayer.md`: updated per phase (doc-updater).

## Out of scope

- The offline queue (phase 7).
- Shared roots (design point 6): room left, not built.
- Legacy `_share_*` streams and asset transfer, beyond what phase 5 needs (W7).
- Blob references by hash (P#13).
- Audit round 4 on `bugfix/audit-r4`.
- Runtime value layers (`runtime-value-layers.md`), presence redesign.

## Acceptance / verification

Per phase:
- `pnpm lint`, `pnpm test`, the main e2e suite and the two-server suite (`e2e:mp`) pass.
  Run e2e with isolated ports (`PW_FRONTEND_PORT` / `PW_BACKEND_PORT`): the user's dev
  servers run from `/home/fennsorenn/projects/vspark`.
- The phase's "Removes" list is gone from the codebase.
- A short before/after of one representative app-code flow in the phase's summary.

Overall:
- With one user: one home (the server), its tabs are caches; nothing in app code names a
  peer.
- A collaborator creates, edits and deletes inside a mounted scene; removing the mount
  leaves the author's scene untouched; undo brings it back; the author's delete reaches
  the collaborator.
- After a server restart, a tab shows no stale runtime state, without a drop mechanism of
  its own.
- Adding a synced type is a declaration (with parent) in shared, a persistence binding in
  the backend, and the component that shows it.

## Output

One branch per phase, stacked as above; push each. Merging into `dev` waits until
`bugfix/audit-r3` has landed there — the user decides when.
