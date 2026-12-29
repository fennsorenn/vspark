# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Development (run from repo root)
pnpm dev              # All packages in parallel
pnpm dev:backend      # Backend only (tsx watch, port 3001)
pnpm dev:frontend     # Frontend only (Vite, port 5173)

# Build
pnpm build            # All packages
pnpm build:backend    # TypeScript compile
pnpm build:frontend   # TypeScript + Vite

# Quality
pnpm lint             # TypeScript type-check all packages
pnpm format           # Prettier format all packages
pnpm autoload         # Regenerate the @model / @stored class lists (generated files)
pnpm autoload:check   # Fail if those generated lists are stale (run by lint/test/build)
```

```bash
# Testing (three tiers — see dev-notes/modules/testing.md for full details)
pnpm test              # Vitest unit + API (all packages, fast ~30s)
pnpm --filter @vspark/e2e e2e   # Playwright functional e2e (boots real stack ~2m)
pnpm --filter @vspark/e2e e2e:affected [ref]   # only the specs whose area the diff vs ref (default origin/dev) touches
pnpm --filter @vspark/e2e e2e:area <name...>   # one or more areas (pnpm --filter @vspark/e2e e2e:areas lists them)
pnpm --filter @vspark/e2e e2e:areas-check      # every spec must be in an area of e2e/areas.json

# Coverage
pnpm --filter @vspark/shared    test:coverage   # gate 95/90/95/95 stmt/br/fn/ln (branches below 90% on dev, see testing.md)
pnpm --filter @vspark/backend   test:coverage   # ~56% (hard gate)
pnpm --filter @vspark/frontend  test:coverage   # ~11% (jsdom; R3F paths excluded)
pnpm --filter @vspark/e2e       e2e:coverage    # Istanbul e2e code coverage

# Control-coverage tooling
node e2e/scripts/controls.mjs report  # exercised / instrumented / total
node e2e/scripts/controls.mjs check   # STALE if vs- handles changed without bless
node e2e/scripts/controls.mjs bless   # re-record manifest after intentional changes
```

Type-checking via `pnpm lint` is the primary static correctness gate; tests are the dynamic one.

## Architecture

**vspark** is a 3D avatar/scene streaming system: it receives motion capture data (VMC protocol over UDP), processes it through a reactive signal graph, and streams pose updates to a Three.js viewport where VRM avatars are rendered in real time.

### Monorepo Layout

```
packages/
  backend/    Node.js/Express server — signal graph engine, SQLite persistence, VMC UDP listener
  frontend/   React + React Three Fiber — 3D viewport, node graph editor UI, Zustand state
  shared/     TypeScript types, Zod schemas, signal graph type definitions
