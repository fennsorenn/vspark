# Compose View

2D layer composition. The Compose feature lets users build a stack of image / video / browser-iframe / text / feed layers, and the 3D camera output is itself a layer in that stack (a `camera_view` layer — see below), all previewed in an editor viewport that matches what the public `ViewerPage` produces.

Status: implemented.

## Fixed-resolution stage (letterbox scale-to-fit)

Compose layout is **resolution-independent**. Each compose scene has a canonical pixel resolution (`composeScene.width` × `composeScene.height`, default 1920×1080 — new `compose_scene` rows default to 1920×1080 in `routes/compose-layers.ts`). Layer `x/y/width/height` are authored in that canonical pixel space, so the editor preview and the streamed viewer render identically regardless of window size.

`ComposeView` renders all layers into a fixed-size **stage** (`ComposeStage`, exported from `ComposeView.tsx`) whose intrinsic size is the canonical resolution; a `ResizeObserver` measures the container and the stage is CSS `transform: scale()` letterbox-fit (centered, aspect-preserving) into it. `ViewerPage` compose mode renders through the same `ComposeStage`. Helpers exported from `ComposeView.tsx`: `ComposeStage`, `composeSceneResolution(scene)` (falls back to the defaults for missing/zero dims), `DEFAULT_COMPOSE_WIDTH` / `DEFAULT_COMPOSE_HEIGHT`. The compose toolbar shows the `W × H` as a button that opens the scene settings popover; the resolution is edited there or in the compose-scene settings panel (see "Compose-scene settings panel" and "Compose toolbar, zoom and pan" below).

