# Mesh structure review — notes and decisions

> Review of 2026-12-29 on `feature/mesh-review-2`, seeded by
> [mesh-structure-review.md](mesh-structure-review.md). Judged against mesh 0.3.0 with
> vspark's class models (dev at 33c2568d). Findings are descriptive; a user decision is
> marked **Decided** (user, date). Evidence from volleyball and rpg_manager is provisional:
> their 0.3 migration is not finished (user, 2026-12-29).

## Summary — the final state of every decision

Several decisions below were refined or reversed later in the same review; the sections
keep that history. This list is the final state (all decided by the user, 2026-12-29/30).
Items marked _open_ are not decided.

**Persistence and declaration**

- Persistence is a storage adapter outside the mesh core; the core states on every change
  what an adapter needs (missing today: a cached document's share, field stamps). Two
  adapters: generic JSON table and typed tables. [Q1](#q1--persistence)
- The model class declares the whole document; collections are typed by it.
  _Open:_ whether the row mapping and `persists` derive from the class.
  [Q2](#q2--one-shape-declaration)
- App annotations sit next to the mesh's on the model class (own metadata key).
  [Wire encoding](#wire-encoding-field-annotations-mount-stamps-2026-12-30)
- Mount time is kept by the mesh as bookkeeping only, never reconciled against.
  [Wire encoding](#wire-encoding-field-annotations-mount-stamps-2026-12-30)

**Tree, ids, order**

- The parent is mesh-managed (`{ rtype, id }` outside app fields), set at create, changed
  by a move, read through accessors (amended by plan decision 107: also `parentOf(doc)` on the object); models declare allowed parent types; parent
  functions go. [One parent field](#one-parent-field-inside-the-mesh-2026-12-30)
- A create without a parent goes under the writer's home (allowed-parent types still
  apply). [Default parent](#default-parent-2026-12-30)
- Sibling order is in the mesh: one fractional order across all children of a parent,
  on by default, off for preview-only types; moves take a position.
  A reorder within one parent needs update on the child.
  [One parent field](#one-parent-field-inside-the-mesh-2026-12-30)
- The containment index keeps id-only keying, enforced with a clear error. Companion
  documents have their own id (derived with a type prefix if one per parent); the parent
  is never read out of the id (`vp:` and `node_stream` change).
  [Q4](#q4--the-containment-index-keys-by-id-alone), [Correction to Q4](#correction-to-q4)
- Removing a document removes its whole subtree on every peer, runtime documents
  included. [Removal](#removal-takes-the-subtree-2026-12-30)

**Models, collections, subscriptions**

- Every declared model is opened at peer creation.
- One collection per model class, base classes included (a view over its own and its
  subclasses' documents); inheritance may be non-abstract; a document's type is the class
  it was created as. vspark: `scene` and `scene_node` become separate types with a shared
  base.
- Subscription units are the lazy units; reads subscribe their unit; standing scopes for
  what a peer always holds; heuristic splitting later. Types in subscriptions are exact.
  [Opening, subscribing](#opening-subscribing-and-collections-per-class-2026-12-30)

**Grants**

- A tab is a peer its server sends a strong grant to; no static grants, no implicit
  access. [Q3](#q3--tab-rights)
- Grants are built-in documents on the issuing side (mirror of `share`): writing one
  issues, changes or revokes the grant; visibility by the type filter like any document.
- Types in a grant are exact (no "all" grant, a base class does not cover subclasses);
  a helper builds a full list. Several grants per root, with different rights
  (secrets: write-only, to be verified). [Grants](#grants-as-documents-2026-12-30)

**Channels, layers, previews**

- A channel is a layer of the document; layers are a mesh feature (patches on the
  document, one per channel), with the effective value, the layer stack and custom
  resolvers readable.
- A channel declaration has a type (a template) and overrides: precedence (declaration
  order, optional priority), reliability, persistence, what clears it, lifetime, rights
  per channel in grants, stamps per (channel, path). Local channels are never sent
  (clip values, local divergence from a patch document).
  A per-channel lifetime flag; the standard `runtime` type drops a writer's values when
  its link drops. Grant rights can be limited to named channels.
  [Layers](#layers-are-a-mesh-feature-2026-12-30)
- Variables become one committed document plus a runtime layer.
- Keys are removed by a sentinel or an explicit method (`undefined` is not a remove);
  dots in paths are escaped by a helper. [Paths](#paths-key-removal-and-layers-2026-12-30)
- Previews end by an explicit cancel, by their origin's link dropping, and by a generous
  timeout. [Ending previews](#ending-previews-2026-12-30)
- A pathless preview is flattened to fields. [Smaller points](#smaller-points-from-the-store-test)
- Graph output on mounted content is shared truth; divergence is explicit (now via a
  local channel). [Q5](#q5--shared-truth-and-state-that-diverges)
- A graph's `enabled` is its home's state; other peers keep their own record, default off;
  the creator turns it on at creation. [Graph activation](#graph-activation-per-peer)

**Messages, streams, wire**

- Messages go to explicit mailboxes (one message type, own id and place in the tree);
  every subscriber gets every message; delivery follows channel settings (reliable: kept
  with a timeout, which may be unlimited; per-subscriber position); the mailbox's home
  hosts the queue. [Mailboxes](#messages-go-to-mailboxes-2026-12-30)
- Streams are state: a document with a lossy unpersisted layer and no committed base.
- The transport negotiates binary shapes (convex hull, JSON as the floor), with optional
  precision and mode annotations; key order is dropped unless flagged; relays forward
  without unpacking. [Wire encoding](#wire-encoding-field-annotations-mount-stamps-2026-12-30)
- Blob lifetime follows persisted references; otherwise a TTL.
  [Blobs](#blob-lifetime-2026-12-30)

**API**

- `PeerCore` bookkeeping is hidden; tree queries grouped (`peer.tree.*`).
  [Q6](#q6--the-public-surface-of-meshpeer)
- Three tiers: app API at the root, an integration subpath, the rest hidden.
  The sorting of each name is decided during the build; the release is 0.4.
  [Public surface](#public-surface-2026-12-30)
- A peer-wide write-outcome observer, `console.error` by default, `quiet` per write.
  [Write outcomes](#write-outcomes-peer-wide-2026-12-30)
- Writes after an await inside `batch` warn; the undo guard compares per field; a batch
  across two homes is split per home. [Smaller points](#smaller-points-from-the-store-test)

## Step 1 — the store test

The question per task: what must app code know beyond "put a document in, bind a field,
declare once"?

### Adding a document type

The recipe in [modules/mesh.md](../modules/mesh.md#extending-adding-a-new-synced-rtype) has
nine steps over three packages. Three of them are mesh declarations (model class,
`TAB_MODELS`, `MODELS_VERSION`); the rest are vspark's persistence and UI conventions.

- A document's shape is stated three to four times: the SQL migration, the row ⇄ DTO
  mapping in `backend/src/sync/resources.ts`, the shared TypeScript type, and the model
  class. The model class declares only routing fields (ids, parents, clock fields: about
  100 `@field`s over 41 models), not the document type.
- `persists` is written in 22 stored classes, in two forms: `homeHere(rtype, id)` (11×,
  restates the cache rule) and `rowExists(parentTable, parentId)` (restates the declared
  parent).
- Tab rights per type (`@stored({ clients })`) become grants issued in app code
  (`grantTabs` in `backend/src/mesh/index.ts`).
- Two misses fail silently: a type registered on one peer only (the write reverts after
  about 4 s), and a type missing from `TAB_MODELS` (the collection stays empty).

### Writing and reading

Close to the vision: `frontend/src/mesh/docs.ts` is a thin layer (`setField`, `patchDoc`,
`createDoc`, `removeDoc`, `previewField`), and reads use the generic mesh-react hooks.
What leaks in are shape rules:

- Ids are unique across all rtypes, because the containment index keys by id alone
  (`clip_playback` carries its own id plus `clipId`; the project-wide sound cue became
  `sc:<projectId>`).
- Lists are keyed maps, not arrays (LWW per path).
- A pathless preview is a root overlay that replaces the whole document, so previews are
  written one field at a time.
- A subtree delete must remove descendants explicitly (`removeTree`), or they get no
  tombstone and no undo entry.

### Undo

- Batch membership is bound when a write is issued; awaiting an ack inside a batch splits
  the undo step.
- An `undo: false` write on a document with a fresh undo entry makes that undo a silent
  no-op (guarded undo compares the whole document).
- A write that goes over REST is authored by the server and cannot be undone from the tab.

### Sharing and mounting

Close to the vision: the author issues one grant with an `offer`
(`backend/src/mesh/collab.ts`), the receiver creates a mount document
(`commitSceneMount`, `frontend/src/mesh/writes.ts`), and the mesh subscribes and caches.
What leaks is on the receiving server's persistence: cached documents go to `mesh_cache`
(`cacheShareOf`), caches hydrate after every binding (`hydrateCaches`), and cached removes
keep no lasting tombstone. A batch across two homes is refused whole (`cross-home`;
splitting it is open question Q2 of the home-tree plan).

### Runtime values

The area with the most mechanics in app code: ids that encode scope
(`~<writer>:<scope>:<field>`, `rvar:…`, `pn:…`, `__spawn:…`), writer-tree patches with a
`home` field and an `either(homeOf('home'), …)` parent, the precedence merge of patches
over the author's document in the app (`fieldsOfScope`, `frontend/src/mesh/runtime.ts`),
and patch cleanup by the owning managers.

### Files and streams

Blobs are store-like (a `BlobRef` in a document, access derived from referencing
documents). `node_stream` has no parent, the one exception in the tree. Legacy paths
remain until mesh-sole-channel W7: `/uploads`, `clientMesh`, `_blob_*`, REST writes for
projected remote nodes.

### Cross-cutting

- **Persistence is app code, written twice.** vspark's persistence tap (`onCommitted` in
  `bindCollection`, `backend/src/mesh/index.ts`, about 150 lines) and rpg_manager's
  `EntityPersistence` (`apps/server/src/mesh/persistence.ts`, 190 lines) solve the same
  problems: the document with its stamps, tombstones with ancestors, a set written whole
  (SQLite savepoint in vspark, a queue after commit in rpg_manager), own versus cached
  documents, hydration or loading on demand.
- `MeshPeer` has 46 public methods; about 20 are unused by vspark and look internal
  (`indexUpsert`, `noteRemoved`, `localWrite`, `placeByParent`, `notifyLater`, …).
- Stale comment: the undo section of `frontend/src/mesh/peer.ts` still speaks of a REST
  fallback and of canUndo staying false.

## Structural questions

### Q1 — persistence

**Decided** (user, 2026-12-29): there is a storage adapter, but it is not part of the mesh
core.

Notes for the follow-up (descriptive, not decided):

- Both apps already persist from outside the core through public hooks (`onCommitted`,
  `commitSet`, `put` / `putTombstone`, the loader), so a separate package fits the way
  transports are split out (`mesh-transports`).
- `AppliedChange` already carries most of what an adapter needs: `cached`, `dropped`,
  `tombstoneCleared`, `ancestors`, `v`, `hydrate`. Missing are the share a cached
  document belongs to and its field stamps, which both apps read off the replica
  (`cacheShareOf`; `col.replica.newestStamp`).
- The two apps store differently: vspark has one typed table per rtype with a row mapping
  each, rpg_manager one generic JSON table.

**Decided** (user, 2026-12-29), follow-ups:

- The core states on every change what an adapter needs, so an adapter never reads the
  replica or works facts out itself. Missing today: the share a cached document belongs
  to, and its field stamps.
- Both storage shapes, as separate adapters: a generic JSON table (rpg_manager's shape)
  and typed tables with a mapping per rtype (vspark's shape).

Suggested, not decided: one package (e.g. `mesh-storage`) holding the shared rules —
own versus cached, tombstones with ancestors, a set written whole, hydration versus
loading on demand — with the two adapters as subpaths, as `mesh-transports` does. The
shared part would serve two write modes: synchronous inside the set (vspark: a refused
set rolls its rows back, nothing is lost on a crash) and asynchronous after the set is in
(rpg_manager: the ack goes out first, a crash in between loses the write, accepted there
for v1).

### Q2 — one shape declaration

Today a vspark document type is described twice in TypeScript, and nothing ties the two
together. Example `scene_node`: the model class `SceneNodeModel`
(`shared/src/models/scene.ts`) gives the mesh its rules (rtype, channels, `parent`,
`mountOf`) and declares 5 of the document's 12 fields; its rules take an untyped `Dto`.
The doc type `StageObject` (`shared/src/types/scene.ts`) has all 12 fields with their
types; the mesh never sees it, and app code attaches it per call site
(`collectionOf<StageObject>('scene_node')`). A renamed field compiles and leaves the parent
rule reading the old name; a wrong generic compiles too.

**Decided** (user, 2026-12-29): the model class declares the whole document, and the doc
type comes from it (collections typed by the class, no per-call-site generic). Deep
shapes (`Component`, `properties`) can stay `json` fields with a TypeScript type.

Open: whether the row mapping (`sync/resources.ts`) and `persists` are derived from the
model class. Some documents span several tables (a track clip: clips, lanes, keyframes,
events), so a derived mapping needs storage hints for nested maps, or such types keep a
hand-written mapping.

### Q3 — tab rights

About 15 standing grants in vspark have one shape: the server grants its own id (which
covers its tabs) `rights` on `types`, rooted at its home (`status.ts`, `spawns.ts`,
`obsCommands.ts`, `runtime.ts`, `audio_output/manager.ts`, …; stored types through
`@stored({ clients })` and `grantTabsForBindings`). Grants between servers (collab
scenes, object shares, plugin names per contact) are sent when a user shares, and were
never in question. rpg_manager computes each tab's grants from the account's role and
per entity (`apps/server/src/mesh/grants.ts`).

**Decided** (user, 2026-12-29): a tab is just a peer its server sends a strong grant to.
No static grant declarations in the mesh, and no implicit access for a server's own tabs:
every grant is the app's decision to send one.

Consequence (inferred): what is left is vspark tidy-up, not a mesh change — the ~15
call sites can collapse into one place that issues the tab grants (at start, or when a
tab connects).

### Q4 — the containment index keys by id alone

The peer's `ContainmentIndex` keys documents by id, although parent references carry
`{ rtype, id }` and the replica keys by (rtype, id). Consequences in 0.3.0: the
unique-id rule for apps (`clip_playback` has its own id plus `clipId`; the project-wide
sound cue is `sc:<projectId>`); a "companion" rule in `indexUpsert` and a "same id,
other type: left alone" rule in `placeByParent`, both silent; and `node_stream` without a
parent.

`node_stream` (`backend/src/mesh/streams.ts`) carries live pose, blendshape and IK frames
of collab-scene nodes between servers, on the `preview` channel. A frame's id is its
node's id, so it borrows the node's index entry for routing; a parent of its own would
collide with the node's entry. The receiving server hands frames to its tabs over `/ws`
(a mesh-sole-channel W7 gap); object shares use the legacy `_share_stream` path.

**Decided** (user, 2026-12-30): keep id-only keying, and make it enforced — the mesh
refuses a document whose id another rtype already uses, with a clear error, instead of
leaving it alone silently. In vspark, `node_stream` gets its own id (e.g.
`stream:<nodeId>`) with its node as parent, which removes the exception and the
companion rule. Keying by (rtype, id) was set aside: a breaking change for the three
cases above, all of which are handled.

Noted for Q5: whether live streams deserve their own mesh concept rather than a document
rewritten many times a second on a lossy channel.

### Q5 — shared truth, and state that diverges

**Decided** (user, 2026-12-30), the principle behind phase 6 of the home-tree plan,
restated: a document mounted from A aims at one true state across all peers, and B's
cache of it always aims to reflect that shared truth. Live layers sit on top of that
truth and are part of it: a preview, or runtime state on a realtime channel, reaches every
peer, A included (a B tab dragging a model previews at A), and the committed value
follows once the operation is finished, so it can be persisted. If B wants to diverge
locally, it never changes the shared truth: keeping diverging state is the app's
responsibility, for example as a patch document in B's own home. (The phase-6 note "the
author no longer sees a collaborator's patches" was aimed at that diverging state only.)

A local override layer as a mesh concept was offered by the user "if it has enough
value". Assessment (not decided): not yet — today there are two patch kinds (`spawn`,
`data_field`) and one precedence merge (`fieldsOfScope`); revisit with a third real case
of divergence, and tidy the patch handling in vspark into one module meanwhile.

Checked against the principle (descriptive):

- B → A previews on a mounted scene: B's collab grant covers them, but
  `e2e/tests-mp/collab.spec.ts` tests A → B only ("a drag in A's editor previews live in
  B's editor"). The reverse is not verified.
- Phase 6 made every runtime write B makes about A's content a patch in B's home: a spawn
  of a mounted clip, a data field scoped to a mounted node. That is right only where B
  means to diverge.
- A runtime override on a mounted real node is refused (`_resolveSceneId` reads SQLite,
  where mounted nodes have no rows; [runtime-overrides.md](../modules/runtime-overrides.md)).

**Decided** (user, 2026-12-30): what a graph running on B writes about content mounted
from A is shared truth by default — a write to A's document tree, decided by A as its
home, seen by every peer. Local divergence (a patch in B's own home) is an explicit choice
for the cases that need it.

Consequences (inferred, for the build): spawns of mounted clips and data fields scoped to
mounted nodes become ordinary runtime documents in A's tree written by B, so most of the
patch machinery goes (`~` ids, the `home` parent with `either(homeOf('home'), …)`, the
precedence merge in `fieldsOfScope`); a runtime override on a mounted real node stops
being refused (the manager must find the target in the store, not in SQLite). A, as the
home, accepts and holds B's runtime writes about its content, at the rate B's graph
fires; runtime writes are unacked, so they reach no undo stack. `MODELS_VERSION` bumps,
since parents change.

Raised (user, 2026-12-30), answered in the next section: whether graphs run on B at all. Most event triggers make sense
on the host; elements a guest adds would mostly make sense to run on B. Idea: the active
state is tracked per peer and defaults to on for the author only. See "Graph activation
per peer" below.

### Graph activation per peer

What the code does today (inferred from the code, not tested end to end): graphs and
behaviors of mounted content run only at their home. Behavior managers run behaviors of
the server's own active projects (`projects/activeSql.ts`), and logic graphs start from
the persistence tap's `onSaved`, which does not run for cached documents. B runs only its
own graphs (project logic, own scenes, actions); the patches above come from those. An
element B creates inside A's scene with the collab grant is a document of A's tree, so it
runs at A.

Object shares and scene shares already use one mechanism: an object share is a grant with
`offer: { kind: 'object' }`, and the placed `remote_object` node is a mount document
(`backend/src/mesh/shares.ts`). A shared object stays a document of its owner's home, so
its owner runs its behaviors (a guest's VMC avatar runs where its mocap arrives). Streams,
asset transfer and the Phase-6 REST writes are still on the legacy `_share_*` protocol
(mesh-sole-channel W7).

Whether a peer runs a graph is diverging local state in the sense of Q5: each peer's own
choice, kept in its own home, not a field of the shared graph (inferred; no mesh change
needed).

**Decided** (user, 2026-12-30):

- Two peers may both run the same graph. Users set that up deliberately, so it is not
  treated as redundant: a sub alert on A and on B listen to different default Twitch
  accounts, and a sub to either channel triggers the same alert.
- Sharing only an avatar (an object share) and sharing a full scene stay separate user
  actions.

**Decided** (user, 2026-12-30): a graph is active, by default, only on the peer that
created it. No author is stored for this: the creating peer sets its own activation state
on creation (a record in its own home); a peer without a record has it off.

**Decided** (user, 2026-12-30), refining the above: graphs already have an active state
(`enabled` on `logic`, actions and behaviors, fields of the shared document). Existing
graphs keep it, and keep it when shared; a peer B defaults them to off. An element whose
creator has left runs nowhere: graphs mostly depend on their local environment (accounts,
ports, devices), so turning it on at A by default would be wrong.

How that reads in the model (inferred, for the build):

- The document's `enabled` is the home's own activation state. Any other peer keeps its
  own state in its own home, off without a record.
- A graph a guest creates inside A's scene is written with `enabled: false` (A does not
  run it) plus an "on" record in the guest's home.
- The UI toggle on a peer that is not the home writes that peer's own record, never the
  document's `enabled` (which is shared truth and would switch the graph at A).
- Every path that creates an element sets the state: create, duplicate, paste, project
  import, undo of a delete.

### Q6 — the public surface of `MeshPeer`

`MeshPeer` has 46 public methods. About 20 are used by the apps (`collection`, `batch`,
`subscribe`, `request`, `removeTree`, `undo` / `redo`, `afterCommit`, `isOwnHome`,
`status`, …). The rest come from `PeerCore`, the internal interface collections reach
the peer through (`collection.ts`, not exported), which `MeshPeer` implements with public
methods, and from API no app needs yet (clock helpers, `canUndo` / `canRedo` /
`clearUndoHistory`, `homeId`). Two methods are marked `@internal`.

The `PeerCore` methods are of two kinds:

- Bookkeeping that changes the peer's state (9): `indexUpsert`, `indexRemove`,
  `placeByParent`, `noteTouched`, `noteRemoved`, `noteMount`, `notifyLater`,
  `localWrite`, `removedChainOf`. An app calling one would corrupt the index or the
  subscription state.
- Queries an app may reasonably ask: `childrenIds`, `subtreeIds`, `parentIdOf`,
  `isDescendant` (the tree; vspark uses `parentIdOf` and `isDescendant`, and
  `Collection.descendants` also exists), `isOwnHome`, `deciderFor`, `reachable`,
  `connected`.

**Decided** (user, 2026-12-30): hide the bookkeeping methods (not breaking; no app calls
them), and keep the queries public, grouped so they read as API (e.g. `peer.tree.children`,
`peer.tree.parentOf`, `peer.decider`), with `Collection.descendants` either kept as a
shortcut or folded in. Grouping renames methods vspark uses, so it goes into the next
breaking release.


## Smaller points from the store test

**Decided** (user, 2026-12-30):

- **Writes after an await inside a batch.** Batch membership stays bound when a write is
  issued, and the mesh warns clearly when a write follows an await inside `batch()`.
  How it can tell (inferred, for the build): `batch(fn)` sees `fn` return a promise, and
  warns about it, and about writes issued before that promise settles.
- **The undo guard compares per field.** Guarded undo compares only the paths the undo
  entry wrote: a later write to other fields (an `undo: false` fill-in, a collaborator's
  edit elsewhere) no longer cancels it; a write to the same field still does. This
  removes the sharp edge documented under Undo / redo in
  [modules/mesh.md](../modules/mesh.md#undo--redo-per-peer) and the reason the
  VMC / iFacialMocap kinds carry the mapper defaults in `defaultConfig` (that workaround
  can stay).
- **A pathless preview is flattened to fields.** The mesh splits it into one overlay per
  leaf field, so it never hides fields it did not touch. A type whose whole document is
  the unit can declare that (vspark's `node_stream`).
- **A batch across two homes is split per home.** The mesh sends one set per home, each
  decided all or nothing by that home, and the batch stays one undo step locally.
  Consequence (inferred): a refusal by one home does not take back the other home's part,
  so the action can end half applied; the refusal is reported as for any write. This
  answers open question Q2 of phase 3 of the home-tree plan.

## Step 2 — concept inventory (2026-12-30)

Two read-only inventories, one of the mesh library (0.3.0, `~/projects/mesh-wt/lazy-types`)
and one of vspark's glue, each concept classified (core / declaration / leak / special
case / legacy). Below are the findings not already covered by a decision above. Items
marked _verified_ were checked against the code by the reviewing session; the rest are the
inventories' reading and unverified.

### Correction to Q4

The id prefixes chosen because the containment index keys by id alone are more than the
three cases Q4 was decided on: `pb:` (`shared/src/clipPlayback.ts`), `var:` / `rvar:`
(`shared/src/variables.ts`), `sc:`, `pn:`, plus `vp:` (presence, which also encodes the
parent) and `node_stream` (_verified_ for `pb:`, `var:` / `rvar:`). Raised again with the
user.

**Decided** (user, 2026-12-30): Q4 stands. Sharing an id with what is really the
document's parent is an antipattern; such documents get their own id. Stated as a rule
for document types:

- A companion document has its own id and never borrows its parent's.
- One that exists once per parent derives its id from the parent with a type prefix
  (`pb:<clipId>`), so two peers creating it at once write one document (the reason
  given in `shared/src/clipPlayback.ts`).
- The parent is always a field, never read back out of the id.

Against that rule (inferred): `pb:`, `sc:`, `pn:` and `var:` / `rvar:` already follow it
(the variable living in two collections is the one-retained-channel limit, a separate
item); `node_stream` borrows its node's id (fix decided under Q4); `vp:` derives its
parent from its id (`viewerPresenceHome`, `shared/src/models/output.ts`) and gets the
page's home in a field instead.

### Mesh library

- **Subscribing is separate from collections.** A collection never subscribed stays empty
  with no error; subscriptions name their types; there is no subscription hook in
  mesh-react. vspark subscribes server-wide per type and filters by project in every read
  hook, so a tab holds every project.
- **Declared models are not opened automatically.** An op for a type with no open
  collection is dropped without an ack (`peer.ts:3415`, _verified_), so the writer
  reverts after the timeout; the tab's home grant covers only the types open at that
  moment.
- **Previews have no cancel and no cleanup when their author goes.** `dropOverlays` runs
  only for stream collections (`collection.ts:546`, _verified_); an abandoned gesture's
  overlay stays on receivers until a commit to that path.
- **No global rejection observer.** Refusals reach the user only when writes go through
  vspark's `docs.ts` helpers; a bare `col.set` loses them.
- **Path and delete semantics.** A key cannot be deleted (`set` writes `null`), a path
  cannot contain a dot, and a collection allows one retained channel. vspark's designs
  follow from these: one `runtime_override` document per path, one `data_field` per field,
  a variable in two collections (`variable` and `runtime_variable`), null entries in
  `idMap`.
- **`removeTree` skips runtime documents**, so their cleanup is app code (`clearStatusOf`,
  `clearAllForTarget`, managers).
- **Grants are not persisted by the mesh.** vspark re-issues collab grants from
  `collab_scenes` at boot, mirrors the legacy `grants` table as `share:` grants (collab
  scenes mirrored twice), and refcounts plugin-name grants by hand.
- **Blob lifetime.** A blob put without `ttlMs` lives 10 minutes in the uploader's store
  (`DEFAULT_BLOB_TTL_MS`, `blobs.ts:59`, _verified_); no pinning by reference was found
  in `blobs.ts`. Whether vspark's disk store honours the TTL is not checked.
- **Public surface beyond Q6.** Also exported: `Replica`, `ContainmentIndex` (with schema
  fields the mesh no longer uses), the grant predicates, legacy clock helpers
  (`TemporalAnchor`, `estimateClockOffset`, …), `makeKey` / `parseKey`, the wire message
  types, `modelOf`, `UndoEntry`. The bindings read `Collection.replica.raw` for "committed
  value without overlays", for want of a public committed read.
- **Duplicates.** `ctx.afterCommit` and `peer.afterCommit`; `peer.store()` beside
  collections; channels declarable three ways; `useCanWrite` and `useMeshCanWrite`.
- **Write outcomes and reasons.** Five statuses (`acked`, `corrected`, `rejected`,
  `reverted`, `unguarded`) and untyped reason strings.

### vspark glue

- **Own documents lose their stamps on restart.** Hydration stamps each own row with one
  whole-document HLC from its `updated_at` column, in seconds, and no path stamps
  (`backend/src/mesh/index.ts:610-633`, _verified_); cached documents keep both in
  `mesh_cache`. Input for the storage adapter.
- **Opening ceremony.** About 14 backend modules hold a collection in a module singleton
  with `init*` / `reset*`; hand lists `TAB_MODELS`, `SCENE_TREE_TYPES` (a grant must list
  every type of the subtree) and `MODELS_VERSION`.
- **A `home` field stamped on server-written documents** so their parent resolves
  (status, plugin, catalog, commands, data fields, project). Idea from the inventory: the
  mesh defaults a document's parent to its writer's home.
- **Commands.** Six request types with the same boilerplate on both sides (server:
  collection, grant, `observe('**')` on `change.request`, reply; client: id scheme,
  `home` and `to` set to the server, timeout, status mapping).
- **Preview rendering.** `liveNodes` / `liveLayers` (a second store for preview values),
  `previewSmoother` (401 lines, nodes and layers only), skip filters and the 33 ms
  throttle exist to keep list readers from re-rendering per preview op.
- **Mount resolution in app code**, on both sides (`contentRootOf`, `sceneContentRoot`,
  the walks in `backend/src/mesh/mounts.ts`), and the mount document built in two places
  (`createSceneMount`, `commitSceneMount`).
- **Legacy (W7).** `SyncHub` still broadcasts committed document ops to tabs over `/ws`,
  which `useWsSync` ignores (inferred); placed-object projection (~950 lines in
  `frontend/src/sync`); `clientMesh.ts`; `_blob_*`; `ServerMeshTransport` (`_mesh2`).

### Stale docs found

`backend/src/mesh/index.ts` header ("parallel-run scaffold", "five document rtypes");
`backend/src/sync/resources.ts` header ("Phase 1: the five CRUD document types");
`frontend/src/mesh/peer.ts` undo comments and `writeFeedback.ts` `reportFailed` (REST
fallback); `dev-notes/modules/mesh.md` "Structural writes" (names `commitDocDelete`, now
`removeDoc`) and the `tx` section (cross-home splitting now decided); mesh library
`dev-notes/modules/mesh.md` § Observation says `onCommitted` sees remote-origin changes
only, while it runs for local ones too.

## Wire encoding, field annotations, mount stamps (2026-12-30)

Measured (synthetic values in the mesh's op envelope, not the running app): a 55-bone pose
frame is 5.5 KB as JSON, ~1.8 KB with keys sent once and float64 values, 0.9 KB as
float32; a 52-value blendshape frame 2.3 KB, ~0.44 KB, 0.23 KB. At 60 fps that is about
457 KiB/s per avatar per hop as JSON. Encoding a pose frame costs ~48 µs as JSON, ~2 µs as
a typed array.

**Decided** (user, 2026-12-30):

- **Shapes are negotiated by the transport, not declared by hand.** A peer sends the keys
  of a type's documents once and then values only, until the shape changes. The schema is
  the "convex hull" of all fields seen: a field that drops out for a while does not change
  it (inferred mechanism: a presence bitmap per frame; a new field extends the hull; a
  compaction only for fields long gone). Steady shapes get binary performance; churn
  falls back to JSON, so JSON is the floor.
- **Optional annotations**, never a hand-written schema: a precision annotation (e.g.
  float32), and a mode annotation (JSON or binary).
- **Key order** is dropped in binary mode by default; preserving it is a flag
  (inferred: the hull keeps first-seen order, and with the flag a frame in another order
  counts as a shape change).
- **Relays do not unpack** (raised by the user). Inferred mechanism: schema ids belong to
  the origin (origin, n); a relay forwards frames byte for byte, caches schemas, sends a
  schema to the next hop before the first frame that needs it, and reads only an
  unencoded routing header (rtype, id, channel, origin). It decodes only what it consumes
  itself.
- **App annotations sit next to the mesh's on the model class.** The mesh's decorators are
  standard decorators writing under the mesh's key in `context.metadata` (`model.ts`);
  the app adds its own (e.g. for the runtime-value-layers plan's live, animatable,
  min/max, kinds) under its own key. One declaration per field. (The original note said
  "and the mesh stays free of layer semantics"; superseded, see "Layers are a mesh
  feature".)
- **Mount stamps return as bookkeeping in the mesh.** The mesh keeps when a share was
  mounted, never reconciled against (the old `mounted_at` problem was reconciling against
  it). A storage adapter maps it once there is one; vspark does not persist it until
  then.

To resolve when building (inferred): the schema must not travel on the lossy channel, or
a receiver gets frames it can't decode, so it goes reliably and is re-sent after a
reconnect.

## One parent field, inside the mesh (2026-12-30)

Today each model names its parent its own way (`parentId`, `nodeId`, `ownerNodeId` /
`ownerLayerId`, `home`, `scope`, …) or picks it by a rule (`either(...)`, `scopedTo`,
`homeOf`; 40 parent declarations in `shared/src/models/`); `viewer_presence` reads it
out of its id. rpg_manager uses one generic `parent` field.

**Decided** (user, 2026-12-30): the hierarchy is a core feature the mesh and its grant
system rely on, so the parent field is unified and moved into the mesh's internals, with
accessors kept for the app.

Consequences (inferred, for the build):

- Every document carries a mesh-managed parent `{ rtype, id }` outside the app's fields;
  the app sets it at create and changes it with a move (which needs create at the new
  parent, the existing grant rule), and reads it through accessors (e.g. `parentOf`,
  `children`). Models declare the allowed parent types.
- Parent functions go away (`static parent`, `either`, `scopedTo`, `homeOf`, …): the
  writer names the parent. Declarations become plain data, which removes the reason
  design point 3 of the home-tree plan gave for a hand-bumped `MODELS_VERSION` ("a hash
  can't cover parent functions"): the mesh could hash the declarations.
- vspark reads parent fields directly (about 150 `.parentId`, 50 `.rootSceneNodeId`
  and part of 174 `.nodeId` reads, some of them unrelated); they move to the accessors.
  No mirrored field: that would be two truths.
- Breaking on the wire, in every model and in vspark's tables (the storage adapter maps
  the internal parent to the existing columns); belongs in the breaking release with Q2
  and Q6.

Today three types order siblings, each its own way: `compose_layer` (`orderKey`), `look`
(`order`), both fractional keys via `fracIndex`, and `behavior` (an integer `sort_order`,
migration 002, which concurrent reorders can collide on).

**Decided** (user, 2026-12-30): sibling order moves into the mesh with the parent. One
fractional order across all children of a parent, whatever their type (a per-type list is
the same order filtered, so a mixed order costs nothing extra), on by default for every
type except preview-only ones (`node_stream`-like types, where the key would ride on
every frame).

Consequences (inferred, for the build): a move takes a position (`before` / `after` a
sibling; append is after the last child of any type); the key travels only on create
and move; equal keys tie by id, so a peer that does not hold every sibling can still
assign one; the mesh can rebalance keys that grew from repeated inserts at one spot.
Open: which right a reorder within the same parent needs (update on the child is the
natural one; a move to another parent keeps create at the new parent). Order inside a
document (keyframes, lanes, keyed maps) stays app data unless the mesh gets an ordered
map type.

## Opening, subscribing, and collections per class (2026-12-30)

Today a type's collection is opened by `peer.collection(rtype)`; an op for a declared type
that is not open is dropped without an ack. Opening fetches nothing: data arrives through
`peer.subscribe({ types, root? })` or lazy loading. vspark's tab subscribes server-wide to
every type in `TAB_MODELS` at start and filters by project in its read hooks. `lazy`
(`lazy.ts`) already defines a load unit: a document's nearest lazy ancestor-or-self and the
non-lazy documents below it, down to the next lazy ones; a unit nothing holds
(subscriptions, observers, pending writes, retains) can be unloaded.

**Decided** (user, 2026-12-30):

- **Every declared model is opened when the peer is created.** Opening registers an empty
  collection (checks, channels) and loads no data; the silent drop goes, and tab grants
  no longer depend on which types are open.
- **Subscription units are the lazy units.** Lazy boundaries define the chunks, and
  everything inside one is subscribed as a unit. A read that touches a document subscribes
  its unit; inside a held unit reads are synchronous. Standing scopes cover what a peer
  always holds (a tab's server-level documents). Boundaries are good by default and
  better if tuned: where declared boundaries are too coarse, the mesh may later split
  units by a heuristic (size at the serving peer).
- **One collection per model class, including base classes.** Every document has one
  concrete (leaf) class, which sets its lazy boundary, storage and identity. A base
  class's collection is a view over all documents whose class extends it: one document,
  one replica entry, seen by every collection that contains it. A write can be issued
  through any of them and happens once. Creates name a concrete class.
- **vspark: scenes and scene nodes become separate mesh types** sharing an app base class
  (e.g. `SceneModel` and `SceneNodeModel` extending a stage-object base), so `scene` can
  be a lazy boundary and vspark still reads them as one family through the base
  collection.

Consequences (inferred, for the build):

- ~~Grants and subscriptions may name a base class and then cover every subtype, including
  ones added later.~~ Superseded for grants (see "Grants as documents": types in a grant
  are exact). **Decided** (user, 2026-12-30): subscriptions are exact too, kept
  technically separate from inheritance. Units widen them in practice (a unit brings every
  document inside it, whatever its type); the exact types start to matter once a base
  class's subtype is a lazy boundary (e.g. `scene`), where a subscription that should hold
  scenes names `scene`.
- The class hierarchy is part of the declarations, so it goes into the declaration hash
  and the version check.
- Storage: the typed-tables adapter maps a base class to one table with the concrete
  type as discriminator (vspark keeps `scene_nodes`, told apart by `kind`).
- ~~Base classes are abstract (only leaf classes have documents) — proposed, simplest.~~
  **Decided** (user, 2026-12-30): non-abstract inheritance is allowed. A base class may
  have documents of its own; a document's type is the class it was created as (its
  `rtype`), and a base-class collection shows its own documents plus its subclasses'.
- Changing a document's concrete class (a node into a scene) is a new document; the
  generic `PATCH` on scene nodes would refuse a `kind` change across that line. Not
  verified that nothing relies on such a change.
- What `get()` returns is the composed document; assigning to it writes nothing (as in
  0.3.0). Writes go through `set` / `update`.
- Async remains at the edge of a unit not yet held (e.g. opening another project).

## Paths, key removal and layers (2026-12-30)

Three limits of the core behind vspark workarounds: a key cannot be removed (`set` writes
`null`, so keyed maps keep `null` entries, and runtime overrides are one document per path
so a clear can be a remove); a path cannot contain a dot (data fields are one document per
field because labels may contain dots); a collection allows one retained channel (a
variable lives in `variable` or `runtime_variable`, the writer removes the other copy, and
`useVariable` merges both, `frontend/src/mesh/variables.ts`).

**Decided** (user, 2026-12-30):

- **Removing a key:** a sentinel (e.g. an exported `REMOVE`) usable in `set` and `update`,
  plus an explicit method for removing a key; the programmer picks by preference.
  `undefined` is not a remove (proposed: it throws, so an accidental `undefined` is
  loud). Needed underneath (inferred): an explicit remove marker on the wire (JSON drops
  `undefined`) and a stamped per-path delete marker, so an older concurrent `set` of the
  key cannot bring it back; cleaned up after a while like document tombstones.
- **Dots in paths:** fine as they are; where needed, segments are escaped (e.g. a
  `path(...segments)` helper). vspark's one-document-per-field data fields can stay.
- **One retained channel per collection:** no mesh change; layers cover it. A variable is
  one committed document (its saved value), and a short-lived write is a runtime layer
  over `value`, resolved by the shared layer resolver; after a restart the layer is gone
  and the saved value shows.
- **Layer access:** besides the effective value, readers get the individual layers. The
  resolver module returns a field's layer stack in precedence order; the default resolver
  (top value wins) is one function over it, and a custom resolver can be passed where
  needed; shortcuts for `effective`, `saved` and `isLive`. Example: the properties panel
  shows the persisted value of a field a graph set temporarily, with the "Live" marker
  (already decided in the runtime-value-layers plan). ~~Per that plan, this lives in
  vspark's resolver module, not in the mesh (layers are an app convention)~~ superseded:
  it lives in the mesh (see "Layers are a mesh feature"). It mirrors the mesh's own
  `readDoc` / `committedDoc` split for previews.

For the runtime-value-layers plan (inferred): a short-lived variable that was never saved
is a layer with no base document; the resolver accepts that, the layer being the value.

## Grants as documents (2026-12-30)

Today grants live only in memory and vspark rebuilds them at boot three ways: collab
grants re-issued from `collab_scenes` (`backend/src/mesh/collab.ts`), object shares
mirrored from the old `grants` table as `share:<rowId>` grants (`backend/src/mesh/shares.ts`,
which mirrors collab scenes a second time), and plugin-name grants counted by hand per
contact (`holdPluginNameGrant` / `releasePluginNameGrant`). On the receiving side the mesh
already writes a built-in `share` document per grant.

**Decided** (user, 2026-12-30): grants become built-in documents on the issuing side (a
`grant` document under the issuer's home, the mirror of `share`), so a storage adapter
persists them like any other document and the app lists what it shared by reading them.
The user noted they may differ from regular documents in some behaviours.

Expected differences (inferred, to settle when building):

1. Writing one is issuing: create sends the grant, a change narrows or widens it, a remove
   revokes it (the grantee drops its cache). The check is the issuing rule (grant only
   what you hold, `narrows`), not create rights on the home.
2. Visibility: no special rule (**decided**, user 2026-12-30): the grant's type filter
   decides, so a grant that names the `grant` type delivers grant documents, even to a
   contact; changing one still goes through the issuing rule. A base-class filter cannot
   cover them (they extend no app class).
3. Always in memory on the issuer, loaded before it serves anything; never lazy.
4. Undo: not on the normal undo stack (an undone revoke would re-grant silently), or
   only as an explicit action.
5. Ids stay the issuer's choice (`Grant.id`, unique per issuer); several grants per root
   are required (**decided**, user 2026-12-30), since they may permit different operations.
   An app that wants re-issues to merge derives the id from (grantee, root, purpose).
6. A mesh-owned type, like `share`; the adapter persists it.

The plugin-name count stays app-side, as a rule over grant documents.

**Decided** (user, 2026-12-30), further:

- **No "all" grant.** Grants list their types explicitly (as today: `Grant.types` is
  non-empty, `sync.ts`); the mesh may offer a helper that builds the current full list.
  Reason: a model that later gains a restrictive type must not be covered by an old grant.
- **Several grants per root**, differing in the operations they permit. Example: secrets
  are write-only, even for tabs. `Rights` has separate read / update / create / delete
  flags, so write-without-read can be stated; whether the mesh handles an update by a
  peer that may not read the document is not verified (the decider needs the document,
  the writer may not hold it). Secrets are the test case.

**Decided** (user, 2026-12-30): types in a grant are exact. A grant naming a base class
does not cover its subclasses at all. This replaces the earlier consequence under
"Opening, subscribing, and collections per class" that grants naming a base class cover
every subtype. With non-abstract inheritance (decided below the class section), a grant naming a base
class covers the documents created as that class, nothing more. Base classes stay useful as
collection views; the list helper can expand
a base class to its current concrete types at issue time.

## Ending previews (2026-12-30)

Today a preview is an overlay per (document, path), latest arrival wins, cleared only by a
committed write at or above its path or by removing the document (`replica.ts`). There is
no cancel op and an overlay does not record its origin. vspark's gestures (transform
drag, timeline scrub, layer, clip, logic and playback edits) preview while moving and rely
on the release commit to clear it. A crash or dropped link mid-gesture leaves the overlay
on every peer until the next commit of that field; a cancelled gesture can only end its
preview by committing the old value (an extra write and undo step).

**Decided** (user, 2026-12-30), all three:

- **A. Explicit cancel:** an API (e.g. `col.cancelPreview(id, path?)`) sends a clear on the
  preview channel; every peer drops that overlay.
- **B. Overlays remember their origin;** when the origin's link drops, every peer drops the
  overlays it sent (relays pass "origin gone" on).
- **C. A timeout as a backstop** with a very generous window, in case anything still gets
  stuck. Inferred: a sender holding a preview longer than the window re-sends it, so a
  drag held still does not expire; the window's length is not decided.

Not taken up (inferred option, left out): keeping one overlay per origin so two peers
dragging the same thing do not overwrite each other.

## Write outcomes, peer-wide (2026-12-30)

Today a write's `ack` resolves to `acked | corrected | rejected | reverted | unguarded`
(`collection.ts`); nothing reports a refusal unless the caller does. vspark routes acks by
hand to `watch(ack, subject)` in `frontend/src/mesh/writeFeedback.ts` (about 40 `.ack`
uses); a write path that forgets it drops the refusal silently, which that module's header
gives as its reason to exist.

**Decided** (user, 2026-12-30):

- A peer-wide observer (e.g. `peer.onOutcome(cb)`) is called for every write that does not
  end acked or unguarded, with the outcome and `{ rtype, id, path, op, channel }`.
- A per-write opt-out (e.g. `{ quiet: true }`) for call sites that handle the outcome
  themselves, so they get no duplicate notice.
- `ack` stays for awaiting one write.
- With no observer registered, the default handler logs a `console.error`, so refusals
  surface somewhere even if the app wired nothing (user, 2026-12-30). Inferred: a
  registered observer replaces the default; a `quiet` write logs nothing.

For vspark (inferred): one observer registered at start replaces `watch` and its call
sites.

## Layers are a mesh feature (2026-12-30)

**Decided** (user, 2026-12-30), reversing an earlier decision: layers are a mesh feature,
not an app convention. A layer is not a full document; it is a patch (a version) attached
to the real document, one per layer.

This reverses the constraint recorded in the runtime-value-layers plan (branch
`feature/runtime-layer-plan`, f8c032da, citing `mesh-sync-refactor.md` §8 item 5 and
§8.12): "Layers are an app convention on sub-paths … The mesh package stays free of layer
semantics." That plan needs updating; the earlier notes in this file that relied on it
are marked superseded.

Consequences (inferred): a layer goes with its document (it cannot outlive it), grants,
routing and units apply as they are; the mesh gives the effective value, the layer stack
and custom resolvers; previews look like one more layer (lossy, not persisted, cleared by
the commit), so the preview-ending rules may become layer rules.

Open: how layers are declared (per model or peer-wide, precedence); per layer
reliability, persistence and lifetime (does a runtime layer go with its writer's link?);
whether writing a layer is its own right in a grant; stamps per (layer, path).

## Removal takes the subtree (2026-12-30)

Today `removeTree` (`peer.ts`) removes only documents on an acked retained channel and
skips runtime documents ("cleaned up by whoever authored it"), so runtime documents below
a removed node (presence, routes, statuses, `spawn`, `data_field`, …) stay with a parent
that is gone.

**Decided** (user, 2026-12-30): runtime documents are real documents with real parents and
are removed with them. Inferred mechanism: removing a document removes its whole subtree
on every peer; committed descendants get stamped removes (undo restores them), runtime
descendants are dropped locally; no rights over the descendants are needed (the home's
decision on the parent counts); a runtime write arriving for a parent already gone is
dropped.

**Decided** (user, 2026-12-30): layers are consolidated with channels and follow the
channel declaration. A channel is a layer of the document. This also ends the
runtime-value-layers plan's "do not model `clip` (or any layer) as a channel", and the
one-retained-channel-per-collection limit: a document can hold values on several
channels at once.

What the channel declaration would carry (inferred, to confirm):

- precedence (declaration order, e.g. committed < runtime < clip < preview);
- reliability (lossy or reliable, as today);
- persistence (whether a storage adapter keeps the layer);
- what clears it (preview is cleared by a commit, runtime is not: e.g. `clearedBy`);
- lifetime (dropped when the writer's link drops; the generous backstop timeout);
- rights per channel in grants (answers open question 3: e.g. B may write `runtime` on
  A's node, not `committed`);
- stamps per (channel, path).

Not every channel is a layer (inferred): `control` (commands, requests) and stream-only
types (`node_stream`) have no document underneath, so channels are layer channels or
message channels; today's retained flag roughly draws that line.

**Background** (user, 2026-12-30) to the reversed "do not model `clip` as a channel": clips
and their playback states are already synced documents, so a clip's resulting values are
computed locally and not sent live over the mesh (sync inputs, derive outputs). It was
not meant as a general principle against layers in the mesh.

**Decided** (user, 2026-12-30): **local channels.** A channel can be declared local: never
sent, with a place in the precedence like any other, and the same reads, observers and
layer stack. Local code writes it (the clip player writes values it computes from the
synced clip and playback documents). Values are pushed first (as the preview channel is
during a drag); a pull provider evaluated on read can follow if per-frame notifications
cost too much.

The user's reading of Q5 (2026-12-30): a local channel does not violate it. A's values still
exist; a local divergence is a layer on top. It may even be derived from a patch document
in B's home, which makes the local channel the mechanism for the divergence Q5 leaves to
the app, not an exception to it.

**Decided** (user, 2026-12-30), on the channel declaration:

- **Precedence** is declaration order by default, optionally set explicitly by a priority
  value. (Inferred: equal priorities fall back to declaration order.)
- **Channel types** are templates for the other values, so a set of standard channels is
  declared concisely; a declaration takes a type and overrides single values. Inferred
  example set: `committed` (reliable, persisted, base layer), `preview` (lossy, cleared by
  a commit, dropped with the writer's link), `runtime` (reliable, not persisted, kept over
  commits), `local` (never sent, derived), `message` (delivered, not kept: commands,
  streams) — superseded, see "Messages address a document's queue".

Inferred: ~~the layer / message split can be part of the type rather than a separate flag;~~
channel declarations, priorities included, belong to the declarations every peer must
agree on, so they go into the declaration hash.

## Messages go to mailboxes (2026-12-30)

**Decided** (user, 2026-12-30): messages are not declared as layers or channels. A message
has a document's shape but is consumed once instead of changing state. A message does not
address an unrelated document: a **mailbox** is set up explicitly for one message type, with
its own id and its own place in the tree. Apps subscribe to a mailbox and get callbacks for
its messages. Rights come from a grant naming the message type, rooted at or above the
mailbox's place in the tree (exact types, like any grant).

(An earlier version of this section, in the same session, had every document carry a queue
addressed by messages; the user corrected that.)

Consequences (inferred, to confirm when building):

- The message type is declared on a model class (same field declarations as a document);
  a mailbox is a node in the tree for one message type; its parent decides where it sits,
  and so which grants reach it.
- Requests reply along the same path (`Collection.request` today).
- ~~Channels are layers only; the `message` channel type goes.~~ Superseded below:
  messages follow channel settings too.
- Streams are state, not messages (only the latest frame counts): a document with a lossy,
  unpersisted layer and no committed base.
- Covers the command boilerplate item: the six command types repeat request, reply and
  cleanup because they are documents standing in for messages.

**Decided** (user, 2026-12-30):

- Every subscriber gets every message. A mailbox with one intended recipient (OBS
  commands: only the server holding the connection subscribes) needs nothing different.
- Messages follow the channel settings: on a reliable channel they are kept, with a
  timeout, so late subscribers and peers whose connection dropped for a while still get
  them; on a lossy channel they may be dropped. So a channel carries delivery settings
  for messages too, and is additionally a layer on documents.

Confirmed (user, 2026-12-30): the timeout may be long or unlimited (some critical queues
never time messages out); each subscriber has its own delivery position, so a late
subscriber gets everything still inside the window; the mailbox's home hosts its queue.

To settle when building (inferred): with no timeout, a subscriber that never returns keeps
messages forever, so a subscription needs an explicit end (unsubscribe) that releases its
position; a queue that must survive a restart sits on a persisted channel, so the storage
adapter keeps it.

## Default parent (2026-12-30)

**Decided** (user, 2026-12-30): a create that names no parent puts the document under the
writing peer's home. Reason: concise, and home is the right default for everything where
the hierarchy does not matter. (Option weighed and not taken: a required parent.)

Inferred: models that declare allowed parent types still refuse a create whose default
home is not among them, so a forgotten parent on such a type is an error, not a silent
misplacement.

## Blob lifetime (2026-12-30)

Today both blob stores (memory, and vspark's `DiskBlobStore`, which extends the same
`LruStore`) drop bytes after their TTL (`DEFAULT_BLOB_TTL_MS`, 10 minutes) even while a
retained document still references them; only the right to fetch follows the document
(`blobs.ts`). vspark uses blobs only for one-off transfers (project archives, theme files)
today, so it is not affected; assets moving to the mesh would be.

**Decided** (user, 2026-12-30):

- On the peer holding the document, a blob referenced from a document on a persisted
  channel lives as long as some such reference exists; the storage adapter keeps it, and
  it is collected once no reference is left.
- A blob referenced only by messages or unpersisted layers keeps a TTL, as today.
- Copies fetched by other peers stay an LRU cache; they can be fetched again from the
  holder.

## Public surface (2026-12-30)

`@fennsorenn/mesh` exports about 120 names (`src/index.ts`), mesh-react about 50,
mesh-svelte 17.

**Decided** (user, 2026-12-30): three tiers. The root export is the app API; an
integration subpath (e.g. `@fennsorenn/mesh/integration`) holds what transports, stores
and storage adapters need; everything else is hidden. The exact sorting of each name
happens when building. First sort (inferred):

1. App API (root): `createMeshPeer`, `MeshPeer`, `Collection`, the decorators, write
   handles / options / outcomes, `Selector`, the blob API (`MeshBlobs`, `BlobRef`), grant
   types (`Grant`, `Rights`, `NodeRef`), `randomUUID`.
2. Integration: `MeshTransport`, `PeerLink`, `TransportHandlers`, `PeerDirectory`, the wire
   message types, `encode`, `MESH_PROTOCOL`, `BlobStore`, `LruStore`, `MemoryBlobStore`,
   `BlobObjectStore`, `AppliedChange`, `HlcClock`, `createLoopbackPair`.
3. Internal: `Replica`, `ContainmentIndex`, `ChannelRegistry`, `evaluateAccess`,
   `grantAllows`, `grantNarrows`, `granteeCandidates`, `subscriptionMatches`, the path
   helpers, `makeKey` / `parseKey`, `compareHLC`, `StructuralCheck`, `SchemaProvider`.
4. Changed by this review: `parent` (becomes the allowed-parent declaration), the
   fractional-index helpers (order is in the mesh), `shareIdFor` (grant documents).

vspark's uses of tiers 3 and 4, each probably a missing app API to check:
`isClientParticipant` (8 files), `shareIdFor` (5), `granteeCandidates`,
`participantServer`, `makeOffsetTracker`, `getPath` / `setPath`, `compareHLC` (2 each),
`ContainmentIndex`, `evaluateAccess`, `subscriptionMatches`, `parseKey`, `encode` (1 each).
`LruStore` (1, `DiskBlobStore`) is legitimately integration. mesh-react and mesh-svelte
not yet sorted name by name.

## Open points settled before the implementation plan (2026-12-30)

**Decided** (user, 2026-12-30):

- **Reordering within the same parent** needs update rights on the moved child. (A move to
  another parent keeps needing create at the new parent.)
- **Runtime layer lifetime:** a per-channel lifetime flag in the channel declaration; the
  standard `runtime` channel type drops a writer's values on every peer when that writer's
  link drops, so a stale value cannot outlive the graph that wrote it. Channels that should
  keep values turn the flag off.
- **Writing a layer:** a grant's rights can be limited to named channels (e.g. update on
  `runtime` only); without a channel list they cover every layer channel.
- **Release:** the breaking mesh release is **0.4**; 1.0 once vspark and rpg_manager run on
  it without further breaking changes.
- **The public surface's name-by-name sorting** is decided during the build.
- **The runtime-value-layers plan** (`feature/runtime-layer-plan`) is marked superseded by
  the implementation plan; its still-valid decisions are carried over there.

## Settled during M1 (2026-12-30)

**Decided** (user, 2026-12-30), asked by the M1 session:

- **Undoing a subtree removal** restores from the home: the home keeps the last state of
  removed subtrees next to their tombstones for the undo window, and the storage adapter
  keeps unloaded parts the same way (soft delete), so the home need not load them before
  removing. Undo asks the home to restore.
- **A tab's default parent is the tab's own home**, as the rule reads. Tabs will name a
  parent explicitly most of the time.

## Settled after M1 (2026-12-30)

**Decided** (user, 2026-12-30), from the M1 session's four questions:

- **Forwards are dumb; trust does not depend on the path.** Each hop through another
  peer is a plain forward, and peers stay equal: no rule may trust a write more or less
  because of the link it came over. A link-based origin rule (a tab may only send its
  own writes, a server its tabs') was proposed and rejected for that reason. The claimed
  origin is proven by **signed writes** (plan decision 38), in M4 and M8, required before
  the 0.4 release. Ed25519 with the algorithm named in every key and signature, so a
  post-quantum or hybrid scheme can follow (Ed25519 has no known practical attack;
  quantum computers would break it, which matters for long-lived grant keys, not for old
  signatures). Until M4, dev refuses only writes claiming to come from the receiving
  peer or its own tabs.
- **Placement by intent**, resolved by the home with neighbour lookups (plan decision 39).
  The user pointed out that some applications have lists that are never fully loaded, so
  "load the rest first" is not a general answer.
- **Creates below an unknown parent are refused**, like moves (plan decision 40).
- Undo without the create right reports a rejected outcome; non-object documents are
  refused (plan decision 41).

**Open:** signing in both directions (acks, refusals and forwarded state), signing of
lossy layers, windowed reading of very long sibling lists. See the plan.

