# Plan: mesh 0.3.0, class models and generated autoloading

> **Status:** implemented, merged into `dev` at `8e533b39` (2026-12-29). The
> Playwright run (left to the user) is not recorded here; a live link with a v0.25.0
> peer is not tested.

> Branch: `feature/mesh-0.3-class-models` (from `dev`)
> This plan is a starting point, not an airtight spec — ask before guessing.
> Replaces step 3 of [hub-split.md](hub-split.md) (branch `feature/hub-split-plan`):
> the per-domain registration of mesh document types.

## Goal

Move vspark from `@fennsorenn/mesh` 0.2.0 to 0.3.0 (npmjs: `mesh`, `mesh-transports`,
`mesh-react`) and declare its document types as 0.3 class models. Each type registers
itself with annotations where its domain lives; the lists the peers and the backend
storage get are written by a generator from those annotations, so there is no
hand-kept list (`MODELS` record, backend `BINDINGS` array) to edit when a type is added.

## Constraints

- **[decided]** (user, 2026-12-29) Migrate to 0.3 now; the in-depth mesh review comes
  after.
- **[decided]** (user, 2026-12-29) Document types are annotated classes (`@model`), and
  the list a peer gets is generated from the annotations. The user prefers
  self-registration via annotations; JS has no autoloading, so a generator writes the
  import list (Symfony-cache style).
- **[decided]** (user, 2026-12-29) Scope now: mesh document types only. Signal nodes and
  behaviours are not converted yet, but the generator is generic (decorator → output
  file) so they can follow.
- **[decided]** (caller brief, 2026-12-29) Behaviour stays identical: same rtypes, fields,
  validation, persistence, tab rights, wire format between vspark peers. Database
  migrations only if unavoidable.
- **[observed]** 0.3.0 is additive for vspark. Between 0.2.0 (mesh repo
  `feature/vspark-redesign`) and 0.3.0 (`c7c3e0e` on `feature/lazy-types`) the mesh
  gained `model.ts` (decorators, `modelOf`), `lazy.ts` (per-type lazy loading), the
  `models` option accepting a class list, `instances`, `loader`, `unloadIdleMs`, and
  `collection(Class)`. `wire.ts` is unchanged (`MESH_PROTOCOL` 6), the record form of
  `models` still works, and nothing vspark calls was removed. Verified: bumping the
  three packages with no code change passes `pnpm lint` and `pnpm test`.
- **[observed]** Wire compatibility: model declarations are local to each peer (parent,
  channels, clock fields, mount); the link handshake compares `MESH_PROTOCOL` and
  `MODELS_VERSION` only. With both unchanged (6 / 6) a 0.3 peer links with a 0.25.0
  vspark peer (0.2.0 mesh).
- **[observed]** vspark already uses standard (TC39) decorators with `ctx.metadata`
  (`shared/src/node_decorators.ts`, the signal node classes); TypeScript 5.9, esbuild
  0.21.5 (Vite 5) / 0.27 (tsx, vitest) / 0.28, `lib: ESNext.Decorators`. The mesh
  polyfills `Symbol.metadata` when `model.ts` is evaluated, which is before any class
  importing its decorators. The backend bundle targets `node22` (esbuild lowers
  decorators for every target).
- **[observed]** Neither rpg_manager nor volleyball uses class models yet (both stayed
  on the record form in their 0.3 migrations), so vspark is the first consumer.

## Inventory (2026-12-29)

Where each part of a document type is declared today:

| What | Where | Types |
| --- | --- | --- |
| Mesh declaration: parent, channels, clock fields, mount | `shared/src/models.ts` (`MODELS` record, `MODELS_VERSION` 6) | 41 vspark types (+ built-ins `home`, `share` in the mesh) |
| Which types a tab opens | `shared/src/models.ts` `TAB_MODELS`; `frontend/src/mesh/peer.ts` adds `share` | 40 (all but `node_stream`) |
| Scene grant/subscription type list | `shared/src/models.ts` `SCENE_TREE_TYPES` | 16 |
| Server storage: table, tab rights, server checks, `persists`, `beforeSave`, `onSaved`, `onRemoving`, `onRemoved`, `withPrev` | `backend/src/mesh/index.ts` `BINDINGS` (one array) | 22 vspark types + `share` |
| Row ⇄ document mapping (load / save / remove) | `backend/src/sync/resources.ts` `defineResource` (a runtime registry, filled on import) | the same 23 |
| Runtime (unpersisted) types: opened, checked and granted by their module | `backend/src/mesh/{runtime,status,plugins,pluginCatalog,spawns,variables,streams,obsCommands,hotkeyCommands,projectArchiveCommands,themeFileCommands,libraryCommands}.ts`, `audio_output/manager.ts`, `video_output/manager.ts` | 18 |
| Document TypeScript shapes | `shared/src/types.ts` and domain modules (`SceneNode`, `AudioSettings`, …) | — |

