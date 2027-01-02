# Mesh — vspark's use of the replicated store (`@fennsorenn/mesh`, `-react`, `-transports`)

**Status:** the mesh is an **external dependency**, not a workspace package
(since commit bdb36784 on `feature/mesh-standalone`, not merged into `dev`).
vspark's wiring is implemented: backend hydration + persistence, whitelist
grants, tab authentication, the replica as the frontend's document store
([Frontend wiring](#frontend-wiring)), mesh-authored writes for every document
rtype ([Undo / redo](#undo--redo-per-peer)), direct tab↔tab links
([Direct links (tabs)](#direct-links-tabs)). See [Remaining](#remaining) for
the rest.

**Mesh 0.4:** parts V1a (the switch from 0.3) and V1b (no document names its
parent in a field) are in `dev` (`75855db5`), on the 0.5 packages. V2 (ids and
removal), V3 (scenes as a type of their own, a tab holds the open project) and V4
(grants) are on the integration branch `feature/mesh-vspark`. V6 (write outcomes) is
implemented on `feature/mesh-0.4-messages`, built before V5. V7 (sibling order) is
implemented on `feature/mesh-0.4-order`, gates pending. V5 and V8 are planned. What stays in place only for a while is listed in
[Mesh 0.4: phases and temporary parts](#mesh-04-phases-and-temporary-parts).

This document covers **vspark's side**: where the packages come from, the
principles vspark holds the mesh to, vspark's models, grants and collections,
and the backend / frontend wiring. The mesh's own internals (peer, collection,
replica, channels, grants, caches, `tx`, blobs, transports) are described in
the mesh repo's design doc, referred to below as **the mesh doc**:
[github.com/fennsorenn/mesh — `dev-notes/modules/mesh.md`](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md)
(branch `dev`; local checkout of 0.4:
`/home/fennsorenn/projects/mesh-wt/mesh-0.4-surface`). Where a
section here keeps text about mesh internals, it names the package and the file
in its `src/`.

## Where the mesh comes from

- **Packages.** `@fennsorenn/mesh` (core: `MeshPeer`, `Collection`, `Replica`,
  channels, grants, blobs), `@fennsorenn/mesh-react` (hooks), and
  `@fennsorenn/mesh-transports` (WS pair, `WebRtcTransport`, `BinaryPacer`),
  all `^0.5.0`, public on npmjs. The backend depends on `mesh` and
  `mesh-transports`, the frontend on all three, `@vspark/shared` on `mesh`. Source:
  github.com/fennsorenn/mesh. The former `packages/mesh`,
  `packages/mesh-transports` and `packages/mesh-react` workspace packages are
  gone from this repo.
- _History:_ 0.2.0 was the same code as vspark's former copy (including the
  home-tree redesign, phases 0–6), plus: blob fetch cancellation
  (`EnsureOptions.signal`), the `WebRtcTransport` option `maxRedialMs`,
  `MeshPeerConfig.delegateGrants`, and `peer.grants.batch(fn)`.
- **vspark's configuration of it.** The tab's `WebRtcTransport` gets
  `maxRedialMs: 10_000` (`packages/frontend/src/mesh/peer.ts`; **Decided**,
  user, 2026-12-24: a failed direct link is retried at least every 10 s, not
  the package default of 60 s). The backend passes its stored key pair and
  `node:crypto` signatures ([Signing key](#signing-key)), `node:crypto` as the
  hasher and a `DiskBlobStore`; the tab a `BlobObjectStore` ([Blobs](#blobs)).
- **Local development against a mesh checkout.** Build the mesh repo, then
  `pnpm link` its package directories into vspark — the steps are in
  [plans/mesh-standalone-switch.md](../plans/mesh-standalone-switch.md) step 3.
- **Tests.** The mesh's own tests (core, transports) live in the mesh repo.
  vspark's tests of its wiring are `packages/backend/test/mesh.*.test.ts` (and
  `api.mesh.status.test.ts`, `multiplayer.meshBinary.test.ts`), plus the
  frontend's `test/helpers/mesh.ts` test peer (see [testing.md](testing.md)).
  The vspark-specific `scheduledAnimationClock` test moved out of the old mesh
  package to `packages/backend/test/mesh.scheduledAnimationClock.test.ts`.

**The mesh model comes from the package** (**Decided:** user, 2026-12-25).
vspark imports `HLC`, participant ids, `randomUUID`, `Grant`, `shareIdFor` and
the like from `@fennsorenn/mesh` directly. `@vspark/shared/sync` keeps only
vspark's legacy envelope bus (`SyncEnvelope`, `SyncOp`, `ResourceClass`,
`SYNC_MESSAGE_KIND`, `makeHlcClock`, `keyMatches`, `grantCoversSubscription`,
`SubscriptionHub`).

Mesh 0.4 no longer exports some helpers vspark still needs. A shared file holds
temporary copies:

- `@vspark/shared/legacyMesh`: `ContainmentIndex`, `evaluateAccess`,
  `subscriptionMatches`, `makeOffsetTracker` and related helpers, for the
  object-share relay and the client mesh's clock. Nothing on the mesh itself may
  use it. Goes with those paths (W7 of
  [plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md)).

The app makes no order keys ([Sibling order](#sibling-order)). Only migrations 037,
052 and 080 and the archive import do, with `backend/src/db/migrations/orderKeys037.ts`.

### Mesh 0.4: phases and temporary parts

The switch is split into phases; decisions and the table of temporary settings
are in [plans/mesh-0.4-switch.md](../plans/mesh-0.4-switch.md).

| Phase | Status | What |
| --- | --- | --- |
| V1a | implemented | vspark runs on 0.4 |
| V1b | implemented | no document names its parent in a field; code reads `parentOf(doc)` (mesh 0.5) |
| V2 | implemented (`feature/mesh-vspark`) | ids and removal: app cleanups below a removed document are gone |
| V3 | implemented (`feature/mesh-vspark`) | scenes are a type of their own (`scene`); a tab subscribes to its server's own documents and the open project |
| V4 | implemented (`feature/mesh-vspark`) | tab rights are one table; collab and object shares are stored grant documents ([Grants](#grants)) |
| V5 | planned | runtime values as layers of their document |
| V6 | implemented (`feature/mesh-0.4-messages`) | one observer for write outcomes ([Write outcomes](#write-outcomes-are-visible)); its mailbox half was done in V1a |
| V7 | implemented on `feature/mesh-0.4-order`, gates pending | the mesh keeps the order of layers, themes, looks and behaviors ([Sibling order](#sibling-order)) |
| V8 | planned | the mesh's storage adapter replaces the persistence tap |

Temporary code carries `TEMP(mesh-0.4, <phase>)`. A phase is not done while
`grep -rn "TEMP(mesh-0.4, V8)" packages` (with its name) still finds
something. In short: `endsWithWriter: false` on `RUNTIME` (V5),
the rows that name the parent (`models/rows.ts`, V8), and the casts
`typedCollection` / `useCollection` (V8).

### Which plan is which

Several plan documents describe this system and they are **not** alternatives —
they are a chain, and only reading them in order makes the code legible. Each
plan opens with a status blockquote (shipped / live / superseded); this table
is the index into that chain:

| Plan                                                                                                                                                      | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [plans/permissioned-sync-mesh.md](../plans/permissioned-sync-mesh.md)                                                                                     | A **design-alignment** doc, not an execution plan. Its §4 is where the fractional-index ordering rule first appears — as semantics only; the phasing in §6 contains no slice that adopts it, which is why `fracIndex.ts` sat written, unit-tested and _unreachable_ (missing from the `@vspark/shared` exports map, the frontend tsconfig paths, and the vite/vitest aliases) until migration 037. Do not read this plan as a record of what was built. |
| [plans/mesh-sync-refactor.md](../plans/mesh-sync-refactor.md)                                                                                             | The plan that was actually **executed**. §8 defines the interface; the code cites §§8/9/10/11 by name. This is the spec.                                                                                                                                                                                                                                                                                                                                |
| [plans/mesh-native-undo.md](../plans/mesh-native-undo.md)                                                                                                 | Undo/redo as a peer primitive.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| [plans/mesh-drop-legacy-sync-and-undo.md](../plans/mesh-drop-legacy-sync-and-undo.md) → [plans/mesh-frontend-writes.md](../plans/mesh-frontend-writes.md) | Retiring the legacy envelope, then moving UI writes onto the tab peer.                                                                                                                                                                                                                                                                                                                                                                                  |
| [plans/mesh-store-surface.md](../plans/mesh-store-surface.md)                                                                                             | The mesh as a store: models declared once (step 1), target-less subscriptions + grants (step 2), the replica as the frontend store (step 3, done), direct links as a mesh-transports WebRTC transport (step 4, done).                                                                                                                                                                                                                                   |
| [plans/mesh-structure-review-notes.md](../plans/mesh-structure-review-notes.md) → [plans/mesh-home-tree.md](../plans/mesh-home-tree.md)                   | The redesign: the structure review (requirements, current shape, decisions) and the phased plan for homes as document-tree roots and other replicas as caches. Phases 0–6 are built; their generic parts are described in the mesh doc, vspark's parts below.                                                                                                                                                                                           |
| [plans/mesh-0.4-switch.md](../plans/mesh-0.4-switch.md) | vspark on mesh 0.4: what was settled for V1 and what is temporary. |
| [plans/mesh-standalone-switch.md](../plans/mesh-standalone-switch.md)                                                                                     | Moving vspark onto the standalone mesh repo and its published packages (step 3: linking a local checkout).                                                                                                                                                                                                                                                                                                                                              |

**Comments claiming a legacy path is deliberate are debt, not design.** Several
in this area ("kept on purpose", "low value", "smoothing-aware broadcast") turned
out to describe what nobody got to, and two of them had gone actively wrong when
the model underneath them changed. Judge a path by whether a mesh-native
equivalent _exists and is wired_ — read the collection registration and the
read hooks (`frontend/src/mesh/`) — never by what a comment next to it asserts.

## Core principles

**Decided by the user, 2026-08-13.** These are prescriptive: they constrain what
may be built, and reversing one needs the user's agreement. Everything else in
this document describes how the code behaves today and may be changed by whoever
has a reason to. The full text of each principle, in its generic form, is in the
mesh doc ([Core principles](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#core-principles));
below are the titles and what is specific to vspark.

### 1. Sync the inputs, derive the outputs

Stream only what cannot be computed. In vspark that is external sensor data:
mocap pose, blendshapes, IK targets. Everything else that used to ride the
stream path is gone: the clip playhead (derived from the `clip_playback`
document) and the drag preview for a shared object (`node_transform_preview`,
which the receiver now reads as preview-channel overlays on `scene_node`).

### 2. A document has exactly one truth

A document's content is the same everywhere; a client that needs a diverging
view takes a local copy or writes a local patch document merged at render time.

**Held for scene documents.** Since phase 5 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md) a mounted scene's documents
are a cache placed under a `share` document and stored untouched in the generic
`mesh_cache` table; the peer-owned project rows are deleted (migration 076) and
a mounted scene is found through its mount document (`mesh/nodes.ts`), see
[Shares and mounts](#shares-and-mounts). The domain tables keep only documents
whose home is this server; the persistence tap writes a cached document to
`mesh_cache` instead (`AppliedChange.cached`), so a `persists` predicate never
sees one.

_History:_ migration 040 stored a mounted tree with its author's `project_id`
and gave the receiver a **peer-owned project row** (`projects.owner_peer_id`)
so the foreign key held, with the share link in `collab_scenes` (a table
migration 079 dropped). Before that,
mounting copied the author's tree into the receiver's project and rewrote
`project_id` on the way in, and the feeder re-preserved local values on every
incoming edit. Both rewrites are gone.

### 3. Mounting is rendering, not merging

A shared tree stays whole and unmodified (the owner's ids and parent links); the
receiver's tree holds a mount, and the renderer walks into the foreign tree at
that point.

Placed objects: `sync/sharedProjection.ts` implements the receiver-owned
`remote_object` container carrying `components.remoteRef`, with the owner's
subtree projected under it.

> **Decided by the user, 2026-08-15:** collab scenes deliberately do NOT take
> this shape. Migration 031 states the distinction outright — object sharing is a
> read-only ephemeral projection, while a collab scene is "a real, persisted,
> editable scene in EACH peer's project", backed by a mutual RUCD grant on the
> scene subtree (`mesh/collab.ts`).
>
> **Decided by the user, 2026-10-04:** the grant is now one way. The author
> grants the mounting peer RUCD on the scene subtree, the mounting peer
> subscribes, and the author decides every write (see [Authority](#authority)).
> While the author is offline the scene is read-only for the mounting peer, and
> working on it without the author is what a local copy is for (planned).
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
> decided by its author. The quotes above are kept as history.

### 4. A mount is not a reconnect

A receiver's old delete records must not out-stamp the author's live scene. The
mount stamp that once answered this (`collab_scenes.mounted_at`, migration 039;
backend `applyMountStamp`, `restoreMountStamps`, `purgeMeshTombstones`) was
removed in phase 4 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md), and
migration 075 drops the column. The cache rule carries the principle now (see
[Caches follow their subscriptions](#caches-follow-their-subscriptions)).
(The previous version of this doc named a backend test
`mesh.collabSceneDelete.test.ts` for remounting after a restart; no such file
exists in `packages/backend/test/` today.)

### 5. The REST API stays — it writes THROUGH the mesh

Migrating a write off REST means changing what the endpoint does, never deleting
it. `/api` is a **public surface for outside services** (stream tooling,
automation, integrations), and it keeps working regardless of what the editor UI
does. A migrated endpoint is a thin adapter: validate, then write the
collection, exactly as a tab would — no direct SQLite write, no WS broadcast of
its own. A REST write is authored by the SERVER, so it lands on no tab's undo
stack.

### 6. Seed at create

Defaults are written when the document is created; a backfill onto older
documents is an ordinary update with a single owning writer.

### 7. The mesh is the only client↔server channel

**Decided by the user, 2026-10-04.**

The mesh carries all communication between vspark clients and servers. Every
other data stream (an app WS kind, a frontend REST call, a legacy `_share_*` /
`_collab_*` / `_blob_*` message) is a failure to use it properly. **A reason not
to use the mesh is evidence of a missing mesh feature.** Build the feature,
don't route around it.

- Only traffic with **outside services** stays off the mesh: VMC/iFacialMocap
  UDP, obs-websocket, Twitch/StreamElements, the assistant's LLM endpoint,
  GitHub Releases. What they produce becomes mesh documents.
- **Files are a mesh matter**: asset bytes travel through the mesh too.
- **New channel types are allowed** when genuinely needed, but the lossy
  `preview` channel already exists for high-frequency data.
- Principle 5 still holds: REST stays for outside callers and writes through
  the mesh. Only the editor stops using it.

The gap inventory and the migration order are in
[plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md).

### 8. Every subscription takes the most direct path

**Decided by the user** (first recorded in
[plans/permissioned-sync-mesh.md](../plans/permissioned-sync-mesh.md) §1;
restated 2026-10-04). Direct WebRTC links first; one or two server hops (only
the two endpoints' own servers) as a fallback. In vspark today tabs of
different servers link directly ([Direct links (tabs)](#direct-links-tabs));
server↔server and tab↔remote-server mesh edges still run over the legacy
multiplayer channels (see [multiplayer.md](multiplayer.md)).

### 9. Authenticated participants, whitelist grants

**Decided by the user, 2026-10-04.** Every participant authenticates (vspark's
tabs: [Tab authentication](#tab-authentication)); grants are a whitelist per
grantee × root × types × rights, checked per document at one egress point
(field-level grants were cut, **Decided**, user, home-tree plan phase 2); a
server's own tabs get their rights as grants too (**Decided by the user,
2026-10-04:** the mesh is project-agnostic). Blob access is derived from the
documents that reference the blob. Secrets are a grant pattern, not a separate
channel. See [Grants](#grants).

## Mesh concepts as vspark uses them

The sections below keep only vspark's side of each mesh concept. The mechanics
are in the mesh doc under the same headings.

### Authority

Who decides a committed write is the **home of the document's tree**
(`peer.decider`; `peer.decider.isSelf(rtype, id)` asks whether it is this peer; **Decided**, user, phase 3 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md)). Mechanics: mesh doc,
[Authority](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#authority).

In vspark's two-server collab case (A authors scene S in its project P, B mounts
S, T is B's tab, TA is A's tab):

| peer                     | walk from a node of S                                          | decider                      |
| ------------------------ | -------------------------------------------------------------- | ---------------------------- |
| A                        | node → S → P → home A (held)                                   | A itself                     |
| TA                       | node → S → P → `home A` (not held, parent rtype `home`)        | A                            |
| B, T                     | node → S → share `share:A:S` (held; S placed under it locally) | A, the share's `home`        |
| B / T, a node of B's own | … → project → home B                                           | B                            |
| B / T, `vp:B#t`          | → home `B#t` (a tab's home)                                    | the tab `B#t` (on T: itself) |

Backend test: `packages/backend/test/mesh.homeDecides.test.ts`.

### Homes and the tree

**Decided** (user, 2026-12-23, phase 1 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md)): every peer has a home
document matching its peer address, and every document is a child of its home
or a descendant of it — directly, or through the project its content belongs
to. The built-in `home` type (`@fennsorenn/mesh`, `src/home.ts`) is described in
the mesh doc,
[Homes and the tree](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#homes-and-the-tree).
Neither the backend nor the tab passes a `displayName`, so homes have no display
name yet (open question in the plan).

**Where a document sits is the mesh's business** (mesh 0.4,
[Placement](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#placement)).
A create names the parent (`col.create(doc, { parent })`), `col.move(id, { parent })`
changes it, and `parentOf(doc)` reads it; `peer.tree` has `parentOf`, `children`,
`subtree` and `ancestors` by id. A create
without a parent lands under the writer's own home.

**Declaring parents in vspark.** Each type is a `@model` class in
`packages/shared/src/models/<domain>.ts` and lists the types it may sit under:
`@model('camera_effect', { parents: SCENE_PARENTS, ordered: false })`. `MODELS` is
the class list `scripts/autoload.mjs` generates from the annotations
(`models.autoload.generated.ts`). `ordered: false` says the type has no
sibling order; leave it out for a type that has one.

<a id="sibling-order"></a>

**Sibling order.** The mesh keeps the order of `compose_layer`, `theme`, `look` and
`behavior` documents under their parent. No document field holds it.

- **Reads:** `children(id)` lists siblings in order, and in `subtree(id)` those under one
  parent are in order. `all()` is not in sibling order. Layers are listed back to front
  ([compose.md](compose.md#ordering)), themes top first.
- **Writes** name the sibling to go beside: `before`, `after`, or `at` the start / end, for
  `create` and `move`. The default for a new document is last. In the frontend,
  `slotAt(siblings, index)` (`mesh/docs.ts`) turns a list position into such a `SlotOpts`,
  which `createUnder`, `createDoc`, `moveElement` and `commitMove` take.
- **Concurrent inserts** into one gap can get the same key; the home then gives all but the first a new one.
- **Rows** keep the key: `order_key` in `compose_layers` and `behaviors`, `sort_key` in `themes`
  and `looks`. It counts among all children of a parent, so a project's compose scenes and
  themes share one list. `orderOfRow` (`shared/src/models/rows.ts`) reads it at hydration,
  and the persistence tap saves it (`rowOf(rtype, doc, change.place.order)`). REST writes
  cannot set it.
- **Another ordered type:** leave out `ordered: false`, add the type to `ORDERED` in
  `rows.ts`, and map its key column to `orderKey` in `sync/resources.ts`.
- Migration `080_sibling_order` gave every list new keys in the order it had. Test:
  `backend/test/mesh.siblingOrder.test.ts`.

**Scenes and nodes are two types.** A `scene` sits in a project, a `scene_node` under
its scene or another node (`models/scene.ts`).

- What can hang off a node can hang off the scene too: such a type lists
  `SCENE_PARENTS` (`scene`, `scene_node`) as its parents.
- A scene document has no `kind`. A node never becomes a scene or the other way
  round: REST and the `scene_node` `validate` refuse it.
- Both are rows of `scene_nodes`, a scene with kind `scene`
  ([scene-graph.md](scene-graph.md#scenes-as-nodes-migration-018)). Fields that name an
  owner or target by kind (`ownerKind`, `targetKind`) say `scene_node` for a scene as well;
  a data field's `scopeKind` says `scene`.
- So an id alone, or one with such a kind, may mean either. Ask which: `sceneOrNode(id)` / `isSceneId(id)`
  on the backend (`mesh/stored.ts`), `elementRef('scene_node', id)` in a tab
  (`mesh/docs.ts`).

**No document field names the parent.** Every document the mesh hands out carries
its parent (in a symbol slot, so a spread keeps it and JSON drops it).

- **Read it** with `parentOf(doc)` from `@fennsorenn/mesh`: `{ rtype, id }`, or null.
  The frontend's helpers are in `mesh/tree.ts` and work on any list of documents,
  without the peer: `parentIdOf` (the id, `''` for none), `parentElementId` (the
  node or layer above; null for a scene root), `isUnder(doc, rtype, id)`,
  `childrenIn(docs, parentId)`, `rootsIn(docs)` (document → its scene root),
  `groupsIn(docs)` (document → the element it is in, null at the top of its scene),
  `inScene(docs, rootId)`. `projectIdOf` and `sceneRootOf` look further up; they
  are in `mesh/docs.ts` and in the backend's `mesh/stored.ts` (`sceneRootOf('scene_node', id)`
  gives the id of the `scene`). In a `validate`,
  `parentOf(data)` is the parent the write would leave; for documents above it ask
  `ctx.store.parentOf(rtype, id)` (`rootIn`, `docGuards.ts`).
- **The top of a scene** has the scene as its parent (for layers, the compose scene). In the editor's functions a
  `parentId` argument of null means the top of the scene; `elementPlace`
  (`mesh/docs.ts`) turns it into that parent, with its type.
- **Create** names the parent: `createDoc(rtype, doc, parent)` or
  `createUnder(col, doc, parent)` in a tab, `putDoc(col, doc, { parent })` on the
  backend.
- **A changed parent is always a move**, never a field write:
  `moveElement(rtype, id, parentId, patch, slot)` (and `commitMove`, the same as an
  action of its own) moves a node or layer and writes the fields that change with it in one
  undo step. The editor calls `commitNodeMove` (`mesh/writes.ts`) and
  `commitLayerMove` (`mesh/layerWrites.ts`), which also keep a composite's parts in
  place; a look moves with `moveLook` (`mesh/looks.ts`).
- **Kept as data**, because the parent doesn't say it: `targetKind` of a playback or
  override (on a spawned copy, the kind of what was copied), `scope` / `scopeKind` of
  a data field, `kind` / `sceneId` of a spawn, `projectId` / `sceneId` of a viewer
  presence, the targets of clip lanes and events, `clipId` of a scheduled animation,
  `boneAttachment`, `cameraNodeId`.

**Whole-document writes go through `putDoc`.** Mesh 0.4 refuses
`set(id, '', doc)` on a document that isn't there (`not-found`).

- **Tab:** `putDoc(col, doc, parent)` replaces a document where it is, or creates it
  under `parent`. It doesn't move one.
- **Backend:** `putDoc(col, doc, { parent })` also moves it when `parent` is another
  one. Without `parent` it uses the one the document carries, else this server's home.

**Rows (until V8).** SQLite columns, REST answers and the legacy `/ws` echoes still name
the parent (`parent_id` / `parentId`, `nodeId`, `projectId`, `ownerKind` / `ownerId`,
...). A record in that form is called a row. `packages/shared/src/models/rows.ts` has
one entry per type and converts: `parentOfRow(rtype, row, isScene)` (`isScene(id)` says
whether an id the row names is a scene's), `docOfRow(rtype, row)`
(the row without those fields), `rowOfDoc(rtype, doc, chain)` (`chain`: the
ancestors, nearest first). On the backend (`mesh/stored.ts`) `rowOf(rtype, doc)` makes
the row of a document, `putRow(col, row)` writes one given as a row (REST routes,
presets), and `placeFromRow` gives the place of a loaded one. In the editor the record
mappers in `api/client.ts` turn REST rows into documents that carry their parent.

- A resource's `load` / `save` (`sync/resources.ts`) work on rows. When a node or layer
  goes to another scene or project, `moveRowsBelow` updates the rows below it.
- The row of a mounted node has no project (`project_id: null` over REST): its scene
  root sits under the share document, so the author's project isn't known here. REST
  skips the same-project check of a new scene instance there; the author's server
  checks it.
- The `prev` an `onSaved` gets is read from SQLite and carries no parent.

Tests: `packages/backend/test/mesh.rows.test.ts`.

**Documents in tests** are written as flat records, in the form of a row, and turned into
documents (`packages/shared/test/helpers/docs.ts`): `asDoc(rtype, record)` is the
document as the mesh hands it out, `placeIn` the parent the record names, `fieldsIn` its
own fields. The backend's and the frontend's `test/helpers/mesh.ts` have a
`putDoc(col, record)` that creates a record under the parent it names; the frontend's
makes a stub parent when the test has none. `toEqual` against a plain literal ignores the
parent a document carries (`packages/shared/test/setup.ts`); against a document made with
`asDoc` or `withParent` it compares it.

**Where each type hangs** (test `packages/shared/test/models.parents.test.ts`):

| under | types |
| --- | --- |
| its home | `project`, `plugin`, `plugin_name`, `plugin_catalog`, `plugin_status`; `data_field` of no entity (global, or a project's) and a `server_status` about the server itself; writer-tree patches: a `spawn` or scoped `data_field` about another home's content (see [Runtime patches in the writer's tree](#runtime-patches-in-the-writers-tree)); `viewer_presence` (the page's home); the command mailboxes ([Commands](#commands-and-messages-mailboxes)) |
| its project | scenes (`scene`) and compose scenes (`compose_layer` of kind `compose_scene`), `action`, project logic (`logic`), `variable`, `runtime_variable`, `emotion_profile`, `plugin_account`, `plugin_app`, `audio_settings`, `video_settings`, `audio_route`, `video_route`, `asset_file`, `theme`, the project's sound mailbox |
| an entity (a scene counts as one) | nodes, behaviors, effects, clips, graphs, playback, runtime overrides, spawns, scene-scoped data fields, statuses about a document, looks (their theme), `node_stream` (its node), a shared scene's sound mailbox |
| its holder's home (built in) | `share`, see [Shares and mounts](#shares-and-mounts) |
| nothing | `home` (the root) |

Design point 4 (**decided**, user): routes under the project; commands sit in
the tree of the peer that receives them. Since V1a all command mailboxes are in
the server's home; the project a command is about is in its fields. The other
rows follow the review notes' table, also accepted by the user.

**A project's home** (_inferred_, no migration) is this server: only its own projects
are documents, and the column doesn't exist, so a loaded project is placed at this
server's home (`placeFromRow`). `validate` in `backend/src/projects/stored.ts` refuses
a move to another home. A mounted scene root has its share document as its parent on
the mounting peer, which doesn't hold the author's project.

Tombstone ancestor chains (migration 042) end in `…, sceneRoot, projectId,
homeId`; chains persisted before phase 1 lack the last two and are not
backfilled (see [Grants](#grants), tombstone ancestry).

### Shares and mounts

Phase 5 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md) (design point
2, **Decided**, user, 2026-12-23). The built-in `share` type and the lazy
subscription per share are described in the mesh doc,
[Shares and mounts](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#shares-and-mounts).

```
Server B (receiving peer)                         Server A (author, home of S)
home(B)
 ├─ project L (B's)                               home(A)
 │   └─ scene M  ◄── mount                         └─ project P
 │        components.remoteRef {A, S}                  └─ scene S (shared root)
 │                                                          └─ … content
 └─ share  "share:A:S"   ◄── cache root (built-in, B's own)
      home: A, root: scene S, grants, link
      └─ (B's index only) S  ── cached subtree, content untouched (S still names P)
```

vspark's side:

- **Offers.** vspark's share grants carry `offer: { name, kind }`, with kind
  `'scene'` for a scene and `'object'` for a node; the receiving server copies the offer onto its
  share document ("Shared with you"). The share's root is a `scene` or a `scene_node`
  accordingly (`isSceneShare`, `mesh/mounts.ts`).
- **Mount documents.** vspark's `scene` and `scene_node` declare `mountOf`, reading
  `components.remoteRef { ownerPeerId, remoteObjectId }` (`remoteRefOf` in
  `@vspark/shared/models`): a `scene` with one is a mounted collab scene, a
  `remote_object` node a placed object. A mount is a document of the mounting
  server's own home; one share may be mounted in several places.
- **Deleting a mount** is an ordinary delete of the mounting server's own
  document; undo recreates it. Before phase 5 the backend `scene_node`
  `beforeTx` hook swallowed a delete of a mounted scene root and turned it into
  an unlink; that hook is gone.
- **Unsharing** removes the grant, so the share document goes and its cache is
  forgotten (**Decided**, user, phase 4: no local copy is kept).
- **Tab rights** include read on the `share` type, so a tab reads its server's share
  documents and reaches the cache through its ordinary grant on the server's
  home. It subscribes to the shared roots the open project mounts
  ([What a tab holds](#what-a-tab-holds)).
- Persistence (`mesh_shares`, `mesh_cache`): see [Backend wiring](#backend-wiring).
  The collab flow: [multiplayer.md](multiplayer.md#collab-mount-flow).

### Caches follow their subscriptions

<a id="resubscribe-drops-runtime-documents"></a>
**Decided** (user, 2026-12-23; phase 4 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md)): a peer holds a document
if it is the document's home or a subscription covers it; a snapshot from the
home is complete for its scope; a cache keeps no lasting delete records for
documents of other homes. The full rule set and how it is built are in the mesh
doc,
[Caches follow their subscriptions](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#caches-follow-their-subscriptions).

_History:_ this replaced "Resubscribe drops runtime documents" (**Decided**,
user, 2026-12-22, audit round 2, P#2 "stale copies after a server restart",
option A). The goal of that decision still holds and is met by the cache rule:
after a server restart an open tab keeps no stale runtime state, because the
restarted server is the home of that state and its snapshot is complete
(`frontend/test/spawns.restart.test.tsx`).

In the backend, a remove of a cached document (`AppliedChange.cached`, e.g.
inside a mounted scene) stores no `mesh_tombstones` row, and a dropped
document's stored tombstone is deleted. Backend test:
`packages/backend/test/mesh.cacheRule.test.ts`.

Inventory of vspark's runtime collections (`packages/shared/src/models/`;
plugins add none: `packages/plugin-sdk` declares no collections or channels),
as assessed for the 2026-12-22 rule (inferred, 2026-12-23), not a user decision.
After a server restart the behaviour is the same for each row: the restarted
server is the home of this state, its snapshot is complete, and what it no
longer holds goes. Rows marked **watch** have a visible effect worth checking:

| rtype                                                                                                                                                                                                             | written by                                                                                           | after the server restarts, an open tab…                                                                                                                                                                                      | right?                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spawn`                                                                                                                                                                                                           | server graphs (`spawn_clip`)                                                                         | stops drawing the old copies                                                                                                                                                                                                 | yes, the target case                                                                                                                                                                                                                                                                                                                                                       |
| _writer-tree patches: a `spawn` of a mounted scene's clip (with the `runtime_override`s and `media_playback` written on its copy, which hang off the spawn) and a `data_field` scoped to a mounted node or layer_ | the mounting server's own graphs (project logic, its own scenes, actions) addressing mounted content | when the **author** restarts, nothing changes: the patches are in the mounting server's home, which the author never held; when the **mounting server** restarts, its tabs drop them (its snapshot is complete for its home) | yes — the only runtime state written about another home's documents. A mounting server writes no `server_status` there (behaviors of a mounted scene run at its author: `projects/activeSql.ts` reads SQLite rows, and cached documents live in `mesh_cache`) and no `runtime_override` on a mounted real node (refused, see [runtime-overrides.md](runtime-overrides.md)) |
| `runtime_override`                                                                                                                                                                                                | server graphs                                                                                        | shows the saved values until graphs override again                                                                                                                                                                           | yes — **watch**: an element a one-shot graph hid/moved before the restart shows its saved state on an OBS source                                                                                                                                                                                                                                                           |
| `data_field`                                                                                                                                                                                                      | server graphs                                                                                        | loses the published fields until republished                                                                                                                                                                                 | yes — **watch**: feed templates/widgets show their empty state until the graph fires again                                                                                                                                                                                                                                                                                 |
| `server_status`                                                                                                                                                                                                   | server producers                                                                                     | loses statuses until producers publish again (capabilities come at boot)                                                                                                                                                     | yes; statuses of things that no longer run go away                                                                                                                                                                                                                                                                                                                         |
| `runtime_variable`                                                                                                                                                                                                | server graphs, tab controls (Start / Pause, goal)                                                    | loses short-lived variables the server lost; a tab write after the resubscribe went out is kept                                                                                                                              | yes — **watch**: timers/counts read their defaults                                                                                                                                                                                                                                                                                                                         |
| `viewer_presence`                                                                                                                                                                                                 | each page, in its own home                                                                           | keeps its own (its home); other pages' presence comes back from their snapshots as they re-link to the new server                                                                                                            | yes; pages closed during the restart don't come back                                                                                                                                                                                                                                                                                                                       |
| `audio_route`                                                                                                                                                                                                     | server                                                                                               | loses the route until the new server publishes one                                                                                                                                                                           | yes — **watch**: with no route every page plays everything (`audio/output.ts` `outputFor`), so audio may double briefly if the route comes later than the snapshot                                                                                                                                                                                                         |
| `video_route`                                                                                                                                                                                                     | server                                                                                               | loses the route until republished                                                                                                                                                                                            | yes; no route means no off-air cap (full rate)                                                                                                                                                                                                                                                                                                                             |
| `plugin`                                                                                                                                                                                                          | server (per loaded plugin)                                                                           | loses plugin docs until the server loads its plugins again                                                                                                                                                                   | yes; the editor loader is idempotent per version, so kinds aren't re-registered. **watch**: plugin help/locales/status may blink                                                                                                                                                                                                                                           |
| `plugin_catalog`                                                                                                                                                                                                  | server                                                                                               | loses the Plugins tab rows until republished                                                                                                                                                                                 | yes                                                                                                                                                                                                                                                                                                                                                                        |
| `plugin_status`                                                                                                                                                                                                   | plugins (server)                                                                                     | loses field statuses (download progress)                                                                                                                                                                                     | yes                                                                                                                                                                                                                                                                                                                                                                        |

### Runtime patches in the writer's tree

Phase 6 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md). **Decided**
(user, 2026-12-23): runtime documents a peer writes about another home's
documents live in the writer's own tree, as a local patch merged at render time
(principle 2). The writer decides and keeps them; the author restarting does not
touch them. The author no longer sees a collaborator's patches (**Decided for
now, flagged for review**, user, 2026-12-23). The mesh itself has no special
case for this; it is vspark's model declarations and managers.

How it is built (_inferred_, the spec's choices, refinable):

- **Parent.** A patch is created under the writer's home. A tab recognizes a
  data-field patch by that (a scoped field whose parent is a home), the backend by
  its id. Not the mount document (one share can be
  mounted several times, and `spawn_clip` / `set_data` have no project
  context) and not the share document (its children resolve to the author's
  home).
- **Target by field.** Mounted content keeps the author's ids, so a patch
  names its target in a field: `sceneId` / `source` for a spawn, `scope` for a
  data field. Readers merge every patch on a target whatever mount shows it.
- **Ids.** A spawn id is a fresh `__spawn:<uuid>` either way. A data-field
  patch is `~<writer>:<scope>:<field>` (`dataFieldPatchKey`,
  `backend/src/mesh/runtime.ts`), so it never shares an id with the author's
  own `<scope>:<field>` document.
- **Kept** by the home rule. The writer's tabs read them through the existing
  tab grants rooted at `home:<server>` ([Grants](#grants)); no new grant.
- **Cleanup** is the owning manager's: when the target leaves the writer's
  replica, the collection's `onCommitted` reports `op: 'remove'` (`dropped:
true` for a forget) and the manager ends its patches of that target
  (`SpawnManager` for `source` / `sceneId` / `clip`; `DataChannelManager` for
  `scope`).
- **Precedence.** On the writer's side a data-field patch overrides the
  author's document for the same field (`fieldsOfScope`,
  `frontend/src/mesh/runtime.ts`).
- **Visibility.** Only the writer and its tabs hold the patches (open question
  Q1 in the plan).

Tests: `packages/backend/test/mesh.runtimePatches.test.ts`,
`packages/shared/test/models.parents.test.ts`.

### Clock fields

vspark declares `clockFields: ['startEpoch']` on `scheduled_animation` and
`clip_playback`; each peer translates them onto its own clock per hop (mesh doc,
[Clock fields](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#clock-fields)).
A browser tab reads `startEpoch` against its own `Date.now()`, whatever the
clock of the machine its server runs on. **Decided** (user, 2026-12-11): the
backend's clock is the reference for shared playback (`startEpoch` written in
backend time). Test: `packages/backend/test/mesh.scheduledAnimationClock.test.ts`.

### Presence documents

**Decided** (user, design point 5 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md)): presence is a document
in the tree of the page's own home; its server caches it while the page is
linked (mesh doc,
[Presence documents](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#presence-documents)).

vspark's user: `viewer_presence` (`RUNTIME` channel) — each viewer and audio page
publishes one under its own home (its parent says which page it is of; the id
is never parsed), and the backend routes the project's audio from them. A
page may publish only its own (`guardPresence`, which runs on the server's
cache: `decides: false`, origin = the tab). The server's grant to its tabs on
`viewer_presence` is read only. See [audio-output.md](audio-output.md).

### Compatibility check (version message)

**Decided** (user, 2026-12-23; [plans/mesh-home-tree.md](../plans/mesh-home-tree.md)
design point 3): peers upgrade together, and compatibility is checked as a mesh
concept — a version message on link setup carrying the package's
`MESH_PROTOCOL` and a hash of the declared models and channels (mesh doc,
[Compatibility check](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#compatibility-check-version-message)).

- **No version to raise.** The hash covers every declared type, field, parent and
  channel setting, so any change to the declarations tells peers apart by itself.
  vspark passes no `modelsVersion` (the former `MODELS_VERSION` is gone). The hash
  can't see code: if `validate`, `mountOf` or the meaning of a value changes in a
  way an older peer would misread, set `modelsVersion` on both peers.
- The backend's own subclasses (`@stored`) differ only in checks and storage, which
  are not in the hash.
- **Stale tab.** `frontend/src/mesh/staleTab.tsx` `watchStaleTab(peer,
serverPeerId)`, started in `main.tsx` right after `initMeshPeer`: when the
  tab's own server is in `MeshStatus.incompatible`, a full-page "This page is
  out of date" notice with a Reload button (`vs-stale-tab-reload`) and a help
  link (`vs-stale-tab-help`, `/docs/multiplayer#versions`) renders in its own
  React root. Strings `common:staleTab.*`; test `frontend/test/staleTab.test.tsx`.
  Backend: `backend/src/mesh/incompatible.ts`, test `mesh.incompatible.test.ts`.

### Direct links (tabs)

A tab links over WebRTC to tabs of **other** servers through `WebRtcTransport`
(`@fennsorenn/mesh-transports/webrtc`), which `frontend/src/mesh/peer.ts` passes
to the tab's peer next to the WS transport (step 4 of
[plans/mesh-store-surface.md](../plans/mesh-store-surface.md)). Nothing in the
app wires a link up: discovery is by core rosters (**Decided**, user,
2026-10-04: discovery is a core mesh feature), and once a link is there the
subscriptions the tab already holds gain the other tab as a source if its server
granted ours read. Transport behaviour (who dials, redial, data channels):
mesh doc,
[Direct links (tabs)](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#direct-links-tabs).

vspark's side:

- **Redial cap.** `maxRedialMs: 10_000` (**Decided**, user, 2026-12-24).
- **ICE servers** come from the tab's own server: the backend fetches STUN/TURN
  (short-lived TURN credentials, 10 min) from the rendezvous every five minutes
  and when the rendezvous becomes ready (`multiplayer/manager.ts` `ensureIce`),
  and hands them to its authenticated tabs in the `/mesh` welcome and as
  `{ t:'info', iceServers }` frames (`setTabIceServers` in
  `backend/src/mesh/index.ts`; `WsBackendTransport` `onInfo` on the tab).
  `WebRtcTransport` reads `iceServers` per connection (the tab passes a
  function), so a new link always gets current credentials. The legacy client
  mesh still gets none.
- **Path reporting.** The backend exposes `MeshStatus.direct` as
  `GET /api/mesh/status` → `{peers, direct}`, which
  `e2e/tests-mp/collab.spec.ts` uses to assert the direct path.
- _History:_ before step 4 this was `DirectTransport` in
  `frontend/src/mesh/directTransport.ts`, carried as mesh frames inside the
  legacy `clientMesh.ts`. `clientMesh.ts` now carries only object-share and
  blob envelopes until mesh-sole-channel W7, so a tab pair holds two WebRTC
  connections until then. The legacy `/ws` `mesh_roster` still drives
  `clientMesh`.

<a id="addressing-and-requestreply"></a>

### Commands and messages (mailboxes)

What should happen once is a message in a mailbox, not a document (mesh doc,
[Mailboxes](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#mailboxes)).
Mesh 0.4 has no `control` channel any more. Message types are models with
`message: true` in `packages/shared/src/models/commands.ts`; they have no
collection.

**Commands** are requests from a tab to its own server. Each type has one mailbox
in the server's home, `commandMailboxId(type, serverPeerId)`
(`<type>@<peerId>`). `COMMAND_TYPES` lists them:

| Type | For |
| --- | --- |
| `plugin_command` | Settings → Plugins tab ([plugins.md](plugins.md)) |
| `obs_command` | Add to OBS ([obs.md](obs.md#3-tab--obs-commands--obs_command)) |
| `hotkey_command` | Retry for the global keyboard hook ([hotkeys.md](hotkeys.md)) |
| `library_command` | copy files, make presets ([looks.md](looks.md)) |
| `theme_file` | theme files ([looks.md](looks.md)) |
| `project_archive` | project export / import ([project-archive.md](project-archive.md)) |

- **Backend:** `serveCommands(peer, type, run, failed)` (`mesh/commands.ts`) opens
  the mailbox, lets this server's own tabs send to it (`create` on the type, no one
  else), and replies with what `run` returns, or `failed(error)` if it throws.
- **Frontend:** `requestCommand(type, cmd, timeoutMs)` (`mesh/commands.ts`) returns
  `{ reply }` or `{ error }` (`offline`, `unreachable`, `timeout`, or what the
  server threw).
- **A new command:** a `message: true` model with `parents: ['home']`, its name in
  `COMMAND_TYPES`, `pnpm autoload`, a `serveCommands` call started from
  `initBackendMesh`, and a frontend wrapper over `requestCommand`.
- Test: `packages/backend/test/mesh.commandMailboxes.test.ts`.

**Sound cues** (`sound_cue`) go to one mailbox per project and one per shared
scene (`soundCueId(rootId)` = `sc:<rootId>`, `soundCueBox` in `mesh/runtime.ts`).
A mailbox keeps a cue for 5 s (`SOUND_CUE_TIMEOUT_MS`), so a tab whose link just
dropped still hears it; a page ignores cues from before it listened
(`frontend/src/mesh/soundCues.ts`). Cues for collaborators need a grant of their
own, see [Grants](#grants) and
[media.md](media.md#sound-cues-for-collaborators).

### Signing key

Mesh 0.4 signs writes on their way to a document's home (mesh doc,
[Signed writes](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#signed-writes)).
The server has a key pair for this alone: `getMeshKeys()` in
`backend/src/multiplayer/identity.ts`, made on first use and stored in
`server_identity` (`mesh_public_key`, `mesh_secret_key`, migration 077). It must
survive restarts, because other servers name this one in grants by it. It is
apart from the identity key, which signs challenges that come from others
(**Decided**, user, 2027-01-02). `nodeEd25519` (`multiplayer/nodeEd25519.ts`) signs
and checks with `node:crypto`, which is faster than the package's JavaScript. A tab
gets a new pair per page load. Test: `packages/backend/test/mesh.keys.test.ts`.

### Grants

Mechanics (shape, root rule, delegation chains, admission, egress, tombstone
ancestry): mesh doc,
[Grants](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#grants).
Plan: [mesh-home-tree.md](../plans/mesh-home-tree.md) phase 2. Backend test:
`packages/backend/test/mesh.grants.test.ts`.

**Where vspark's grants come from.**

- **Tab rights** are one table, `TAB_RIGHTS` (`mesh/tabRights.ts`): the rights of
  this server's own tabs per type, for every vspark model and `share`; `null` means
  none. It is typed over the model names, so a new type doesn't compile without an
  entry. `grantTabs` issues one grant per distinct set of rights (`tabs:r`,
  `tabs:rucd`, ...) at each start, to the server's own id (which covers its tabs and
  no one else), rooted at its home.
- **Shares** are this server's `grant` documents (`mesh/grants.ts`), stored in the
  `grants` table (`StoredGrant`, migration 079) and loaded at start before the server
  serves. Nothing else records a share. The id is `<kind>:<grantee>:<root id>`:

  | Kind | Root | Gives | Issued by |
  | --- | --- | --- | --- |
  | `share` | a node or a scene | read; with "can edit" also update, and on a node create and delete | `addShare` (`multiplayer/shares.ts`) |
  | `collab` | a scene | read, update, create, delete | `shareCollabScene` (`mesh/collab.ts`) |
  | `collab-sounds` | a scene | read on `sound_cue`, while the link's sound switch is on | `setCollabSounds` (`mesh/collab.ts`) |

  The first two cover `SCENE_TREE_TYPES` (which leaves out `sound_cue`) and carry an
  offer ([Shares and mounts](#shares-and-mounts)). By the root rule no grant covers
  deleting its root, so a collab peer can't delete the scene (**Decided**, user,
  2026-12-22, audit P#1).
- **Ending a share** (`unshareObject`) revokes all three kinds for that peer and root.
  Deleting the shared object does not: undoing the delete brings it back still shared.
- **At start** `refreshShareGrants` gives the stored `share` and `collab` grants the
  types of this version and the current name of their root.
- **Everyone connected** is the grantee `'*'` (`addShare(…, '*')`). _Inferred_ (open
  question for the user): whether it stays, or becomes per-contact grants, is not
  decided.
- **Plugin names** (`plugin-names:<grantee>`, `mesh/plugins.ts`) follow from the
  shares: whoever holds one may read `plugin_name`. Not stored; issued anew at each
  start and kept in step with the shares.
- **The legacy object-share relay** checks the same documents (`canAccess`,
  `grantsForRequester` in `mesh/grants.ts`).

Tests: `mesh.shareGrants.test.ts`, `db.migration079.test.ts`,
`multiplayer.shares.test.ts`.

**Per document reads.** The one field-level read there was, the plugin `name`
peers read, is its own type: `plugin_name` (`@vspark/shared/models`), written by
the server next to its `plugin` document.

**Tombstone ancestry** is persisted by the backend in
`mesh_tombstones.ancestors` (migration 042) and rehydrated via
`putTombstone(id, v, ancestors)`. A tombstone without a chain (written before
migration 042), or with a chain written before phase 1, matches only grants
rooted at or below an id the chain holds (_inferred_, no backfill).

### Blobs

Content-addressed bytes on the mesh links (`@fennsorenn/mesh`, `src/blobs.ts`):
API, access, routing, wire, flow control in the mesh doc,
[Blobs](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#blobs).
Released in vspark v0.17.0 (W5 core of
[plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md), plan
[plans/mesh-blobs.md](../plans/mesh-blobs.md)); streaming, disk-backed blobs
from [plans/project-export-import.md](../plans/project-export-import.md) Part 1.

- **Decided (user, 2026-12-07):** blob access is derived at egress from the
  documents that reference the blob.
- **Decided (user, 2026-12-13)** ([plans/project-export-import.md](../plans/project-export-import.md)):
  a ranged / streaming `BlobStore`, a backend disk store, browser blobs as `Blob`
  / `File` objects (not OPFS), incremental hashing via `@noble/hashes` (Node may
  use `node:crypto`), windowed flow control, a 4 GB configurable cap with a
  free-space check before receiving.
- **vspark's stores.** The tab uses `BlobObjectStore`, exposed as
  `MeshHandles.blobStore` (`frontend/src/mesh/peer.ts`). The backend uses
  `DiskBlobStore` (`packages/backend/src/mesh/diskBlobStore.ts`):
  `<install>/blob-cache/<pid>/` (base overridable with `VSPARK_BLOBS_DIR`;
  vitest points it at a tmp dir), one folder per process. On start it empties
  its own folder and removes folders of dead pids (`removeStaleBlobDirs`).
  Blobs ≤ 1 MB stay in memory; larger ones go to a temp file renamed on commit.
  LRU cap 16 GiB (`VSPARK_BLOB_CACHE_BYTES`); `writer()` refuses a blob that
  would leave less than 512 MB of free disk. `blob-cache/` is gitignored. The
  backend hashes with `node:crypto` (`nodeSha256`).
- **Shared type.** `BlobRefValue` in `packages/shared/src/types/blob.ts` mirrors the
  package's `BlobRef` (`{ $blob, mime, size }`).
- **Server↔server.** Binary frames also travel the backend's `ServerMesh` (see
  [multiplayer.md](multiplayer.md#transport-topology)).
- **Consumers.** Generated audio on sound cues
  ([media.md](media.md#generated-audio-plugin-generated-sound)), including the
  scene-scoped copies for collaborators; project export / import (the `.vspark`
  file travels as one streaming blob, see [project-archive.md](project-archive.md)).
- **Remaining gaps.** Pull-through still fetches a blob fully before serving it
  (not progressive). Uploads, thumbnails, screenshots and local sound assets are
  still on `/uploads`, and the legacy `_blob_*` asset transfer remains (W7).

Tests: `packages/backend/test/multiplayer.meshBinary.test.ts`,
`packages/backend/test/mesh.diskBlobStore.test.ts`.

## Undo / redo (per peer)

Undo/redo is a primitive of the peer (`MeshPeer` in `@fennsorenn/mesh`,
`src/peer.ts`): every committed write this peer authors is logged, `batch(fn)`
groups writes into one action, and the guarded policy skips an inverse when a
collaborator changed the document since. Mechanics: mesh doc,
[Undo / redo](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#undo--redo-per-peer).
Design: [plans/mesh-native-undo.md](../plans/mesh-native-undo.md).

- **Opting out.** `WriteOpts.undo: false` keeps a committed write off the stack.
  **Decided:** transport controls (play / pause / stop, and scrub-release) pass
  `undo: false`, because otherwise pressing Play makes the next Ctrl+Z un-pause
  rather than undo the user's last edit. Transport state lives in its own
  collection with no undoable writes, so it does not hit the sharp edge where
  an `undo: false` write guards the document against its own earlier entries.
  Second user: `fillBehaviorPath` (`frontend/src/mesh/behaviorWrites.ts`), the
  Properties panel's fill-in of a missing VMC / iFacialMocap mapper config
  (**Decided**, user 2026-12-27: not an undo step). Up to mesh 0.3 that
  write did hit the sharp edge, because guarded undo compared the whole document;
  this is why the receiver kinds carry the mapper defaults in `defaultConfig`. Since
  0.4 undo compares field by field, so an `undo: false` write only blocks earlier
  entries that wrote the same field. See
  [frontend.md](frontend.md#multi-selection--storelistselectionts).
- **Issue inside the batch, await afterwards.** Group membership is bound at
  issue time, so awaiting one write's ack before issuing the next puts them in
  different actions. `commitPromoteLayerToNode` in
  `frontend/src/mesh/layerWrites.ts` creates the 3D node and removes the 2D layer
  in one `meshBatch` for exactly this reason — grouped wrongly, undo leaves the
  node behind while the layer returns.
- **Recorded steps** (`peer.recordUndoStep({undo, redo})`). Frontend wrapper:
  `meshRecordUndoStep` in `frontend/src/mesh/peer.ts`; first user is the Assets
  dock batch copy ([asset-management.md](asset-management.md#selecting-several-files)).
  **Decided** (user, 2026-12-17): a custom undo step in mesh rather than
  tab-authored asset docs.

- **Opening another project clears the steps** (`peer.clearUndoHistory()`,
  `mesh/projectScope.ts`): they are edits of documents the tab no longer holds.

**Who authors decides who can undo.** Undo logs on the peer that _authors_ the
committed write, and nowhere else. A UI write that travels over REST is authored
by the **server** peer — it lands on the backend's process-global stack (shared
across every tab) and on nobody's tab stack, so the user cannot undo it. This is
the single reason the write migration matters beyond tidiness.

Current state, per rtype:

| rtype           | UI write path                                                   | Undoable in the tab                                                                                                            |
| --------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `scene`, `scene_node` | tab peer (`frontend/src/mesh/writes.ts`)                  | yes                                                                                                                            |
| `compose_layer` | tab peer (`frontend/src/mesh/layerWrites.ts`)                   | yes                                                                                                                            |
| `behavior`      | tab peer (`frontend/src/mesh/behaviorWrites.ts`)                | yes                                                                                                                            |
| `camera_effect` | tab peer (`frontend/src/mesh/effectWrites.ts`)                  | yes                                                                                                                            |
| `track_clip`    | tab peer (`frontend/src/mesh/clipWrites.ts`, per element)       | yes                                                                                                                            |
| `logic`         | tab peer (`frontend/src/mesh/logicWrites.ts`)                   | yes                                                                                                                            |
| `clip_playback` | tab peer (`frontend/src/mesh/playbackWrites.ts`), `undo: false` | no — deliberately; transport is a view action, not a document edit                                                             |
| `project`       | tab peer (`frontend/src/mesh/projects.ts`), `undo: false`       | no — **Decided** (user, 2026-12-14): not an edit inside a project, and the undo stack spans pages ([projects.md](projects.md)) |

Tab writes are mesh-only: the REST fallback ladder that used to live in
`writes.ts` is gone (mesh-store-surface step 3). A write while offline or
without a grant fails and is reported ([Write outcomes](#write-outcomes-are-visible)).
The one REST path left is a **projected remote node** (a Phase-6 placed
object, owner-authoritative): `commitNodePath` / `commitNodePatch` / the node
delete in `writes.ts` send it through `api.updateNode` / `api.deleteNode`,
until mesh-sole-channel W7. Those writes are not undoable, since the tab never
authored them.

Frontend plumbing (`meshUndo` / `meshRedo` / `meshBatch` / `onMeshUndoChange` in
`frontend/src/mesh/peer.ts`, keybindings, TopBar buttons, i18n, help) is in
place. A dedicated **agent loopback peer** for assistant undo is not yet built.

**Commit granularity is a UI decision, and it is part of the undo model.** Every
committed write is one undo step, so a control that commits per keystroke makes
undo useless. `frontend/src/hooks/useMeshField.ts` owns that split for bound
controls (`onChange` previews on the `preview` channel, throttled to 33ms,
`onBlur` commits once; `set()` for discrete controls that have no gesture); call
the imperative helpers directly only from call sites that can't obey hook rules.

## Tab authentication

Every tab authenticates before it joins its server's mesh (principle 9). The
handshake itself (`{ t: 'hello', participantId, token }` → `{ t: 'welcome' }` or
close code **4401**) is part of `@fennsorenn/mesh-transports`
(`WsServerTransport` / `WsBackendTransport`); see the mesh doc,
[Client authentication](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#client-authentication-ws-transport).

- **Server side.** The backend's `authenticate` callback is
  `verifyClientToken` (`initBackendMesh`).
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
  an own address, independent of the settings) only. The code is six digits,
  single-use, rotates after five wrong guesses, and is printed to the server
  log at start and on every rotation. `browserAddress` reads `X-Forwarded-For`
  only when the socket itself is loopback (the Vite proxy, which
  `vite.config.ts` sets to `xfwd`) and then only its last entry.
- **Frontend** (`packages/frontend/src/mesh/peer.ts`): the token lives in
  `localStorage` (`vspark.mesh.token`); a missing or refused token triggers
  `enroll()`, which asks for the pairing code through the prompt registered with
  `setPairingPrompt` (`Editor.tsx`). `ConnectionsWindow` shows the code to a
  local user; help: `multiplayer.md#device-code`.
- Servers authenticate to each other through the rendezvous (Ed25519).

## Committed vs preview — the channel is the discriminator

Every user-visible edit exists in two forms on two channels: `committed`
(reliable, acked, persisted, undoable) and `preview` (lossy, a layer over the
document, never persisted or logged). The channel a write
arrived on is what it means — do not re-derive intent from the payload. Replica
mechanics: mesh doc,
[Committed vs preview](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#committed-vs-preview--the-channel-is-the-discriminator).

In vspark, `frontend/src/previewSmoother.ts` (`startPreviewSmoothing`, started
from `main.tsx`) routes an `op === 'layer'` change from another peer into
the tween (`smoothComposeLayer`, `applyNodePreview`), while any other op is
model state and the read hooks show it straight from the replica. _(Before
mesh-store-surface step 3 this split lived in the store feeder,
`sync/meshStoreFeeder.ts`, now deleted.)_

- **A page that loads mid-gesture** gets the preview under way with its snapshot, as
  a `layer` change after the document (new in mesh 0.4).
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
  origin), because the node lists do not show transform previews.
- **One layer value per field.** vspark writes previews one field at a time
  (`previewLayerFields` in `mesh/layerWrites.ts`), so a commit clears only the
  fields it lands on. Only `node_stream` writes the whole document as one value
  (`unit: 'document'`).

## Writes that travel together (`tx`)

**Decided** (user, 2026-12-22; audit P#1, option 3 — see
`dev-notes/audits/2026-12-22-surfaces-dead-options-drift.md`): multi-document
writes made inside one `peer.batch()` travel as ONE wire message, a `tx` is
checked and applied all or nothing, the server hands collection hooks the
whole set before applying or relaying anything. **Decided** (user, phase 3 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md), accepted as direction):
a batch goes to its home as one message and is decided whole by it. Since mesh
0.4 a batch over documents of several homes is one set for each home, so it can
end half applied. Mechanics
(`OpenSet`, `commitSet`, `ValidateContext` with `store` / `decides` /
`afterCommit`): mesh doc,
[Writes that travel together](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#writes-that-travel-together-tx).

**Decided** (user, phase 3): `validate` only checks and corrects, and side
effects go after commit. One rewrite remains in vspark: localizing a file path.
A path names a file on the sender's disk, so each server keeps its own. That
goes when documents reference blobs by hash (P#13).

The backend side (`backend/src/mesh/index.ts`, `docGuards.ts`):

- **Store transaction.** `commitSet` runs a decided set inside an SQLite
  savepoint, so a tap failure on its second op takes the first op's row back
  too.
- **Guards read the store.** The guards on tab writes read `ctx.store`, not
  SQLite, and only where this server decides (`ctx.decides`). That includes the
  instance-cycle walk in `assertSceneInstanceValid` (`store.descendants`). (A
  check that ran only on whole-document upserts, the former backend `guard`
  hook, could be bypassed by a field edit — a scene instance could be made to
  embed its own scene by setting `properties.sourceSceneId`; `validate` now
  sees the composed document of every write.)
- **Side effects after commit.** The collab asset follow-up and
  `queueAnimationAssetFollowUp` are queued through `afterCommit`. The tap's
  `onSaved` / `onRemoved` and the legacy echo are queued through
  `peer.afterCommit`.

Tests: `packages/backend/test/mesh.txGuards.test.ts`, `mesh.docGuards.test.ts`.

**App actions that touch two homes in one batch** (theme from elements in a mounted
scene, removing a look together with element writes, a multi-edit across a mounted
scene and an own scene) used to be refused whole (`cross-home`). Since mesh 0.4
each home decides its part, and undo takes back what was accepted. `cross-home` now
means a document would be moved out of its home's tree.

## Structural writes — a removal takes the subtree

Removing a document is **one** write: `col.remove(id)` takes everything below it, of every
type and channel, and returns one handle. It is one undo step. `peer.removeTree`
and `col.removeTree` are gone. Mechanics: mesh doc,
[Moving and removing subtrees](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/modules/mesh.md#moving-and-removing-subtrees).

The home expands the removal, children first, and the persistence tap hears of
each document. So every row goes through its own collection, with its own
tombstone, before the row it hangs off. The tap needs no sweep of its own.

Don't delete rows behind the mesh's back and leave the children to SQLite's
foreign-key cascade: they would vanish without tombstones, and undo could not
bring them back. To delete a document but keep its children
(`commitDocDeleteKeepChildren`), move the children out first, then remove the
document, all in one batch.

**Don't clean up below a removed document by hand; only references need it.**
Statuses, runtime overrides and clip playback go with the document they hang
off. Undoing a clip delete brings its playback back from the home. What only names a
document by id does not, so these cleanups stay:

- `camera_view` layers of a removed camera (`removeCameraViewsOf`);
- spawns of a removed source or clip (the spawn manager's tap, see
  [spawn.md](spawn.md#ending-a-spawn));
- variables of a removed graph (`deleteVariablesInScope`);
- data-field patches about a mounted scene, which hang off our home.

`clearStatus(kind, key)` also stays, for something that stops but still exists:
a stopped behavior, a disabled connection.

**Deleting a project goes through the mesh** since phase 1 of the home-tree
plan. A project's content hangs off the project document, so removing the project
takes its whole subtree — scene roots with their
subtrees, compose scenes, actions and their graphs, project logic, variables,
emotion profiles, plugin accounts and apps, settings — besides the files,
themes and looks. Each is removed through its own collection (taps, a tombstone
each), so tabs and collaborators drop them; a collaborator mounting one of the
project's shared scenes sees it removed, as when the author deletes that scene.
Since mesh 0.4 that includes runtime documents (`runtime_variable`, routes).
Before, SQLite's `ON DELETE CASCADE` removed those rows with no
mesh removes, and their documents stayed alive in every replica until reload.
The whole subtree is one transaction; its cost on large projects is not
measured yet. Test: `packages/backend/test/mesh.projectTree.test.ts`.

## Backend wiring

Location: `packages/backend/src/mesh/index.ts` (`initBackendMesh`).

**Stored types** (`@stored` classes, `mesh/stored.ts`; each a backend subclass of
its shared model in its domain folder, e.g. `scene/stored.ts`,
`audio_output/stored.ts`; listed in `mesh/stored.autoload.generated.ts` by
`pnpm autoload`), among them:

- `scene` (parent: its project) and `scene_node` (parent: its parent node, else the
  scene): `StoredScene` and `StoredSceneNode` share the table `scene_nodes`
- `behavior` (parent: owning node or scene)
- `camera_effect` (parent: owning node or scene)
- `compose_layer` (parent: its parent layer, else the compose scene; a root: its project)
- `track_clip` (parent: owning node or layer)
- `scheduled_animation` (parent: owning avatar `scene_node`) — per-avatar clip timeline; see [animation.md](animation.md). `startEpoch` is a declared clock field (see [Clock fields](#clock-fields)).
- `grant` (parent: this server's home) — what this server shares, see [Grants](#grants). `persists` keeps every other grant out of the table.
- `asset_file` (parent: its `project` document) — a project's files, server-written (`assets/store.ts`), tabs read only; `file_mtime` stays a server-only column outside the document. See [asset-management.md](asset-management.md#the-file-list-is-a-mesh-document-type-asset_file).

The peer is created with these classes in place of the shared ones
(`serverModels`), so their static `validate` is the mesh's check of every write. A
type that is checked but not stored has a subclass too (`ServerViewerPresence`).

**Hydration (boot):** each binding `put`s its rows with a stamp from the row's
timestamp and the place its columns name (`placeFromRow`, until V8), and
`putTombstone`s the stored tombstones (with ancestry), driven from the resource
registry (`sync/resources.ts`).

**Persistence tap:** each collection's `onCommitted` saves or removes the row
through the resource registry, inside the `commitSet` savepoint. A generic
`(rtype, id, hlc)` tombstone table (`mesh_tombstones`, migration 032; ancestry
migration 042) replaces the legacy `collab_tombstones`; tombstones are GC'd by
age (30 days; an offline peer may resurrect a deletion — accepted policy). Since
phase 4 only documents of this server's own home get a row there.

**Node streams** (`streams.ts`, server to server only). Pose, blendshape and IK
frames on collab nodes are `node_stream` documents on `STREAM`, one per node and
kind, with an id of their own (`nodeStreamId(nodeId, kind)` =
`stream:<nodeId>:<kind>`), under the node, so the scene's grant carries them. A
server ends the streams it publishes when no frame came for 2 s
(`STREAM_IDLE_MS`, checked every 2 s), so a peer that comes later isn't sent an old
pose. Test: `mesh.streams.test.ts`.

**Shares and mounts (phase 5).** The built-in `share` type is persisted
like any other binding: table `mesh_shares` (migration 076; `holder` is not
stored, it is this server's peer id; `StoredShare` in `mesh/shares.ts`), and
readable by tabs. Hydration order doesn't matter: a mount counts for its share
whether or not the share is held yet, and the share reconciles when it
arrives (verified 2026-12-29 on mesh 0.3). Mounted caches persist (**Decided**,
user, 2026-12-23): the domain tables hold only documents of this server's
home, and the tap writes a cached document (one whose tree ends at a share
document: `c.cached`, `c.share`) to the generic `mesh_cache` table with its stamps
and its place; its row goes when the mesh drops or removes it, and all rows of
a share go with the share. `hydrateCaches` puts the rows of held, mounted
shares back after every binding has hydrated, as cached documents
(`Collection.put(doc, { v, paths, place })`; a row cached before mesh 0.4 has no
place, which then comes from the parent fields it still has); rows of a share
that is gone or unmounted are deleted then. A dropped cached document runs
`onRemoving(id, true)`, so the `scene_node` binding keeps our camera views of a
dropped camera (_inferred_). A mount is an ordinary row of this server's project in
`scene_nodes`. Migration 078 gives the stored shares, grants and cached documents of
scenes the type `scene`. What this server shares itself: [Grants](#grants). See [Shares and mounts](#shares-and-mounts) and
[multiplayer.md](multiplayer.md#deleting-a-collab-scene). Tests:
`mesh.mounts.test.ts`.

**Other backend mesh modules** (`packages/backend/src/mesh/`): `tabRights.ts`
(what tabs may do), `grants.ts` (what this server shares), `collab.ts` (collab links),
`shares.ts` (`StoredShare`, what others share with us), `serverMeshTransport.ts`
(mesh over the legacy server↔server WebRTC channels, namespaced `_mesh2`),
`streams.ts` (`node_stream`), `runtime.ts` / `status.ts` / `variables.ts` /
`spawns.ts` (runtime collections), `assets.ts` (mid-session asset transfer),
`diskBlobStore.ts`, `docGuards.ts`, `mounts.ts`, `incompatible.ts`, `commands.ts`
(`serveCommands`), and the command handlers on it (`hotkeyCommands.ts`, `libraryCommands.ts`, `obsCommands.ts`,
`projectArchiveCommands.ts`, `themeFileCommands.ts`, `pluginCatalog.ts`,
`plugins.ts`).

## Frontend wiring

Location: `packages/frontend/src/mesh/peer.ts` — one peer per tab, created once by
`initMeshPeer()` (idempotent). `packages/frontend/src/main.tsx` awaits it
**before the first render** (retrying with a "connecting" message until the
server's identity answers), starts `startPreviewSmoothing(peer)` and
`startMediaCommands(peer)`, and wraps `<App>` in `<MeshProvider peer>`
(`@fennsorenn/mesh-react`). So every component reaches a collection that exists,
and there is no load window to guard. (`Editor.tsx` and `meshProjection.ts`
still call `initMeshPeer()`; with the peer already up that is a no-op.) The peer
is created with the shared `MODELS`, opens a collection per rtype in
`TAB_TYPES` (`@vspark/shared/models`: every document type except `node_stream`)
plus `share`. The mesh serves its subscriptions — from the
server, and over direct links from tabs of servers that shared with ours — and
renews them after a reconnect. Transports: `WsBackendTransport`
(`@fennsorenn/mesh-transports/wsClient`) to the own server, `WebRtcTransport`
for direct links.

<a id="what-a-tab-holds"></a>
**What a tab holds:** its server's own documents and the open project, not the other
projects' content.

- **For the whole server:** one subscription without a root for `share` and for each of
  `HOME_TYPES`, the types that can sit right at a home: `project`, `plugin`,
  `plugin_name`, `plugin_catalog`, `plugin_status`, `viewer_presence`, and `spawn`, `data_field` and `server_status`, of which a tab
  therefore has those of every project.
- **For the open project:** `PROJECT_TYPES` (the rest of `TAB_TYPES`), subscribed by
  `startProjectScope` (`mesh/projectScope.ts`) at the project, and at each scene or
  object of another server it mounts. Those need a subscription of their own, because
  they hang off their author's project.
- **Mounts** made or removed while the project is open start and end theirs.
- **A copy spawned from a mounted scene's clip** hangs off our server's home, so each one
  gets a subscription too, for its overrides and its playback.
- **Opening another project** ends the subscriptions of the one before; what only they
  covered leaves the replica, and the undo steps are cleared.

Both lists are derived from the models' `parents` (`@vspark/shared/models`). Test:
`packages/frontend/test/projectScope.test.ts`, `e2e/tests/editor-project-switch.spec.ts`.

**Participant ID:** `${serverPeerId}#${tabUuid}`, new on every page load and
never stored. **Decided (user, 2026-10-04):** it used to live in sessionStorage
to survive reloads, but browsers copy sessionStorage into a duplicated tab, and
two tabs under one id shared one server link (the newer tab got the older one's
acks, so the older one's writes reverted). The server also keeps one socket per
participant: a hello for a connected id replaces the older socket, closed with
4409, and a client closed that way does not reconnect. It connects with a stored
token — see [Tab authentication](#tab-authentication).

**Vite proxy:** `/mesh` route proxied to backend during dev.

### The replica is the store

Done in step 3 of [plans/mesh-store-surface.md](../plans/mesh-store-surface.md).
The tab's replica _is_ the document store: there is no mirror. The store feeder
(`sync/meshStoreFeeder.ts`) is deleted, and the editor's view stores (`src/store/`, formerly one `editorStore`) do not hold the
synced slices (nodes, scenes, behaviors, camera effects, compose layers/scenes,
track clips, logic, clip playback, schedules, animation clips, statuses,
runtime overrides, data channels). The editor no longer loads documents from
the REST scene bundle; it renders what the subscription delivers.

**Reads** — per-type hook modules in `packages/frontend/src/mesh/`, built on the
generic `@fennsorenn/mesh-react` hooks (`useCollection`, `useMeshDoc`,
`useMeshChildren`, `useMeshAll`, `useMeshSelector`). `useCollection<T>(rtype)` is
vspark's own (`mesh/useCollection.ts`), a typed cast like `typedCollection` in
`@vspark/shared/models`: the model classes don't declare every field yet. Both are
temporary (until V8). `compose.ts` and
`nodes.ts` also export `*Now()` twins for non-React callers (actions, event
handlers); elsewhere non-React code reads through `mesh/docs.ts`
(`collectionOf` / `readDoc`):

| Module            | Reads                                                                                                                                                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mesh/behaviorReads.ts` | `useNodeBehaviors`, `useAllBehaviors`, `useTrackingStatuses` (+ the `TrackingStatus` / `LipsyncCaptureStatus` / `LearnedRuntimeStatus` types) |
| `mesh/effectReads.ts` | camera effects: `useCameraEffects`, `useAllCameraEffects` |
| `mesh/playbackReads.ts` | clip transport state: `useClipPlaybacks`, `useClipPlayback` |
| `mesh/animationReads.ts` | `useAnimationClips`, `useNodeSchedule` (`scheduled_animation`) |
| `mesh/logicReads.ts` | `useLogicRecords`, `useLogicRecord`, `useLogicOwnerKind` (+ the `logicRecordOf` doc→record mapper) |
| `mesh/clipReads.ts` | track clips: `useTrackClips`, `useTrackClip` (+ the `trackClipRecordOf` doc→record mapper) |
| `mesh/ownedCounts.ts` | `useOwnedCounts` — clip / logic counts per element for the tree badges; reads both collections, so it sits beside `clipReads` / `logicReads` |
| `mesh/compose.ts` | `useComposeLayer` / `useComposeLayers` / `useComposeScenes` / `useComposeAll` + `composeLayersNow` / `composeScenesNow` / `composeAllNow` / `composeDocNow`                                                                                                                                                   |
| `mesh/nodes.ts`   | `useSceneNodes` / `useOwnSceneNodes` (without mounted scenes and shared objects) / `useScenes` / `useSceneNode` + `sceneNodesNow` / `scenesNow` / `sceneNodeNow`                                                                                                                                                                                           |
| `mesh/runtime.ts` | `useServerCapabilities`, `useRuntimeOverrides`, `useVisibleOverrides(kind)` / `useSceneNodeVisibleOverrides` + `visibleOverrideNow(kind, id)` (graph-driven `visible`, see [runtime-overrides.md](runtime-overrides.md#visibility)), `useDataFields`, `useServerStatus` / `useServerStatuses` (+ `withLiveStatus`) |

`useMeshSelector(collection, selector, compute, opts?)`: a hook whose `compute`
captures an argument passes it in `opts.deps`, which is part of the cache key.
Before `opts.deps` (commit `8e852d37`, branch `bugfix/core-audit-bugs`)
`useBehaviorGraph(behaviorId)` under `'**'` kept serving the previously selected
behavior's graph (audit bug #3). Users: `useBehaviorGraph`
(`mesh/behaviorGraphs.ts`), `useServerStatuses`, `useVisibleOverrides`
(`mesh/runtime.ts`).

The compose and node hooks filter to the open project (until V8): the tab also holds the
content of placed objects, which isn't the project's own. Mounted scenes are found through their mount documents (`mesh/nodes.ts`,
see [Shares and mounts](#shares-and-mounts)).

Granularity is why reads are per-document where they can be: `useMeshDoc(col,
id)` re-renders when THAT document changes, a whole-collection hook on any
change in it. (This rationale used to head the single `mesh/hooks.ts`, deleted
when the read hooks were split per domain — hub split step 1, see
[ARCHITECTURE.md](../ARCHITECTURE.md).)

The read modules are named `<domain>Reads.ts` and sit next to the matching
`<domain>Writes.ts`; there is no barrel, so callers import the domain module
directly.

**Primitives** — `mesh/docs.ts`, the imperative side: `collectionOf(rtype)`,
`readDoc`, `setField` (one undo step), `previewField` (lossy `preview`
channel, throttled to one per 33ms per field), `patchDoc` (merge-patch, one
undo step), `createDoc`, `putDoc`, `createUnder`, `moveElement`, `commitMove`
(see [Homes and the tree](#homes-and-the-tree)), `removeDoc` (the doc and
everything contained in it, one `col.remove`, one undo action). They don't report
refusals themselves: the peer's observer does
([Write outcomes](#write-outcomes-are-visible)).

**Writes** — `mesh/writes.ts` (scenes and nodes), `layerWrites.ts`, `clipWrites.ts`,
`logicWrites.ts`, `effectWrites.ts`, `behaviorWrites.ts`, `playbackWrites.ts`;
see the Undo/redo table. Mesh-only, no REST fallback; the exception is
projected remote nodes, which still go through `api.updateNode` /
`api.deleteNode` (Phase 6, until W7). Domain operations that span documents
(promoting a layer to a node, pasting a graph) stay as app
functions over a batch.

**Forms** — `hooks/useMeshField.ts` wraps the generic mesh-react `useMeshField`:
`useMeshField(nodeId, path, fallback, opts)` on `scene_node`, `useLayerField`
on `compose_layer`, `useBehaviorField(behaviorId, path, fallback, opts)` on
`behavior` (commit is a no-op when unchanged against the committed value;
`previewBehaviorPath` in `behaviorWrites.ts` is the imperative preview). Preview while editing (33ms throttle), commit on release —
one undo step per commit. `livePreview: false` (browser URL, feed
template/CSS) keeps the edit local until blur.

**View-only stores** layered over the replica (`store/liveViewStore.ts`, `store/projectedNodesStore.ts`):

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

These were calls made during step 3 and are recorded in the plan "for
review" — descriptive, not a user decision. Two behaviour changes from the same
step, also recorded there: `previewNodePath` fans out to other tabs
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
reach. The list below was re-derived by adding `clip_playback` end to end.

Two failures worth knowing in advance:

- An rtype declared on only ONE peer: the two refuse to link (the hash of the
  declarations differs), so nothing syncs at all.
- A stored type whose table names the parent but without an entry in
  `models/rows.ts` (until V8): its rows load directly under this server's home, and
  `save` gets a row without the parent.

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
4. **Stored class** — in the domain's `packages/backend/src/<domain>/stored.ts`,
   a subclass of the shared model class (step 6) decorated with
   `@stored({ table, withPrev? })` (`mesh/stored.ts`). Optional
   statics: `validate` (checks that need this server's data; it sees the whole
   document every write would leave, and `ctx.parent`), `persists`
   (which gates SQLite only — a doc that fails it still fans out to every
   replica), `beforeSave`, `onSaved`, `onRemoving`, `onRemoved`. Then
   `pnpm autoload` (also run by `pnpm dev`, but only when it starts: restart it
   or run `pnpm autoload` after adding a type; lint, test and build fail while
   the generated list is stale). Allowed parents, channels and clock fields come from
   the shared model.
5. **Tab rights** — an entry in `TAB_RIGHTS` (`mesh/tabRights.ts`), for a type that
   isn't stored too; the backend doesn't compile without it. Use `AUTHORED`, `READ`,
   `READ_DELETE` or narrower, or `null` for a type tabs never see: without a read right
   the tab's subscription is denied. A command type listed in `COMMAND_TYPES` has its
   right already.

### Frontend

6. **Model class** — an exported `@model(rtype, { channels, parents, ordered:
   false })` class in `packages/shared/src/models/<domain>.ts` with its `@field`s,
   `@clockField()` on wall-clock times, a static `mountOf` if it is a mount, then
   `pnpm autoload`. Without `channels` a type has `committed` and `preview`;
   others are `RUNTIME` and `STREAM` ([Channels](#runtime-state-the-runtime-channel)).
   `parents` lists the types it may sit under: the entity it describes, else
   `project`, else `home` — see [Homes and the tree](#homes-and-the-tree).
   Tabs open and subscribe to every document type (`TAB_TYPES` is derived), so
   there is no list to extend and no version to bump. `parents` also decides how: a type
   that lists `home` is held for the whole server, any other for the open project
   ([What a tab holds](#what-a-tab-holds)).
   A type that hangs off nodes lists `...SCENE_PARENTS`, not `scene_node` alone.
7. **Row form** (until V8) — a stored type gets an entry in `ROWS` in
   `packages/shared/src/models/rows.ts`: which fields of its row name the parent. The
   document itself has no such field.
8. **Scene subtree** — if it can sit below a scene node and collaborators should
   get it, add it to `SCENE_TREE_TYPES` in `packages/shared/src/models.ts`. Existing
   shares get it at the next start.
9. **Read hooks** — a hook in the domain's `packages/frontend/src/mesh/<domain>Reads.ts`
   (next to its `<domain>Writes.ts`; a new one for a new domain), or in
   `compose.ts` / `nodes.ts` / `runtime.ts`, built on
   `@fennsorenn/mesh-react`. No editor-store field: the replica is the store.
   If received `layer` ops need smoothing for this rtype, that goes in
   `previewSmoother.ts`.
10. **Writes** — a `mesh/<name>Writes.ts` module over the `mesh/docs.ts`
   primitives (`setField`, `patchDoc`, `createDoc`, `putDoc`, `removeDoc`), rather than
   REST calls, so the write is authored by the tab and lands on its undo stack.
   Bound form controls use `useMeshField`.

### Three constraints on the doc shape

- **A list of things is a keyed map, never an array.** An array field is ONE
  path, so two peers editing different elements write the same path and LWW
  throws one edit away whole. Key by id and each element is its own path
  (`lanes.<laneId>.keyframes.<kfId>`). See `@vspark/shared/idMap` for the read
  helpers and the two consequences: a deleted element is present as `null`
  (`set` writes a key, it cannot remove one), and a map has no order, so order
  must come from the data (`t`) or a field (a fractional index). Persistence
  writes rows for the live elements only, so tombstones never reach SQLite.
- **Ids are globally unique across rtypes.** The mesh refuses a document whose id
  another type uses (`id-in-use`), so a doc must not reuse its parent's id. `clip_playback` has an id of its own
  (`pb:<clipId>`), precisely for this.
- **Only the model class (`packages/shared/src/models/`) changes in
  shared.** `SyncEnvelope.rtype` is a free-form string; there is no rtype union
  or zod schema to extend. Nor is `backend/src/sync/containmentIndex.ts` a
  registration point — that index serves the legacy object-share code; the mesh has its own
  tree.

### Gate it

Add a backend test asserting `getMeshCollection('<rtype>')` is defined after
init, that a committed write reaches SQLite, and that the containment parent is
what you intended — see `packages/backend/test/mesh.clipPlayback.test.ts`. Those
three catch every wiring break above; behaviour tests do not.

## Runtime state: the `runtime` channel

Graph-driven param overrides, published data fields and server status are
**state**, not events, and they never touch SQLite. They live on vspark's
`RUNTIME` channel (reliable, sent to late joiners, no ack; collections opened
in `packages/backend/src/mesh/runtime.ts` and `mesh/status.ts`).

vspark declares two channels in `packages/shared/src/models/channels.ts`. Use the
constants, not the names:

- **`RUNTIME`** (named `live_state` on the wire) is the mesh's `runtime` type with
  `endsWithWriter: false`: a value stays when the link to its writer drops, so a
  mounted scene keeps its overrides while its author is offline. Temporary until
  V5, which decides how long this state should live.
- **`STREAM`** (`stream`) is a lossy `preview` type for frames, used by
  `node_stream`. It is not signed and not validated (`signed: false`,
  `validated: false`), because a check per frame costs too much on slow machines.
  Its values are only as trustworthy as the servers they pass through.

In the tables of these docs "`runtime` channel" means `RUNTIME`. Two properties of
it are load-bearing:

- **kept for late joiners** — a tab that connects an hour later must see the current
  override, so the subscription snapshot carries it. This is what replaced the
  hand-rolled `runtime_override_snapshot` / `data_channel_snapshot` messages
  that were replayed per WS connect.
- **no `ack`** — only acked writes are logged for undo, so an unacked channel
  keeps a graph firing overrides at frame rate off the authoring tab's undo
  stack.

Collections on it, parented to the entity they describe (where there is one) so
existing scene-subtree grants route them cross-type:

| rtype              | key                                                           | notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runtime_override` | `${targetKind}:${targetId}:${paramPath}`                      | one document per overridden path, so two graphs overriding different params of one node cannot clobber each other; a clear is a `remove`                                                                                                                                                                                                                                                                                                                                                                      |
| `data_field`       | `${scope}:${field}`                                           | one document per published field, which is what makes `set`'s merge structural; hangs off the entity it is scoped to (`scope`, `scopeKind`). Scope `''` is global and hangs off the home of the publishing server, and so does a project's. A field scoped to another home's entity (a mounted node or layer) is a writer-tree patch `~${writer}:${scope}:${field}` under the writer's home (see [Runtime patches in the writer's tree](#runtime-patches-in-the-writers-tree)) |
| `server_status`    | `${kind}:${key}`                                              | server-authored status (`mesh/status.ts`), see below                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `runtime_variable` | `rvar:${projectId}:${scope}:${name}` (scope/name URI-encoded) | short-lived graph variables (`mesh/variables.ts`); the persistent ones are the committed `variable` collection. Hangs off its project — variables are project-wide. See [variables.md](variables.md)                                                                                                                                                                                                                                                                                                          |
| `plugin`           | `${serverPeerId}:${pluginId}`                                 | a loaded plugin (server-written, runtime): status, locales, help, providers. Own tabs read it. Hangs off the server's home. See [plugins.md](plugins.md)                                                                                                                                                                                                                                                                                                                                           |
| `plugin_name`      | `pn:${serverPeerId}:${pluginId}` (`pluginNameId`)             | a loaded plugin's localized names only (server-written, runtime, next to its `plugin` document): what peers we share content with read. Hangs off the server's home directly                                                                                                                                                                                                                                                                                                                       |
| `plugin_catalog`   | plugin id                                                     | Settings → Plugins tab rows (server-written, runtime); commands are `plugin_command` requests to a mailbox. Both are in the server's home                                                                                                                                                                                                                                                                                                                        |

Tabs read them and only the server writes them, except `runtime_variable`, which tabs
write too (`TAB_RIGHTS`, see [Grants](#grants)).

**Server status** (`packages/backend/src/mesh/status.ts`) replaces the
`vmc_status`, `vmc_tracking_state`, `obs_connection_status`,
`output_window_status` and `overlive_account_status` WS messages and their
per-producer "send current state to each new client" handlers. Kinds:
`tracking` (mocap receivers — VMC, iFacialMocap, MediaPipe — keyed by behavior
id; also a lipsync behavior's server-side PipeWire capture, see
[lipsync.md](lipsync.md#capture-status)), `capabilities` (key `main`: what this
server can do, published once at boot — currently `pipewireLipsync`; read with
`useServerCapabilities` in `mesh/runtime.ts`), `obs_connection`,
`overlive_account`, `output_window` (key `main`), `emotion` (an Emotion Detection
behavior, keyed by behavior id: capture state, fit report, live strengths; released in
v0.18.0, see [emotion-detection.md](emotion-detection.md#status-server_status-kind-emotion)).
Producers call `publishStatus(kind, key, fields, of?)` (merges into the existing
doc) or `publishTracking({ behaviorId, ... })`, and `clearStatus(kind, key)` to
drop one. A status about a document (`of`) is created under it: it is visible wherever that document is, and
goes when the document is removed. All of these no-op before the mesh is up. The frontend reads
them straight from the replica: `useServerStatus` / `useServerStatuses` in
`mesh/runtime.ts`, `useTrackingStatuses` in `mesh/behaviorReads.ts`.

**One-shot sound cues are the counter-example.** They are events, so they are
mailbox messages ([Commands and messages](#commands-and-messages-mailboxes)), not
documents. Keeping them would replay every past cue to each new tab. _(Media
commands used to be this example as `media_control` events; playback is now a
`media_playback` document, see [media.md](media.md#shared-media-playback).)_

## Write outcomes are visible

A committed write is optimistic — the value is in the replica and on screen
before the deciding peer has agreed to it — and a refusal makes the peer restore
the pre-write state. So a rejected edit reads as a field reverting on its own,
which is indistinguishable from a bug.

`frontend/src/mesh/writeFeedback.ts` is the one place an outcome becomes a
message. One observer on the tab's peer, `observeOutcomes(peer)` (registered in
`mesh/peer.ts`, on the mesh's `peer.onOutcome`), hears of every write of this tab
that doesn't stand, undo and redo included. A new write needs no wiring to be reported.

- **Reported:** `rejected` (refused, with the reason if there is one) and `reverted`
  (its home never answered). `corrected` is not: the home changed the value and the
  document shows it. An accepted write says nothing.
- **One notice per action.** Outcomes that arrive together and ended the same way
  (status, reason, undo / redo) become one toast. It names the kind of document if
  there was only one kind (`misc:write.subject.<rtype>`), otherwise "the change".
- **Callers that need the result** ask `stands(outcome)` or `await allStand(acks)`;
  both are false for `rejected` and `reverted`, and neither shows anything. A helper that
  throws then throws a `ReportedError`, which the UI's `notifyError` skips, so the
  caller's `catch` raises no second toast
  ([frontend.md § Error and notice feedback](frontend.md#error-and-notice-feedback--libnotifyts)).
- **Writes the user didn't ask for** pass the mesh's `quiet: true` write option, and the
  observer isn't told about them. Example: `commitEnded` in `playbackWrites.ts` (a clip
  reaching its end, written by every tab), as opposed to `commitStop` (the stop button).

A preview write waits for no home's decision, so it normally ends `unguarded`, which is
not reported. The mesh does refuse one on the spot when the tab has no right to write
there (`denied`); that is reported like any other refusal.

Tests: `packages/frontend/test/writeFeedback.test.ts`.

## Integration history

**Completed (through collab live-ops migration)** — kept as a record; the
sections above describe the current state:

- Core package, React hooks, transports (WS pair, tab↔tab `WebRtcTransport`);
  since bdb36784 consumed as the published `@fennsorenn/*` packages.
- Backend hydration + persistence (generic `onCommitted` taps).
- **Collab-scene live ops + reconcile:** mesh grant on the scene subtree,
  snapshot-on-subscribe replaces reconcile.
- **Legacy bridge:** sync.document ↔ mesh replica mirror
  (`packages/backend/src/mesh/index.ts`) with an echo guard: the bridge skips
  applying a write that originated from the mesh (`origin === peerId`).
- **ServerMeshTransport:** mesh over legacy WebRTC channels namespaced `_mesh2`
  (`packages/backend/src/mesh/serverMeshTransport.ts`).
- **Tombstone persistence:** `mesh_tombstones` table (migration 032), HLC
  storage, 30-day prune.
- **Object-share document plane (step D):** `packages/backend/src/mesh/shares.ts`
  mirrored share grants into the mesh grant store (until V4 of mesh 0.4); `frontend/src/sync/meshProjection.ts`
  feeds the `sharedProjection` store from the mesh `scene_node` collection.
  See [plans/mesh-sync-refactor.md §9](../plans/mesh-sync-refactor.md).
- **Collab live streams:** `packages/backend/src/mesh/streams.ts` — `node_stream`
  pure-stream collection (no retained channel; lossy `preview` channel keyed by
  node id) for pose/blendshape/IK/drag-preview frames on collab-scene nodes.
  Object-share streams stay on legacy `_share_stream`.
- **REST write-through:** the mutation routes call `collection.set` /
  `collection.remove`; the `onCommitted` tap persists via the resource registry
  and emits `sync.document.upsert/remove` for the backend-internal consumers.
- **Mid-session mesh asset transfer** (`packages/backend/src/mesh/assets.ts`,
  `initMeshAssets()`, inert without multiplayer). COLLAB path: when a foreign
  collab doc arrives with a `filePath` the local server can't resolve, a
  follow-up (queued through `ctx.afterCommit`) fetches the blob and writes the
  node back with the `/uploads/_shared/<hash><ext>` URL. PLACE path: a
  scene_node observer watches placed-projection docs and broadcasts
  `mp_shared_assets` on `/ws`. Uses the `_blob_meta` / `_blob_meta_ok`
  round-trip (`multiplayer/blobTransfer.ts`) and a content-hash guard
  (`alreadyHaveContent`) so paths stay per-server and content converges.
- **Frontend writes** for every document rtype authored by the tab peer;
  compose-layer drag previews on the `preview` channel.
- **Sibling ordering** of layers, themes, looks and behaviors, kept by the mesh
  ([Sibling order](#sibling-order)).

<a id="remaining"></a>

**Remaining:**

The open work — making the mesh the only client↔server channel (principles
7–9) — is inventoried and ordered in
[plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md); that plan is the
source of truth for what is left. In short: a general per-subscription path
choice and direct links (foundation items F4/F6), unmigrated resources (W1),
high-rate streams on `preview` (W3), remaining commands as mailbox requests (W4,
incl. `server_update`), blobs (W5), the snapshot as the load path (W6) and the
multiplayer legacy protocol (W7, incl. Phase-6 guarded writes and the
advertise/offer flow; phase 5 of the home-tree plan replaced the offer list with
share documents and removed the advertise sending).

Outside that plan:

- The tab pair's second WebRTC connection (legacy `clientMesh`, object-share and
  blob envelopes) goes with W7.
- `projectedNodes` and the projected-node REST writes go with W7.

## Key files

- `@fennsorenn/mesh`, `@fennsorenn/mesh-react`, `@fennsorenn/mesh-transports` —
  external; source and design doc in github.com/fennsorenn/mesh (see the mesh
  doc's Key files).
- `packages/shared/src/models.ts` — vspark's model entry point (`MODELS`,
  `TAB_TYPES`, `HOME_TYPES`, `PROJECT_TYPES`, `SCENE_TREE_TYPES`, `SCENE_PARENTS`, `RUNTIME` / `STREAM`, `COMMAND_TYPES`,
  `commandMailboxId`, `parentOfRow` / `orderOfRow` / `docOfRow` / `rowOfDoc`, `nodeStreamId`, `typedCollection`,
  `remoteRefOf`, the model classes by name); the classes are in
  `packages/shared/src/models/`, listed in `models.autoload.generated.ts`.
- `scripts/autoload.mjs` — writes / checks the generated class lists from the
  `@model` and `@stored` annotations.
- `packages/shared/src/sync.ts` — legacy envelope bus. `legacyMesh.ts` (until W7)
  — helpers mesh 0.4 no longer exports.
- `packages/backend/src/mesh/index.ts` — binding the stored types, hydration,
  persistence, `commitSet`.
- `packages/backend/src/mesh/stored.ts` — `@stored`, `serverModels`, the helpers stored classes share
  (`rowExists`, `getMeshCollection`), and `putDoc`, `putRow`,
  `rowOf`, `placeFromRow`, `projectIdOf`, `sceneRootOf`, `isSceneId`, `sceneOrNode`,
  `parentHasRow`.
- `packages/frontend/src/mesh/tree.ts` — reading where documents sit;
  `mesh/docs.ts` — creating, moving and editing them.
- `packages/shared/src/models/rows.ts` — documents and rows (until V8).
- `packages/backend/src/mesh/commands.ts`, `packages/frontend/src/mesh/commands.ts`
  — `serveCommands` and `requestCommand`.
- `packages/backend/src/multiplayer/identity.ts`, `nodeEd25519.ts` — the mesh's key
  pair and its `node:crypto` signatures.
- `packages/backend/src/mesh/docGuards.ts` — the checks the backend makes on tab
  writes it decides (`ctx.decides`), reading the mesh store (`ctx.store`).
- `packages/backend/src/mesh/tabRights.ts` — `TAB_RIGHTS`, `grantTabs`.
- `packages/backend/src/mesh/grants.ts` — the stored share grants (`StoredGrant`,
  `shareGrants`, `unshareObject`, `refreshShareGrants`, `canAccess`); `collab.ts` — collab
  links and their sound switch; `multiplayer/shares.ts` — object shares for the REST API.
- `packages/backend/src/mesh/shares.ts`, `mounts.ts` — what others share with us, and
  its mounts.
- `packages/backend/src/mesh/streams.ts` — the `node_stream` collection
  (server-to-server only). (The `runtime_control` collection was removed with the
  spawn relay, 2026-12-22; see [spawn.md](spawn.md).)
- `packages/backend/src/mesh/runtime.ts` — the `runtime_override` and
  `data_field` collections, and the sound mailboxes (`soundCueBox`,
  `relayCollaboratorCues`). Registered from `initBackendMesh` so a mesh peer
  cannot exist without them.
- `packages/backend/src/mesh/status.ts` — the `server_status` collection and its
  `publishStatus` / `publishTracking` / `clearStatus` helpers.
- `packages/backend/src/mesh/variables.ts` — the `runtime_variable` collection;
  read/write through `variables/store.ts`.
- `packages/backend/src/auth/clients.ts`, `auth/routes.ts` — tab credentials,
  pairing code, enrollment routes.
- `packages/backend/src/mesh/diskBlobStore.ts` — the backend's disk-backed
  `BlobStore` (see [Blobs](#blobs)).
- `packages/backend/src/mesh/assets.ts` — `initMeshAssets()`: mid-session asset
  fetch for mesh docs with unresolvable file paths.
- `packages/frontend/src/mesh/peer.ts` — frontend peer creation + wiring
  (transports, `maxRedialMs`, token, `RTYPES`), plus `meshUndo` / `meshRedo` /
  `meshBatch` / `meshRecordUndoStep`.
- `packages/frontend/src/mesh/projectScope.ts` — the subscriptions of the open project.
- `packages/frontend/src/mesh/docs.ts` — imperative primitives over the tab's
  collections.
- `packages/frontend/src/mesh/*Reads.ts`, `ownedCounts.ts`, `compose.ts`,
  `nodes.ts`, `runtime.ts` — the per-type read hooks; the replica is the store.
- `packages/frontend/src/mesh/writes.ts`, `layerWrites.ts` and the other
  `*Writes.ts` — tab-authored writes.
- `packages/frontend/src/hooks/useMeshField.ts` — binds one control to one field;
  owns the preview/commit split that makes undo usable.
- `packages/frontend/src/previewSmoother.ts` — received `preview` ops → tweens
  shown through `liveLayers` / `liveNodes`.
- `packages/frontend/src/mesh/staleTab.tsx` — the out-of-date notice.
- `packages/frontend/test/helpers/mesh.ts` — the test peer and `seedEditor`.
- [plans/mesh-sync-refactor.md](../plans/mesh-sync-refactor.md) — original design
  spec (§8). See [Which plan is which](#which-plan-is-which) before reading the
  other plan docs.
