# Preset Library

**Status: Implemented.**

Per-project library of serialised scene-node and compose-layer subtrees, with optional asset embedding. Presets are **portable across projects**: any DB id referenced inside a serialised subtree is replaced with a placeholder on export and re-bound to a freshly minted id on import.

Backend: `packages/backend/src/presets/`. Routes: `packages/backend/src/routes/presets.ts`. DB: migration 017 (`presets` table; per-project, cascade on project delete). Frontend: `components/editor/PresetLibrary.tsx` (bottom-dock drawer).

## What a preset contains

A preset payload (`format: 'vspark.preset.v2'`) is rooted at either a scene node or a compose layer and includes its **entire subtree** plus everything attached to it:

- **Scene-node root** — recursive `scene_nodes`, plus per-node `behaviors` (table renamed from `node_components` in migration 022), `camera_effects`, owned logic (`logic` where `owner_kind = 'scene_node'`; table renamed from `graphs`), owned track clips (`track_clips` where `owner_node_id` is in the subtree), and `animation_clips`.
- **Compose-layer root** — recursive `compose_layers` (via `parent_id`, migration 016), plus owned logic (`logic` where `owner_kind = 'compose_layer'`) and owned track clips.

Track clips carry their **event/marker lane** as well as scalar lanes/keyframes: `serialize.ts`'s `serializeClipEvents()` emits an `events` array per clip (each: `presetId`, `t`, `action`, `targetKind`, `targetPresetId` remapped through the same `realToPreset` map as lanes, `payload`); `deserialize.ts` premints event presetIds and carries the events into the clip document it commits (resolving `targetPresetId` via `resolveId`). See [track-clips.md](track-clips.md).
- **Assets** — referenced files (avatar GLB, animation clip sources, etc.) are listed in an `assets[]` array. With `embedAssets: true` the file bytes are base64-inlined; without, only the SHA-256 hash + original path are recorded, and import attempts to match an existing asset by hash. See `presets/assets.ts`.

