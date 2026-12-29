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

Open: Q2–Q6 below.

- **Q2 — one shape declaration.** Should the model class be the document type, with the
  row mapping and `persists` derived from it?
- **Q3 — tab rights.** A declaration on the model / stored class instead of `grantTabs` in
  app code?
- **Q4 — containment index.** Key by (rtype, id), removing the unique-id rule?
- **Q5 — runtime patches.** A mesh notion of "my overlay on another home's document",
  instead of id schemes and an app-side merge?
- **Q6 — public surface.** Move the internals off `MeshPeer`?
