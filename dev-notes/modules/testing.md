# Testing

**Status:** implemented (Phase 9 complete)

Three test tiers run across the monorepo: Vitest unit/API (packages), Playwright functional e2e (full stack), and two complementary UI coverage signals. CI runs unit and e2e as separate jobs; coverage gating is live on `shared` and enforced on `backend`/`frontend`.

## Running tests

```bash
# Unit + API (all packages, fast)
pnpm test

# Per-package
pnpm --filter @vspark/shared    test
pnpm --filter @vspark/backend   test
pnpm --filter @vspark/frontend  test

# With Istanbul coverage (generates json-summary + text-summary)
pnpm --filter @vspark/shared    test:coverage
pnpm --filter @vspark/backend   test:coverage
pnpm --filter @vspark/frontend  test:coverage

# E2e (boots real backend + frontend; Playwright)
pnpm --filter @vspark/e2e       e2e

# E2e with Istanbul frontend instrumentation (emits .nyc_output/)
pnpm --filter @vspark/e2e       e2e:coverage

# E2e by area (see "E2e areas" below)
pnpm --filter @vspark/e2e       e2e:affected [ref]   # specs the diff vs ref (default origin/dev) touches
pnpm --filter @vspark/e2e       e2e:area <name...>   # the specs of one or more areas
pnpm --filter @vspark/e2e       e2e:areas            # list areas and spec counts
pnpm --filter @vspark/e2e       e2e:areas-check      # every spec is in an area (exit 1 if not)
```

**Generated-list check.** Each package's `prelint`, `pretest` and `prebuild` (and the backend's `prebundle`) run `node scripts/autoload.mjs check`, which fails when `packages/shared/src/models.autoload.generated.ts` or `packages/backend/src/mesh/stored.autoload.generated.ts` no longer matches the `@model` / `@stored` annotations. Fix with `pnpm autoload` (root). `predev` regenerates the files, but only when `pnpm dev` starts: after adding, moving or removing a document type while dev is running, restart it or run `pnpm autoload`. See [mesh.md](mesh.md).

## Test layout

| Package | Runner | Location | Count |
|---------|--------|----------|-------|
| `shared` | Vitest | `packages/shared/test/` | 125 |
| `backend` | Vitest | `packages/backend/test/` | 693 |
| `frontend` | Vitest/jsdom | `packages/frontend/test/` | 447 |
| `e2e` | Playwright | `e2e/tests/` | 35+ |

## Tier 1 — unit (`shared`, `backend` engine/signal)

**Harness:** `buildGraph` / `pullValue` / `loneNode` in `packages/backend/test/helpers/nodeHarness.ts`. `buildGraph` no longer takes a graph host (removed with `GraphHost` in `88a48987`): a node that needs its scene node gets it through a wired `node` input in the test graph.

Nodes that hook into the outside world are tested by mocking the module they hook into: `nodes.mocapSources.test.ts` mocks `vmc/udp_socket_pool.js` (captures the subscribed listener and `onBound`, then feeds datagrams), `mesh/status.js`, `broadcast/bus.js` and `behaviors/tracking_grace.js`. Change propagation (`onGraphStart` / `onInputsChanged` / `announceChange` / `configChanged`) is covered by `engine.inputChanges.test.ts`.

```ts
import { buildGraph, pullValue } from './helpers/nodeHarness.js';

test('my node computes correctly', () => {
  const g = buildGraph({ kind: 'my_node', config: { gain: 2 } });
  g.fire('input', 3);
  expect(pullValue(g, 'output')).toBe(6);
});
```

Use `loneNode` when you only need to call a node method directly, not wire a full graph.

**DB-only tests** (no Express app, just DB access): use `resetDb` from `test/helpers/testDb.ts`:

```ts
import { resetDb } from './helpers/testDb.js';

beforeEach(async () => { await resetDb(); });
```

`VSPARK_DB_PATH=':memory:'` is set in `packages/backend/vitest.config.ts` for the whole suite so static imports of the db module don't bind to the on-disk path.

## Tier 2 — API integration (`backend` routes)

**Harness:** `makeTestApp` in `packages/backend/test/helpers/testApp.ts`.

