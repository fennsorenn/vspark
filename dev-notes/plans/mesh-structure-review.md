# Plan: in-depth review of the mesh structure

> **Status:** design-only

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

## Material: what the audit rounds added

The records are in `dev-notes/audits/` on branch `feature/runtime-layer-plan` (worktree
`/home/fennsorenn/projects/vspark-audit`). See the fix list in
`2026-12-22-surfaces-dead-options-drift.md`, and design review item D1 in
`2026-12-22-tier1-manual-review.md`.

1. **`tx` message.** One wire message per `peer.batch()`. Checked whole, applied in order,
   all or nothing per deciding peer (not overall). Fallback to single ops for peers without
   the capability, negotiated by `caps`.
2. **`beforeTx` hooks** on collections. They see the whole set before anything is applied,
   and can evict a subtree instead of applying it (`tx.evict`). Side effects of a hook
   aren't undone if the write is refused afterwards.
3. **`ValidateContext.tx`.** Checks that look up another document read the set's earlier
   ops first (commit bbda4ff4).
4. **Descendants-only grants.** These come from the collab grant split: full rights inside
   a scene, but only read and update on its root (migration 072).
5. **Eviction (`peer.evict`, `evict` message to own tabs).** Drops a subtree locally with no
   tombstone. A mounted collab scene the collaborator deletes is removed from their project
   only. Undo re-mounts it from the author.
6. **Resubscribe drop (`dropped`).** Runtime documents missing from a new snapshot are
   dropped locally. It is marked for observation (side effects across runtime channels).
7. **Provisional decision A (2026-12-23), not built yet.** A snapshot from a tab's own
   server is complete for its scope, and the server re-sends a snapshot after it evicts or
   drops. This would merge 5 and 6.
8. **Older items** the user may want included: mount stamps, the runtime-value-layers plan
   (`dev-notes/plans/runtime-value-layers.md` on `feature/runtime-layer-plan`, being
   rewritten around the mesh owning live values), presence documents, field-level read
   grants.

## Approach

1. Read the contracts (`mesh-sync-refactor.md` §8, `permissioned-sync-mesh.md`,
   `mesh-store-surface.md`), `dev-notes/modules/mesh.md`, and the mesh source
   (`packages/mesh/src`, `packages/mesh-react`). Also read the app glue in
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
- The open round-4 audit items being built in another session (`bugfix/audit-r4`): Spawn
  Clip warning, hidden-layer chrome, and snapshot completeness (item 7). Before item 7 is
  built, tell the user if the review changes it.

## Acceptance / verification

- The user has a clear picture of the mesh's current structure, of where it departs from
  the store vision, and of options to bring it back.

## Output

Commit the review notes to `feature/mesh-review` and push it. No merge.
