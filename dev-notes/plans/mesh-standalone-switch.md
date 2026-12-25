# Plan: vspark on the standalone mesh

> **Status:** in progress
> Branches: vspark `feature/mesh-home-fixes` (step 1), mesh repo `feature/vspark-redesign` (step 2), vspark `feature/mesh-standalone` (step 3), mesh repo `feature/lazy-types` (step 4), rpg_manager / volleyball `feature/mesh-0.3` (step 5)
> Steps 1–4 done (2026-12-25); step 5 in progress in separate sessions.

## Goal

vspark's `packages/mesh*` were copied out to `~/projects/mesh` (`@fennsorenn/mesh*`)
on 2026-10-16. Both copies have changed a lot since then. vspark's copy holds the
home/tree redesign (see [mesh-home-tree.md](mesh-home-tree.md)), and the standalone
repo gained features for its other consumers. The goal is a single mesh: the
standalone repo carries vspark's redesigned version, vspark depends on the published
package, and the copy inside vspark is removed.

## Constraints

- **[decided]** (user, 2026-12-24) The other consumers, rpg_manager and volleyball,
  stay pinned for now. A separate session migrates them once this is done. Both link
  the working tree of `~/projects/mesh` (`link:../../../mesh/...`), so that checkout
  stays on its current `dev` (c02a378) and the work happens in a separate worktree. The
  result does not go into the mesh repo's `dev` until the migration session takes it.
- **[decided]** (user) vspark gets the package from a registry; for development, a
  local override points at the repo instead. Registry: first GitHub Packages
  (2026-12-24), then public npmjs under the `@fennsorenn` organization (2026-12-25),
  because GitHub Packages needs a token for every install, public packages included.
  Override (2026-12-25, option (a)): the committed lockfile names the npm version;
  a developer runs `pnpm link` against a local checkout. The `.pnpmfile.cjs` hook
  proposed first was dropped: it would make the local lockfile differ from the one CI
  installs with `--frozen-lockfile`.
- **[decided]** (user) Redial backoff for vspark is capped at 10 s. The standalone repo
  hard-codes 60 s, so the cap becomes a setting.
- **[decided]** (user) Lazy loading is a per-type property, and its granularity is
  nodes and subtrees, never whole projects or units: "we might have data eventually
  thats too much to load in its entirety, even within one project".
- **[decided]** (user) Subtree deletes stay with the application, since the mesh does
  no persistence.
- **[observed]** The standalone repo dropped the `@vspark/shared` dependency by putting
  `sync.ts`, `containment.ts` and `fracIndex.ts` inside the package. vspark's mesh still
  imports `@vspark/shared/sync`: `ContainmentIndex`, `isClientParticipant`,
  `participantServer`, `subscriptionMatches`, `compareHLC`, `grantAllows`,
  `granteeCandidates`, `grantNarrows`, `randomUUID`, `shareIdFor`, plus the grant, HLC
  and subscription types. vspark's `fracIndex.ts` also gained
  `compareOrderKey` / `compareByOrder` (afc7e1c7), which the standalone copy lacks.
- **[observed]** rpg_manager's server uses residency, the standalone repo's on-demand
  loading (`apps/server/src/mesh/peer.ts`, `persistence.ts`). Step 4 exists so that it
  doesn't lose the feature when it migrates.

## What the standalone repo has that vspark's copy lacks

This comes from a read-only comparison on 2026-12-24.

| Feature                                             | Decision                                                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Redial backoff (doubling)                           | port, capped at 10 s for vspark                                                                                    |
| Caller cancellation of a blob fetch (`AbortSignal`) | port                                                                                                               |
| `delegateGrants: false`, public `grants.batch`      | proposed to port; small, and the other consumers may use them; not confirmed by the user                           |
| Residency (on-demand loading and eviction)          | redesign as per-type lazy loading (step 4); the standalone repo's version conflicts with home-decides              |
| Revision history (`history.ts`)                     | deferred; low port cost; no vspark need                                                                            |
| Sibling direct links, TURN detection                | deferred; no gain on a local server                                                                                |
| `browserTransports()` helper                        | optional; vspark builds the same by hand                                                                           |
| Its blob transfer                                   | not ported; vspark's is a superset except for cancellation and fetching over several hops                          |
| mesh-svelte                                         | carried over; `src/` uses only APIs that vspark's copy keeps; the tests need the new grant and subscription shapes |

## Approach

### Step 1: bug fixes in vspark's mesh

The standalone repo's fixes surfaced three bugs that vspark's copy likely still has.
Each gets a failing test first, then a fix:

1. **Late ack** (confirmed by reading the code). `handleAck` drops an unknown opId
   (`peer.ts` ~4106) after `expirePending` has rolled back. The decider's relay leaves
   out the origin, so the writer stays out of step. Fix: converge on a late ack, as the
   standalone repo's 16554fb does.