```

### Core Abstractions

- **Project** → **Scene** → **Node** (VRM avatar, camera, light, group) — persistent hierarchy in SQLite. A Scene is itself a `scene_nodes` row (`kind = 'scene'`); the standalone `scenes` table was dropped (migration 018).
- **Behavior** — behavioral driver attached to a node (e.g. `vmc_receiver`, `ifacialmocap_receiver`, `breathing`, `manual_calibration`, `blendshape_limiter`, `lipsync_processor`, `mediapipe_tracker`, `api_controller`), stored in the `behaviors` table (renamed from `node_components` in migration 022)
- **Signal Graph** — reactive execution engine instantiated per behavior; hybrid push (events) / pull (values) model
- **PoseFrame** — sparse bone rotation payload produced by the graph and broadcast over WebSocket

### Backend Data Flow

1. Behavior CRUD (via `/api/scene-nodes/:id/behaviors` + `/api/behaviors/:id`) triggers the behavior managers to instantiate/destroy signal graphs
2. The graph's `vmc_packet_source` node listens on its port (`udpSocketPool`, one socket per port) and fires incoming OSC data into the graph; a `tracking_status` node reports connection and tracking for the behavior
3. Graph executes through bone mappers → calibration nodes → `pose_broadcast` node
4. `pose_broadcast` emits `vmc_pose` / `vmc_blendshapes` messages over the shared WebSocket

Key backend files:

- [packages/backend/src/index.ts](packages/backend/src/index.ts) — entry point, HTTP + WebSocket setup, manager init
- [packages/backend/src/routes/index.ts](packages/backend/src/routes/index.ts) — REST routes, split per resource and composed here (no monolithic `api.ts`)
- [packages/backend/src/signal/engine.ts](packages/backend/src/signal/engine.ts) — graph runtime (typed ports, value cache, cycle detection)
- [packages/backend/src/signal/registry.ts](packages/backend/src/signal/registry.ts) — registered signal node kinds
- [packages/backend/src/behaviors/vmc_receiver/manager.ts](packages/backend/src/behaviors/vmc_receiver/manager.ts) — VMC behavior lifecycle (behavior managers live under `behaviors/<kind>/`)

### Frontend Data Flow

1. `main.tsx` awaits `initMeshPeer()` ([mesh/peer.ts](packages/frontend/src/mesh/peer.ts)) before the first render: the tab's mesh peer subscribes to each document type over the `/mesh` WebSocket, and its replica is the document store. Projects, scenes and scene nodes are read from it through the typed hooks in `mesh/` (`useProjectDoc`, `useScenes`, `useSceneNodes`, …) and written through the `mesh/*Writes` modules; editor view state (open project and scene, selection, panels, …) lives in small per-domain Zustand stores in `store/` (`projectStore`, `selectionStore`, `layoutStore`, …), not the documents. `Editor.tsx` also calls `startMeshProjection()` (projects a peer's placed objects from the replica) and `useSharedSubscriptions()` (keeps those objects subscribed to their owner); a few non-document lists (signal node kinds, behavior kinds, presets, Overlive accounts) still come over REST
2. `useWsSync()` maintains the WebSocket connection and writes incoming `vmc_pose` / `vmc_blendshapes` (direct, or relayed for shared avatars as `mp_shared_stream`) into `vmcPoseStore.ts` — plain module-level maps keyed by scene node id, not React or Zustand state, so pose frames cause no re-renders
3. `Viewport.tsx` renders a React Three Fiber canvas, loads the VRM, and in `useFrame` reads the latest pose from `vmcPoseStore` and applies it to the avatar's bones

Key frontend files:

- [packages/frontend/src/App.tsx](packages/frontend/src/App.tsx) — router (Home `/`, Editor `/editor/:projectId`, viewers, audio page, docs)
- [packages/frontend/src/store/](packages/frontend/src/store/) — editor view stores, one per domain (`projectStore` active project / scene, `selectionStore`, `layoutStore`, `projectedNodesStore`, …); `uiActions.ts` (`dispatchUiAction`), `editorTypes.ts` (frontend model types)
- [packages/frontend/src/components/editor/Viewport.tsx](packages/frontend/src/components/editor/Viewport.tsx) — Three.js canvas, VRM loader + per-frame pose application (`setNormalizedPose`)
- [packages/frontend/src/hooks/useWsSync.ts](packages/frontend/src/hooks/useWsSync.ts) — WebSocket sync with auto-reconnect
- [packages/frontend/src/vmcPoseStore.ts](packages/frontend/src/vmcPoseStore.ts) — live pose / blendshape frames per avatar node, written by `useWsSync`, polled per frame by `Viewport`

### Signal Graph

Defined in [packages/shared/src/signal.ts](packages/shared/src/signal.ts) (a barrel over `signal/`). Node classes are registered in the backend registry and serialized as `GraphDescriptor` objects. The 147 built-in node kinds live under [packages/backend/src/signal/nodes/](packages/backend/src/signal/nodes/).

The VMC pipeline graph shape is hardcoded in [packages/backend/src/behaviors/vmc_receiver/graph.ts](packages/backend/src/behaviors/vmc_receiver/graph.ts) — it wires source → mapper → calibration → broadcast nodes. Other behaviors follow the same `behaviors/<kind>/graph.ts` + `manager.ts` pattern.

### Database

node-sqlite3-wasm (synchronous, WASM — no native addon). Migrations in [packages/backend/src/db/migrations/](packages/backend/src/db/migrations/). All tables are project-scoped with strict foreign key constraints. Key tables: `projects`, `scene_nodes`, `behaviors`, `asset_files`, `animation_clips`.

### Shared Types

- [packages/shared/src/types.ts](packages/shared/src/types.ts) — barrel over `types/`; `types/scene.ts` has `StageObject` (the scene node), `Scene`, `Project`, `Component` (the ECS component union — transform/light/camera/etc.), `AnimationState`
- [packages/shared/src/schema.ts](packages/shared/src/schema.ts) — Zod request validation schemas
- [packages/shared/src/signal.ts](packages/shared/src/signal.ts) — barrel over `signal/`: `Quaternion`, `BoneRotations`, `VRM_BONE_NAMES`, `SignalNodeClass`, graph type system
- [packages/shared/src/models.ts](packages/shared/src/models.ts) — mesh document types: `@model` classes in `models/<domain>.ts`, `MODELS` generated into `models.autoload.generated.ts` by `scripts/autoload.mjs` (backend `@stored` classes likewise); run `pnpm autoload` after adding a type, lint/test/build fail while the generated lists are stale (see [dev-notes/modules/mesh.md](dev-notes/modules/mesh.md))

# Project Documentation

Each project maintains a `dev-notes/` directory for developer-facing documentation:

- `dev-notes/ARCHITECTURE.md` — high-level overview of the project: major modules, how they fit together, key decisions and their rationale. Keep it lean; it should be enough to understand which modules are relevant, not a deep dive into each. Track the status of each module and major feature: implemented, WIP, or planned.
- `dev-notes/modules/<name>.md` — per-module detail: structure, patterns, how to extend it or add new types. Put specifics here, not in ARCHITECTURE.md.
- `dev-notes/modules/<name>/` — when a module contains multiple non-trivial implementations of the same concept (strategies, providers, handlers, adapters, etc.), use a subfolder instead. The module file becomes `<name>/index.md` and acts as an index: what the concept is, how implementations are registered or selected, and a list of the implementations with one-line descriptions. Each implementation gets its own file covering its behaviour, configuration, edge cases, and extension notes. File names should match the corresponding code identifiers. Don't pre-create files for planned implementations — list them in the index instead.

Cross-reference between module files when there are meaningful dependencies between modules. If one module's behaviour depends on or extends another, note it explicitly rather than leaving it implicit.

At the start of a new session, read `dev-notes/ARCHITECTURE.md` to orient yourself. When working in a specific module, read its module file if one exists.

Documentation is maintained by the `doc-updater` agent. Spawn it in the background (do not wait for it) in these situations, passing enough context for it to act without needing the session history:

- **Starting a task**: spawn with the task description and affected modules → it marks them WIP
- **Planning a feature**: spawn with the feature description and how it fits → it adds it as planned
- **Completing a task**: spawn with a summary of what changed, which modules were affected, and any new patterns or extension points → it updates statuses and module files

## Describing vs prescribing

Documentation must keep these two apart, because a later reader — human or agent —
cannot tell them apart from the prose alone, and will treat everything as a requirement:

- **Descriptive**: this is how the code behaves today. It can be changed by whoever has
  a reason to change it. Write it in the present indicative: "clip playback state is
  held in an in-memory map".
- **Prescriptive**: someone decided this, and reversing it needs their agreement. Say
  who decided and, where it is short, why: "**Decided:** transport actions are not
  undoable — they are view actions, not document edits."

Never write an observation in the language of a requirement ("must", "should", "always",
"never") unless it really is one. An agent that describes the current implementation as a
constraint manufactures a requirement nobody set, and every later reader inherits it — the
same failure mode as a stale comment claiming a legacy path is "deliberate", except it now
looks like it came from the user. If you are recording something you inferred rather than
something you were told, say so explicitly.

# Internationalization & Help (frontend)

All user-facing frontend text is internationalized (English + German) via
`react-i18next`, and the app carries an in-app help system (`?` buttons →
floating window / `/docs` route backed by per-locale markdown). These are
cross-cutting: treat them as part of "done" for **any** UI change, not as a
separate module you only touch when working "on i18n".

- **Never hardcode user-visible text.** Use `useTranslation('<namespace>')` and a
  key. Add the key to **both** `packages/frontend/src/i18n/locales/{en,de}/<namespace>.json`
  with matching structure; German must be a real translation (use the vocabulary
  table in the module doc). Validate the JSON — German curly quotes are `„ … "`;
  a straight `"` breaks the file.
- **New feature / concept / panel:** add or extend the relevant
  `packages/frontend/src/help/content/{en,de}/<topic>.md` page (with `{#anchor}`
  section ids) and place a `HelpButton` next to the new control pointing at it. A
  feature shipped without a hint/doc section is incomplete for non-technical
  users.
- **Renaming/removing a concept:** update the doc prose, the affected
  `HelpButton topic/anchor` references, and the vocabulary table; grep for a
  `{#anchor}` before deleting it (removing one silently breaks every `HelpButton`
  that targets it).

See [dev-notes/modules/i18n-help.md](dev-notes/modules/i18n-help.md) for the full
conventions, namespace list, and step-by-step recipes.

# Testing

Testing is a cross-cutting concern — treat it as part of "done" for any new feature or bug fix, not as a separate phase. See [dev-notes/modules/testing.md](dev-notes/modules/testing.md) for full harness docs, recipes, and how to read the coverage signals.

## What to add when shipping a feature

| What changed                              | What test to add                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| New backend route or business logic       | Vitest test in `packages/backend/test/` using `makeTestApp()` (routes) or `buildGraph` (signal nodes) |
| New Zustand store action or frontend hook | Vitest/jsdom test in `packages/frontend/test/` using `renderWithProviders`                            |
| New UI panel or interactive flow          | Playwright spec in `e2e/tests/` seeded via REST, asserted via REST read-back                          |
| New interactive control                   | Add `vs-<name>` CSS class → `node e2e/scripts/controls.mjs bless` → exercise in a `cov-*.spec.ts`     |

## Key rules

- **`vs-` handles are required for new interactive controls.** Every clickable / typeable / selectable element that isn't already covered by role+name selection needs a `vs-<name>` CSS class. Forward it via `className` prop on reusable components. Run `controls.mjs bless` after adding.
- **No test-only metadata in `src/`.** Opt-out belongs in `e2e/coverage-ignore.json`, never as `data-*` props.
- **Controlled inputs use `.click()` + REST poll, never `.check()`.** Checkbox and select values driven by server state only update after the PATCH round-trip; `.check()` would race.
- **DB isolation is automatic.** `VSPARK_DB_PATH=':memory:'` is set in `packages/backend/vitest.config.ts` for all backend tests. Call `makeTestApp()` in `beforeEach` for a fresh DB per test.
- **Coverage gates are enforced on `test:coverage`, not `pnpm test`.** Plain `pnpm test` is fast and coverage-free; CI collects coverage separately. Never lower a threshold — ratchet it up as coverage improves.

# Flagging stale docs

Docs drift as the code changes. Whenever you read documentation during a task — `CLAUDE.md`, `dev-notes/`, `README*.md`, or inline comments — and notice it contradicts the current code (wrong file paths, renamed tables/types, removed modules described as present, outdated counts), **flag it to the user and offer to fix it**. Don't silently skip past it just because it's outside your immediate task.

- **Verify against the actual source before editing** — never trust one stale doc to correct another; confirm the current truth in the code (file, symbol, count).
- **Distinguish genuine staleness from intentionally historical notes.** Breadcrumbs like "renamed from `node_components`", "(formerly X)", "migration filename kept", or "Phase 2: all 54 nodes" are deliberate context — leave them.
- Small, verified fixes: make them as part of your work in a separate `docs:` commit. Larger drift: surface it and let the user decide scope rather than ballooning the task.

# Git

## Clean working tree before starting

Before starting any new feature branch — and before any non-trivial task — run `git status`. If there are uncommitted modifications or untracked files that look like in-progress work from a prior session, **stop and ask the user how to handle them** rather than working on top of them. Carrying someone else's uncommitted state into a new feature branch risks accidentally overwriting their work, mixing it into your commits, or having to revert files mid-task and losing it. Acceptable resolutions: (a) ask the user to commit/stash/discard, (b) stash them yourself with the user's explicit confirmation, (c) work on a different branch and come back later. Do not silently proceed.

## Branches

Work happens on feature branches, never directly on `dev` or `main`.

- Branch naming: `feature/<description>` or `bugfix/<description>`
- Create a branch at the start of any non-trivial task if one doesn't exist yet
- Feature branches merge into `dev` directly (no PR required)
- Merges from `dev` into `main` always go via a PR
- Every merge into `main` must be accompanied by a semver tag (e.g. `v1.2.0`), inferred from conventional commits since the last tag:
  - `fix:` → patch bump
  - `feat:` → minor bump
  - Any breaking change (`BREAKING CHANGE` in footer or `!` suffix) → major bump
- The `dev` → `main` PR must carry a `release:patch` / `release:minor` / `release:major` label matching the bump above. Note: `gh pr edit --add-label` fails on this repo (classic-Projects GraphQL deprecation); apply the label via REST instead: `gh api repos/<owner>/<repo>/issues/<n>/labels -f "labels[]=release:minor"`

## Commits

Use conventional commit messages: `feat:`, `fix:`, `chore:`, `refactor:`, `docs:`, `test:`.

On a feature branch, commit proactively at natural stopping points — when a coherent unit of work is complete and the code is in a working state. Don't accumulate a session's worth of changes into one commit.

Before switching to a new task or context, run `git status`. If there are uncommitted changes, complete and commit them first rather than carrying dirty state across task boundaries.

## Commit and push before slow verification

When a change is complete and passes the fast gates (`pnpm lint` + the relevant Vitest suites), **commit and push it before running any slow end-to-end verification** — a Playwright run, a booted-stack check, or anything that takes more than a few seconds. The point is that the user can `git pull` and confirm the change locally straight away instead of waiting on the e2e run to finish.

- Order: fast gates → commit → push → _then_ the slow e2e/Playwright/booted-stack verification.
- If the slow verification then reveals a problem, fix it in a **follow-up commit** (and push again). Don't hold the first commit back waiting for e2e to go green.
- Never let a slow verification gate the push of an otherwise-passing change. Lint/type-check and unit/API tests remain a hard pre-commit gate; e2e is a post-push confirmation, not a pre-commit one.
- Any temporary instrumentation added purely to drive the verification (debug hooks, exposed globals, sampling scripts) must be reverted and kept out of the pushed commit.

## Committing only on AI-owned branches

Claude commits without asking for confirmation, but **only on AI-owned feature branches**. Never commit to `main`, `dev`, or a branch containing manual work.

A branch is **AI-owned** if it is a `feature/`, `bugfix/` or `claude/` branch and every commit on it since it left its base (`dev`, or `main` if there is no `dev`) carries a `Co-Authored-By:` trailer with `noreply@anthropic.com`. Check before the first commit of a session on that branch:

```
git log --format='%h%x09%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)' dev..HEAD
```

Any commit without the Anthropic trailer means the branch has manual work. A branch with no commits since its base counts as AI-owned only if Claude created it in the current session.

If the current branch is `main`, `dev`, or not AI-owned, **branch off** first: create a new `feature/<description>` or `bugfix/<description>` from the current HEAD and commit there. Never add commits to the user's branch. Mention the new branch name to the user when you create it.

Never skip hooks (`--no-verify`).

# Handoffs

Implementation work can be handed off from a planning session to another session: a cloud session at claude.ai/code (`cloud-handoff` skill) or a separate local session (`start-claude-session` skill). Handoff plans go in `dev-notes/plans/<descriptive-name>.md`, based on `dev-notes/plans/plan-template.md`.
