# Logic

**Status: Implemented.** This module covers the **Logic** feature — user-built standalone signal graphs. (The module was formerly called "Standalone Graphs"; the doc filename `project-graphs.md` is kept, but the source dir is now `logic/` and the user-facing concept and code identifiers are now "Logic".) It covers **all three** scopes: project, scene-node ("object"), and compose-layer. They all share a single DB table, a single REST router, and a single backend manager (`LogicManager`).

> A Logic **is** a signal graph (it owns a `GraphDescriptor` edited in the `SignalGraphCanvas` substrate editor). A [Behavior](component-managers.md) is **backed by** a signal graph but is a separate, packaged-driver concept. Keep "signal graph"/"graph" for the substrate; "logic" for this feature.

Logic exists independently of any `behaviors` row. The canonical use case is [Overlive](overlive.md) event handlers at the project scope, but any cross-cutting reactive logic can live here. See [signal-graph.md](signal-graph.md) for the underlying engine.

## Scopes

| Owner kind | Use case | Context node injected |
|---|---|---|
| `project` | Project-wide event handlers (overlive, manual triggers). No spatial owner. | none |
| `scene_node` | Logic attached to a scene node (e.g. drive that node's transform or trigger its clips). | `scene_entity` (output type `SceneNode`), fed the owner scene node id |
| `compose_layer` | Logic attached to a compose layer (e.g. drive that layer's text content / opacity). | `scene_entity` (output type `ComposeLayer`), fed the owner compose layer id |

Behavior graphs (one per `behaviors` row, hardcoded shape) are a separate concept; they're owned by the behavior manager and not surfaced through the same routes.

## DB — unified `logic` table (created as `graphs` in migration 014, renamed to `logic` via migrations 022 → 025)

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `owner_kind` | TEXT | `'project'` \| `'scene_node'` \| `'compose_layer'` \| `'action'` ([actions.md](actions.md)) \| `'behavior'` (a behavior's stored graph, run by its behavior manager, not by LogicManager — [component-managers.md](component-managers.md#stored-editable-graphs)) |
| `owner_id` | TEXT | Project / scene-node / compose-layer id |
| `name` | TEXT | |
| `enabled` | INTEGER 0/1, default 1 | |
| `descriptor` | TEXT (JSON `GraphDescriptorDoc`), default `{"nodes":[],"edges":[]}` | Nodes and edges keyed by id — see [signal-graph.md](signal-graph.md). Rows written before the keying hold the list form and are converted on read. |
| `node_state` | TEXT (JSON, keyed by node id), default `{}` | Per-node persisted state. Mirrors the `_nodeState` convention used by behavior managers, but lives on the row directly. |
| `created_at` / `updated_at` | TEXT | |

## REST surface — `routes/logic.ts`

A single generic router serves all three owner kinds.

| Method + path | Purpose |
|---|---|
| `GET  /api/projects/:projectId/logic` | List project-scope logic. |
| `POST /api/projects/:projectId/logic` | Create project-scope logic (body: `{ name, id? }`). Commits the doc; the tap persists + starts it. |
| `GET  /api/projects/:projectId/scoped-logic` | List **all** scene-node- and compose-layer-scoped logic for the project in one query, each tagged with its owner's display name (`ownerName`) and kind (`ownerNodeKind`). Powers the Logic panel's "Scoped Logic" section. |
| `GET  /api/scene-nodes/:nodeId/logic` | List scene-node-scope logic. |
| `POST /api/scene-nodes/:nodeId/logic` | Create scene-node-scope logic; manager auto-injects `scene_entity` bound to the node. |
| `GET  /api/compose-layers/:layerId/logic` | List compose-layer-scope logic. |
| `POST /api/compose-layers/:layerId/logic` | Create compose-layer-scope logic; manager auto-injects `scene_entity` bound to the layer. |
| `PUT  /api/logic/:id` | Patch `name` / `enabled` / `descriptor`. Commits the doc; the tap persists + reconciles. `400` on a descriptor the graph cannot run. |
| `DELETE /api/logic/:id` | Removes the doc; the tap stops the runtime and deletes the row. |

`mapLogicRow` returns the unified `LogicRecord` shape: `{ id, ownerKind, ownerId, name, enabled, descriptor, createdAt, updatedAt }`.

Every `POST` accepts an optional client-supplied `id`, and every mutation writes
through the `logic` mesh collection rather than straight to SQLite — the routes
stay available to outside services, but the mesh is the single write path (see
[mesh.md](mesh.md), principle 5). The id matters for the editor: a server-minted
one would make the create server-authored, which puts it on nobody's undo stack.
A route answers `500 store not ready` when the mesh is not up (tests that boot
the app without it); persisting behind the replica's back would leave every
connected tab stale, which is the bug the write-through exists to prevent.

`LogicManager` no longer has `create` / `update` / `remove` / `list`: with the
routes writing through the collection, those had no callers. Descriptor
validation moved out of `update` into the collection `guard` below, which is
why it is exported.

## Backend lifecycle — `logic/manager.ts`

`LogicManager` (singleton `logicManager`, mounted via `routes/shared.ts`) owns the runtime instances for all three scopes.

- **`startAllEnabled()`** — called at server boot. Hydrates and starts every `enabled = 1` row across all owner kinds; `start()` skips rows of inactive projects.
- **`reconcileProject(projectId)`** — registered as a project-activation reconciler; starts or stops the project's graphs when it is switched on or off ([projects.md](projects.md)).
- **`reconcile(id)`** — called from the mesh `onCommitted` tap (`logic/lifecycle.ts`) on every committed write, whoever authored it. If `enabled` it stops then re-starts the instance (picks up descriptor + node_state changes); if disabled, stops only.
- **Descriptor validation** — `validateDescriptor()` (exported; run from the `logic` binding's `guard` in `mesh/index.ts`, so a tab-authored descriptor is checked on the same terms as one PUT over REST — a throw nacks the write and rolls the author back) runs `checkNodeOwners(d, ownerKind, 'Logic', prev)` (`backend/src/signal/registry.ts`): a node whose kind's `owners` metadata (`NodeDisplay.owners`, all owners when absent; **Decided**, user 2026-12-29) leaves this owner out is refused. So the behavior-only kinds (`behavior_id`, `component_trigger` / Behavior Trigger, `mediapipe_source`, `lipsync_source`, `api_controller_source`) are refused in all logic, the shared `settings` node (formerly `behavior_config`) everywhere but Action logic (`owner_kind = 'action'` — see [actions.md](actions.md)), and `scene_entity` outside **scene-node- and compose-layer-scoped** logic (no owner entity elsewhere). A node the previous descriptor already had (same id and kind) is kept, so a graph saved before a kind's owner list changed stays editable; only adding one is refused. A kind that is not registered (a plugin not installed) has no metadata and is not refused here. There is no check when a logic graph starts. Behaviour graphs get the same check with owner `'behavior'` in `validateBehaviorGraph` (`behaviors/storedGraph.ts`), on writes and, without a previous descriptor, when a manager loads a stored graph to run (`behaviorDescriptorToRun`, which falls back to the template on a throw). The node palette uses the same metadata through `logicKindAllowed` (see [signal-graph.md](signal-graph.md)); before `bugfix/ux-b-layout-fixes` (2026-12-29) it listed such kinds and placing one failed on save. (`feature/logic-kind-owners`, 2026-12-29, replaced the earlier hard-coded `logicKindRefusal`.) Thrown errors surface as `400` from the PUT handler. For the allowed scopes the user authors a `scene_entity` node directly; the manager feeds its `config.nodeId` = `owner_id` at start time, and the node's **output type follows the scope** — `SceneNode` for scene-node-scoped, `ComposeLayer` for compose-layer-scoped — via `inferSceneEntity` (the scope reaches inference through `SignalGraph.fromDescriptor(..., ownerKind)` → `InferGraph` → `InferCtx.ownerKind`).
- **State persistence** — a `setState(nodeId, state)` from a node declaring `static persistState` writes the JSON map back to the row's `node_state` column; every other node's state stays in the graph's scratch map and never touches the row (see [signal-graph.md](signal-graph.md) → *Scratch vs durable state*).
- **Clocks and boundary nodes** — a `clock` ticks by itself from bind to dispose, re-reading its `hz` before every tick (30 Hz when unset); the manager no longer attaches it (`Clock.attach` removed in `aece7b85`). `on_pose_broadcast` / `on_blendshapes_broadcast` / `on_arkit_shapes` act on the scene node wired into their `node` input, in any scope: in a scene node's Logic graph, wire This Entity (`scene_entity`) into them, as in a behavior graph. `LogicManager` passes no graph host — the `GraphHost` it used to pass for `scene_node`-owned graphs (`d4640eee`) was removed in `88a48987`. **Decided (user, 2026-12-22):** nodes have no access to the graph or behavior they run in except through the explicit context nodes (This Entity, This Behavior, Settings); this supersedes the earlier "a scene node's Logic graph gets its node as graph host". Migration 068 / `wireSceneTapTargets` wired This Entity into the taps of stored `scene_node` Logic graphs. `LogicManager.setActionSettings` calls `graph.configChanged()` so nodes re-check their inputs after an action's settings change. See [signal-graph.md](signal-graph.md) → *Boundary nodes hook themselves in*, *Change propagation*.

External event entry point:

```ts
logicManager.fire(graphId, nodeId, portName, value)
```

No-op if the logic is not running. Used by `OverliveManager.routeEvent()` to deliver Twitch / SE events into matching `overlive_*` nodes — see [overlive.md](overlive.md). (The `graphId` param keeps its substrate-level name; it is the logic's id.)

Iteration helper for managers that need to discover nodes across all running logic:

```ts
for (const { graphId, node, projectId } of logicManager.iterateNodes()) { ... }
```

Users: overlive event routing, `HotkeyManager`, OBS events, and the cross-graph
trigger router (`triggers/router.ts`, `send_trigger` → `on_trigger`, see
[signal-graph.md](signal-graph.md#logic-helpers--conditions-text-variables-triggers-combos)).

Context injected into every node's config: `_projectId` (the graph's resolved
project) and `_logicId` (the graph's own id, output by `logic_id`). Deleting a logic
also deletes the graph variables scoped to its id (`logicLifecycle.onRemoved`, see
[variables.md](variables.md)).

## Frontend

### `components/editor/LogicSection.tsx` (renamed from `GraphsSection.tsx`)

Inline expandable list of logic attached to a single scene node ("object") or compose layer. Reads the store's `logic` slice, fed from the mesh replica (see [mesh.md](mesh.md)); supports add / rename / toggle / delete via right-click `ContextMenu`, each authored on the tab peer through `mesh/logicWrites.ts` and so undoable. Selecting a logic sets `activeLogicId` in the store.

`setActiveLogic(id)` (store) does double duty: when `id != null` it also flips `leftTab` to `'graphs'` (the tab-id string is unchanged; the tab's UI label is "Logic"), so opening any logic — including a scoped one from the scene/compose trees — switches the main view to the writable `SignalGraphCanvas` (the substrate editor). Clearing the active logic (`null`) leaves the current tab alone. This is the mechanism behind "the main view is bound to the active tab" (see [frontend.md](frontend.md)).

The Logic panel (`LogicListPanel` in `SceneGraph.tsx`) lists three groups: **Global Logic** (project scope), **Scoped Logic** (scene-node + compose-layer owned, each row labelled with its owner name + scope), and **Behavior Logic** (the graphs the behavior managers run — editable since migration 047). All three come from the store rather than the 3-second REST poll they used to. The scoped rows are the one hybrid: the documents come from the mesh, but the owner NAME is a join the store cannot do (the panel is project-wide, while only the open scene's nodes are loaded), so `GET /api/projects/:id/scoped-logic` is still fetched for the names — re-fetched when the mesh reports an owned graph whose name is unknown, not on a timer. Behavior Logic is runtime state (`GET /api/signal/graphs`, built by the behavior managers), so it is re-fetched when a behavior or graph document changes. The Scoped Logic section exists so the active scoped logic shows as selected and can be switched without leaving the Logic tab — the inline per-owner lists in the scene/compose trees remain the place to create them.

### Selecting several logic graphs

Multi-select step 9 (`ffa47a57`; model in
[frontend.md](frontend.md#multi-selection--storelistselectionts)).
`hooks/useLogicSelection.ts` (kind `logic`) is shared by `LogicSection` (tree) and
`LogicListPanel` (Graphs tab), so one selection spans owners. Only graphs owned by a
scene node, compose layer or the project are selectable (`selectableGraph`); action and
behavior graphs are not. Rows `vs-logic-row`; the Graphs tab list (`vs-logic-list`)
handles Esc / Ctrl+A / Delete and shows "N selected" (`role=status`, string
`sceneGraph` `logic.selectSeveral`, `9c9d9097`) with a `HelpButton` to `logic.md`
`{#select-several}`. Menu with several: **Copy N / Enable N / Disable N /
Delete N** (confirm once). The single-row menu offers **Rename…** (starts the in-row
edit via `startRename`, then `commitLogicPatch`; F2 and a click on the open graph's name
do the same, see [frontend.md § In-place rename](frontend.md#in-place-rename)) for every selectable graph — scene node and layer graphs as well as
project graphs — since it moved into the shared row menu (`useLogicSelection`).

Copy N puts several `graph` items on the clipboard
([clipboard.md](clipboard.md#several-items)). Every graph paste site (`LogicSection`,
`ComposeTree` ×2, `SceneGraph` ×2) reads the items with `clipboardItems` and writes them
with `mesh/logicWrites.commitLogicPaste(owner, items)` — one batch, one undo step. Help
`logic.md` `{#select-several}` (en/de). Tests `logicWrites.test.ts`,
`clipboardMany.test.ts`; e2e `cov-logic-multiselect.spec.ts`.

### `SignalGraphCanvas` — writable

The canvas (the signal-graph substrate editor, name kept) is writable for all logic, and it reads the graph FROM THE STORE — the mesh feeder keeps it current, so another tab's edit appears without a refetch. Every edit commits the ELEMENT it changes through `mesh/logicWrites.ts`:

| Edit | Path written |
|---|---|
| move a node (on release) | `descriptor.nodes.<nodeId>.position` (`commitGraphNodePosition`) |
| drag a node (in flight) | same path, `preview` channel (`previewGraphNodePosition`) — no persistence, no undo entry |
| edit an inline literal | `descriptor.nodes.<nodeId>.defaultConfig.<port>` |
| connect / disconnect | `descriptor.edges.<fromId:fromPort:toId:toPort>` |
| delete a node | its path, plus every edge touching it, in one batch |
| paste | one batch of node + edge writes |

Only the position is written for a move, so an inline literal edited elsewhere during the drag is not written back (before 2026-12-28 the whole node was previewed and committed).

So two people can work on one graph at once: moving a node and wiring an edge elsewhere no longer collide, and each settled edit is one undo step. The backend's `onCommitted` tap reconciles the running instance on every write.

There is no local descriptor copy and no debounced PUT any more — that shape is what made concurrent edits overwrite each other, and it needed a flush-on-unmount so the last edit was not lost. Behavior graphs are documents too since migration 047 (`owner_kind = 'behavior'`), so the canvas edits them the same way; the REST fetch of running descriptors remains only as a read-only fallback for a running graph with no document.

The 500ms state poll preserves React Flow selection across reloads (see `4a72b34`); noodles are independently selectable + deletable (`61af21c`).

### `api/client.ts` — unified `LogicRecord`

Single `LogicRecord` type covers all owner kinds (project-scope helpers `getProjectLogic` / `createProjectLogic`; scoped list via `getProjectScopedLogic` → `ScopedLogicRecord`):

- `getNodeLogic` / `createNodeLogic`
- `getLayerLogic` / `createLayerLogic`
- `getLogic` / `updateLogic` / `deleteLogic` (owner-kind-agnostic — hit `/logic/:id`)

## Constraints

- Logic can't reference scene nodes / behaviors by literal id (they'd break across projects); use the injected `scene_entity` for scope-bound references or go through behavior REST surfaces.
- All event-driven entry points are external (Overlive today; future webhooks). No automatic per-frame tick beyond the descriptor's own `clock` nodes.

## Cross-references

- [overlive.md](overlive.md) — primary consumer of project-scope logic.
- [presets.md](presets.md) — preset payloads include nested logic at the appropriate owner scope; ids are placeholder-substituted so descriptors round-trip cleanly.
- [signal-graph.md](signal-graph.md) — engine, port system, node kinds.
- [component-managers.md](component-managers.md) — Behaviors: the packaged-driver concept, distinct from Logic.
