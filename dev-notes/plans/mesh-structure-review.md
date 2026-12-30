# Plan: in-depth review of the mesh structure

> **Status:** review done 2026-12-30; decisions in [mesh-structure-review-notes.md](mesh-structure-review-notes.md) (summary at the top). Implementation plan to follow.

> Branch: `feature/mesh-review-2` (from dev at 33c2568d: vspark on `@fennsorenn/mesh`
> 0.3.0 with class models; the audit rounds are merged). The first branch,
> `feature/mesh-review`, was from `bugfix/audit-r3` before those merges.
> This plan is the seed for an interactive review session. It is a starting point, not a
> spec: the user drives the review and the session asks before guessing.

## Goal

The user fears the mesh is "missing the point of being easy to use by now" (2026-12-23).
The audit fix rounds of 2026-12-22/23 added several mesh concepts to fix individual bugs.
The review looks at the mesh's structure as a whole and asks whether app code still uses
it like a store, and what to simplify, merge or remove. The session produces an analysis
and options for the user to decide on, not code.

## Constraints

- **[decided]** The core vision (user, 2026-10-04): app code uses the mesh like a store. You
  put a document in, and every peer with grants sees it. You bind a field, and changes sync.
  Everything else is a declaration made once: channel types, model types, wiring and grant
  declarations. See `mesh-sync-refactor.md` §8 and `permissioned-sync-mesh.md`.
- **[decided]** The mesh carries all client↔server traffic (`mesh-sole-channel.md`). Every
  subscription is served over the most direct path, peer-to-peer first.
- **[decided]** The user pushed back before on new concepts that "blew up the complexity"
  (roles, authority resolvers, grant offers). Prefer removing special cases over adding
  concepts.
- **[decided]** Audit-round decisions touching the mesh are provisional until this
  review. They are listed below.
- **[observed]** The live dev instance runs from `/home/fennsorenn/projects/vspark`, which
  is read-only for this session. Work only in this worktree.

## Material

### What became of the audit-round additions (checked against mesh 0.3.0, 2026-12-29)

The audit rounds of 2026-12-22/23 added the items below. The records are in
`dev-notes/audits/` on branch `feature/runtime-layer-plan` (worktree
`/home/fennsorenn/projects/vspark-audit`). The home/tree redesign that followed replaced
most of them:

1. **`tx` message.** One wire message per `peer.batch()`, still there. The `caps`
   fallback to single ops is gone: a version check on link setup replaced capability
   negotiation.
2. **`beforeTx` hooks and `tx.evict`.** No longer in the source.
3. **`ValidateContext.tx`.** Checks see the set's earlier ops (still there).
4. **Descendants-only grants.** Grants are now `(root, types, rights)` with `narrows`
   delegation chains.
5. **Eviction (`peer.evict`)** and 6. **resubscribe drop (`dropped`).** No longer in the
   source. 7. **"A snapshot from a tab's own server is complete"** is built: a snapshot is
   complete for its scopes and decides what is gone inside them.

### What mesh 0.3.0 added since the plan was written

- Homes and trees: the home of a document's tree decides about it; built-in home and
  share documents (`HOME_MODEL`, `SHARE_MODEL`).
- Class models with decorators, and storage hints on field decorators.
- Lazy loading per type (`MeshLoader`, `LazyApi`).
- Direct links between tabs of one server (`directSiblings`, off by default).
- Blob pull-through streamed chunk by chunk.

### Where the code is

- Mesh library: `~/projects/mesh-wt/lazy-types` (`packages/mesh`, `mesh-react`,
  `mesh-transports`, `mesh-svelte`), same content as mesh `origin/dev` and npm 0.3.0.
- vspark glue: `packages/backend/src/mesh`, `packages/frontend/src/mesh`, models in
  `packages/shared/src/models/`.
- Other consumers: volleyball (`~/projects/volleyball-mesh-wt/mesh-0.3`) and rpg_manager
  (`~/projects/rpg_manager-wt/mesh-0.3`). Their `feature/mesh-0.3` branches call the
  migration done, but neither main checkout uses it yet, and both still declare models as
  plain `ModelDecl` objects, not classes. The user considers their migration unfinished:
  they count as provisional evidence for wiring, grants, transports and writes, not for
  model declaration.

### Other items the user may want included

Mount stamps, the runtime-value-layers plan (`dev-notes/plans/runtime-value-layers.md`
on `feature/runtime-layer-plan`, being rewritten around the mesh owning live values),
presence documents, field-level read grants.

## Approach

1. Read the contracts (`mesh-sync-refactor.md` §8, `permissioned-sync-mesh.md`,
   `mesh-store-surface.md`), `dev-notes/modules/mesh.md`, and the mesh source
   (in the mesh repo, see "Where the code is"). Also read the app glue in
   `packages/backend/src/mesh` and `packages/frontend/src/mesh`.
2. Map what app code has to know and do today to write, read, undo and share a document.
   Note every concept that leaks into app code beyond "put doc, bind field, declare once".
3. For each concept (the list above and anything else found), ask:
   - Is it needed?
   - Could it be a declaration instead of app code?
   - Could it merge with another concept?
   - Could it be removed by changing an invariant?
4. Present findings and 2–3 options per structural question to the user. They decide.
   Mark their decisions **Decided** (user, date) in a review document
   (`dev-notes/plans/mesh-structure-review.md` or a sibling).

## Out of scope

- Implementing changes. That comes after the user decides, as separate work.
- (Historical: the round-4 audit items, including snapshot completeness, were built on
  `bugfix/audit-r4` and are merged.)

## Acceptance / verification

- The user has a clear picture of the mesh's current structure, of where it departs from
  the store vision, and of options to bring it back.

## Output

Commit the review notes to `feature/mesh-review-2` and push it. No merge.