Persisted (in `BINDINGS`): `share`, `scene_node`, `behavior`, `camera_effect`,
`compose_layer`, `track_clip`, `animation_clip`, `scheduled_animation`, `logic`,
`action`, `variable`, `emotion_profile`, `plugin_account`, `plugin_app`,
`clip_playback`, `media_playback`, `audio_settings`, `asset_file`, `video_settings`,
`theme`, `look`, `project`.

Runtime only: `runtime_override`, `spawn`, `data_field`, `viewer_presence`,
`audio_route`, `video_route`, `sound_cue`, `server_status`, `runtime_variable`,
`plugin`, `plugin_name`, `plugin_catalog`, `plugin_command`, `plugin_status`,
`obs_command`, `hotkey_command`, `project_archive`, `theme_file`, `library_command`,
`node_stream`.

## Out of scope

- Signal nodes and behaviours (they keep their explicit registry lists for now).
- `sync/resources.ts` (row ⇄ document mapping): stays a separate registry. **[inferred]**
  Natural follow-up: the load / save / remove become statics of the `@stored` class.
- The runtime types' grants and checks in their modules: they are not storage, so
  `@stored` doesn't cover them; they stay where they are.
- Lazy loading, instance mode, storage adapters: vspark keeps plain documents and loads
  everything (0.3 defaults).
- Replacing the document interfaces in `shared/src/types.ts` with the classes.

## Approach

### 1. Upgrade (no code change)

Bump the three packages to `^0.3.0`; the lockfile changes. Record form keeps working.

### 2. Shared model classes

**[inferred]** One `@model(rtype, { channels })` class per type in
`packages/shared/src/models/<domain>.ts` (scene, compose, clips, logic, runtime,
output, looks, variables, projects, plugins, commands), not inside the existing domain
modules: half the types have no shared domain module, `types.ts` is about to be split
(hub-split step 2), and the generator does not care where a class lives, so moving one
later is a one-line diff in the generated file. `models.ts` stays the entry point
(`@vspark/shared/models`, no new subpath): `MODELS_VERSION`, `TAB_MODELS`,
`SCENE_TREE_TYPES`, `remoteRefOf`, and `MODELS` = the generated class list.

- A parent that is "the id in field F, if non-empty" is `@parent(rtype) @field(kind) F`.
- A parent that depends on the document (`scene_node`, `logic`, `spawn`, …) or that
  accepts an empty string (`typeof d.x === 'string'`, not `nonEmpty`) is a static
  `parent(doc)`: `@parent` treats `''` as no parent, so using it there would change
  behaviour for a malformed document.
- `clockFields` → `@clockField()`; `mountOf` → static `mountOf`.
- **[inferred]** Fields: each class declares the fields its declaration reads (parent,
  clock, mount fields) with `@field(kind)`, not the whole document. The mesh reads the
  field list only in instance mode (off); a full field list would be a second copy of
  the document shape next to `types.ts` until the interfaces are replaced (out of
  scope). Adding fields later is additive.
- No shared type has a `validate` today; none is added.
- `MODELS_VERSION` stays 6: the compiled declarations are the same as the records.

### 3. Backend `@stored`

`packages/backend/src/mesh/stored.ts`: `@stored({ table, clients, withPrev? })` on a
backend subclass of the shared model, with optional statics `check` (server-side checks,
run after the shared declaration's — today's `binding.validate`), `persists`,
`beforeSave`, `onSaved`, `onRemoving`, `onRemoved`. The decorator records the options in
a map keyed by class; `storedBinding(cls)` gives the plumbing the rtype (from the
model, or `rtype` for the built-in `share`) and the hooks.

- **[inferred]** The server check is named `check`, not `validate`: a static `validate`
  on the subclass would shadow the shared class's `validate` if one is ever added, and
  the backend peer is given the shared classes as models (identical declarations on
  both sides), so the server check is applied as the collection's local `validate`, as
  today.
- Each stored class lives with its domain on the backend (`<domain>/stored.ts`); the
  guards defined in `mesh/index.ts` (`guardProject`, `guardAudioSettings`, …) move with
  them. `mesh/index.ts` keeps the plumbing (persistence tap, hydration, caches,
  tombstones, grants, peer setup) and iterates the generated list; `BINDINGS` goes.
- The helpers the hooks share (`rowExists`, `homeHere`, the bound collections,
  `TAB_AUTHORED`, `TAB_READ_DELETE`) move to `mesh/stored.ts`, so domain files don't
  import `mesh/index.ts`.

### 4. Generator `scripts/autoload.mjs`