`lightsFollowRotation: true` marks a scene-node payload written since directional and
spot lights shine along their rotation (the serializer and the built-in helpers set
it; the format stays `vspark.preset.v2`). A payload without it — a saved preset from
before, an old preset file or clipboard text — has its unrotated directional and spot
lights aimed where they used to shine as it is instantiated, through the parents it is
placed under (`aimLegacyPresetLights` in `deserialize.ts`; rule in
[scene-graph.md](scene-graph.md#light-aim)). A marker field was used rather than a
format bump because of the "no v3" decision below; that decision was about multi-root
presets, so a v3 for this was not ruled out by it — the marker was chosen as the
smaller change.

`exportedFrom: { projectId, rootSceneNodeId, rootId, rootIds? }` is audit-trail metadata and is **deliberately excluded from id substitution** (replacing the source rootId with a placeholder would be misleading; the field is never read on import). See `fd6e6cb`.

## Several roots in one preset

Step 5 of [plans/multi-select.md](../plans/multi-select.md). A preset can be made from
several elements of one kind (several scene nodes, or several compose layers). The
format stays `vspark.preset.v2`: each root becomes one top-level entry (an entry
without `parentPresetId`) in the node / layer list. **Decided** (user, 2026-12-17): no
v3 and no mixed 3D/2D presets.

- **Serialize** ([presets/serialize.ts](../../packages/backend/src/presets/serialize.ts)).
  `serializeSceneNodeSubtree` / `serializeComposeLayerSubtree` take one root id or a
  list (duplicates dropped). `subtreesOf(roots, descendants)` drops roots that sit
  inside another selected root, so they come along once with their ancestor. With more
  than one remaining root, `exportedFrom.rootIds` lists them; with one, the payload is
  as before. A single `compose_scene` root still takes the whole-scene path. Compose
  layer order is kept (covered by a test).
- **Routes** ([routes/presets.ts](../../packages/backend/src/routes/presets.ts)).
  Create and serialize accept `rootIds: string[]` beside `rootId`, read through
  `rootsOf(body)`. In `@vspark/shared` `schema.ts`, `rootId` is optional with a refine
  requiring `rootId` or a non-empty `rootIds`; `exportedFrom.rootIds` is optional.
- **Instantiate** ([presets/deserialize.ts](../../packages/backend/src/presets/deserialize.ts)).
  The result carries `rootIds` — every new top-level element, in the preset's order —
  beside `rootId`. Layers are created parents first, siblings by `order`
  (`inPresetOrder`), and a node's behaviors by `sortOrder`; each goes after its siblings, so new
  layers land in front of what is there.
- **Frontend.** `api.createPreset` / `api.serializePreset` accept several ids. The
  Preset Library's Save (title "Save the selected nodes or layers as one preset") and
  copy use `elementRoots(state)` from `store/listSelection.ts`
  ([frontend.md](frontend.md#multi-selection--storelistselectionts)). Clipboard and
  drag paths: [clipboard.md](clipboard.md), [scene-graph.md](scene-graph.md#selecting-several-nodes),
  [compose.md](compose.md#selecting-several-layers).
- **Tests.** `packages/backend/test/api.presets.test.ts` (multi-root, nested root
  skipped, layer order kept); `e2e/tests/cov-multi-copy.spec.ts`.

## Built-in presets (shipped, read-only)

`packages/backend/src/presets/builtins.ts` aggregates `BUILTIN_PRESETS` — presets
bundled with the app, authored as plain `vspark.preset.v2` objects (the backend
bundle has no JSON-module support). The definitions are split across
`presets/builtin_presets/`: `helpers.ts` (shared construction helpers),
`particles.ts`, `chat.ts`, and `alerts.ts`, all re-exported and combined by
`builtins.ts`. They are served read-only and never touch the `presets` table:

| Method + path | Purpose |
|---|---|
| `GET /api/presets/builtin` | List built-in summaries (`id, name, description, rootKind, builtin: true`). |
| `GET /api/presets/builtin/:id` | Full built-in incl. `payload`. |

These routes are registered **before** `/presets/:id` so the literal `builtin`
segment isn't captured as an id. The frontend (`PresetLibrary.tsx`) shows them
in a separate **Built-in** section above project presets, with a Use button and
no delete. Add more by appending objects to the relevant `builtin_presets/` file.

Ships with a Three-Point Lighting rig and an Organizer Group scaffold, plus:

- **Chat overlays** (`chat.ts`):
  - Chat overlay as a 2D compose `feed` layer (graph: `overlive_chat_feed` →
    `set_data` scoped to the layer).
  - Chat overlay as a 3D `feed` scene node (same graph pattern, scoped to the node).
  - Scrolling chat messages in 3D — a hidden `text_canvas` template + track clip
    sweeping `position.x` right→left (graph: `overlive_chat_message` → random Y +
    random Z → `spawn_clip` → `set_text` / `set_scene_node_param` via `spawnRef`).
- **Particle generators** (`particles.ts`): Rain, Snow, Fire, Magic Sparkles,
  Sparkler — each a `particle` scene node with a tuned `components.particle` config.
- **Event alert overlays** (`alerts.ts`): Donations, Tips, Subs, Raids — each a
  compose `group` (the fade target: `config.opacity` 0 at rest) containing a badge +
  text layer (both fully opaque relative to the group), a hidden
  `audio` "Sound" layer (`visible:false`) as the sound source, an "Alert Fade" track
  clip fading the **group's** opacity 0→1→0 on a single lane (so the whole overlay
  fades in/out as one unit instead of animating each child), and a graph: `overlive` event → `pack_event` →
  `queue_events` ← `clock` pop → `unpack_event` → `start_clip` + `set_text` fired on
  each released alert. The media triggers are **no longer `media_control` graph
  nodes**: the "Alert Fade" clip carries event markers at `t=0` that `restart` the
  hidden `audio` "Sound" layer (and, for `-video` variants, the `video` badge). Since
  the clip plays on each released alert (via `start_clip`), the backend fires
  the markers into the layers' shared playback documents (see [media.md](media.md)). Each event ships
  **two variants** — an image badge (`builtin:alert-<event>`) and a video badge
  (`builtin:alert-<event>-video`) — so there are 8 alert presets
  (Donation/Tip/Sub/Raid × image/video), 18 built-ins total.

### Scene-node component bag round-trip

`serialize.ts` now also captures the `scene_nodes.components` JSON bag
(transform / light / camera / billboard config) as `sceneNodes[].componentsBag`,
and `deserialize.ts` writes it back on instantiate (was previously dropped,
leaving instantiated nodes with empty config). The field is additive and
optional — payloads serialized before this change still import (the bag falls
back to `{}`). This is what makes the built-in light rig actually render.

## Id portability — placeholder substitution

Persisting a subtree requires solving a problem that wasn't visible until logic / clips / set_*_param nodes started referencing entity ids directly inside their JSON config: every literal scene-node id, behavior id, logic id, clip id, lane id, etc. inside a `descriptor`, `layer.config`, `properties`, or `config` blob would, after import into another project, point at an entity that no longer exists.

Backend: `packages/backend/src/presets/substitute.ts`.

- **Export pass** (`makeExportSubstituter`) builds a single regex of every real id being serialised (the same `realToPreset` map collected as rows are emitted with `presetId` tags like `n5`, `c3`, `g1`, `tc4`, `ln2`, `k7`, `ce2`, `ac4`). One walk over the payload replaces each match with `__preset:<tag>`. **Occurrence-based**, not per-kind whitelist — naturally covers any future node kind or config shape.
- **Import pass** (`makeImportSubstituter`) builds the reverse `placeholderTag → newRealId` map after minting and walks the payload again before the documents are committed.

Placeholders that don't match (e.g. a Twitch account id referenced from inside a graph node's `defaultConfig.account`) are left intact — the caller / runtime surfaces them as "external refs" the user may need to rebind. See `344de06`, `fd6e6cb`.

## REST surface — `routes/presets.ts`

| Method + path | Purpose |
|---|---|
| `GET    /api/projects/:projectId/presets` | List preset summaries for a project. |
| `POST   /api/projects/:projectId/presets` | Save a serialised subtree as a named preset (body: `{ name, description?, rootKind, rootId \| rootIds, embedAssets? }`). |
| `GET    /api/presets/:id` | Fetch a single preset with full `payload`. |
| `DELETE /api/presets/:id` | Drop a preset row. |
| `POST   /api/presets/serialize` | Stateless: serialise a subtree, return the payload without saving (used by clipboard copy paths). Takes `rootId` or `rootIds`. |
| `POST   /api/presets/instantiate` | Insert payload into a target project (body: `{ payload, projectId, rootSceneNodeId? \| rootComposeSceneId?, parentId?, boneAttachment?, place? }`). `place: true` marks a fresh placement from the library: the payload first gets unique variable / trigger names and the project themes' looks and frames (`presets/placement.ts` `placeFresh` → `@vspark/shared/placement`, see [composites.md](composites.md#placement-defaults)); paste and duplicate omit it. Returns the newly minted root id and `rootIds` (all top-level elements). Accepts both `vspark.preset.v1` and `v2`. |

**Paste-onto-bone**: `instantiate` accepts a `boneAttachment` target field. When set, the root scene node is created as a child of `parentId` (typically the VRM avatar) with that bone name, so a user can paste a sword preset onto a hand bone in the scene tree.

**Instantiation writes through the mesh store.** `deserialize.ts` commits each entity to its collection — `scene_node`, `behavior`, `camera_effect`, `compose_layer`, `animation_clip`, `logic`, `track_clip` — and the persistence tap writes the rows, emits `sync.document`, and runs the lifecycle side effects. So an imported behavior's signal graph and an imported logic graph's running instance start immediately, and every connected tab sees the preset appear without reloading. Order matters: `persists` predicates gate a child on its parent's row existing, so nodes and layers are committed before the things attached to them. See [mesh.md](mesh.md).

Two things are deliberately not documents on this path: assets are materialized into `asset_files` by `assets.ts` (no collection), and a graph's `node_state` is written to the row directly after the commit — it is runtime scratch owned by the running graph, which is why the `logic` DTO leaves it out.

**Imported graphs are committed in document form.** `deserialize.ts` commits a logic graph's descriptor as `toDescriptorDoc(toGraphDescriptor(...))` — nodes keyed by id. Before this fix (on `feature/composites`) it committed the preset's list form, so per-element paths such as `descriptor.nodes.<id>…` (used by the graph editor and composite settings) addressed a list until a restart re-keyed the document from the row.

Track-clip lanes, keyframes and events are **keyed children of the clip document**, not separate documents: the whole clip goes in as one commit and the tap writes the three tables from it. See [track-clips.md](track-clips.md).

## Frontend — `components/editor/PresetLibrary.tsx`

Bottom-dock drawer (one of the editor's `bottomTab` options, alongside Assets and the Timeline tab (formerly "Clips") — see `310cbaa`). Lists project presets, supports drag-drop instantiation onto the scene tree / compose tree, name + description editing, and delete. Uses thumbnails when `thumbnail_path` is set on the row.

Preset payloads also flow through the clipboard for copy/paste of scene-node and compose-layer subtrees — see [clipboard.md](clipboard.md). The clipboard path serialises via `POST /api/presets/serialize`, ships the payload in a `ClipboardPayload` of kind `'scene-node'` / `'compose-layer'`, and re-instantiates on paste via `POST /api/presets/instantiate`.

### Selecting several presets

Multi-select step 9 (`0b348c3d`; model in
[frontend.md](frontend.md#multi-selection--storelistselectionts)). Selection kind
`preset`; ids are `<themeId>/<key>` for a theme preset, the preset id for a project
preset, `builtin:<id>` for a built-in. Preset cards had no click action, so a plain click
selects; Ctrl/Shift extend. The grid (`vs-preset-grid`) handles Esc / Ctrl+A / Delete
and shows "N selected" with a help button.

Card menu with several selected (theme and project cards through `ThemeSections`
`extraMenuItems` / `onItemMenu` / `menuCount`; built-in cards, `vs-preset-builtin-card`,
have their own `ContextMenu`):

- **Use N** — instantiates them one after another over REST. **Export N** — one `.json`
  download each. (**Decided**, user, 2026-12-19: Use all and Export all.)
- **Add to theme** (project presets) — the theme is asked once; one `meshBatch`.
- **Move to / Copy to**.
- **Delete N** — confirmation once. Theme presets are removed in one batch and are
  undoable; project presets are deleted over REST and are not undoable, which the
  dialog says. Built-ins are selectable but never deleted.

Dragging a selected card carries a `DND_PRESET` array of `PresetSource`. Help
`presets.md` `{#select-several}` (en/de). e2e `e2e/tests/cov-preset-multiselect.spec.ts`.

## Cross-references

- [scene-graph.md](scene-graph.md) — `scene_nodes` table + bone attachment (the paste-onto-bone target).
- [compose.md](compose.md) — `compose_layers` table + nesting via `parent_id` (migration 016).
- [project-graphs.md](project-graphs.md) — logic are nested into preset payloads at the right owner scope.
- [track-clips.md](track-clips.md) — track clips owned by nodes / layers in the subtree are serialised with lanes + keyframes.
- [clipboard.md](clipboard.md) — uses `presets/serialize` + `presets/instantiate` to copy/paste scene-node and compose-layer subtrees within and across projects.
- [composites.md](composites.md) — built-in alert and chat templates packaged as one object with linked settings; their payloads (`builtin_presets/composites.ts`) are instantiated through this preset path and resolved by `getBuiltinPreset`, but listed by `GET /api/presets/composites`, not `GET /api/presets/builtin`.