```ts
import { makeTestApp } from './helpers/testApp.js';
import request from 'supertest';

let app: Express;
beforeEach(async () => { ({ app } = await makeTestApp()); });

test('POST /api/projects creates a project', async () => {
  const res = await request(app).post('/api/projects').send({ name: 'Test' });
  expect(res.status).toBe(201);
  expect(res.body.data.name).toBe('Test');
});
```

`makeTestApp` boots `createApp()` against a fresh `:memory:` SQLite DB with all migrations applied. Pass `{ mesh: true }` if the route under test touches the multiplayer mesh.

Each `beforeEach` call gets a completely isolated DB — no state leaks between tests.

## Tier 3 — frontend unit (jsdom + Testing Library)

**Harness:** `renderWithProviders` from `packages/frontend/test/helpers/render.tsx` — wraps the component with `<MeshProvider>` (the test mesh peer), real i18n (EN) + a `MemoryRouter`.

**Seeding state — the mesh replica is the store.** Documents (nodes, scenes, behaviors, camera effects, compose layers/scenes, clips, …) are not in the editor stores (`src/store/`); components read them from the tab's mesh peer (see [mesh.md](mesh.md#the-replica-is-the-store)). `packages/frontend/test/helpers/mesh.ts` provides a local, network-free peer:

