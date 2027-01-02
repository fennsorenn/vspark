# Scene Graph

The hierarchy of spatial nodes in a scene. Covers both the DB/API layer and the frontend tree UI.

## Data model

### Scenes-as-nodes (migration 018)

Migration 018 (`refactor_scenes_to_nodes`) collapsed the standalone `scenes` table into `scene_nodes` itself: a scene is now a `scene_nodes` row with `kind = 'scene'`. Scene ids are **reused** as the kind=scene node ids so existing FKs stay valid. That is the form of the rows and of the REST answers only: on the mesh a scene is a document of its own type, `scene`, without a `kind`, and the nodes are `scene_node` documents (see [mesh.md](mesh.md#homes-and-the-tree)). A node can't become a scene or the other way round; `PUT /scene-nodes/:id` answers 400, and so does creating a node of kind `scene`. The migration also:

- Added `project_id` to `scene_nodes` (backfilled from the old `scenes.project_id` join).
- Renamed `scene_nodes.scene_id` → `scene_nodes.root_scene_node_id` (every node points at the kind=scene row that roots its tree).
- Renamed `track_clips.scene_id` → `track_clips.root_scene_node_id`.
- Dropped the `scenes` table.

The frontend "scenes" list in the editor's left dock (`310cbaa`) shows the `scene` documents of the open project (`useScenes`, `mesh/nodes.ts`); deleting and renaming one are writes to that document. In the editor a scene is renamed in place in its row (a click on the name of the scene that is active and selected, the scene row's menu Rename…, or F2 on the Stage tab; `SceneRowName`, see [frontend.md § In-place rename](frontend.md#in-place-rename)) or in the scene settings in the Properties panel, all through `commitSceneRename(sceneId, name)` (`mesh/writes.ts`: one undo step, an empty or unchanged name ignored). Pre-migration the DB is backed up to a sibling `.bak` file (`3330c0d`).

Compose-layer roots followed the same pattern at the same time — see [compose.md](compose.md) for the `compose_scene` kind + project-scoped compose hierarchy.

### DB tables (migration 001 + later patches)

**`scene_nodes`**: the project's spatial entity tree, including scene-root rows (`kind = 'scene'`).

| Column | Type | Notes |
|--------|------|-------|
| id | TEXT PK | |
| project_id | TEXT FK → projects | cascade delete; added in migration 018 |
| root_scene_node_id | TEXT FK → scene_nodes(id) | The kind=`scene` row that roots this node's tree. For the scene-root itself this is its own id. Renamed from `scene_id` in migration 018. |
| parent_id | TEXT FK → scene_nodes (self) | null = scene-root (kind=`scene`) or top-level under it; cascade delete |
| name | TEXT | display name |
| kind | TEXT | see node kinds below |
| file_path | TEXT | asset path (avatars, models) |
| bone_attachment | TEXT | VRM bone name; child is parented to this bone on an ancestor avatar |
| hidden | INTEGER | 0/1; added in migration 005 |
| properties | TEXT | Migration 007 (implemented): JSON blob of per-node properties. First use: `blendTransitionTime` on VRM avatar nodes (default 0.5s). Plumbed through shared types/schema, scene-nodes routes, API client `mapNode`, the frontend `NodeProperties` (`store/editorTypes.ts`). `PUT /scene-nodes/:nodeId` shallow-merges incoming `properties` into the stored blob (mirrors the scene `runtime_settings` pattern). |
| components | TEXT | JSON blob of per-kind config (transform, light, camera, etc.) |
| created_at, updated_at | TEXT | |

Index on `(scene_id, parent_id)` for tree traversal.

Self-referential FK with cascade: deleting a parent deletes all descendants.

### Node kinds

| Kind | Purpose |
|------|---------|
| `scene` | Scene-root container (migration 018). One per scene; reuses the old `scenes.id`. Holds `properties` carrying the legacy `runtime_settings`. |
| `avatar` | VRM character. Drives VMC/MediaPipe pipelines. |
| `model` | GLTF/GLB static or animated mesh |
| `light` | Point or directional light |
| `camera` | Camera; can have camera effects. Config `camera: { projection: 'perspective' \| 'orthographic', fov, near, far, orthoSize?, backgroundImage? }`. **New camera nodes default to orthographic** (`createKinds.ts`: `projection: 'orthographic'`, `orthoSize: 2`) — flat, no perspective distortion. Orthographic cameras render via `FittedOrthoCamera`, which fits to the **shorter** viewport axis (the longer axis grows by aspect) and guards degenerate 0-dimension canvases mid-resize (previously a resized `camera_view` compose layer could collapse the ortho frustum to a vertical line). |
| `group` | Empty transform container |
| `particle` | Particle emitter |
| `billboard` | 2D sprite. `facing: 'screen' \| 'world'` — **defaults to `'world'`** (world-aligned quad) across every creation path (`createKinds.ts` palette + `createBillboardFromImageAsset`, AssetManager add-as-billboard, PropertiesPanel fallback, `BILLBOARD_DEFAULTS` in `Viewport.tsx`); switch to `'screen'` to quaternion-lock to the camera. `composeSendTo3D.ts` deliberately keeps `'screen'` (it replicates a 2D screen overlay). |
| `prop` | Static mesh (alias of model, different semantic) |
| `godray_caster` | Invisible sun mesh for the GodRays post-processing effect |
| `text_troika` | SDF text via `troika-three-text`. Config: `{ content, fontSize, color, anchorX, anchorY, maxWidth, billboard? }`. With `billboard: true` the rendered text quaternion-locks to the active camera. `renderNodeElement` returns `null` for this kind so it mounts flat at the top level (like billboards/particles); the per-scene mount happens via `SceneNodes` `flatTextTroika`. |
| `text_canvas` | `THREE.CanvasTexture` on a plane mesh, flat-mounted like `billboard`. Config: `{ content, fontSize, color, padding, allowHtml?, width, height, billboard? }`. Plain-text path uses a 2D canvas context with word-wrap. With `allowHtml`, the content is sanitised via `DOMPurify` (curated allow-list, see `lib/textSanitize.ts` `TEXT_SANITIZE_OPTS`) and rasterised off-DOM via `html2canvas` — this is the path used to render overlive emote HTML. |
| `video` | 3D video plane backed by `THREE.VideoTexture`, mirrors `billboard` (facing/backface/size). Per-instance playback config (`autoplay`/`loop`/`onEnd: 'freeze'\|'hide'`/`muted`/`volume`). **Flat-mounted** like billboards (`renderNodeElement` returns `null`; rendered at the top level) so reparenting doesn't remount the `<video>` and restart it. Follows the node's shared `media_playback` document. See [media.md](media.md). |
| `audio` | Non-visual audio source modelled on `light` (editor gizmo when not `viewerMode`). `audioType: 'simple'` → `THREE.Audio`; `'directional'` → `THREE.PositionalAudio` positioned by `useTransformWithOverride` with `refDistance`/`rolloffFactor`/`maxDistance` + cone. Uses a shared per-camera `THREE.AudioListener` (`getAudioListener`). Muted in the editor unless `editorAudioPreviewEnabled`; audible in the viewer. Follows the node's shared `media_playback` document. See [media.md](media.md). |
| `feed` | In-scene (3D) data-channel overlay — the analog of the 2D `feed` compose layer. `THREE.CanvasTexture` on a plane (`Viewport.FeedCanvasNode`), flat-mounted like `text_canvas`. Config: `{ template, css, width, height, padding, fontSize, color, billboard? }` (under `components.feed`). Subscribes to the data-channel bus by identity (`global ∪ this node's own id`), renders the htm template into an **off-screen React root** (`createRoot` + `flushSync`), then rasterises via `html-to-image` (shared rasteriser `lib/feedRaster.ts`, also used by `lib/captureFeed.ts`). It re-captures whenever the hidden DOM changes (a `MutationObserver`; the `Countdown` / `Progress` helpers and `State` holds change it on their own), started from the frame loop and paused while the page is off air, at most one at a time, at least 250 ms apart, and after each capture a pause as long as it took (the capture work runs outside the frame budget's timing). One capture per feed per page, shared by every canvas showing it (each canvas has its own texture of the shared canvas): `components/editor/feedCanvasTexture.ts` + `lib/canvasSources.ts`. Shares the template engine (`lib/feedTemplate.tsx`) with the 2D feed layer. A `set_data` node targets it by picking the feed node as its `scope`. See [data-channels.md](data-channels.md). |

## Implemented (Phase 1 — signal-graph expansion)

- **`opacity` on `components.transform`** (default 1) for all node kinds. Read by `Viewport.useTransformWithOverride` and applied via a new `useApplyOpacity(groupRef, opacity)` hook, which walks descendant meshes once per frame:
  - Sets `material.transparent = true; material.opacity = value` while `opacity < 1`.
  - Caches the *original* `material.transparent` flag per material; when `opacity` returns to `≥ 1` the original flag is restored (so we don't permanently flip an opaque material into the transparent draw queue).
  - Wired into `AvatarNode`, `ModelNode`, `BillboardNode`, `ParticleNode`, `GodrayCasterNode`. Lights and cameras are skipped.
  - Animatable via track clips and runtime overrides.
- **Runtime override read path:** `useTransformWithOverride` merges `runtimeNodeOverrides[node.id]` alongside the existing clip override slot. Conflict on transform/scalar paths: **clip wins**. For `opacity` and `text.content`, runtime overrides are the only surface. See [runtime-overrides.md](runtime-overrides.md).
- **Spawned copies** come from runtime `spawn` documents: `SceneNodes` expands them into copies of their source (`useWithSpawns`, `mesh/spawns.ts`) and renders them through the same per-kind renderers as documents. See [spawn.md](spawn.md).
- **Schema:** `sceneNodeKindSchema` and the `NodeKind` union (now in `packages/shared/src/types/scene.ts`) extended with `text_troika`, `text_canvas`, `video`, `audio` (and backfilled `billboard`). New frontend deps: `dompurify`, `html2canvas`, `troika-three-text` (ambient `.d.ts` at `packages/frontend/src/types/troika-three-text.d.ts`).

## Implemented — video & audio scene-node kinds

The `video` and `audio` node kinds (and their playback model — the shared `media_playback` document — and the track-clip event lane that drives them) are documented in [media.md](media.md). Both are flat-mounted (like billboards/text): `video` for stable `<video>` playback across reparenting, `audio` because it's non-visual. Each follows its node's playback document (`mediaFollower.ts`). Audio audibility is gated (editor-muted unless `editorAudioPreviewEnabled`; audible in the viewer).


### `components` JSON structure (per node)

Stored as a single JSON blob in `scene_nodes.components`. Each key is a sub-component type:

```ts
{
  transform?: { x, y, z, rx, ry, rz, sx, sy, sz }
  light?:     { type: 'point' | 'directional', color, intensity }
  camera?:    { fov, near, far, backgroundImage? }
  billboard?: { url, width, height }
  particle?:  { emitter config }
  animation?: { idleUrl, clips: [] }
  // ...
}
```

This is not the same as the `behaviors` table (the separate motion capture/breathing/etc. table, renamed from `node_components` in migration 022). The `components` JSON column (the ECS `Component` union — `TransformComponent`/`LightComponent`/etc. — which keeps the "Component" name) is for intrinsic per-kind data (transform, light params, camera settings); `behaviors` rows are for behavioral drivers (now called **Behaviors**).

## Backend routes

```
GET    /projects/:projectId/scenes
POST   /projects/:projectId/scenes         body: { name }
DELETE /scenes/:sceneId

GET    /scenes/:sceneId/nodes
POST   /scenes/:sceneId/nodes              body: { name, kind, filePath?, parentId?, boneAttachment?, components? }
PUT    /scene-nodes/:nodeId                body: { name?, kind?, filePath?, parentId?, boneAttachment?, hidden?, components? }
DELETE /scene-nodes/:nodeId
```

`POST /scenes/:sceneId/nodes` and `DELETE /scene-nodes/:nodeId` now broadcast **through the sync layer** — `sync.document.upsert`/`remove` for rtype `scene_node` on the single `'sync'` WS kind — instead of the bespoke `node_added`/`node_removed` kinds. The frontend applies them via the sync apply dispatcher (`upsert` dedupes by id; `remove` deletes the node). `DELETE` cascades children in the DB but emits a removal only for the deleted node. See [sync.md](sync.md).  
`PUT /scene-nodes/:nodeId` writes the node through the mesh collection and broadcasts nothing. The `node_updated` kind it used to emit alongside that write was a strictly worse second copy — a flat `updateNode(id, patch)` with no knowledge of a running gesture, so it would snap a node the feeder was mid-tween on.  

Spawned copies send no WS kinds either; they are `spawn` documents (see [spawn.md](spawn.md)).

## Frontend — `SceneGraph.tsx`

Tree panel on the left side of the editor. Renders the active scene's node hierarchy.

### Rendering logic (`renderNode`)

1. Lists a node's children as nested rows: the **bone-attached** ones first (in the avatar's bone order), then the **free** ones
2. A bone-attached row keeps its kind icon and carries a note after its name, "⛓ on Head" (`sg-bone-note`, bone names translated via `sceneGraph:boneNames.*`). There are no bone rows (B23, replaced the bone rows and the bones toggle)
3. Recursion handles arbitrary depth

### Body map (`BoneBodyMap.tsx`, B23)

A figure with a dot per main humanoid bone (`BODY_MAP_DOTS`, 20 bones; the rig's missing bones get no dot), detail views of the head and each hand, and the whole skeleton as a list. Bones are VRM 1.0 humanoid names, or `raw:<name>` for a bone by the rig's own name (see [Bone attachment](#bone-attachment)). Used in two modes:

- **drop** — opens under an avatar/model row once a node drag has stayed over the row for `BODY_MAP_OPEN_DELAY_MS` (300 ms); hovering another row closes it, so does drop/dragend. One `dragover` handler on the map works out the nearest dot from the pointer position (`nearestBodyMapBone`, 14 px reach), so crossing the dots doesn't flicker. Releasing on a dot runs `dropNode(dragged, scene, avatarId, bone, ctrl)` — Ctrl/⌘ copies, a dragged selection moves together. Releasing on the row itself still nests the node as a plain child. No search (an HTML drag blocks typing).
- **pick** — dots are buttons, plus a "Type a bone…" search over every bone the avatar has (fingers, eyes, jaw, toes). Opened from the avatar's right-click **Paste onto bone…** (under the row; picks call `handlePasteNodeAsChild(avatarId, bone)`) and from **Attached to** in Properties.

**Detail views** (`BodyMapView` = `'body' | 'head' | 'leftHand' | 'rightHand'`, dots in `BODY_MAP_VIEWS`; `feature/bone-picker-skeletons`, 2026-12-29). The head view has head, eyes, jaw and neck; a hand view has the hand and its finger bones. A detail view exists for a dot only when the rig has a bone to show there besides that bone itself (`detailViewOf`). Such a dot carries a small magnifier badge. In pick mode the badge is a button (`vs-bone-zoom`) that opens the view; in drop mode a drag held on the dot for `DETAIL_DWELL_MS` (1000 ms) opens it (`dwellAt`; the wait restarts whenever the pointer moves to another spot). A detail view has a back arrow (`vs-bone-map-back`) in its top-left corner and the view's name; clicking it, or holding a drag on it for `BACK_DWELL_MS` (500 ms), returns to the body.

**All bones** (`BoneTree`). The whole skeleton as an indented list in rig order, each row with the rig's own name and, for a humanoid bone, its humanoid name (`vs-bone-all-row`). In pick mode it sits behind a collapsed "All bones (N)" toggle (`vs-bone-all-toggle`) under the map; a rig with no humanoid mapping gets the list only, already open. In drop mode it is shown only for a rig with no humanoid mapping (a drag can't open the toggle), and rows are drop targets. A non-humanoid bone whose name another bone of the rig shares can't be picked (greyed, with a tooltip), because `raw:<name>` could not tell them apart. The list needs the loaded rig (`skeletonByNode`, see [Bone list source](#bone-list-source-live-bones-then-asset-metadata)); from asset metadata alone there is no list.

While a map is open, `rigStore.bodyMapNodeId` names its avatar and the viewport shows that avatar's skeleton helper (this replaced `boneListExpanded`, which the bones toggle set). Hovering a dot sets `setHoveredBone(bone, avatarId)`; the viewport's bone highlight now only lights that avatar (`hoveredBoneNodeId`; null still means every avatar). The map's ? is the `scene#attach-bone` HelpButton that used to sit next to the bones toggle.

**Attached to** (`properties/AttachedToRow.tsx`, at the top of the Transform section for a node with `boneAttachment`): opens the parent's map in pick mode; picking re-attaches through `reattachToBone`, **Detach** through `detachFromBoneKeepPlace` (`boneReattach.ts`). Both keep the node's world placement (**Decided** by the user 2026-12-28, bone-workflow decision 11), re-expressing the drawn group's world transform under the bone's raw node, or at the scene's top level, the way Compose attach-on-drop does; when the node or the avatar isn't drawn only the parent and `boneAttachment` change. `boneReattach.ts` loads `Viewport.tsx` lazily so the Properties tree doesn't import the renderer.

The Compose attach-on-drop (ComposeSceneInteractions) also lights up the bone under the pointer during an attach drag (throttled to one skinned-mesh pick per 50 ms), and clears it on release. Not built (decision 10): dropping tree rows onto the 3D view. The zoomed finger view of decision 7 is the hand detail views above (`feature/bone-picker-skeletons`, 2026-12-29). Compose attach-on-drop only targets VRM avatars (`getVrmForScene` in its bone pick), not non-VRM rigs.

### Drag and drop (reparenting)

Drop classification is shared with the compose tree via `dropZoneFromEvent` /
`DropZone` in [components/editor/dnd.ts](../../packages/frontend/src/components/editor/dnd.ts):
hovering a row's top ~28% band = `before`, the middle ~44% = `inside`
(nest-as-child), the bottom ~28% = `after`. Passing `allowInside = false`
collapses to a `before`/`after` split at the row midpoint for rows that can't
hold children. With `openWithChildren = true` (an expanded row with visible
children; `feature/tree-fixes`, 2026-12-29) there is no `after` band: the bottom
band falls through to `inside`, because a drop under an open group reads as "first
child", not "after the whole group". The compose tree passes the same flag.

- Drag a node row → sets drag state
- Drop **inside** a node → `commitNodeMove(draggedId, targetId)` (a mesh move, `mesh/writes.ts`)
- Drop **before/after** a node → reparent to the target's *sibling group*, i.e. under the target's parent. The stage tree has no persisted sibling order, so before and after both resolve to "join the target's parent group"; the target keeps its `boneAttachment`.
- Drop onto a dot of an avatar's body map → under the avatar node, with `boneAttachment: boneName` (see Body map above)
- Drop onto the root area → `commitNodeMove(draggedId, null, { boneAttachment: null })`: the scene root becomes the parent
- A **self/descendant cycle guard** (`isSelfOrDescendant`) rejects drops that would parent a node into itself or one of its own descendants.
- Visual feedback: distinct before / after / inside drop indicators on the target row.

### Selecting several nodes

Step 4 of [plans/multi-select.md](../plans/multi-select.md); the selection model
(`selectModeOf`, the store's `selections` slice, the multi-selection Properties panel) and the shared batch
writes in `mesh/elementBatch.ts` are in
[frontend.md](frontend.md#multi-selection--storelistselectionts). The compose tree
counterpart is [compose.md](compose.md#selecting-several-layers).

- **Click.** Rows call the store's `select('scene_node', id, selectModeOf(e), rowOrder())`.
  `rowOrder()` reads the `data-attach-id` of the rendered `.vs-node-row` elements, so
  rows in collapsed branches are not part of a Shift range. Rows carry `aria-selected`.
  **Decided** (user, 2026-12-17): a plain click on a selected row keeps it selected; there
  is no click-to-deselect.
- **Keys.** The tree container is focusable: Esc clears the selection, Ctrl+A selects
  all shown nodes of the active scene.
- **Drag.** Dragging a selected row while several are selected records them (`dragMany`
  ref); a plain same-scene drop moves them all with `commitNodesMove(ids, parentId, bone)`
  — the topmost selected nodes get the new parent and `boneAttachment` in one
  `meshBatch` / undo action, skipping composite parts that would leave their parent and
  moves into a node's own subtree. As there is no stored sibling order, a before/after
  drop of several joins the target's parent group. Ctrl-copy and cross-scene drops of a
  selection (plan step 5) serialize it as one multi-root preset
  ([presets.md](presets.md#several-roots-in-one-preset)), instantiate it at the target
  and select the new `rootIds`; a cross-scene move skips composite parts and deletes the
  originals with `commitElementsDelete` in one batch.
- **Context menu / delete.** With several selected, the row context menu shows only
  "Copy N nodes" (step 5, `handleCopyNodes` → clipboard), "Duplicate N nodes" (step 6)
  and "Delete N nodes" (`sceneGraph:nodes.multi.*`, en/de). `deleteSelected` routes several
  selected nodes through `deleteSceneNodes(ids)` in `hooks/useDeleteElement.ts`.
- **Properties** (step 8; replaced step 7's `SelectionHeader` + same-kind transform
  edits). With several nodes selected, `MultiSelectionProperties` shows position /
  rotation (degrees) / scale on `components.transform.*` for all of them, then the node
  kinds with counts; the open kind renders `<PropertiesPanel embeddedNodeId={rep} />`
  (embedded: no shell, header, name or transform; behaviors / effects lists hidden).
  Its writes go through the `mesh/multiEdit.ts` wrappers and reach every selected node
  of that kind; differing values show "mixed". See
  [frontend.md](frontend.md#multi-selection--storelistselectionts).
- **Viewport** (step 7). In the viewport,
  `TransformGizmo` (`Viewport.tsx`) uses `MultiTransformGizmo` when the `scene_node`
  selection has more than one id including the primary, else `SingleTransformGizmo`
  (the earlier behaviour). The multi gizmo attaches `TransformControls` to an invisible
  pivot group at the centre of the topmost selected nodes (`topmostIds` +
  `parentIn('scene_node')`); while not dragging, `useFrame` re-centres it with identity
  rotation and scale. Node groups are looked up via `getNodeGroup` on each use, since
  they can remount. Previews go through `previewNodeTransform` throttled to ~30 Hz;
  mouse-up commits every node's merged transform in one `meshBatch` (one undo step).
  The maths is in [components/editor/multiTransform.ts](../../packages/frontend/src/components/editor/multiTransform.ts)
  (pure three.js): `selectionCentre`; `startMultiDrag(pivot, nodes)` snapshots the
  pivot's inverse and each node's world matrix and parent inverse; `applyMultiDrag`
  sets each node's local position / quaternion / scale to
  `parentInv · (pivotNow · pivotStartInv) · worldStart`; `transformOf`.
- **Duplicate** (step 6). Ctrl+D in the editor, the single-node menu entry "Duplicate
  node" (`vs-node-ctx-duplicate`, `sceneGraph:context.duplicateNode`) and the multi menu
  "Duplicate N nodes" (`nodes.multi.ctxDuplicate`) call `duplicateElements('scene_node',
  ids)` ([frontend.md](frontend.md#multi-selection--storelistselectionts)): one preset
  per (parent, bone) group, placed under the same parent and bone, new roots selected.
  The scene node itself and composite parts are skipped. Observed, not decided: not
  undone by Ctrl+Z (server-side instantiate, as with paste).
- **Help.** `scene.md` `{#select-nodes}` (en/de) — also carries the step 5 copy, step
  6 Duplicate, step 7 shared gizmo and step 8 Properties panel bullets.
- **Tests.** `packages/frontend/test/nodeBatch.test.ts`,
  `packages/frontend/test/duplicateElements.test.ts`,
  `packages/frontend/test/multiTransform.test.ts`; the 3D multi-gizmo drag has no e2e
  (WebGL);
  `e2e/tests/cov-scene-multiselect.spec.ts`, `e2e/tests/cov-multi-properties.spec.ts`, `e2e/tests/cov-multi-copy.spec.ts` (copy
  and paste of several nodes; second test: duplicate with Ctrl+D and the row menu).

### Selecting several behaviors or effects

Multi-select step 9 (`7faaa158`; model in
[frontend.md](frontend.md#multi-selection--storelistselectionts)).
`hooks/useComponentSelection.ts` (kinds `behavior`, `camera_effect`) is used by
`BehaviorsSection` and `CameraEffectsSection`. **Decided** (user, 2026-12-19): one
selection can span several nodes (e.g. disable breathing on all avatars at once); the
effect side reads `useAllCameraEffects()` (`mesh/effectReads.ts`). Rows `vs-behavior-row` /
`vs-effect-row`. Menu with several: **Copy N / Enable N / Disable N / Remove N** —
Remove confirms only for several (a single remove never asked); removing closes the
behavior / effect settings if they were open.

Paste: `pasteBehaviors` / `pasteEffects` (one batch; effects skip kinds the camera
already has, and duplicates). **Decided** (user, 2026-12-19): paste is reachable in the
tree — the "+ Add…" menu of `MergedSections` offers "Paste behavior(s)" / "Paste
effect(s)"; the older paste buttons exist only in non-flat sections, which the tree does
not use. See [clipboard.md](clipboard.md#several-items).

Keys (`9c9d9097`): behavior / effect rows are focusable (`tabIndex -1`) and
`useComponentSelection.onRowKeyDown` handles them — Delete / Backspace removes the
row's item, or the selection it is in (several ask once), and stops propagation so the
editor's document-level Delete (`pages/Editor.tsx`) does not delete the node; Esc clears
the selection. The behavior menu strings (`behaviors.ctxCopy` / `ctxRemove` /
`pasteTitle`) say "behavior" (they said "component" before). Help `scene.md`
`{#select-components}` (en/de). Test `componentPaste.test.ts`; e2e `cov-behavior-multiselect.spec.ts`.

### Node row controls

**Row layout** (`bugfix/ux-b-layout-fixes`, 2026-12-29; `SceneGraph.tsx`, `ComposeTree.tsx`, `sceneGraph.css`). A row's buttons sit in `.sg-actions`. `.sg-reveal` buttons that are not `.sg-on` are visually hidden while the row is idle (1 px, `clip-path`, still focusable) and take no room. On hover, focus-within or selection the `.sg-actions` group is `position: absolute` at the row's right end, on the row's background (`#141414`, or `#1a3a6a` when selected) with a fade shadow, so the name keeps its width and does not move. **Decided:** user chose (2026-12-29) that hover-only tree row buttons float over the row end rather than reserving room. Since `feature/tree-fixes` (2026-12-29) the bar holds three buttons only: **lock** (`vs-node-lock`), **visibility** (`vs-node-visibility`) and **⋯** (`vs-node-more`, opens the row's right-click menu under itself); delete, the camera actions (effect preview, open viewer) and the components section moved into that menu. A `.sg-bar-room` spacer, the last item of the row's flow, takes the bar's width (80 px) while the bar shows (hover, focus-within, selected) and none while idle, so the name truncates before the bar instead of under it and nothing in the flow sits beneath a button. Compose rows use the same three (`vs-layer-lock`, `vs-layer-visibility`, `vs-layer-more`) and spacer.

In the row's flow, never in the bar (`.sg-flow`):

- **Clip / logic icons** (`OwnedBadges` in `OwnedBadges.tsx`): on rows that are not the only selected one, a clapperboard and / or a workflow icon while the node (or layer) has track clips or logic graphs; the count is in the tooltip, a click opens where they are listed. The only selected row spells them out on a line of its own instead (`OwnedLinks`, "1 clip · no logic"). Counts come from one per-tree `useOwnedCounts` map (`mesh/ownedCounts.ts`), not a subscription per row. Both trees.
- **⚙ pill** (`vs-node-components-toggle`): shown only while the components section has something in it (N > 0) or is open; an empty section opens from the ⋯ menu's components entry (`vs-node-ctx-components`). **Decided** (user, 2026-12-29): no empty pill on hover — this replaces plan decision 29 (b), which showed an empty pill on hover.
- A camera's lit effect-preview button, only while the preview is on.

**Per-node lock** (`components/editor/nodeLock.ts`, `feature/tree-fixes`, 2026-12-29). **Decided** (user, 2026-12-29): like the compose layer (2D) lock, a per-node flag with no inheritance, plus bulk actions. The flag is `properties.locked` on the node document, so it rides saves, copies and undo. A locked node can't be picked, dragged or wheel-dollied in a compose camera view (`ComposeSceneInteractions`, `ComposeEventCapture` check `nodeLockedNow`) and gets no transform gizmo in the Stage viewport (`useLockedNodeIds` in `Viewport.tsx`). It stays selectable, draggable in the tree and editable in Properties (a lock checkbox under the name, `NodeLockRow`). Menu entries: Lock / Unlock on a node, Lock with children / Unlock with children when it has a subtree (`subtreeIds`, bone-attached children included), Lock all nodes / Unlock all nodes on a scene row (`sceneLockItems`), Lock / Unlock for a multi-selection; each bulk change is one undo step (`setNodesLocked` in one `meshBatch`). An idle locked row keeps its lock icon in view (`.sg-on`).

**Rename** (`NodeRowName` in `RowNames.tsx`, `nodeRename.ts`): a click on the name of the only selected row, the menu's Rename… (`vs-node-ctx-rename`) or F2 turns the name into a field; `startNodeRename` unfolds the node's scene and ancestors first so the row exists. Same gestures as compose layers; see [frontend.md § In-place rename](frontend.md#in-place-rename). The Stage row's name has class `.sg-name` (`flex-shrink: 0`, `max-width: 100%`) and the bone note `.sg-bone-note` has `flex-shrink: 100`, so the note gives way before the name. The same layout is used by the Compose tree (see [compose.md](compose.md)). e2e: `cov-tree-row-room.spec.ts` (uses `sidewaysOverflow` / `isTruncated` from `e2e/fixtures/layout.ts`).

- **Visibility toggle** (eye icon) → toggles the node's `hidden`
- **Camera preview** (camera nodes only, in the ⋯ / right-click menu, `vs-node-ctx-preview-effects`) → `setPreviewEffectsCamera(nodeId)` — enables post-processing in the viewport for this camera
- **Viewer link** (camera nodes only, in the menu, `vs-node-ctx-open-viewer`) → opens `/viewer/:projectId/:nodeId` in a new tab
- **Context menu** (right-click): real popup menu (was `window.prompt` based; refactored in `13f0021`) using the generic `components/ContextMenu.tsx`. `SceneNodeContextMenu` and `SceneContextMenu` build item lists for the generic menu (they used to render their own markup), so they share its keyboard support and shortcut hints (see [frontend.md § Keyboard](frontend.md#keyboard--overlays-menus-fields)). Items include Add Child, Move Into, Unparent, Delete, plus Copy / Paste entries that gate on the editor clipboard kind (`d26518a`, `47af189`) — see [clipboard.md](clipboard.md).
- **Scene-root context menu** (`SceneContextMenu`, right-click the scene row): offers **Add node**, **Paste node at top level**, and **Paste logic here** so the user can create or paste directly at the scene's top level. `handlePasteNodeAsChild` and `refreshSceneNodes` take an explicit `sceneId`. i18n keys: `sceneGraph.context.addNode`, `sceneGraph.context.pasteNodeAtRoot`.

### Bone list source (live bones, then asset metadata)

The body map (`useBoneLookup` in `BoneBodyMap.tsx`) takes an avatar/model's bones
first from the loaded rig, `rigStore.skeletonByNode[nodeId]` (`SkeletonBone[]`: own
name, parent index, humanoid name; set by `Viewport.tsx` when an avatar or model loads,
VRM or not, and cleared when no canvas has it loaded), then from the live
`vrmBonesByNode` entry (VRM humanoid names), and otherwise from the **persistent asset metadata**
whose asset URL matches the node's `filePath` (extracted server-side at upload, stored
on `asset_files.metadata` — see [backend-api.md](backend-api.md) and
[shared-types.md](shared-types.md)). The metadata fallback is what makes the map work
for VRM avatars the viewport has not loaded (for example in a non-active scene, never
mounted by `SceneNodes`). A non-VRM model has no bone metadata, so its bones are offered only once a 3D view has loaded it. Bone rows are gone (B23); the list now feeds only the body
map's dots and its "Type a bone…" search. (The tree's old bone affordance on `dev`
used the same order: live first, metadata second.)

Live manipulation (rendering, material-apply) goes through the loaded VRM; only the
**name lists** that populate UI read metadata. The PropertiesPanel expression /
morph-target lists also read persisted metadata keyed by `node.filePath` (see
[frontend.md](frontend.md)); their exact live-vs-metadata order was not re-checked here.

### Inline sections

**BehaviorsSection** (component renamed from `NodeComponentsSection`): shows ordered list of `behaviors` rows for the selected node (in the order the mesh keeps, see [mesh.md](mesh.md#sibling-order); no UI moves one). Excludes camera effects. Supports enable toggle and remove.

**CameraEffectsSection**: shown only for camera nodes. Lists `camera_effects` rows for this node. Supports enable toggle and remove.

Both sections support selecting several rows, across nodes — see *Selecting several behaviors or effects* above.

**LogicListPanel** (renamed from `GraphListPanel`): browsable list of the project's Logic and behavior signal graphs (VMC pipeline, breathing, etc.). Selecting a logic sets `activeLogicId` in the store, which opens the `SignalGraphCanvas` (the signal-graph substrate editor).

## Frontend — `Viewport.tsx` (`SceneNodes` component)

```tsx
export function SceneNodes({ omitNodeId?, omitKinds?, viewerMode?, sceneId?, viewCameraId? })
```

Filters nodes to the active scene (or `sceneId`) and optional exclusions (`selectSceneNodes` in `sceneTreeMount.ts`). Recursively renders the hierarchy via `renderNodeElement()`.

### Output cameras (`viewCameraId`)

`CameraCanvas` (compose `camera_view` layers and the single-camera viewer route) passes the camera it renders through as `viewCameraId`. The tree keeps that camera even though the canvas omits cameras, and mounts it in place of its gizmo (`CameraKindNode` → `ViewCamera`) inside its parents' groups, placed by the resolved transform (track clip > runtime override > saved). Where the tree wouldn't mount it (its parent renders no children, or isn't in the canvas), it is mounted at the top level by its composed world pose (`WorldViewCamera`, `nodeWorldMatrixNow`); `viewCameraMount` picks which.

The camera's visibility is not read for outputs: its hidden flag, a graph's `visible` override on it and a hidden ancestor don't blank the view or pause it. The camera still sits in its (possibly invisible) parents' groups, so it follows their transforms. **Decided** (user, 2026-12-22, audit S#2 option B): a camera's `hidden` affects the editor only (its gizmo); outputs ignore it — to blank an output, hide its layer. Help: `camera#hidden`. Tests: `packages/frontend/test/outputCamera.test.tsx`.

### Node kind → Three.js component

| Kind | Component | Notes |
|------|-----------|-------|
| `avatar` | `AvatarNode` | VRM loader, animation mixer, VMC retargeting |
| `model`, `prop` | `ModelNode` | GLTF/GLB loader, animation |
| `light` | `LightNode` | Point, directional, spot or ambient. Directional and spot lights sit at the node's origin and shine along its local -Z (`components/editor/lightAim.ts`); the light group applies no scale. See [Light aim](#light-aim) |
| `camera` | `CameraNode` / `ViewCamera` | Editor gizmo (frustum); in an output canvas, its own view camera is mounted instead (see above) |
| `godray_caster` | `GodrayCasterNode` | Sun mesh for GodRays |
| `particle` | `ParticleNode` | GPU-instanced particle system — see [nodes/particle.md](nodes/particle.md) |
| `billboard` | `BillboardNode` | 2D sprite — see [nodes/particle.md](nodes/particle.md) |
| `video` | `VideoNode` | `THREE.VideoTexture` plane — see [media.md](media.md) |
| `audio` | `AudioNode` | Non-visual Web Audio source — see [media.md](media.md) |
| `group` | `THREE.Group` | No geometry |

**Particles, billboards, video and audio nodes are rendered at the top level** (not nested inside the React tree), even though they have a parent. This preserves React component instance identity across reparenting — for particles it avoids destroying pools; for `video`/`audio` it keeps the `<video>`/Web Audio element from remounting and restarting playback. See [nodes/particle.md](nodes/particle.md) and [media.md](media.md).

### Node registry

`nodeGroupRegistry: Map<nodeId, THREE.Group>` — maps every node ID to its outermost Three.js Group. Used by `BoneAttacher` and other components that need to imperatively reference scene objects.

### Bone attachment

`BoneAttacher` is a component whose effect imperatively parents a node's group into the matching VRM bone node **without touching the group's local transform** — the node's own position/rotation/scale (applied declaratively) become bone-local, so it keeps its offset relative to the bone. This means bone-attached nodes (e.g., a prop on the right hand) follow skeleton motion without being part of the VRM's own bone hierarchy.

**Non-VRM skeletons** (`feature/bone-picker-skeletons`, 2026-12-29; **Decided** by the user: map common rigs too). Avatar and model nodes can have nodes attached to any rig, not only VRM:

- `rig/rigSkeleton.ts` — `buildRig(root, vrm?)` lists every bone (the scene's `isBone` objects plus a VRM's humanoid nodes) with its humanoid name, if any: the VRM's own humanoid map, else the guess below. The `LoadedRig` is kept on each canvas copy's group (`userData.__rig`) and its bone list goes to `skeletonByNode`. `resolveRigBone` / `boneOnGroup(group, ref)` find the Object3D for a stored reference (through the rig, else the group's VRM); `BoneAttacher` and `boneReattach.ts` use them.
- `rig/humanoidRigMap.ts` — pure name heuristic (no three.js): splits names into words, takes out a side word, and maps Mixamo (`mixamorig:LeftArm`), Unreal (`upperarm_l`), Blender Rigify / metarig (`upper_arm.L`, `DEF-` bones; `ORG-` / `MCH-` / IK / FK helpers skipped) and look-alikes (VRoid `J_Bip_L_UpperArm`, 3ds Max biped `Bip01 L Thigh`) onto VRM 1.0 humanoid names. A rig counts as humanoid only when all of `HUMANOID_CORE` (hips, spine, head, upper arms, upper legs) map; otherwise no bone gets a humanoid name and the picker offers the list only. When several bones claim one part, deform bones win, then the unnumbered (or lowest-numbered), then the first in rig order. VRM 0.x thumb names are converted to 1.0 (`vrm1BoneName(s)`).
- **Stored reference.** `boneAttachment` holds a humanoid name, or `raw:<name>` (`RAW_BONE_PREFIX`, `rawBoneRef`, `rawBoneName`) for a bone by the rig's own name; no humanoid name has a colon. With two bones of the same name, `raw:` resolves to the first in rig order (the picker refuses to pick such bones).
- **Limitations (as built):** a non-VRM rig's bones are known only after a 3D view has loaded the model; Compose attach-on-drop targets VRM avatars only; tracking and animation (pose application) stay VRM-only.

Extending the heuristic: add a naming scheme's part words / side words in `humanoidRigMap.ts` and a case to its unit test.

**`boneAttach.ts`** (setup-session fixes B, 2026-12) holds the attach / detach logic: a prop attached to a bone follows its original parent's visibility (hiding the parent hides the prop), and on unmount the group is not re-added to the scene root (which used to leave a stray copy after delete).

**Empty placeholders.** Empty groups, `scene_instance` and `remote_object` nodes draw no placeholder. **Decided** (user, 2026-12-10).

**VRM 0.x.** `vrmCompat.ts` converts normalized poses for VRM 0.x models: it negates the x and z components of bone quaternions and of the hip offset. **Decided** (user): VRM 0.x stays supported. Not yet confirmed at runtime on a real VRM 0.x model (head yaw in particular).

**Per-canvas resolution.** Every node is rendered once per Canvas (the always-mounted stage `Viewport` plus each `camera_view` `CameraCanvas`), so it has one registered group *per canvas* and each canvas loads its own VRM instance. `BoneAttacher` must therefore reparent the copy in **its own** scene, using `getNodeGroupForScene(nodeId, scene)` and `getVrmForScene(avatarNodeId, scene)` (the avatar's per-canvas VRM is stashed on its group's `userData.__vrm` at load). Using the global `getNodeGroup`/`vrmRegistry` (first/last-write-wins) here reparents one canvas's group into another canvas's bone and leaves a stray flat-mounted copy behind — the "duplicate billboard" bug.

### Attach-on-drop (compose attach mode)

Inside a **camera-view** compose layer you can drag the 3D scene objects it shows (`ComposeSceneInteractions`, the compose 3D drag/pick layer). When **`composeAttachEnabled`** is on **or Shift is held**, `ComposeSceneInteractions.onUp` (the drop) rebinds the dragged node instead of just persisting its position:

- **Dropped over a model** → parent it to the bone under the drop: `commitNodeMove(id, avatarNodeId, { boneAttachment: boneName, components.transform: <bone-local> })`, reusing the existing render path (`renderNodeElement`'s bone-followers + `BoneAttacher`).
- **Dropped clear of any model** → if it was attached/non-top-level, detach back to top level (`commitNodeMove(id, null, …)`, `boneAttachment: null`, transform = world).

Both preserve world placement. The target bone is found by `pickBoneUnderRay` (in `ComposeSceneInteractions`), cast **from the cursor** (`ev.clientX/Y` → NDC → ray) so you pin to exactly what you point at. It does a real skinning-aware **triangle raycast** against the posed mesh — via `SkinnedMesh.prototype.raycast` (the instance `.raycast` is stubbed to `noop` for the fast AABB node-picker) — then reads the dominant skin weight at the closest vertex of the hit face (`dominantBoneForHit`). This is geometry- and animation-accurate, unlike the coarse per-bone boxes the *node* picker uses (which target bounding volumes, not the surface).

- **`composeAttachEnabled`** is a store flag (`setComposeAttachEnabled`) persisted to `localStorage` key `vspark.composeAttach`, **default OFF**. The compose toolbar carries a `vs-compose-attach-toggle` (Bone icon) next to the snap toggle; i18n keys `compose:view.attachOn/attachOff`.
- **Shared bone math lives in [`components/editor/boneAttachPick.ts`](../../packages/frontend/src/components/editor/boneAttachPick.ts) — the extension point.** `dominantBoneForHit(mesh, face, worldPoint)` returns the highest-skin-weight bone at the closest vertex of a hit face (posed, animation-aware). `humanoidBoneFor(vrm, bone)` resolves an arbitrary skeleton bone up its parent chain to the nearest VRM humanoid bone (so sleeve/twist bones map to their humanoid ancestor). `worldToBoneLocalTransform(object, boneNode)` converts a world transform into bone-local space (attach); `worldTransform(object)` decomposes the world matrix (detach → top level). Unit tests: `packages/frontend/test/boneAttachPick.test.ts`.
- User-facing help: "Attach to a bone" `{#attach-bone}` section in `help/content/{en,de}/compose.md`.

## Transform update flow

1. User edits position/rotation/scale in `PropertiesPanel`
2. On blur → `api.updateNode(nodeId, { components: { ...existing, transform: newTransform } })`
3. `PUT /scene-nodes/:nodeId` → mesh collection write → the tap persists it
4. `sync/meshStoreFeeder.ts` applies the document to the store
5. Viewport reads transform from store and sets `group.position`, `group.rotation`, `group.scale` each frame

## Light aim

Directional and spot lights shine along their node's local -Z since dev `f53de553`
(`components/editor/lightAim.ts`, `LightNode` in `Viewport.tsx`). Before, three.js
placed them one unit up inside the node's group and aimed them at the world origin, so
rotation had no effect.

**Decided** (user, 2026-12-22, audit S#11 option A): saved lights with no rotation are
rotated once so they aim where they used to, and presets and project archives made
before the change get the same rewrite on import.

- **Rule** — [`backend/src/transform/legacyLightAim.ts`](../../packages/backend/src/transform/legacyLightAim.ts).
  A light qualifies when it is a directional or spot light with rotation 0/0/0 (or
  none). Parents' transforms are composed (three.js math in
  [`transform/trs.ts`](../../packages/backend/src/transform/trs.ts), shared with
  spawn's `nodeWorldTransform`) and the LOCAL rotation that gives the wanted world
  direction is stored (rz = 0). Directional lights get the old ray direction exactly
  (from the old light position, one unit above the node in its parent's space, to the
  origin). Spot lights aim from where they now sit to the origin, so the cone stays
  centred where it was; at the world origin they take the old ray direction. Positions
  are not changed, so a spot light's apex, and a directional light's shadow camera, sit
  one unit lower (in the parent's space) than before. This aim choice was made during
  implementation, not by the user.
- **Spot lights look different** — spot lights fade with distance (`<spotLight>` sets
  no `decay`, so three.js's default 2 applies), so the one-unit-closer apex makes the
  lit area clearly brighter and smaller, not just slightly: a spot at (0, 3, 0) was 4
  units from the origin and is now 3, so it is (4/3)² ≈ 1.78× as bright there and its
  footprint is 25 % narrower; at (2, 3, 2) it is about 1.41× as bright. Moving such a
  spot up one unit before aiming would match exactly, but changes the Y the user typed
  and is not reflected in position lanes; that trade-off is open for the user.
- **Animated lights** — before, the beam re-aimed at the origin every frame, so a
  light a track clip or runtime override moved (or whose parent it transformed) kept
  pointing at the origin. The rewrite bakes one rotation from the saved transforms, so
  such a light matches the old look only at its saved pose. The migration counts
  aimed lights with a track-clip lane on the light's position or rotation, or on a
  parent's position, rotation or scale, in its log line; runtime overrides from graphs
  and actions are not stored and are not counted.
- **Kept as they are** — lights whose aim point is their position, lights attached to a
  bone or under a bone-attached parent (no bone pose is known server-side), lights
  under a zero-scale parent, and (migration only) lights in a peer-owned project
  (`owner_peer_id` set: a mounted collaborator's tree is stored as its author wrote
  it). The migration logs one line with the counts. A light inside a scene shown
  through a scene instance is aimed in its own scene's frame.
- **Where it runs** — migration `070_light_aim.ts` (stored rows); preset instantiate
  when the payload has no `lightsFollowRotation` marker ([presets.md](presets.md));
  project archive import when the manifest does not list `070_light_aim.ts`
  ([project-archive.md](project-archive.md)).
- **Tests** — `packages/backend/test/db.migration070.test.ts`,
  `packages/backend/test/legacyLightAim.import.test.ts`.

