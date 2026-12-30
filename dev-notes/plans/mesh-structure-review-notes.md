# Mesh structure review — notes and decisions

> Review of 2026-12-29 on `feature/mesh-review-2`, seeded by
> [mesh-structure-review.md](mesh-structure-review.md). Judged against mesh 0.3.0 with
> vspark's class models (dev at 33c2568d). Findings are descriptive; a user decision is
> marked **Decided** (user, date). Evidence from volleyball and rpg_manager is provisional:
> their 0.3 migration is not finished (user, 2026-12-29).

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