- `testPeer()` / `testHandles()` — one fresh peer per test, opened with the shared models; `test/setup.ts` resets it after each test and mocks `src/mesh/peer` so `getMeshHandles()` / `meshBatch` use it.
- `seedEditor(state)` — keys that are mesh documents (`nodes`, `scenes`, `behaviors`, `cameraEffects`, `composeLayers`, `composeScenes`) go into the test peer (hydrated, so not on the undo stack; project-scoped docs get the open project's id), everything else into the editor stores via `setEditorState` (`test/helpers/stores.ts`).
- `setEditorState(state)` (`test/helpers/stores.ts`) — seeds or resets editor view state by field name; each key goes to the store that holds it (the editor state is split over separate stores, see [frontend.md](frontend.md#state--store-editor-view-stores)). Use it instead of a single store's `setState` when a test does not care which store a field lives in.
- `seedClip(clip)` / `clipDoc(clip)` — a track clip in record form → its keyed-by-id document form, into the peer.
- `docsOf(rtype)` — read back a collection's documents to assert a write.

Seed any other rtype with `putDoc(testPeer().collection('<rtype>'), record)` (a write) or `loadDoc` (hydrated). Records here and in `seedEditor` are flat: they name what they belong to (`nodeId`, `parentId`, …), and the helper creates the document under that parent, on stubs if needed. What a test hands to a component or a pure function is `asDoc('<rtype>', record)`. How that works, and what `toEqual` compares, is in [mesh.md](mesh.md#homes-and-the-tree). Because the test peer is not a participant it decides its own writes, so a test writes, reads back and undoes as the app does.

```tsx
import { renderWithProviders } from './helpers/render.js';
import { screen } from '@testing-library/react';

test('renders correctly', () => {
  renderWithProviders(<MyComponent />);
  expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument();
});
```

R3F/WebGL components cannot run under jsdom. Mock them:

```ts
vi.mock('../components/editor/Viewport', () => ({ Viewport: () => null }));
```

`packages/frontend/test/setup.ts` registers `afterEach(cleanup)` globally — no cleanup boilerplate needed per file. The same `afterEach` also clears `localStorage` and calls `resetFoldsForTests()` (`src/lib/folds.ts`), so remembered open/closed states do not leak between tests.

**i18n key check.** `test/i18n.keysResolve.test.ts` scans `src/` for `t('key')` / `t('ns:key')` calls with a literal key and asserts each resolves in both EN and DE (namespace from the prefix, the `ns` option, or the file's `useTranslation(…)` / `getFixedT(…)`; plural `_one` / `_other` forms and object keys count). Keys built at run time are not checked. A floor on the number of checked keys guards against a broken pattern passing vacuously. See [i18n-help.md](i18n-help.md#keeping-i18n--help-in-sync-with-the-app).

## Tier 4 — e2e functional (Playwright)

Specs live in `e2e/tests/`. Each spec seeds state via REST (`e2e/fixtures/seed.ts`) and drives the browser, asserting via DOM and REST read-back — never hardcoded visible strings (use `vs-` handles or ARIA role + accessible name).

```ts
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode } from '../fixtures/seed';

test('my flow', async ({ page, request }) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'MyNode', 'group');

  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-my-control').click();

  await expect.poll(async () => {
    const res = await request.get(`/api/scene-nodes/${nodeId}`);
    return (await res.json()).data.someProp;
  }, { timeout: 10_000 }).toBe('expected');
});
```

The Playwright `webServer` block (in `e2e/playwright.config.ts`) boots a real backend + Vite frontend on ports `PW_BACKEND_PORT` / `PW_FRONTEND_PORT` (defaults 3001/5173, the dev stack's ports; outside CI Playwright reuses a server already listening there — `reuseExistingServer`) against a pid-stamped temp DB — override these env vars to run specs concurrently on different ports.

### Two-server suite (multiplayer)

`e2e/playwright.multiplayer.config.ts` boots a local rendezvous, two backends (A
and B, separate databases and identities) and a frontend per backend, then runs
`e2e/tests-mp/`: pairing, a collab scene shared by A and mounted by B, edits in
both directions (REST read-back on the other server), a rename in B's editor
showing up in A's editor, a drag on A previewing live on B, B's tab getting
A's tab's traffic over a direct link, and iFacialMocap frames (sent over UDP) on
A's avatar reaching B's tab and ending when the avatar is deleted. Since phase 5 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md) a mount is a document of
B's project (`POST /api/connections/collab/mount` answers `{ mountId }`), and
three tests cover it: deleting the mount over REST leaves A's scene untouched,
empties B's cache and a second mount brings the content back; a tab on B
deletes the mounted scene in the scene graph and one undo (`Ctrl+Z`) brings it
back; and A unsharing the scene (`unshare-all`) drops B's copy. B's REST reads
of A's scene id (`GET /api/scenes/<id>/nodes`) go through B's mesh replica.
It is the only place server↔server mesh traffic runs
over real WebRTC. Separate from the main suite (five processes, fixed ports
8799 / 3301–3302 / 5301–5302, so both can run at once):

```bash
pnpm --filter @vspark/e2e e2e:mp
```

### Synthetic drags in the scene tree

The scene tree keeps the dragged node in React state, so a spec that fires a synthetic
drag (`dispatchEvent` in `page.evaluate`) dispatches `dragstart` and `drop` in separate
`evaluate` calls with a short wait between them, so the state is set before the drop
reads it. Example: `e2e/tests/cov-scene-multiselect.spec.ts`.

### Controlled inputs (PATCH round-trips)

Checkbox / select values driven by server state must be clicked, not `.check()`-ed — `.check()` requires the checkbox to flip synchronously, but the state only updates after the PATCH round-trip. Use `.click()` and verify via REST poll.

## E2e areas (running only the affected specs)

`feature/e2e-areas`, 2026-12-29. A full e2e run (83 specs) takes 10+ minutes, and
Playwright's own `--only-changed` doesn't help because specs don't import app code. So
the specs are grouped by app area in [e2e/areas.json](../../e2e/areas.json), and
[e2e/scripts/areas.mjs](../../e2e/scripts/areas.mjs) maps a diff onto them.

- **The map.** `areas.<name>` has a `description`, `specs` (file names in `e2e/tests/`)
  and `sources` (repo-relative globs, `*` within one path segment, `**` any depth). A
  spec may sit in several areas. Areas today: `stage`, `compose`, `logic`, `behaviors`,
  `actions`, `looks`, `clips`, `assets`, `media`, `shell`, `mesh` (`e2e:areas` prints
  them with counts). `core` lists files every spec depends on (root and package
  manifests, the lockfile, Vite config, `main.tsx`, `App.tsx`, `pages/Editor.tsx`,
  the shared editor stores (`projectStore`, `selectionStore`, `layoutStore`, `catalogStore`, `clipboardStore`, `liveViewStore`, plus `editorTypes.ts`, `prefs.ts`, `listSelection.ts`), the frontend mesh core, backend entry / mesh / db / projects,
  `packages/shared/src/**`, `e2e/fixtures/**`, the Playwright config). `ignore` lists
  files that select nothing (`**/*.md`, `dev-notes/**`, unit tests under
  `packages/*/test/**`, `plugin-sdk`, `rendezvous`, `output-window`, the map and the
  scripts themselves, `.github/**`, …).
- **`affected [ref]`** diffs the working tree (committed, staged, unstaged and
  untracked files) against the merge base with `ref` (default `origin/dev`). Per file:
  a changed spec selects itself; an ignored file nothing; a core file every spec; a file
  in one or more areas' `sources` those areas' specs; **a file in no area and not
  ignored selects every spec** and is printed, so an unmapped file is never skipped
  silently. With `--run` (the `e2e:affected` / `e2e:area` scripts pass it) it starts
  Playwright on the list; arguments after `--` go to Playwright. Pass
  `PW_FRONTEND_PORT` / `PW_BACKEND_PORT` as for any run.
- **Busy default ports.** Before starting Playwright, `--run` refuses to start (exit
  code 2, with a hint to set free ports) when 5173 or 3001 is in use and the matching
  `PW_FRONTEND_PORT` / `PW_BACKEND_PORT` is not set, because Playwright would reuse
  that server (a running dev stack) and seed its database (`defaultPortsBusy` in
  `areas.mjs`; skipped under `CI`; commit `2c8210a5`). A plain
  `pnpm --filter @vspark/e2e e2e` has no such check.
- **`check`** fails when a spec in `e2e/tests/` is in no area, and warns about listed
  specs that don't exist. It is not wired into CI (no `.github` workflow calls it).

*Keeping it up to date:* a new spec goes into at least one area's `specs` (run
`e2e:areas-check`); a new source folder or file goes into the `sources` of the areas it
affects (or `core` / `ignore`). An `affected` run that reports unmapped files is the cue
to extend the map. The map is a hand-kept approximation: a change whose effect reaches
past its area's specs is caught only by a full run.

## Known e2e issues

As of `dev` at `712452fc` (2026-12-29):

- `e2e/tests/cov-video-offair-frames.spec.ts:83` ("an off-air page draws at the set
  rate and recovers at once") is flaky.

Fixed since `43a7666e`: `cov-logic-canvas.spec.ts:31` (the logic header rename step)
failed consistently: the `SignalGraphCanvas` wrapper focused itself on every
`mouseenter`, and opening the header rename (an input inside the wrapper) fires one, so
the field lost focus and closed. The wrapper now takes focus only when focus is not
already inside it and not in a text field (`bugfix/logic-header-rename`, `bc00462c`).

## UI control coverage signals

Two complementary metrics share an honest denominator: every interactive control enumerated from the TS AST by `e2e/scripts/controls.mjs`.

### 4a — Control coverage (which controls does a test exercise?)

```bash
pnpm --filter @vspark/e2e e2e   # control coverage prints at the end of every run
```

Output:
```
UI control coverage: 65 / 453 controls exercised (14.3%)  [12 opted out]
Instrumentation:     90 / 453 controls have a vs- handle (19.9%)
```

A control counts as **exercised** when one of its `vs-` CSS handles was interacted with during a spec. A control counts as **instrumented** when it carries a `vs-` class in the source.

To add a control to the exercised set:
1. Add a `vs-<name>` class to the element in the source (forward it via `className` if it's a reusable component).
2. Run `node e2e/scripts/controls.mjs bless` to update `e2e/controls-manifest.json`.
3. Write or extend a `e2e/tests/cov-*.spec.ts` that interacts with `.vs-<name>`.

To opt out a control that can't be meaningfully e2e-tested, add it to `e2e/coverage-ignore.json` (by handle, file path, or glob). Never put opt-out metadata in the `src/` markup.

**Reusable input components** are listed in the `COMPONENTS` set in `e2e/scripts/controls.mjs` (`NumInput`, `VecInput`, `SliderInput`, `DraftText`, `DraftNumber`, `SettingCheck`, `ColorPicker`). Each usage site counts as its own control, identified by the `vs-` handle passed in through `className`; the component's own internal controls are opted out in `coverage-ignore.json` (the `numericInputs.tsx` / `draftInputs.tsx` files, and the `vs-color-picker` handle). `ColorPicker`'s popover has fixed handles `vs-color-picker-hex`, `vs-color-picker-eyedropper` and `vs-color-picker-area`; the colour specs (`cov-properties`, `cov-compose`, `cov-composites`) drive them, mocking `window.EyeDropper` for the eyedropper.

**Staleness gate:** `node e2e/scripts/controls.mjs check` prints STALE for files whose control surface changed without a bless. Wire `controls:check --strict` into CI or a pre-commit hook to prevent unblessed changes from slipping through.

### 4b — E2E code coverage (Istanbul, trend signal)

```bash
pnpm --filter @vspark/e2e e2e:coverage   # runs specs with COVERAGE=1 frontend build
pnpm --filter @vspark/e2e coverage:trend  # compare vs baseline; warns on drop
```

A sharp **drop** vs `e2e/coverage-baseline.json` is a strong negative signal (new code with no e2e path, orphaned functionality). The **absolute %** is inflated (mount alone executes large swaths); treat it as informational, not a hard gate.

## Coverage thresholds (Vitest)

Thresholds are enforced only when collecting coverage (`test:coverage` / CI), not on plain `pnpm test`.

| Package | Gate | Achieved baseline |
|---------|------|-------------------|
| `shared` | 95/90/95/95 stmt/br/fn/ln | 98.4%/92.9%/98.9%/99.2% |
| `backend` | 50/38/48/50 stmt/br/fn/ln | 56.1%/42.4%/53.0%/56.5% |
| `frontend` | 10/9/11/10 stmt/br/fn/ln | ~11.7%/~10.2%/~12.6%/~11.7% |

**Known issue** (measured 2026-12-29 on `dev`): the `shared` coverage gate fails on branches, 87.39% against the 90% threshold (statements 95.53%, functions 96.18%, lines 96.84%, all above their gates). The "Achieved baseline" row above is older than that measurement. After the mesh 0.3 class-model merge the caller reported branches at 87.6% (still failing; not re-measured for this note).

Frontend thresholds are low because R3F/WebGL paths (`Viewport.tsx`, `Avatar.tsx`, etc.) are excluded from jsdom coverage and exercised by the e2e tier instead. Raise the ratchet as non-visual coverage grows.

## Adding tests for a new feature

1. **Backend logic or route** → add a Vitest test in `packages/backend/test/`. Use `makeTestApp()` for routes, `buildGraph` for signal nodes, `resetDb` for DB-only code.
2. **Frontend store/hook** → add a Vitest/jsdom test in `packages/frontend/test/`. Use `renderWithProviders` for components.
3. **UI flow (end-to-end)** → add a Playwright spec in `e2e/tests/`. Seed via REST, assert via REST read-back.
4. **New interactive control** → add a `vs-<name>` CSS class to the element, run `node e2e/scripts/controls.mjs bless`, and add or extend a `cov-*.spec.ts` to exercise it.

When a new feature touches a module that already has a `dev-notes/modules/<name>.md`, read that file first — it describes patterns and harnesses specific to that module.

## Key files

| File | Purpose |
|------|---------|
| `packages/backend/test/helpers/testApp.ts` | Express app + in-memory DB per test |
| `packages/backend/test/helpers/testDb.ts` | Lightweight DB reset (no Express) |
| `packages/backend/test/helpers/nodeHarness.ts` | `buildGraph` / `pullValue` / `loneNode` |
| `packages/frontend/test/helpers/render.tsx` | `renderWithProviders` (i18n + Router) |
| `packages/frontend/test/setup.ts` | `afterEach(cleanup)` global; clears `localStorage` + resets folds |
| `e2e/fixtures/seed.ts` | `seedProjectScene` / `seedNode` / etc. |
| `e2e/areas.json` / `e2e/scripts/areas.mjs` | E2e areas: spec groups + source map, `affected` / `area` / `list` / `check` |
| `e2e/fixtures/controlCoverage.ts` | Playwright fixture with coverage recorder |
| `e2e/fixtures/layout.ts` | `sidewaysOverflow(locator)` (px the scrolling panel around the element overflows sideways) / `isTruncated(locator)` (text cut off) |
| `e2e/scripts/controls.mjs` | AST enumeration + bless/check/report |
| `e2e/scripts/coverage-trend.mjs` | Delta check vs `coverage-baseline.json` |
| `e2e/coverage-ignore.json` | Opt-out config (no test-only markup in src/) |
| `e2e/controls-manifest.json` | Per-file control surface hash (committed) |
