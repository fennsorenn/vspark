# Plan: The mesh as home trees and caches

> **Status:** design-only — awaiting the user's approval before any code.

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

## Design points to settle before or during phase 1

These are not decided; each needs the user's call.

1. **Home identity.** How a peer knows which peer a root belongs to. Proposal: the home
   root document's id names its peer (e.g. `home:<peerId>`), so "who decides" is: walk to
   the root, read the peer.
2. **Ancestors of a cached subtree.** A cache of a mounted scene holds the subtree, not the
   author's project and home root, so walking to the root fails, and the subtree's root
   has an unresolved parent. Options:
   - (a) a snapshot carries id-only ancestor stubs up to the home root;
   - (b) the subscription records its home, and documents it delivers take that home;
   - (c) the mount document records the remote home, and the containment walk stops at
     the mount.
3. **Older peers.** Phases 2 and 4 change the wire (grant shape, snapshot meaning). Keep
   compatibility with a collaborator on the current version, or require both servers to
   upgrade together?
4. **Placement per type** (project vs home root): the table in the review notes is
   inferred from declaration comments and needs checking type by type.

## Phases

Each phase lists what it removes. A phase is done when that code is gone, not merely
unused. Order matters: each phase relies on the ones before it.

### 1. Every document in a tree

- A home root document per server; every model in `models.ts` gets a `parent`.
- Migrations for the documents that gain a parent field, where the parent isn't already
  derivable (e.g. `projectId` already present on most project-wide types).
- Settle design points 1, 2 and 4.
- Removes: the "no parent" cases in `models.ts`; the stale `logic` comment.

### 2. Grants as (root, types, rights)

- New `Grant` shape in `@vspark/shared/sync`; `GrantStore`, `grantSelects`, egress and
  admission in `packages/mesh/src/grants.ts` / `peer.ts` follow.
- Rights semantics per the decided root rule.
- Egress projection becomes per document, not per path.
- Split the plugin document so peers read a `name`-only child type.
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

### 4. Caches follow their subscriptions

- A peer holds a document if it is its home or a subscription covers it.
- A snapshot from the home (or from a cache whose subscription to the home is current) is
  complete for its scope; what it lacks is dropped locally, no delete record, except this
  peer's own pending writes. Direct-link snapshots are never complete.
- Unsubscribing or losing a grant drops what nothing else covers.
- Caches keep no lasting delete records for other homes' documents. Verify with a test
  that mount stamps are then unnecessary (re-mount after a local delete).
- `persists` becomes "home here, or a persisted cache".
- Removes: `MeshPeer.evict`, `EvictMsg`, `TxVerdict.evict`, `dropAbsentRuntime` /
  `yieldStaleRuntime` and their conditions, mount stamps (`mount` / `unmount`,
  `collab_scenes.mounted_at`) if the test confirms.

### 5. Mounts are documents

- A mount document (kind `scene` for collab scenes; the existing `remote_object` container
  for placed objects) references a subtree of another home. Opening it opens the remote
  subtree as the scene's content.
- Deleting it is an ordinary delete of our own document; the mount's subscription ends and
  phase 4 drops the cache. Undo recreates it and it subscribes again.
- Migrate `collab_scenes` rows into mount documents; the mount list is read from the mesh.
- Scene lists, scene instances, camera views and the project filter in
  `frontend/src/mesh/nodes.ts` resolve through the mount.
- Removes: the `scene_node` `beforeTx` hook, `unlinkCollabScene` as a delete side effect,
  `removeMountedScene` / `remountScene` and the REST re-mount undo step in
  `frontend/src/mesh/writes.ts`, the mounted-scenes list over REST in
  `connectionsStore`, peer-owned project rows if the mount makes them unnecessary.

### 6. Runtime patches in the writer's tree

- Runtime documents a peer writes about another home's documents (graph overrides,
  spawns, data fields on a mounted scene) live under the writer's own tree, e.g. under its
  mount document, and are merged at render time.
- Removes: the `authoredHere` exception and the "not re-sent to the restarted author"
  limit.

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