2. **A widened grant doesn't deliver** (inferred). `revalidateInSubs` only drops.
   Proposed fix, agreed: when a subscriber's grants change, resend a complete snapshot
   for each subscription it affects. This one path covers both additions and losses,
   and may replace `lostReads` / `forgetUnreadable`.
3. **A move out of the granted root** (inferred). `localWrite` checks the grant before
   the move, but egress checks the index after it, so the move is dropped and the tab
   sees "reverted" after the timeout instead of "rejected".

### Step 2: the standalone repo takes vspark's version

In a worktree of `~/projects/mesh`:

- Replace `packages/mesh`, `mesh-transports` and `mesh-react` with vspark's copies.
- Put the `@vspark/shared/sync` pieces inside the package.
- Port backoff, blob cancellation and, if confirmed, `delegateGrants` / `grants.batch`.
- Adapt the mesh-svelte tests.
- Update docs and the decision log.

The standalone repo's residency, history and sibling code stay in git history.

### Step 3: vspark switches

- Published 0.2.0 of the four packages to npmjs from the mesh repo's
  `feature/vspark-redesign` (the mesh repo is public at github.com/fennsorenn/mesh).
- vspark depends on `@fennsorenn/mesh`, `-transports`, `-react` `^0.2.0`.
  The packages resolve to their built `dist/` through their `exports`, so the
  resolvers (tsconfig paths, Vite and Vitest aliases, bundle.mjs) need no entries.
- Deleted `packages/mesh*`. The one vspark-specific mesh test
  (`scheduledAnimationClock`) moved to `packages/backend/test/`.
- WebRTC redial capped at 10 s (`maxRedialMs`).
- Local development against a mesh checkout:
  ```
  cd ~/projects/mesh-wt/vspark-redesign && pnpm build   # or tsc --watch per package
  cd <vspark>/packages/frontend && pnpm link ~/projects/mesh-wt/vspark-redesign/packages/mesh …
  ```
  Linked packages resolve to `dist/`, so the checkout has to be built. Until the
  redesign is merged into the mesh repo's `dev` (step 5), link the
  `vspark-redesign` worktree, not `~/projects/mesh`, which is still on the old `dev`.
  Undo with `pnpm install` (restores the lockfile's npm version).
- **[decided]** (user, 2026-12-25) App code imports the mesh model from
  `@fennsorenn/mesh` directly; `@vspark/shared/sync` keeps only the legacy
  envelope bus, and `@vspark/shared` depends on the package. shared's copies of
  `containment.ts` and `fracIndex.ts` are deleted (option (b); the alternative,
  shared re-exporting the package, was not taken).

### Step 4: per-type lazy loading (standalone repo)

**Built** (2026-12-25) on the mesh repo's `feature/lazy-types`, with class models
(`@model` / `@field` / `@parent`, optional instances); version 0.3.0. What was
inferred while building is in the mesh repo's `dev-notes/plans/lazy-types.md`
("As built"). vspark stays on 0.2.0 and keeps plain documents; it doesn't need
lazy loading yet.

**[decided]** design, user 2026-12-24:

1. A per-type `lazy: true` in the model declaration makes the type a load boundary.
   - Types with no lazy type above them are always in memory.
   - A non-lazy type below a lazy one loads together with its nearest lazy ancestor.
2. A document in memory always has its path to the root in memory.
3. A node whose lazy children aren't all loaded is marked incomplete.
4. Any read, write or subscription of something not loaded triggers a load first.
   Writes and subscriptions wait until it finishes.
5. Checks stay synchronous. A check that reads across lazy children declares what it
   reads, and the mesh loads that before running it. A read under an incomplete node
   that wasn't declared refuses the write; it is never decided on partial data.
6. A home never sends a snapshot marked complete for an incomplete scope.
7. A subtree is only unloaded when nothing holds it: subscriptions, mounts, pending
   writes. Unloading marks its parent incomplete.
8. Subtree deletes stay with the app. Loaded parts are deleted through the mesh,
   unloaded parts directly in storage. Unloaded means no holders, so no other peer has
   a copy. Mounting servers that were offline drop theirs on the complete snapshot when
   they resubscribe.
9. Only peers with a `load` callback act on `lazy`. On other peers, lazy data simply
   arrives through subscriptions, as caches already work.

Settled while building: documents need no `home` field (every load brings the path to
the root). Putting the home into ids was considered and skipped (user, 2026-12-25): it
would only save a cached loader lookup per unknown id.

### Step 5: migrate the other consumers

Two local sessions (started 2026-12-25), one per repo, each on `feature/mesh-0.3` in its
own worktree (`~/projects/rpg_manager-wt/mesh-0.3`, `~/projects/volleyball-mesh-wt/mesh-0.3`)
with its plan in `dev-notes/plans/mesh-0.3-migration.md`. They target 0.3.0
(rpg_manager's residency becomes lazy loading; volleyball's avatar transfer moves off the
old `BlobStore`). The mesh repo's redesign merges into its `dev` only after both are
migrated; until then `~/projects/mesh` stays on `dev` (c02a378).