The letterbox area around the stage (`ComposeView`'s viewport, editor only) is drawn as **diagonal two-tone grey stripes** (`const LETTERBOX_BG` in `ComposeView.tsx`) to signal "outside the canvas".

The interaction layer is **scale-aware** so gestures map screen pixels back to canonical pixels:

- `composeHitTest.ts` exposes a module-level `composeStageScale` getter (client→canonical scale); `layersAtClientPoint` divides the client-space rect by it before hit-testing.
- `composeLayerInteractions.ts` `ComposeFrame` gained a `scale` field; `startDrag` / `startResize` divide screen-space pointer deltas by it.
- `ComposeSelectionOverlay` renders **inside** the scaled stage (in canonical coords) and takes a `scale` prop to counter-scale its chrome (handle/border sizes) so handles stay a constant on-screen size.
- The editor's scale is the **effective** scale: the fit scale, or a manual zoom (see "Compose toolbar, zoom and pan"). `ComposeView` keeps it in `scaleRef`, which `composeStageScale` returns; the stage rect from `composeViewportRect` already includes the pan offset, so hit-tests and drag conversions need no pan term.

## Compose toolbar, zoom and pan

`ComposeToolbar.tsx` (B9 of [the UX layout plan](../plans/ux-layout-b-bundles.md)) is the bar above the stage: the scene name, the `W × H` button (`vs-compose-resolution-button`), the layer count, **Scene settings** (`vs-compose-scene-settings`) and **Add to OBS** (`vs-compose-toolbar-add-to-obs`), the **Snap** / **Attach to bone** toggles (`vs-compose-snap-toggle` / `vs-compose-attach-toggle`, `aria-pressed`), zoom **−** / **%** / **+** / **Fit** (`vs-compose-zoom-out` / `-reset` / `-in` / `-fit`) and **↗ Viewer** (`vs-compose-open-viewer`, same target as the tree row's ↗). Styles in `composeToolbar.css`.

- **Popovers.** Scene settings and the resolution button open `ComposeToolbarPopover` (portal, `role="dialog"`, joins the Escape stack, closes on an outside mouse press but not on presses inside another dialog or menu, such as a colour picker) hosting `ComposeSceneProperties`; Add to OBS opens one hosting `AddToObsSection`. **Decided** (user, 2026-12-28, plan decision 33): popovers, so the layer selection is kept. The inspector still shows `ComposeSceneProperties` when no layer is selected.
- **Zoom / pan state** lives in `ComposeView` as React state (`zoom: number | null` — null follows the fit scale — and `pan` in screen px from the canvas centre); the stage transform is `translate(calc(-50% + pan)) scale(zoom ?? fit)`. Maths (ladder, wheel, zoom-around-point, pan clamp) is pure in `composeZoom.ts`. **Decided** (user, plan decision 34): a fixed ladder 10…200 %, click the % for 100 %, reset to Fit on scene change, not stored. A manual zoom is absolute (100 % = one canonical px per screen px), so it stays fixed when the panel resizes; Fit follows the panel.
- **Gestures.** **Decided** (user, plan decision 35): Alt+wheel zooms around the pointer; Space+drag or a middle-mouse drag pans. `ComposeView` catches them with capture-phase listeners on the container, before `ComposeEventCapture`; Space arms only while the pointer is over the canvas and not while typing or while an Escape-stack overlay is open, and a full-canvas grab-cursor div covers the stage while it is held.
- **Hover outline.** `ComposeEventCapture` reports the layer a click would pick (`hoverLayerAt`: topmost shown, not 2D-locked) on rAF-throttled `pointermove` with no button pressed, and sets a `move` cursor over the selected layer's body. `ComposeView` draws a thin outline (`HoverOutline`, sharing `layerCorners` with `DropHighlight`) unless the layer is selected, a drop or pan is running, or Space is held. **Decided** (plan decision 36): outline only, no name.
- **Locked layers** draw no selection chrome: `ComposeSelectionOverlay` skips the outline, handles, rotate handle and ancestor outlines of a `config.locked` primary, and leaves locked layers of a multi-selection out of the outlines and the group box (COMP-6, user's call recorded in the board: the canvas should look as a viewer sees it).

`ComposeLayerStack` and the R3F `CameraCanvas` render at canonical layout size and are CSS-scaled by the stage. The `camera_view` layer's `CameraCanvas` is **keyed on the stage size** so it remounts when the resolution changes — see "Resolution-change remount" below.

## Compose-scene settings panel

The same settings open from the compose toolbar's **Scene settings** popover (see above). Selecting a compose scene (compose tab, no layer selected) shows its settings in the right inspector via **`ComposeSceneProperties`** (exported from `ComposeLayerProperties.tsx`, wired from `PropertiesPanel.tsx` after the layer-selected branch: no `selectedComposeLayerId` → look up `activeComposeSceneId` in `composeScenes` → render `ComposeSceneProperties`). It holds:

- **Resolution** — a `VecInput` (`vs-compose-resolution`, W×H, floor 16) written to the compose scene's `width`/`height` through the mesh (`commitLayerPatch` from `mesh/multiEdit.ts`; a compose scene is a `compose_layer` document). The toolbar's resolution button (`vs-compose-resolution-button`) opens the same settings. This replaces the two `NumInput`s that used to live in the `ComposeView` header.
- **Preview background** — a source picker (`vs-compose-bg-mode`: transparent / color / image) writing `config.previewBg` (see below), with a color swatch (`vs-compose-bg-color`) or image-asset select (`vs-compose-bg-image`) shown per mode.

i18n keys under `compose.sceneProps.*` (`resolution`, `previewBgHeader`, `previewBgHint`, `previewBgMode`, `bgTransparent` / `bgColor` / `bgImage`).

### Preview background (editor-only)

A per-compose-scene `config.previewBg` (`PreviewBg` = `{ mode?: 'transparent' | 'color' | 'image', color?, assetId? }`, exported from `ComposeView.tsx`) drives the **editor** stage background via the exported helper `previewBgStyle(scene, assets)`. The default (missing / `'transparent'`) is a transparency **checkerboard** (`CHECKER_STYLE`), signalling that the real viewer/OBS output is transparent there; `'color'` fills with `config.previewBg.color`; `'image'` resolves `assetId` against the passed assets and uses it as a cover background. `ComposeView` spreads `previewBgStyle(composeScene, assets)` onto the stage. The **viewer** stage (`ComposeStage` in `ViewerPage`) stays transparent — the preview background never affects streamed output.

### Resolution-change remount

Changing the scene resolution left the `camera_view`'s R3F canvas backing stale (react-use-measure doesn't reliably re-measure a `Canvas` living inside the CSS transform-scaled stage). Fixed by keying the `camera_view`'s `CameraCanvas` on the stage size via **`ComposeStageSizeContext`** (a string context exported from `ComposeLayerStack.tsx`). Both `ComposeView` (editor) and `ViewerPage` (viewer) provide it with value `` `${canonW}x${canonH}` `` around their `ComposeLayerStack`; `CameraViewLayer` reads it and sets it as the `CameraCanvas` `key`, so the canvas remounts + re-measures on a resolution change. `CameraCanvas` keeps `resize={{ offsetSize: true }}` (measures unscaled layout/offset size, not the scaled bounding rect) so it fills its layer at canonical resolution.

## Compose scenes (decoupled from 3D scenes — migration 018)

Compose is now **independent** of the 3D `scene_nodes` tree. A compose hierarchy roots at a `compose_layers` row with `kind = 'compose_scene'`. Layers are **project-scoped** (the old per-3D-scene constraint is gone) and root back via `root_compose_scene_id`; nesting between layers goes through `parent_id` (migration 016).

Migration 018 specifics:

- Added `project_id` + `root_compose_scene_id` to `compose_layers` (backfilled from the prior `scene_id` join into `scene_nodes`).
- Created one `compose_scene` row per pre-existing 3D scene (id is the old scene_id + `_compose`), wired the legacy layers to point at it as their root.
- Dropped the `compose_layers.scene_id` column.

The frontend exposes compose scenes as a separate top-level concept from 3D scenes; the same scene-instancing flow (`1afa49d`) seeds a default compose scene per new project alongside its default 3D scene.

## Data Model

Table `compose_layers` (migration [008_compose_layers.sql](../../packages/backend/src/db/migrations/008_compose_layers.sql) + later patches 016, 018). Layers are project-scoped (was scene-scoped). `camera_node_id` is nullable — on a `camera_view` layer it names the 3D camera node whose output that layer renders. `parent_id` (migration 016) supports nesting (`compose_scene` → group layer → image, etc.). `root_compose_scene_id` (migration 018) points at the owning `compose_scene` row. `compose_scene` rows additionally carry `width`/`height` (the canonical compose resolution).

Per-layer fields:

- `kind`: `'compose_scene' | 'scene_include' | 'camera_view' | 'image' | 'video' | 'audio' | 'browser' | 'text' | 'feed' | 'group' | 'frame' | 'cutout'` (`frame` — see [Frame layer](#frame-layer); `cutout` — see [Cut-out layer](#cut-out-layer))
- `asset_id` (image/video/audio), `url` (browser), or `camera_node_id` (camera_view)
- Layout: `x`, `y` (offsets from the anchor point), `width`, `height`, `anchorH` (`ComposeAnchorH`: `left|center|right`) / `anchorV` (`ComposeAnchorV`: `top|center|bottom`) — see [Anchors](#anchors), `rotation` (degrees, CSS transform around centre)
- Display: `visible`, `name` (opacity is not a column — it lives in `config.opacity`)
- Ordering: `order_key` (TEXT, string fractional key) — see [Ordering](#ordering)

Shared types live in [packages/shared/src/types/compose.ts](../../packages/shared/src/types/compose.ts) (`ComposeLayer`, `ComposeLayerKind`, anchor enums) and Zod schemas in [packages/shared/src/schema.ts](../../packages/shared/src/schema.ts) (`createComposeLayerSchema`, `updateComposeLayerSchema`).

## Ordering

Sibling order is a **string fractional key**: `compose_layers.order_key` (`orderKey` on the DTO), generated by `@fennsorenn/mesh` `src/fracIndex.ts`. Migration [037_compose_layer_order_key.ts](../../packages/backend/src/db/migrations/037_compose_layer_order_key.ts) added it and dropped the integer `scene_order` / `camera_order` pair, backfilling each sibling group in its then-current paint order so the visible stack was unchanged.

- **Sort is `(orderKey, id)` ascending, and ascending = back→front.** Byte order on the key, compared through `compareOrderKey` / `compareByOrder` in `fracIndex.ts` at every site; `id` breaks the tie because two peers inserting into the same gap can generate the _same_ key, and every peer has to break that tie identically. The alphabet is an ASCII subset in ascending byte order, so JS `<` and SQLite `BINARY` agree. (Until the setup-session fixes, 2026-12-10, the frontend sorted with `String.localeCompare`, which folds case, so keys like `V` and `k` swapped places. Migration `052_compose_layer_dedupe_order_keys` re-keys sibling groups that ended up with duplicate keys.)
- **Scope is the sibling set `(rootComposeSceneId, parentId)`.** Nesting a layer restarts the range; keys from different groups are never compared. `compose_scene` rows (both fields null) are their own top-level group.
- **A move writes ONE row.** `keyBetween(before, after)` returns a key strictly between the moved layer's new neighbours, so no other sibling is touched and concurrent moves by two peers commute. The integer model renumbered the whole group on every drag (`1..n`), and LWW merged two such renumberings into a stack neither peer asked for. This is also why there is no bulk reorder endpoint any more — a move is a single-field update.
- **The 3D camera output is an ordinary layer** — a `camera_view` layer (`ComposeLayerStack.CameraViewLayer`, which mounts a `CameraCanvas`). It holds no privileged slot: siblings with a lower key paint behind it, higher keys in front.

Direction per consumer — they deliberately disagree, so check which one you are reading:

| Site                                                                                                           | Sort                                                                     | Why                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `orderSiblings` ([ComposeLayerStack.tsx](../../packages/frontend/src/components/editor/ComposeLayerStack.tsx)) | ascending                                                                | paint order: first painted = back                                                                                               |
| `layersAtClientPoint` ([composeHitTest.ts](../../packages/frontend/src/components/editor/composeHitTest.ts))   | descending, by the full key path (ancestors' keys, then the layer's own) | a hit test wants the front-most layer first; comparing whole paths ranks layers in different groups by their actual paint order |
| `ComposeTree` rows, `moveComposeLayer`                                                                         | descending                                                               | the tree lists front-first, so the row _above_ is the sibling _after_ in paint order                                            |

Keys are generated in exactly four places: `commitLayerCreate` / `orderKeyForIndex` ([mesh/layerWrites.ts](../../packages/frontend/src/mesh/layerWrites.ts)), `moveComposeLayer` (tree drag-drop), `moveTo` ([ComposeLayerProperties.tsx](../../packages/frontend/src/components/editor/ComposeLayerProperties.tsx)), and `keyAfter(lastSiblingKey(…))` in [routes/compose-layers.ts](../../packages/backend/src/routes/compose-layers.ts) for a create that arrives without one. A new layer lands at the **front** of its sibling group.

Reordering UI: **drag-and-drop in the compose tree is primary** (see "Tree drag-and-drop"); the **Stack order** section of the properties panel has Back / Backward / Forward / Front buttons (`vs-layer-order-back` / `-backward` / `-forward` / `-front`) as the precision path. Both re-key only the moved layer. There are no numeric order inputs and no per-row nudge buttons.

`fracIndex` was written and unit-tested long before it was used — it shipped with the permissioned-sync-mesh design and was then _unreachable_: absent from `@vspark/shared`'s package.json exports map, the frontend tsconfig paths, and the vite/vitest aliases. Adopting it meant wiring all four (`035ab5a`). The full checklist for a new shared subpath is longer — see [shared-types.md](shared-types.md#adding-a-subpath).

> **Historical — three successive ordering models. An old comment describing either of the first two is stale, not a design note.**
>
> 1. **Signed axis** (original compose implementation; already gone at the first commit of the current git history, 2026-07-04). The 3D render was a virtual `scene_order = 0` slot; `sceneOrder < 0` painted _in front_ of it, `> 0` behind, with a pinned `[3D Scene]` row in the tree, and `camera_order` positioned per-camera layers inside a scene-wide layer's slot.
> 2. **Plain ascending integers** (live until 2026-08-12). `scene_order` ascending = back→front, the 3D output an ordinary `camera_view` layer, `camera_order` only a tie-break within one `scene_order` — which `moveComposeLayer` flattened to 0 on every reorder.
> 3. **Fractional `order_key`** (migration 037, 2026-08-12) — current, described above.
>
> Model 1's residue outlived model 1 by at least the whole span of the current git history, and produced two live bugs, both fixed on 2026-08-12. The DELETE route "re-anchored" camera layers that shared the deleted layer's `scene_order` (`d4155da`); under model 2 those integers were assigned per _sibling group_, so every group started at 1 and deleting a layer in one group silently moved an unrelated `camera_view` layer in another. And `layersAtClientPoint` sorted ascending while calling the result front-first (`035ab5a`) — true only under the signed model, so after the flip clicking overlapping layers picked the back-most one. An unused `SCENE_RENDER_SLOT = 0` constant survived in `shared/types.ts` until the same commit.

## Video layer (finished) + shared media playback

The `video` compose layer is now a **config-driven `VideoLayer`** (was a hardcoded
autoplay/muted/loop `<video>`). `ComposeLayerStack.tsx` reads playback fields
(`autoplay`/`loop`/`onEnd`/`muted`/`volume`, surfaced as Playback controls in
`ComposeLayerProperties.tsx`) and follows the layer's shared `media_playback`
document (`useMediaFollower`), which media commands and the track-clip event lane
write on the backend.

The render **`mode` (`'editor' | 'viewer'`)** is now threaded through
`ComposeLayerStack` → `LayerView` → `LayerContent` → `SceneIncludeLayer` so video
audio honours the audibility gate (muted in the editor unless the session
`editorAudioPreviewEnabled` preview is on; audible in the viewer, subject to the
layer's own `muted` flag). See [media.md](media.md).

**Blend mode + chroma key.** `layerStyle()` applies `config.blendMode` (any CSS
`mix-blend-mode` string, skipped when `'normal'`) as `mixBlendMode` for **every** layer
kind; the video layer additionally chroma-keys via a WebGL2 `ChromaVideoCanvas` when
`config.chromaKey.enabled` (CSS can't key a `<video>`). Both surfaced in
`ComposeLayerProperties`. See [media.md](media.md) (Video FX).

There is also a non-visual **`audio` layer kind** (`ComposeLayerStack.AudioLayer`):
a `<audio>` element that follows the layer's playback document and keeps playing even when the
layer is `visible:false` (the stack uses CSS `visibility:hidden`). Same playback
config (`autoplay`/`loop`/`muted`/`volume`) and audibility gate as video. See
[media.md](media.md) (Audio — 2D compose layer).

## Phase 1 additions (signal-graph expansion) — implemented

Graph-driven param mutation and a text layer kind.

- **Layer kind `'text'`.** `ComposeLayerStack.TextLayer` reads `content` from `layer.config.content`, with `runtimeLayerOverrides[layer.id]['text.content']` taking precedence at render time. When `layer.config.allowHtml` is true the content is sanitised via `DOMPurify` using the shared `TEXT_SANITIZE_OPTS` allow-list exported from `packages/frontend/src/lib/textSanitize.ts` (covers `b, i, em, strong, span, br, img` with whitelisted `img` attrs for overlive emote HTML); otherwise rendered as plain text. The `'text'` kind is registered in `ComposeTree`'s `KIND_ICONS` (📝) and `ADDABLE_KINDS`.
- **New paramPaths on `compose_layer`:** `opacity`, `width`, `height`, `text.content`. `ComposeLayerOverride` gains `width`, `height`, `opacity` so clip-side animation matches the new paths; `ComposeLayerStack.LayerView` merges both `composeLayerOverrides` (clip) and `runtimeLayerOverrides[layer.id]` into `layerStyle`. Conflict: clip wins for scalar/transform overlap; `text.content` is runtime-only. See [paramPaths.md](paramPaths.md), [runtime-overrides.md](runtime-overrides.md).
- **Tmp compose layers** spawned by `spawn_clip` arrive via standard `compose_layer_added` / `compose_layer_removed` WS messages and render through the same `LayerView` code path. See [spawn.md](spawn.md).
- **Schema:** `composeLayerKindSchema` (shared/schema.ts) and the frontend `ComposeLayerKind` union (`api/client.ts`) both gain `'text'`.

## Writes: mesh-authored CRUD + previews

Compose-layer CRUD is **authored on the tab's mesh peer**, not by REST calls. [mesh/layerWrites.ts](../../packages/frontend/src/mesh/layerWrites.ts) binds the `compose_layer` rtype to the generic helpers in [mesh/writes.ts](../../packages/frontend/src/mesh/writes.ts); a compose scene is just a layer row, so both slices go through the same adapter (`kind === 'compose_scene'` picks the store slice).

Why authorship matters: mesh-native undo lives on the peer that authors a **committed** write. A UI write that goes through REST is authored by the _server_, so it lands on nobody's undo stack.

- `commitLayerCreate` mints the id in the tab, so the create is this tab's and undoable. The backend re-derives the server-owned `projectId` in the collection's `validate` hook (`guardClientComposeLayer`, [backend/src/mesh/docGuards.ts](../../packages/backend/src/mesh/docGuards.ts)) and nacks what the REST route would have refused; a nack rolls the tab's optimistic write back. New layers land at the front of their sibling group — see [Ordering](#ordering).
- `commitLayerPatch` / `commitLayerPath` — one committed write = one undo step. Dotted paths stamp exactly their own path, so two tabs editing different fields of one layer no longer clobber each other the way the whole-doc REST `PUT` did.
- `commitLayerDelete` removes descendants **explicitly, children before parents**, inside one `meshBatch`. Leaving it to the server's SQL FK cascade would tombstone only the root, and undo would then restore a parent whose children are gone from the database for good. Deleting a compose scene is the same path.
- `commitPromoteLayerToNode` issues the node create and the layer removes inside one `meshBatch`. Grouping is bound when a write is **issued**, not when it is logged (with a remote authority the undo entry is only pushed on ack), so awaiting the create before issuing the delete would split one action in two.
- Every helper falls back to the REST route when the peer can't author the write (peer not armed, authority offline, or the replica doesn't hold the doc). The fallback is correct but **not undoable**.

Reads come back the same way: [sync/meshStoreFeeder.ts](../../packages/frontend/src/sync/meshStoreFeeder.ts) mirrors the `compose_layer` collection into the store's `composeScenes` / `composeLayers` slices, so a committed write re-renders through the normal selector path — there is no optimistic store write to make.

The REST routes still exist — they back the fallback ladder and are what scripted/e2e clients seed through — and they are mesh write-through: each validates, computes any server-owned field, then writes the canonical DTO into the mesh collection (`getMeshCollection('compose_layer')`) and returns the re-read row. The backend `onCommitted` tap is what persists it, saves the tombstone on a remove, and clears that target's runtime overrides (which is why the DELETE route no longer does either itself). Routes in [packages/backend/src/routes/compose-layers.ts](../../packages/backend/src/routes/compose-layers.ts):

- `GET    /projects/:projectId/compose-scenes`
- `POST   /projects/:projectId/compose-scenes`
- `GET    /compose-scenes/:composeSceneId/layers`
- `POST   /compose-scenes/:composeSceneId/layers`
- `PUT    /compose-layers/:id`
- `DELETE /compose-layers/:id`

The scenes bundle endpoint also returns `composeLayers` alongside `cameraEffects` so the editor hydrates everything in one request.

WebSocket kinds left for compose layers: `compose_layer_added` / `compose_layer_removed`, still emitted inline by the spawn manager for **ephemeral tmp layers** and handled in [hooks/useWsSync.ts](../../packages/frontend/src/hooks/useWsSync.ts) (see [spawn.md](spawn.md)). `compose_layer_updated`, `compose_layer_reordered` and `compose_layer_preview` are gone entirely — they had had no producer or consumer for some time and have now left the `WSMessageKind` union too.

### Previews (in-flight gestures)

Drag / resize / rotate ride the mesh **`preview` channel**: lossy, unstamped, unretained, capped at ~30 Hz per gesture (`PREVIEW_INTERVAL_MS` in `composeLayerInteractions.ts`). An ephemeral write lands as a per-key overlay composed over the retained doc on read, and is cleared by any retained write at or above its path — so the committed write at pointer-up supersedes it. Nothing is persisted and no undo entry is logged. This replaces the bespoke `compose_layer_preview` WS kind, which did the same job beside the mesh rather than through it.

Two properties are easy to get wrong:

- **One overlay per field.** `previewLayerFields` issues `col.set(id, field, value, { channel: 'preview' })` per key. A _pathless_ ephemeral write is a **root** overlay, and `Replica.ephemeral` clears the per-path overlays when one lands — so a single `{ x: 400 }` root write would compose to a doc that is only `{ x: 400 }`, losing the id along with everything else.
- **The channel is the discriminator.** The feeder tweens (`smoothComposeLayer`) ops with `op === 'ephemeral'` and applies retained ops directly, because an ephemeral op _is_ an in-flight gesture by construction and a retained op _is_ model state. No heuristic, and a cold page load can't animate every layer in from wherever the store happened to sit. Mid-gesture the committed value retargets the running tween rather than snapping, because the preview channel is lossy and the final preview frame may never have landed.

With no peer able to author (offline authority), `previewLayerFields` still writes the store locally so the gesture stays visible in this tab.

## Tree drag-and-drop (reparent + reorder)

`ComposeTree` supports dragging a layer row onto another to reparent and reorder.
Drop classification is shared with the stage tree via `dropZoneFromEvent` /
`DropZone` in [components/editor/dnd.ts](../../packages/frontend/src/components/editor/dnd.ts)
(top/bottom ~28% bands = `before`/`after` sibling placement, middle = `inside`
nest-as-child). An expanded row with children has no `after` band (its bottom band
nests as well, `dropZoneFromEvent(e, true, children.length > 0 && !isFolded)`;
`feature/tree-fixes`, 2026-12-29), the same as the stage tree.

`moveComposeLayer` handles both axes in **one committed write**: it computes the
new `orderKey` from the neighbours around the drop slot and adds `parentId` to the
same patch when the drop re-parents (see [Ordering](#ordering) for the key math and
for why the tree's front-first list swaps the neighbours). Dropping a layer onto a
compose scene's empty area moves it to that scene's **top level**
(`parentId: null`). A drag across compose _scenes_ — and a Ctrl/⌘ copy-drop — goes
through `transferComposeLayer` instead (serialise → instantiate preset, then delete
the source), because the whole subtree has to be re-homed.

Compose scenes (`compose_scene` rows) are now **click-selectable** (selecting one
clears the layer/node selection) and carry their own context menu: **paste layer
at top level**, **paste logic**, and **delete scene**. i18n keys:
`compose.tree.ctx.pasteLayerAtRoot`, `compose.tree.ctx.nothingToPaste`,
`compose.tree.ctx.deleteScene`.

## Editor / Viewer Shared Renderer

[components/editor/ComposeLayerStack.tsx](../../packages/frontend/src/components/editor/ComposeLayerStack.tsx) is a single renderer used by both the editor's compose viewport and the public viewer:

- Layers are absolutely positioned DOM elements (HTML/CSS), not CSS3D or WebGL textures.
- **Layers nest by `parentId` and are positioned, rotated and sized relative to their parent — not the viewport.** The renderer builds a parent→children map and renders the tree recursively: each `LayerView` renders its children _inside_ its own box, so a child's CSS `left/top/width/height` (and `%` units) resolve against the parent layer's content box and its `rotate(...)` transform composes with the parent's. A layer roots the stack when it has no parent, or its parent isn't part of the rendered set (e.g. the parent is the `compose_scene` row, or a dangling/cross-scene parent), mirroring `ComposeTree`'s nesting logic. `group` layers render as transparent container boxes (their `LayerContent` is empty); only the `compose_scene` root is excluded. **Layer boxes do not clip children by default** — `layerStyle` uses `overflow: visible` unless the layer's `config.clipContents === true`, so a child positioned outside its parent's box still shows (see "Layer QOL" below).
- **A hidden layer hides what is inside it.** `layerStyle` sets `visibility: hidden` on a hidden layer (saved `visible:false`, or a graph's `visible` override) and `inherit` on a shown one — not `visible`, which would override a hidden parent in CSS. So hiding a group hides its children, and hiding a `scene_include` layer hides the included scene's layers. `LayerView` also passes "this layer and every layer enclosing it are shown" down through `LayerShownContext` (it crosses `scene_include`, whose stack renders inside the include layer); `CameraViewLayer` uses it as its `CameraCanvas` `active`, so a `camera_view` in a hidden group or included scene pauses its render loop too. Hit-testing follows the same rule: `pointInLayer` skips a layer unless `layerShownNow` (composeHitTest) finds it and every layer enclosing it visible, each judged by `layerVisible` (composeGeometry — the helper `layerStyle` and `LayerView` use too: a boolean graph `visible` override wins over the saved flag). The walk follows `parentId` and stops where the stack roots a layer (the `compose_scene` row, whose flag the stack never renders, or a parent outside the scene's layers). **Decided** (user, 2026-12-22): a layer that isn't shown can't be clicked or selected on the canvas; selecting it from the layer tree still works. **Decided** (user, 2026-12-23): such a layer, selected from the tree, keeps its selection chrome (outline and handles) and can be dragged by it; the viewport otherwise skips it. `ComposeView` always mounts `ComposeSelectionOverlay` for the selected layer. In `ComposeEventCapture` `startDragOnCurrentTarget`, priority 2 (move the selected layer from anywhere) applies only when `selectionMovableAt` (composeHitTest) allows it: a shown layer from anywhere, one that isn't shown only from inside its outline (`clientPointInLayerFrame`, the outline's geometry regardless of visibility). Elsewhere the drag falls through to priorities 3 and 4, which pick only shown layers. Tests: `packages/frontend/test/outputCamera.test.tsx` ("compose camera_view layer"), `packages/frontend/test/composeHitTest.hidden.test.ts`, `packages/frontend/test/composeHiddenSelection.test.ts`.
- Position is anchor-relative _within the parent box_: `(x, y)` is an offset from the chosen anchor (`left|center|right` × `top|center|bottom`), so layers stay glued to e.g. the bottom-right or the centre of their parent at any size. See [Anchors](#anchors).
- `%` values are relative to the parent box everywhere (render, hit test, drag, and the px↔% unit toggle). **Decided** (user, 2026-12-11): % is relative to the parent.
- Rotation is a CSS `transform: rotate(...)` around the layer centre, composing down the parent chain.
- A `mode: 'editor' | 'viewer'` prop toggles selection chrome rendering. Layer DOM is always `pointer-events: none` — in editor mode all input is owned by the capture overlay (see below), and viewer mode is fully non-interactive.
- `LayerView` (internal to `ComposeLayerStack`) is a pure presentation wrapper; it carries no pointer handlers and `ComposeLayerStack` no longer takes `selectedId`/`onSelect` props.

The editor viewport ([ComposeView.tsx](../../packages/frontend/src/components/editor/ComposeView.tsx)) renders a single `ComposeStage` (the fixed-resolution, CSS-scaled stage — see "Fixed-resolution stage" above) containing:

- one `ComposeLayerStack` for the whole scene (`pointer-events: none`). There is no behind/front split — the 3D camera output is a `camera_view` layer _inside_ the stack (`CameraViewLayer` → `CameraCanvas`, which supplies the camera POV + `<Environment>` + `<CameraEffects>`), so its z-position is just its place in the sibling sort ([Ordering](#ordering)).
- `ComposeEventCapture` (owns all pointer + wheel input)
- `ComposeSelectionOverlay` (resize / rotate handles), rendered inside the scaled stage in canonical coords with a `scale` prop.

[ViewerPage.tsx](../../packages/frontend/src/pages/ViewerPage.tsx) renders the same `ComposeStage` + `ComposeLayerStack` (without the capture or selection layers) so what the user sees in the editor matches the streamed output.

## Input Model: Single Capture Overlay

All pointer + wheel input in the compose viewport is owned by one full-viewport invisible `<div>` at `zIndex 50`: [components/editor/ComposeEventCapture.tsx](../../packages/frontend/src/components/editor/ComposeEventCapture.tsx). Nothing underneath it receives events directly — layer DOM, the 3D canvas wrapper, and the selection chrome's body are all `pointer-events: none`. Only the resize/rotate handles on `ComposeSelectionOverlay` sit above the capture layer (`zIndex 100`) because they are precise hit targets.

This replaces an earlier model in which each interactive element had its own handler and routed events between themselves with `data-compose-*` markers, `stopPropagation`, and `document.elementsFromPoint`. Centralising input fixed a class of edge cases (e.g. `pointer-events: none` elements being silently invisible to `elementsFromPoint`) and removed the need for cross-element coordination.

### Capture dispatch

`ComposeEventCapture` does click-vs-drag detection on `pointerdown` (3px threshold) and dispatches deliberately:

- **Click** → `cyclePickAt` (cycles the topmost slot at the cursor: 2D layer or 3D node).
- **Drag with a 2D layer selected** → `startDrag` from `composeLayerInteractions`.
- **Drag with a 3D node selected** → `composeSceneDragStarter` (viewport-plane drag).
- **Drag with nothing selected** → run the cycle to pick the topmost slot under the cursor, then immediately start the appropriate drag.
- **Pointer move** (no button) → hover target + cursor, reported to `ComposeView` through `onHover` (see "Compose toolbar, zoom and pan").
- **Alt+wheel** → ignored here; `ComposeView` zooms.
- **Wheel** → `composeSceneWheel` (perspective camera: dolly the selected 3D node along the cursor ray; orthographic camera: scale the selected node — the per-frame integration runs inside the canvas via `useFrame`).

### Hit testing

[components/editor/composeHitTest.ts](../../packages/frontend/src/components/editor/composeHitTest.ts) exposes `layerFrame`, `layerParentFrame`, `pointInLayer`, and `layersAtClientPoint` so the cycle/capture path can do analytical hit-testing against layer rectangles. This avoids `document.elementsFromPoint`, which excludes `pointer-events: none` elements — the very state the new model relies on.

Because layers nest, the geometry is **composed through the ancestor chain**: `layerFrame(viewport, layer, byId)` walks the parent links (`byId` lookup, cycle-guarded), composing each ancestor's frame so a nested layer's rect is computed relative to its parent box and the parents' accumulated rotation, then projected into viewport space. The returned `LayerFrame` carries the centre, unit local axes, half-extents, and the accumulated rotation. `layerParentFrame` returns the frame of the coordinate system a layer's stored `x/y/width/height` live in (its parent box, or the viewport for a root) — used by the gesture math for the `%` basis and screen→local delta projection. Passing no `byId` treats the layer as a root (the prior viewport-relative behaviour).

It also exports a module-level `composeViewportRect` getter. `ComposeView` installs the current viewport's bounding-rect lookup at mount; other modules (capture, scene interactions) resolve viewport-relative coordinates through it instead of prop-drilling refs.

### Scene-side module handles

`ComposeSceneInteractions` (mounted inside the `<Canvas>`) installs module-level handles when it mounts, in addition to the existing `composeScenePicker`:

- `composeSceneDragStarter` — start a 3D viewport-plane drag for a node from screen coords.
- `composeSceneWheel` — apply a wheel impulse to the selected 3D node. For a **perspective** camera this dollies the node along the cursor ray; for an **orthographic** camera (dolly has no visual effect there) it instead **scales the node about the cursor point** using the same **dolly inertia** as the perspective path — the wheel adds an impulse to a log-scale velocity (`ln(scale)/sec`) that the `useFrame` integrator damps with the shared `WHEEL_DAMPING`, clamped to `[MIN_NODE_SCALE, MAX_NODE_SCALE]`, debounced-persisted.

Drag and wheel commits write the node's transform as a merge-patch (`commitTransform`), not the whole `components`; the old whole-`components` write dropped the transform's opacity and shadow fields (fixed 2026-12-28 on `bugfix/whole-object-writes`).

The component itself no longer attaches an `onPointerDown` to its wrapper `<group>` nor a wheel listener on a DOM ref (the old `wheelTargetRef` prop is gone). Its in-canvas responsibility is just the `useFrame` integrator that consumes the wheel-impulse state. All pointer/wheel entry happens outside the canvas via the capture overlay.

## Anchors {#anchors}

**Decided** (user, 2026-12-11): add centre anchors. Shared types `ComposeAnchorH = 'left' | 'center' | 'right'` and `ComposeAnchorV = 'top' | 'center' | 'bottom'` (`types/compose.ts`, Zod in `schema.ts`). With `center`, `x` / `y` are the offset of the layer's centre from the parent's centre.

- [components/editor/composeAnchor.ts](../../packages/frontend/src/components/editor/composeAnchor.ts) holds the conversions: `edgeFromAnchor` (anchor-relative offset → distance from the left/top edge), `anchorFromEdge` (the inverse) and `anchorCss` (CSS position for an anchor; centre renders as `left: calc(50% - w/2 + x)`). Render (`ComposeLayerStack` `layerStyle`), hit test (`composeHitTest` `childFrame`), snapping, drag and resize all go through it.
- Properties show a 3×3 anchor grid (handles `vs-layer-anchor-<h>-<v>`). Switching anchor converts `x` / `y` so the layer stays where it is; switching the px↔% unit converts against the parent's box (`parentPxSize` in `composeHitTest.ts`) — before 2026-12-11 the toggle converted against the compose frame, so nested layers jumped.
- The REST compose-layer routes validate anchors and accept `'middle'` as an alias for `'center'`.
- Existing layers are not converted to percent — **Decided** (user, 2026-12-11, O2 in [setup-session-fixes.md](../plans/setup-session-fixes.md)).

## Anchor-Aware Drag / Resize / Rotate

The gesture math itself lives in [components/editor/composeLayerInteractions.ts](../../packages/frontend/src/components/editor/composeLayerInteractions.ts) and is invoked by the capture overlay (drag) and the selection-overlay handles (resize, rotate):

All three gestures operate in the layer's _parent_ frame, supplied as a `ComposeFrame` (`{ width, height, angle }` — the parent box dims + accumulated rotation, resolved by `layerParentFrame` at the call site). This is what keeps a nested layer's drag/resize relative to its parent.

- `startDrag` — translates pointer delta into `(x, y)` delta. The screen-space delta is first projected onto the parent's local axes (via the parent `angle`) so a layer under a rotated parent tracks the cursor along the parent's orientation; the `%` basis is the parent box. Because `x/y` are offsets from the anchor, signs depend on the anchor (e.g. dragging right increases `x` for left / centre anchors but decreases `x` for right anchors); the conversion goes through `composeAnchor.ts`.
- `startResize` — 8 handles (corners + edges) on `ComposeSelectionOverlay`. Resize works in a px box (edges measured from the parent's left/top via `edgeFromAnchor`, converted back with `anchorFromEdge`): the edge opposite the dragged one stays put, for every anchor. Before 2026-12-11 dragging the anchored edge of a right/bottom-anchored layer did nothing. The local-axis projection uses the layer's _accumulated_ rotation (parent angle + own rotation); a rotated layer only changes size (no edge pinning).
- `startRotate` — drag around the layer centre from the rotate handle; pointer angle relative to centre becomes `rotation` degrees. Since the parent is fixed during the gesture, the screen-angle delta equals the (parent-relative) rotation delta, so no extra compensation is needed.

All three gestures apply to the Zustand store during the drag for instant local feedback and emit throttled previews on the mesh `preview` channel for other tabs, then commit the final state with one `commitLayerPatch` on `pointerup` — one committed write, one undo step. See "Writes: mesh-authored CRUD + previews".

### Gesture keys and keyboard nudge

- **Escape during a gesture** cancels it: `onGestureEscape` in `composeLayerInteractions.ts` runs the gesture's cancel instead of the commit, so nothing is written and the preview goes back.
- **Shift during a gesture** constrains it, through pure helpers in the same file: a move keeps only the larger delta (`lockToAxis`), a resize keeps the start aspect ratio (`keepAspectBox`; a corner scales by the side that grew more, a side handle changes the other side about the centre), a rotation snaps to 15° steps (`snapRotation`). Snapping runs before the aspect lock.
- **Arrow keys** (`composeKeys.ts`, `useComposeKeys` mounted by `ComposeEventCapture`) nudge the selected top-most layers 1 stage px (Shift: 10 px) through `movedLayerPosition`, previewing at once; `createNudger` collects a burst and writes it in one `meshBatch` `NUDGE_COMMIT_MS` (500 ms) after the last press, so a burst is one undo step. **Escape** outside a gesture clears the layer selection. Both leave the keys alone with a modifier, in text fields, menus, list boxes and the logic canvas, and while an overlay is open (`overlayOpen()`, see [frontend.md § Keyboard](frontend.md#keyboard--overlays-menus-fields)).
- **Restack keys** (`restackKey` in `composeKeys.ts`, `feature/tree-fixes`, 2026-12-29): Ctrl/⌘+Shift+↑ / ↓ bring the one selected layer to the front / send it to the back of its level, Ctrl/⌘+↑ / ↓ move it one step forward / backward (`restackLayer(id, RestackTarget)` in `composeOrder.ts`, `RestackTarget = 'front' | 'back' | 'forward' | 'backward'`). With several layers selected they do nothing. They are left alone in the same places as the plain arrows. The layer menu (`composeLayerMenu.ts`) has the four entries with these shortcut hints (`vs-layer-menu-front`, …`-forward`, …`-backward`, …`-back`). **Decided** (user, 2026-12-29): arrow keys, because the earlier Ctrl+] / Ctrl+[ are Ctrl++ (browser zoom) and Ctrl+Ü on a German keyboard.

**Open question (to the user, not decided):** Shift while dragging a 3D object inside a camera-view layer turns on bone attach mode (`#attach-bone`), while Shift while dragging a layer now constrains the gesture. Whether Shift should keep both meanings is unresolved.

## Layer QOL

Editor-only quality-of-life polish in `ComposeLayerStack` / `ComposeLayerProperties` / `ComposeSelectionOverlay`:

- **Clip contents toggle.** Off by default (`overflow: visible`); a per-layer "Clip contents to bounds" checkbox (`ComposeLayerProperties`, `vs-layer-clip`) sets `config.clipContents = true` to clip children to the layer box.
- **Empty-layer placeholders.** An image / video / browser layer with no asset/url renders an editor-only placeholder (a labelled icon) via `Placeholder`, which gained a `mode` prop and renders **nothing** in viewer mode — so the streamed output shows empty, not a placeholder. The placeholder uses container-query units (`containerType: 'size'`, `cqmin` font sizes) so the icon scales with the box and visibly fills the element at its real dimensions.
- **Selection opacity floor.** In editor mode the selected layer gets an opacity floor of 0.25 (`ComposeLayerStack` `boostOpacityIds`), so a near-invisible layer stays visible/editable while selected. The floor now covers the **whole branch** the selection sits on — `boostOpacityIds` walks up to the top-level (branch-root) ancestor, then collects that root's entire subtree — so everything grouped with the selection stays visible, not just the direct ancestor path. Viewer mode is unaffected.
- **Container-ancestor outlines.** `ComposeSelectionOverlay` draws dashed outlines of the selected layer's container (group / nesting) ancestors so the nesting context is visible while editing a child.

## Image drag-and-drop (OS files)

Dropping OS image files onto the compose viewport (`ComposeView` `onDrop`, filtered to `image/*`):

- onto **empty space** → uploads the image and creates a new `image` layer at the cursor (canonical coords), one per dropped file, cascading;
- onto an existing **image layer** → replaces that layer's asset;

A `dropTarget` state (`'new'` or a layer id) drives a highlight so the target is shown during the drag. The upload reuses the AssetManager upload path; AssetManager's own upload `<input>`s now also accept `multiple` files (`handleUploadFiles(FileList)`). See [asset-management.md](asset-management.md).

## Asset and palette drops (in-app)

Assets dragged from the asset drawer (`DND_ASSET`) drop onto compose tree rows, the tree root, or the preview. The logic is `dropAssetIntoCompose` in `createKinds.ts`; during hover the dragged asset is held in the `assetDrag` ref in `dnd.ts` (drag events don't expose the payload before drop).

- onto a layer of the **same kind** → replaces its `assetId`; with **Shift** held it adds a new layer instead;
- onto a **group** → the new layer is nested in it;
- onto a **frame** layer, an image becomes the frame's image and switches it to image mode (`applyFrameImage`, see [Frame layer](#frame-layer));
- otherwise → a new layer.

Palette tiles (the add-layer kinds) can also be dropped onto the preview; the layer is created at the cursor.

## Layer and compose-scene name

The name of a layer and of a compose scene is the editable heading at the top of its settings panel (there is no separate name field). **Decided** (user, 2026-12-10).

## Text font size unit

Text layers have `config.fontSizeUnit`: `'px'` (default) or `'%'` — percent of the layer height, rendered with container query units (`cqh`). The properties toggle converts the current size so the text keeps its rendered size (`layerPxSize` / `convertFontSize` in `composeHitTest.ts`). New alert presets use `%`; see [composites.md](composites.md#percent-alerts).

## Image layer looks

`image` layers can carry a look (kind `image`; built-ins plain and mask) in
`config.look`. With a look set, the image layer in `ComposeLayerStack.tsx` renders
through `LookView` and passes `--image` (the asset's `url(...)`) and `--image-size`
(from the layer's fit, `imageFitSize`) via `LookView`'s `style` prop; without one it
renders the plain `<img>` as before. Properties: `ImageLookSection` below the asset / fit
settings. New image layers get `initialImageLook(themes)` (none unless a theme names a
default). SVG files are accepted as image assets. See
[looks.md](looks.md#image-looks).

## Frame layer

Kind `frame` (shared types + schema, frontend client type): a layer that shows only a frame. **Decided** (user, 2026-12-10): frames are a layer kind showing only a frame, drawn with CSS or a 9-slice image, from built-in styles or custom code.

Since themes phase 1 a frame layer draws a **frame look** (see [looks.md](looks.md)): `config.look` is a `LookRef` (built-in `builtin:frame.solid|dashed|double|glow|gradient|image`, a theme's look, or `id: null` = Custom with the layer's own `config.template` / `config.css`). The old `mode` / `style` / `color` / `color2` / `thickness` / `radius` / 9-slice fields were converted by migration 060; an old-shape config arriving later (old preset, REST) is read through `frameConfigWithLook` and stored in the new shape on its first edit.

- `composeFrame.ts` — `frameConfig` / `frameLookOf` / `writeFrame` / `previewFrame` / `pickFrameLook`; `applyFrameImage` (an image dropped onto a frame becomes its image look).
- `ComposeFrameProperties.tsx` — the settings panel.
- The MCP tool `create_compose_layer` describes the frame config (see [mcp-assistant.md](mcp-assistant.md)).
- Frames on other elements (`config.frame` on image / video / camera view / browser / feed / cut-out layers): [looks.md](looks.md#frontend).

To add a built-in frame style: add a `Look` to `BUILTIN_FRAME_LOOKS` in `@vspark/shared/looks` (and its id to `FRAME_LOOK_IDS`), with en/de labels in the `looks` namespace.

## Cut-out layer

Kind `cutout` (shared `ComposeLayerKind` + `composeLayerKindSchema`, frontend client type, `LAYER_KIND_DEFS` in `createKinds.ts` with the `SquareDashed` icon, `LAYER_KIND_ICON` in `icons.tsx`). **Decided** (user, 2026-12-16): a cut-out is its own layer kind that can carry a frame — not a toggle on frame layers, and not hole coordinates held only in a theme. Purpose: transparent "windows" in the overlay so a game capture placed under the vspark source in OBS shows through.

Behaviour (descriptive, as implemented):

- A cut-out draws nothing itself: its content is a `[data-cutout-inside]` box filling the frame's inside (or the whole box without a frame) — a dashed outline in the editor, invisible in the viewer. Only its frame, if it has one, is drawn.
- **Without a frame**, the hole is the cut-out's whole box. **With a frame**, the hole is only the frame's inside (measured on the page); the frame's border, title bar and rounded corners show what lies below them. **Decided** (user, 2026-12-20): a framed cut-out's hole is the frame's actual, measured inside, and cut-outs force the frame's background off with an `!important` style.
- The background is forced off only on the boxes behind the inside (the inside's ancestors up to the look root), so other parts of a look — e.g. a title bar painted with a background — keep theirs. This narrowing is Claude's implementation choice (inferred, not a user decision).
- Overlapping framed cut-outs: the upper one cuts the lower one's frame where its inside is, and each frame's border/corners show what lies below — it reads as stacked windows.
- It masks the layers **below** it among its **siblings** (same parent: a group, or the compose scene's top level), including those layers' children. Layers above it are not affected; layers in other parents are not affected.
- A hidden cut-out (`layer.visible === false`) cuts nothing.
- The hole is the cut-out's **unrotated** box at its **stored** position: rotation is ignored, and track-clip / runtime overrides of the cut-out are not applied to the hole.
- `cutout` is in `ELEMENT_FRAME_KINDS`, so it can carry `config.frame` and has the theme default slot `cutout_frame` (see [looks.md](looks.md)).

Implementation:

- [components/editor/composeCutout.ts](../../packages/frontend/src/components/editor/composeCutout.ts) — `cutoutsAbove(siblings)` (for each sibling, the visible cut-outs above it) and `cutoutMask(cutouts, insetsOf?)` (the CSS mask style; with `insetsOf`, each hole shrinks by its frame insets — `holeAxis` takes `inStart`/`inEnd`, the offset grows by the inset of the edge it counts from, and the size is wrapped in `max(0px, …)` only when insets are present, so unframed holes produce the same strings as before). It also holds a small module store of measured `CutoutInsets` keyed by cut-out layer id: `setCutoutInsets(id, insets | null, owner)` (a clear only removes that owner's own value, so a second copy of the layer on the page keeps working; changes under 0.5px are ignored), `cutoutInsetsOf`, `subscribeCutoutInsets`, `cutoutInsetsVersion`.
- `CutoutFrame` (in `ComposeLayerStack.tsx`) wraps `FramedContent` for cut-outs. On every render it measures the `[data-cutout-inside]` box's offsets within the look root (`[data-look-scope]`) via the offsetParent chain (layout px, untransformed), and re-measures on ResizeObserver (inside + root) and a MutationObserver (`childList`, `subtree`) for template re-renders; it clears its insets on unmount. It marks the inside's ancestors up to the look root with `data-cutout-behind`; the rule `[data-cutout-behind] { background: transparent !important; }` makes them see-through. This is done in JS rather than CSS `:has()` because older OBS browser sources (CEF) lack `:has()`.
- `Siblings` subscribes to the insets store (`useSyncExternalStore`) and passes `cutoutInsetsOf` to `cutoutMask`.
- `ComposeLayerStack.tsx` renders every sibling list through a `Siblings` component that wraps each layer in a host div (`position: absolute; inset: 0` in the parent's box). The host is always present, so adding or removing a cut-out does not remount the layers below (videos keep playing). A layer with cut-outs above it gets a CSS mask on its host: the full box minus the union of the holes, combined with `mask-composite: subtract, add, …` and the legacy `-webkit-mask-composite: source-out, source-over, …` for older OBS browser sources (CEF).
- Hole positions are solved for the CSS background-/mask-position percentage semantics (`q × (box − hole) + px`), so px and % units and left / right / center anchors line up with where the cut-out is drawn.
- Properties panel: cut-out layers show a hint and a `HelpButton` to `compose#cutouts`.
- MCP: `LAYER_KINDS` in `backend/src/mcp/tools.ts` includes `cutout`; the `create_compose_layer` description explains it (see [mcp-assistant.md](mcp-assistant.md)).
- Tests: `packages/frontend/test/composeCutout.test.ts` (mask maths, insets maths, insets store), `e2e/tests/cov-cutout.spec.ts` (incl. "a framed cut-out cuts only the inside of its frame": 20px solid frame → hole at 120/220, 600×320).

## Selecting several layers

Step 3 of [plans/multi-select.md](../plans/multi-select.md); the selection model itself
(`useListSelection`, `topmostIds`, the multi-selection Properties panel) is in
[frontend.md](frontend.md#multi-selection--storelistselectionts).

**Tree** ([ComposeTree.tsx](../../packages/frontend/src/components/editor/ComposeTree.tsx)).
Rows use `useListSelection('compose_layer', order)`, where `order` is the compose
scene's visual order (depth-first, front-first, `visualOrder`). Click / Ctrl / Shift
follow the shared rules; selected rows carry `aria-selected` on `.vs-layer-row`. Each
scene root is focusable (`tabIndex -1`): Esc clears the selection, Ctrl+A selects all
layers of that scene. `ClipsSection` / `LogicSection` show only under the primary row.
Row buttons use the Stage tree's floating `.sg-actions` layout (see
[scene-graph.md § Node row controls](scene-graph.md#node-row-controls)); the selected
row's clips/logic line (`.cl-links-line`) does not wrap (`bugfix/ux-b-layout-fixes`).
With several selected, the row context menu shows only entries that act on all:
"Copy N layers" (step 5), "Duplicate N layers" (step 6) and "Delete N layers".

**Duplicate** (step 6). Ctrl+D in the editor (a layer selection takes precedence over
a node selection, via `elementRoots`), the single-layer menu entry "Duplicate layer"
(`compose:tree.ctx.duplicateLayer`) and the multi menu "Duplicate N layers"
(`tree.multi.ctxDuplicate`) call `duplicateElements('compose_layer', ids)`
([frontend.md](frontend.md#multi-selection--storelistselectionts)): one preset per
parent group, new roots selected. Compose scenes (they have their own Duplicate) and
composite parts are skipped. Observed, not decided: new layers land where instantiate
places sibling roots, not necessarily right after the original, and a duplicate is not
undone by Ctrl+Z (server-side instantiate, as with paste).

**Drag.** Dragging a selected row while several are selected sets
`text/compose-layers` (JSON ids) beside the existing `text/compose-layer`. A plain
same-scene drop of several calls `commitLayersMove` (row before / after / inside; a
scene root drop moves them to the front of the top level). Copy drops and cross-scene
drops of several (step 5) serialize the selection as one multi-root preset
([presets.md](presets.md#several-roots-in-one-preset)), instantiate it at the target,
and select the new roots; a cross-scene move skips composite parts and deletes the
originals in one batch.

**Writes** ([mesh/layerWrites.ts](../../packages/frontend/src/mesh/layerWrites.ts)).
Since step 4, `layersDeletePlan` and `commitLayersDelete` are thin wrappers over
`elementsDeletePlan` / `commitElementsDelete` in `mesh/elementBatch.ts`, shared with
the scene tree:

- `layersDeletePlan(ids)` → `{ids, skippedParts, withChildren}`: `ids` with composite
  parts removed, the skipped parts, and the layers that have children which are not
  themselves being deleted.
- `commitLayersDelete(ids, keepChildren)` — one `meshBatch`, one undo action. Without
  `keepChildren` it removes each topmost subtree via `peer.removeTree`. With
  `keepChildren` it moves each deleted layer's non-deleted children to its nearest
  surviving ancestor (dissolving composite roots first, as the single-layer path
  does), then removes the layers.
- `commitLayersMove(ids, parentId, index)` — moves the topmost ids, front-first, into
  slot `index` among the target parent's children listed front-first; keys come from
  `keysBetween`; one undo action. It skips composite parts that would leave their
  parent, and skips moves into a layer's own subtree. Siblings are restricted to the moved
  layers' compose scene, because top-level layers have `parentId: null` just like
  compose scenes themselves (a bug found in e2e and fixed in `a5928639`).

**Delete flow** ([hooks/useDeleteElement.ts](../../packages/frontend/src/hooks/useDeleteElement.ts)).
`deleteComposeLayers(ids)` asks once ("Delete N layers?"), or — if any have children —
offers the with/without-children choice once for all; it mentions skipped composite
parts. `deleteSelected` uses it when several layers are selected.

**Canvas.** [ComposeSelectionOverlay.tsx](../../packages/frontend/src/components/editor/ComposeSelectionOverlay.tsx)
outlines every other selected layer (no handles) and, since step 7, draws a dashed
screen-aligned box (`vs-compose-group-box`) around all selected outlines; resize and
rotate handles stay on the primary (group resize / rotate is not built).
**Group drag** (step 7). `ComposeEventCapture` routes a canvas drag to `startDragMany`
(`composeLayerInteractions.ts`) when the `compose_layer` selection has more than one id
including the primary. It moves the topmost selected layers by the same screen delta,
each in its own parent frame via the pure `movedLayerPosition` (screen delta → stored
x/y through the parent's rotation, units, anchor signs and stage scale); locked layers
stay put; the commit is one `meshBatch` (one undo step). Proposal by the implementing
agent, not a user decision: a group drag does not snap, since one pull cannot line up
several boxes.
**Properties** (step 8; replaced step 7's `SelectionHeader` + same-kind edits).
With several layers selected, `MultiSelectionProperties` shows x/y, width/height and
rotation for all of them, then the layer kinds with counts; the open kind renders
`<ComposeLayerProperties layer multi />` for a representative layer (`multi` hides name,
position, size, rotation and stack order). Edits there go through the `mesh/multiEdit.ts`
wrappers (also in the look sections and for `useLayerField` drafts on blur) and reach
every selected layer of that kind, changed leaves only, one undo step; differing values
show "mixed". Details:
[frontend.md](frontend.md#multi-selection--storelistselectionts).

**Decided** (user, 2026-12-17): copying several layers (Ctrl+C, Ctrl-drag, cross-scene
drag) moves to step 5 — built 2026-12-17 and merged into `dev` (`6d65eef1`), see above.
Delete asks once, with the
with/without-children choice once for all; selected layers nested in another selected
layer go with their ancestor; composite parts are skipped. With several selected, the
row menu shows only entries that act on all of them.

i18n: `compose.json` `tree.multi.*`, `common.json` `selection.*` (en/de; `selection.showing` was removed in step 8); help:
`compose.md` `{#select-layers}` (en/de; also carries the step 5 copy, step 6
Duplicate, step 7 group box and step 8 Properties panel bullets). Duplicate i18n: `compose.json` `tree.ctx.duplicateLayer`,
`tree.multi.ctxDuplicate`, `composites.json` `partDuplicateSkipped`, `common.json`
`selection.duplicateFailed`. Tests: `packages/frontend/test/layerBatch.test.ts`,
`packages/frontend/test/duplicateElements.test.ts`,
`packages/frontend/test/layerDragMany.test.ts`,
`e2e/tests/cov-compose-multiselect.spec.ts`, `e2e/tests/cov-compose-group-edit.spec.ts`,
`e2e/tests/cov-multi-properties.spec.ts`.

## Element visibility and layer list

Status: **implemented** on branch `feature/element-visibility` (2026-12-21, commit
9f1f57c5; branched from `feature/look-frames-idle-previews`), merged into `dev` at
`12af3b80`. Replaces the earlier idle-only setting (`config.idle`, `elementIdle.ts`,
`useElementIdle`, "When idle" section, help anchor `#element-idle`), which was never
released.

Decisions (user, 2026-12-21):

- **Decided:** an element (layer) has a **Visibility** section with three levels:
  **Idle**, **Normal**, and **"Just changed"** for N seconds after a change. Applied
  to the whole element box including its frame. Replaces per-look paused opacity
  ([looks.md](looks.md#look-frames-element-visibility-and-looks-library)).
- **Decided:** Idle wins over a change.
- **Decided:** separate fade-in and fade-out times.
- **Decided:** what counts as a change (and as idle) comes from the widget type by
  default, and a look's `State` helper can override it — see
  [composites.md](composites.md#widget-states) and
  [data-channels.md](data-channels.md#element-state-helper).
- **Decided** (user, 2026-12-21): the composite tag is removed from the layer list
  (compose tree) — it takes space and most users don't care about the difference.
  As built: removed from `ComposeTree` only; the scene tree and the create palette
  keep it (the user said "layer list"). See [composites.md](composites.md).

As built:

- `components/editor/elementVisibility.ts`: stored as `config.visibility` =
  `{ idle, normal, changed, hold, fadeIn, fadeOut }`; defaults idle 0.4, normal 1,
  changed `null` (off) or 0–1, hold 8 s, fadeIn 0.3 s, fadeOut 0.6 s; clamped.
  Exports `visibilityOf`, `opacityFor(visibility, state)`, `reportsState` (true for
  feed layers).
- `ComposeLayerStack`: `FeedLayer` calls `useWidgetStates(def.states, fields)` (def
  = `compositeOf` the feed layer), which reports the type's rules to the element
  state sink as fallback. `FramedContent` sets opacity = `opacityFor(visibility,
state)`; in the editor a selected layer is floored at `SELECTED_MIN_OPACITY`
  (0.25) via a `minOpacity` prop (also passed through `CutoutFrame`). The transition
  duration is `fadeIn` when the target opacity rises and `fadeOut` when it falls
  (picked when the target moves).
- `data-idle` / `data-changed` are set on the box and on the frame look's root, so
  frame looks may style them. `data-changed` stays for the hold time even while idle
  hides the change.
- UI: `VisibilitySection.tsx` in `ComposeLayerProperties`, shown for feed layers —
  Normal, Idle, a "Stand out after a change" checkbox that reveals "After a change"
  - "For (s)", Fade in / Fade out, and a hint about the editor floor for the selected
    layer.
- Help: `compose.md` `#element-frames` ("From look"), `#element-visibility`
  (replaces `#element-idle`), en + de.
- Tests: `frontend/test/feedTemplate.state.test.tsx` covers `useElementState`
  (hold time, restart, idle wins, the type's say vs a look's `State`) and
  `visibilityOf` / `opacityFor`; `shared/test/widgetStates.test.ts` the
  built-in change rules. `VisibilitySection` has no unit test (its handles
  are blessed; no e2e exercises them yet).

## Frontend Pieces

- `store/composeViewStore.ts` — `activeComposeSceneId` (plus snap / attach toggles); `store/layoutStore.ts` — `leftTab`; `store/selectionStore.ts` — `selectedComposeLayerId`. Compose layers and scenes are replica reads (`mesh/compose.ts`), not store fields.
- [components/editor/ComposeTree.tsx](../../packages/frontend/src/components/editor/ComposeTree.tsx) — left-dock tree of the active compose scene's layers, listed front-first (the 3D output appears as a `camera_view` layer row, 📷). Per-row buttons (floating on hover / focus / selection): lock, visibility and ⋯ (`vs-layer-lock` / `vs-layer-visibility` / `vs-layer-more`; ⋯ opens the row's menu, which holds Delete, `vs-layer-menu-delete`), plus clip / logic icons or the selected row's clips / logic line, the same as the stage tree ([scene-graph.md § Node row controls](scene-graph.md#node-row-controls)). A click on the selected row's name renames it (`ComposeLayerRowName`). Reordering is drag-and-drop, see [Ordering](#ordering). Add menu picks layer kind. Right-click context menu uses the generic `ContextMenu.tsx` (`13f0021`); supports Copy/Paste (compose-layer preset) — see [clipboard.md](clipboard.md). Supports drag-and-drop reparent/reorder and compose-scene selection (see below).
- [components/editor/ComposeView.tsx](../../packages/frontend/src/components/editor/ComposeView.tsx) — central viewport; renders the active compose scene into the fixed-resolution `ComposeStage` (striped `LETTERBOX_BG` around it, `previewBgStyle` on it), owns zoom / pan state and the view gestures, and renders `ComposeToolbar` above it. Also exports `ComposeStage` / `composeSceneResolution` / `DEFAULT_COMPOSE_WIDTH` / `DEFAULT_COMPOSE_HEIGHT` / `previewBgStyle` / `PreviewBg`, shared with `ViewerPage` and `ComposeLayerProperties`.
- [components/editor/ComposeLayerStack.tsx](../../packages/frontend/src/components/editor/ComposeLayerStack.tsx) — shared editor/viewer renderer (presentation only; no pointer handlers).
- [components/editor/ComposeEventCapture.tsx](../../packages/frontend/src/components/editor/ComposeEventCapture.tsx) — full-viewport input overlay; owns pointer + wheel routing.
- [components/editor/composeHitTest.ts](../../packages/frontend/src/components/editor/composeHitTest.ts) — analytical layer hit-testing + `composeViewportRect` module-level getter.
- [components/editor/composeLayerInteractions.ts](../../packages/frontend/src/components/editor/composeLayerInteractions.ts) — drag / resize / rotate gesture math; `startDragMany` / `movedLayerPosition` for group drags (see [Selecting several layers](#selecting-several-layers)).
- [components/editor/ComposeSelectionOverlay.tsx](../../packages/frontend/src/components/editor/ComposeSelectionOverlay.tsx) — selection chrome; resize + rotate handles only (no drag body — the capture overlay handles drag). Renders inside the scaled stage in canonical coords; takes a `scale` prop to counter-scale handle chrome and also draws dashed container-ancestor outlines.
- `ComposeSceneInteractions` (inside the Canvas) — installs `composeScenePicker`, `composeSceneDragStarter`, `composeSceneWheel` module handles and runs the `useFrame` wheel-impulse integrator.
- [components/editor/ComposeLayerProperties.tsx](../../packages/frontend/src/components/editor/ComposeLayerProperties.tsx) — right-panel properties (name, x/y, anchor grid, w/h, rotation, visibility, opacity, "Clip contents to bounds" toggle `vs-layer-clip`, kind-specific asset/url, and the **Stack order** buttons — see [Ordering](#ordering)). Wired into `PropertiesPanel` ahead of the effect/scene branches. On the Compose tab with no layer selected but a 3D node selected (picked in a camera view), the right panel shows that node's own properties (`composeShowsNode` in `PropertiesPanel.tsx`, `feature/tree-fixes`, 2026-12-29); with neither, the compose scene's settings. Also exports **`ComposeSceneProperties`** (compose-scene resolution + preview background — see "Compose-scene settings panel").

See also [frontend.md](frontend.md) for general editor structure and store conventions.

## Selected 3D model in camera views (B24 / COMP-13)

In the editor, a `camera_view` layer marks the primary selected scene node (`selectedNodeId`) inside its camera picture. Code: [components/editor/composeModelGlow.tsx](../../packages/frontend/src/components/editor/composeModelGlow.tsx), mounted by `CameraCanvas`.

**Decided** (user, 2026-12-29): the selected model is outlined along its silhouette, with postprocessing's `OutlineEffect` in the camera's own effect composer. This replaces plan decision 40's option (c), a glow behind the model's 2D bounding box, because that glow lit up the camera background rather than the model.

- **Outline.** `ModelOutline` creates the effect and each frame hands the primary selected node's visible meshes to `effect.selection`, writing only when that set changes. `CameraCanvas` passes `<ModelOutline />` as a child of `<CameraEffects>`, which renders its children inside its `EffectComposer` after `ToneMapping` (see [camera-effects.md](camera-effects.md)). It is mounted only when `selectionGlow` is set, which is the editor; viewers and output windows never get it. The effect is `EditorOutlineEffect`, an `OutlineEffect` subclass whose `update` turns `renderer.autoClear` off while the mask renders and restores it after: `@react-three/postprocessing`'s `EffectComposer` turns `autoClear` on for every frame, and with it on the mask pass's render cleared the mask target again to the canvas' transparent clear colour, so the mask had no edges and no outline showed. Current settings (implementation choices, not decisions): warm visible edge `0xf5a524`, dimmer hidden (x-ray) edge `0x7a5212` where scenery covers the model, blur on with `KernelSize.SMALL`, `edgeStrength` 4, `SCREEN` blend.
- **Name tag.** `ModelGlowTracker` positions `ModelGlowTag` at the projected top of the model's box (`projectedRect` over `visibleMeshBox`), or just inside the top edge when there is no room above. The tracker now only positions the tag; the earlier gradient glow and box ring are gone.
- No new dependency: `postprocessing` and `@react-three/postprocessing` were already dependencies (decision 40 said option (a) would need one, which was wrong).
- Only the primary selected node is outlined, not a multi-selection of 3D nodes. A skinned mesh's box (used for the tag only) follows its pose every frame: the box of its weighted bones, padded by the margin between skin and bones measured once at the first pose (`fitSkin` / `skinnedBox`).
- Help: `compose.md#camera-view-editing` (en/de).

## Cross-References

- [mesh.md](mesh.md) — the replicated document store the compose writes above run on: collections, channels, grants, undo, and the backend bindings/`onCommitted` tap.
- Backend route registration and the scenes bundle additions are also covered in [backend-api.md](backend-api.md).
- The Compose viewport reuses the same `<CameraEffects>` pipeline as the main viewport; see [camera-effects.md](camera-effects.md).
- Mouse-wheel inside the compose viewport never orbits/zooms the camera; instead the capture overlay forwards it to `composeSceneWheel`, which dollies the currently-selected 3D node along the cursor ray (perspective) or scales it (orthographic).
- The legacy single-camera viewer route `/viewer/:projectId/:nodeId` renders **only** the camera's 3D output (no compose layers). Compose layers are shown exclusively by the compose-scene viewer (`/viewer/:projectId/compose/:composeSceneId`, via the `composeSceneId` param), whose whole stack — including the `camera_view` 3D layer — is the streamed output and renders through `ComposeStage`. The single-camera route mounts the same `CameraCanvas` a `camera_view` layer uses, full window. Neither route reads the camera's visibility; a `camera_view` is blanked by hiding its layer (or a group or `scene_include` layer it sits in) — see [scene-graph.md](scene-graph.md#output-cameras-viewcameraid).
- [track-clips.md](track-clips.md) — track clips can target compose-layer `layer.x`, `layer.y`, `layer.rotation`. `ComposeLayerStack.LayerView` subscribes per-layer to `composeLayerOverrides[layer.id]` in the Zustand store and merges over the base on render. Overrides are runtime-only (never persisted); for `relative`-mode clips the evaluator pre-folds the base in, so the merge is always a plain replace.

## OBS window capture output

Status: **implemented** (from source and in the packaged release, which downloads Electron on first use). Plan and
measurements: [plans/obs-output-window.md](../plans/obs-output-window.md).

- **Setting:** compose scene `config.obsWindowCapture: boolean`, toggled by the
  `.vs-compose-obs-window` checkbox in `ComposeSceneProperties` (`ComposeLayerProperties.tsx`).
- **Backend:** `packages/backend/src/output_window/manager.ts`. `OutputWindowManager`
  observes the `compose_layer` mesh collection (debounced `all()` resync) and keeps one
  window per enabled compose scene of an active project for the server's lifetime. The pure
  `desiredWindows(docs, viewerOrigin, isProjectActive = () => true)` maps scenes to
  `{ id, url, width, height, title }` and skips compose scenes of inactive projects; the
  manager takes an `isProjectActive` option and passes it through. `index.ts` supplies it
  from `projects/activation.ts` and registers `onProjectActivation(() => resync())`, so
  switching a project off closes its scenes' windows and switching it on opens them (see
  [projects.md](projects.md)). A crashed child restarts with
  exponential backoff; it is stopped from `shutdown()` and `process.on('exit')`.
- **Electron:** `packages/output-window/main.cjs`, one process for all windows. Windows are
  frameless, transparent and `skipTaskbar`. Placement depends on the platform (`LINUX_X11`
  flag: linux, `XDG_SESSION_TYPE` not `wayland`, no `WAYLAND_DISPLAY`):
  - **Windows, Wayland (and anything not Linux X11):** non-focusable, sized on-screen while
    hidden, then parked far off-screen (Windows capture still delivers frames; minimized
    windows can't be captured).
  - **Linux X11:** focusable, placed at 0,0 and moved to a workspace the user isn't on
    (see below).

  Chromium throttling is disabled (`CalculateNativeWinOcclusion`,
  `disable-backgrounding-occluded-windows`, `disable-renderer-backgrounding`,
  `backgroundThrottling: false`). On Linux X11 GPU vsync is also off
  (`--disable-gpu-vsync`, see below). Driven over the **Node IPC channel**, because Electron's
  main process reads EOF from stdin on Windows; it quits on `disconnect`.

- **Why Linux X11 differs:** `focusable: false` makes Electron create override-redirect X11
  windows. The window manager does not manage those, so they never appear in
  `_NET_CLIENT_LIST` — the only list OBS's xcomposite capture searches. Managed windows
  can't be parked off-screen either (GNOME/mutter pulls them back on screen). So on X11 the
  window is managed and hidden by putting it on another workspace instead: `show()` calls
  `toOtherWorkspace` before mapping (sets the `_NET_WM_DESKTOP` property, so it doesn't
  flash) and again after mapping (EWMH client message). A window on another workspace stays
  mapped and keeps rendering.
- **`packages/output-window/x11.cjs`:** a minimal hand-written X11 protocol client (Electron
  has no API for workspaces). Connects to `/tmp/.X11-unix/X<n>` — local displays (`:N`)
  only — with MIT-MAGIC-COOKIE-1 from `XAUTHORITY` / `~/.Xauthority`, or no auth; replies
  are matched by sequence number. `moveToOtherDesktop(xid, mapped)` targets the last
  workspace (with GNOME's dynamic workspaces, the empty spare), or workspace 0 if the user
  is on the last. With only one workspace it returns null; `main.cjs` logs it and the window
  stays on the current workspace, visible. If X11 can't be reached the error is logged and
  the window is likewise left where it is. Tests: `packages/backend/test/output_window.x11.test.ts`
  (DISPLAY parsing, Xauthority cookie lookup).
  **Decided (user, 2026-12-10):** a hand-written X11 sender with no dependency, chosen over
  the `x11` npm package and over shelling out to `wmctrl`.
- **Linux X11 frame pacing (`--disable-gpu-vsync`):** measured 2026-12-14 on GNOME/Mutter
  on Xorg with Electron 44: a window on a workspace the user isn't on is WM_STATE Iconic and
  on no monitor, and Chromium's GPU vsync wait for it returns about once a second, so a lone
  output window drew ~1 fps (seen with a plain WebGL page and with the real compose viewer
  page). Two windows in one Electron process that both keep drawing held each other at full
  rate, which hid it until the off-air throttle's 0 fps cap stopped one window and the
  on-air one dropped to ~1 fps. With `--disable-gpu-vsync` (set only when `LINUX_X11`)
  Chromium paces frames with its own 60 Hz timer: steady 60 fps in all measured cases. Real
  OBS 32.2 recordings (30 fps): a lone window gave 22–24 distinct pictures/s; with 0 fps
  off-air and 8 scene switches, 22–27/s. The Xorg-side cause (presumably a fake ~1 Hz
  vblank for windows on no monitor) is inferred, not verified. Not tested on Windows.
  **Decided (user, 2026-12-14):** keep the 0 fps off-air option and fix the Linux pacing
  with `--disable-gpu-vsync`. See [video-output.md](video-output.md).
- **Reopened windows and OBS on Linux X11 (resolved 2026-12-14):** measured with OBS
  32.2: its X11 window capture (`xcomposite_input`) does not re-find a window that was
  closed and reopened (new XID) while its source is not on air. Before the fix, the source
  had no picture for the whole time it was off air (12 s tested) and OBS found the window
  about 2 s after the source went on air, so the program showed an empty picture for ~2 s,
  with the off-air throttle setting off too. Every newly created output window was affected:
  vspark startup (all windows are new) and toggling a scene's OBS window capture off and on.
  **Decided (user, 2026-12-14):** vspark re-applies OBS window-capture settings when an
  output window opens. Mechanism:
  - `main.cjs` sends `{ opened: <scene id> }` over the Node IPC channel after `create()` has
    shown a new window. `update()` (resize etc.) keeps the same `BrowserWindow` and sends
    nothing; that the XID stays the same there is inferred, not verified, and whether OBS
    loses the window on resize was not tested.
  - `output_window/manager.ts`: `OutputProcess.onMessage?` (the Electron launcher forwards
    the child's `message` events); option `onWindowOpened(window, projectId)`, called for
    compose-scene windows only (not the audio window).
  - `index.ts` connects it to the OBS manager through a late-bound `onOutputWindowOpened`
    hook, since the output windows are created before the OBS managers.
  - `obs/ws_manager.ts` `windowOpened(projectId, title)` waits `WINDOW_LOOKUP_DELAY_MS`
    (500 ms, for the window manager to take the window on), then refreshes if the project's
    OBS connection is identified. On `identified` it refreshes all of the project's
    compose-scene window titles (windows shown before the connection existed, e.g. vspark
    started while OBS was already running).
  - `obs/windowCapture.ts` `refreshWindowCaptures(request, titles)`: `GetInputList`
    (`inputKind: xcomposite_input`), `GetInputSettings` per input, and for inputs whose
    `capture_window` title is in `titles`, `SetInputSettings` with the unchanged settings
    (`overlay: true`), which makes OBS look the window up at once. Linux only; Windows
    `window_capture` was not tested and is left alone.

  Measured 2026-12-14 (OBS 32.2, Linux X11): after the change OBS had a live picture ~3 s
  after a reopen while still off air, and switching on air showed ~24 distinct pictures/s
  from the first second (off-air setting off, and at 0 fps). After a vspark start with OBS
  already running, the off-air source had a picture without having been on air. Tests:
  `packages/backend/test/obs.windowCapture.test.ts`, `obs.ws_manager.test.ts`
  (`windowOpened`), `output_window.manager.test.ts` (`onWindowOpened`).

- **Linux X11 verification:** 2026-12-10 on GNOME (X11) with OBS 32.2 (isolated OBS
  config): the window on another workspace stays mapped, xcomposite capture set up via Add
  to OBS gets live frames with alpha, and nothing is visible on the user's current
  workspace. Not tested on other window managers.
- **Viewer:** `ViewerPage` with `?output=window` keeps the document transparent outside OBS.
- **Window title:** `obsOutputWindowTitle(name)` in `@vspark/shared` (`vspark – <scene>`).
  OBS Window Capture matches by title; when a scene is renamed, the backend retargets the
  OBS captures to the new title (and renames default-named sources/scenes) while OBS is
  connected — see [obs.md § Compose scene rename](obs.md#6-compose-scene-rename--packagesbackendsrcobsscenerenamets).
- **Viewer origin:** `VSPARK_VIEWER_ORIGIN`, else the backend port when bundled, else Vite
  (`VITE_DEV_PORT`, default 5173). Resolved by `resolveViewerOrigin()` in backend `index.ts`,
  shared by the output windows and the OBS command handler; the per-scene viewer URL is built
  by `composeViewerUrl()` in `output_window/manager.ts` (used by `desiredWindows()` and by
  Add to OBS).
- **X11 window class:** `main.cjs` sets WM_CLASS on Linux with
  `app.setDesktopName('vspark-output.desktop')`. The backend constant
  `OUTPUT_WINDOW_X11_CLASS = 'vspark-output'` (`output_window/manager.ts`) is what Add to OBS
  matches on, so the two have to agree (a comment on each side says so). An earlier version
  set `CHROME_DESKTOP` in the spawn env instead; that had no effect, because Electron
  overwrites `CHROME_DESKTOP` at startup, and was removed.
- **Packaged release:** Electron is downloaded on first use (`output_window/runtime.ts`). The
  bundle inlines the Electron version and the official release-zip SHA-256s
  (`@vspark/output-window/runtime-info.cjs` → `electron/checksums.json`). The backend fetches
  `electron-v<ver>-<platform>-<arch>.zip` from Electron's GitHub release, verifies it,
  extracts it via staging → rename into `<install>/runtime/` (override:
  `VSPARK_RUNTIME_DIR`) and writes a `.vspark-verified` marker; a cached runtime is reused.
  The release zip ships `output-window/main.cjs` and `output-window/x11.cjs` (copied by
  `.github/workflows/release.yml`); in-place updates leave `runtime/` alone.
  Status (`idle` / `downloading` + progress / `ready` / `error` / `unavailable`) is a
  `server_status` document (`output_window:main`, retained, so a tab that opens later
  gets it) and shown under the checkbox. A failed
  preparation is retried on a later scene change, at most every 30 s.

## Add to OBS

Status: **implemented** (merged into `dev`).

`AddToObsSection.tsx`, rendered by `ComposeSceneProperties` after the OBS window capture
section, adds the selected compose scene to OBS — into the current program scene or a new
OBS scene (name defaults to the compose scene name). It is enabled only while the project's
`obs_connection` `server_status` document reports `connected` (`useObsConnected`). Browser
Source by default; a Window Capture source when `config.obsWindowCapture` is on. vs- handles:
`vs-compose-add-to-obs`, `vs-compose-add-to-obs-target`, `vs-compose-add-to-obs-name`,
`vs-compose-add-to-obs-result`. The state and action are the `useAddToObs(scene)` hook
(exported from `AddToObsSection.tsx`), shared with the compose toolbar's Add to OBS
popover (and meant for the Output popover, B5). Transport and OBS-side logic are in
[obs.md](obs.md#3-tab--obs-commands--obs_command). Help: `compose.md#add-to-obs`.

## Known Limitations / Future Work

- **Planned** (2026-12-10): shared media clock for video/audio layers — [setup-session-fixes.md](../plans/setup-session-fixes.md) workstream D. (Workstreams A and G — order/drag-and-drop fixes and the `frame` kind — are implemented, see above.)

- Ordering has no cross-sibling-set affordance: a layer can only be re-keyed within its own `(rootComposeSceneId, parentId)` group, so "move in front of that layer over there" is a reparent first (drag onto the target's parent), then a reorder. See [Ordering](#ordering).
- Nesting composes translation + rotation only; there is no parent→child _scaling_, so a child sized in `px` keeps its pixel size when the parent is resized (use `%` width/height for proportional children). Layer boxes no longer clip children by default (`overflow: visible`); opt into clipping per-layer via the "Clip contents to bounds" toggle (`config.clipContents`).
- Selection-chrome / gesture geometry composes ancestors from their _base_ (persisted) transforms; an active clip/runtime override animating a parent layer is not folded into a child's hit-test frame while editing that child.