- Root `scripts/autoload.mjs` (TypeScript compiler API, `typescript` from the root
  devDependencies), with its targets in the script: decorator name + the module it is
  imported from, the source roots, the output file, the export name, and optionally the
  decorator argument that is the class's key (the rtype) to emit a key union type.
  Targets now: `@model` from `@fennsorenn/mesh` in `packages/shared/src` →
  `packages/shared/src/models.autoload.generated.ts` (`AUTOLOADED_MODELS`,
  `AutoloadedModelName`); `@stored` from `mesh/stored.ts` in `packages/backend/src` →
  `packages/backend/src/mesh/stored.autoload.generated.ts` (`AUTOLOADED_STORED`).
- Only exported classes count (an unexported decorated class is an error). A
  decorator is matched by its import, not its name alone.
- Deterministic order: by file path, then position in the file. **[observed]** Order
  doesn't matter: `share` came first in `BINDINGS` "so the shares are held when the
  scene nodes that mount them hydrate (… this only spares a transient)". In 0.3,
  `noteMount` keys a mount by its share id whether or not the share is held, and
  `shareHeld` reconciles it when the share arrives, so either order ends with the same
  subscription, and nothing is sent in between: hydration runs synchronously inside
  `initBackendMesh`, before any link can come up.
  `project` already hydrates last today, after the nodes that hang off it.
- Output is formatted with the repo's Prettier config. `node scripts/autoload.mjs`
  writes; `node scripts/autoload.mjs check` exits 1 naming stale files (like
  `e2e/scripts/controls.mjs check`).
- Wiring: `predev` writes (backend, frontend); `prelint`, `pretest`, `prebuild`,
  `prebundle` check (shared, backend, frontend). Root scripts `autoload` /
  `autoload:check`.

### 5. Tests and docs

- `shared/test/models.parents.test.ts` runs against the classes; a test compares each
  class's compiled declaration with the 0.2 record (kept in the test as the reference
  for this migration).
- A generator test (fixture files → output; `check` on a stale file).
- `e2e/areas.json` for the moved / new files; `areas.mjs check`, `controls.mjs check`.
- `dev-notes/modules/mesh.md` "Adding a document type" recipe: via the doc-updater.

## Acceptance / verification

- `pnpm lint` 0 errors, `pnpm test` green, `pnpm build`, `pnpm --filter
  @vspark/backend bundle`, `node scripts/autoload.mjs check` clean.
- `e2e/scripts/areas.mjs check`, `controls.mjs check`.
- Playwright e2e: run by the user (shared ports).

## Output

Pushed branch `feature/mesh-0.3-class-models`; not merged.

## As built (2026-12-29)

Where it differs from or adds to the approach above (inferred while building, not
decided by the user):

- **Upgrade:** no code change was needed; the record form kept working.
- **Classes:** 41 `@model` classes in `packages/shared/src/models/` (clips,
  commands, compose, emotion, logic, looks, output, plugins, projects, runtime,
  scene, variables; helpers in `parents.ts`). `test/models.classes.test.ts` compares
  every compiled declaration with the frozen version 6 records
  (`test/fixtures/models.v6.records.ts`) on ~4,400 probe documents, so
  `MODELS_VERSION` stays 6. `@parent` is used only where the record used
  `nonEmpty` (`@parent` treats `''` as no parent); `typeof … === 'string'` parents
  stay statics (`stringRef`).
- **Exports:** the generator re-exports the classes (`reexport`), so
  `@vspark/shared/models` exports them by name (`export *` of the generated file)
  for the backend subclasses; `modelDecl(rtype)` replaces `MODELS.<type>.parent`
  lookups (`backend/src/mesh/runtime.ts`, tests).
- **Stored classes:** one `<domain>/stored.ts` per backend domain — new folders
  `scene/` (scene_node, camera_effect, animation_clip, scheduled_animation),
  `compose/`, `looks/`; existing `behaviors/`, `behaviors/emotion_detection/`,
  `track_clips/`, `media_control/`, `logic/`, `actions/`, `variables/`,
  `plugins/accounts/`, `audio_output/`, `video_output/`, `assets/`, `projects/`;
  `StoredShare` in `mesh/shares.ts`. The guards defined in `mesh/index.ts` moved
  with their type (`guardProject` → `projects/stored.ts`, `guardAudioSettings`,
  `guardVideoSettings`, `guardEmotionProfile`, `guardVariable`).
- **Import cycle:** the stored classes' modules import modules that import
  `mesh/index.ts`, so `mesh/index.ts` reads the generated list on first use
  (`storedTypes()`), not at module evaluation.
- **e2e areas:** `backend/src/scene/**` is in `core` (scene node persistence and
  its checks were in `mesh/**`, which is core); `compose/**` and `looks/**` in
  their areas; `scripts/autoload.mjs` ignored like `e2e/scripts/**`.
- **Wiring:** generator tests in `packages/backend/test/autoload.test.ts`.
  `pnpm dev` regenerates once at start (`tsx watch` does not rerun it).
