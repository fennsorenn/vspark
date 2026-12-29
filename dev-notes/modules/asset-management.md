# Asset Management

Covers file upload, storage, discovery, the file list as mesh documents, and
placement into scenes.

## The file list is a mesh document type (`asset_file`)

A project's files are `asset_file` mesh documents. Every open page (editor,
viewers, output windows, the audio page) reads them from its replica, so a file
uploaded, changed or removed while a page is open reaches that page at once.

Before (until `feature/assets-on-mesh`, commit f907e707), each page loaded the
list once over REST (`api.getAssets`), and a file uploaded later was unknown to
an open page: an Alert widget's sound uploaded while the OBS audio browser
source (audio mode `web`) was running never played there (reproduced and
confirmed fixed 2026-12-14).

**Decided** (user, 2026-12-14): the file list is a full persisted mesh document
type, and every writer goes through the mesh — chosen over a backend-published
runtime projection of the table.

- **Model** (`AssetFileModel` in `packages/shared/src/models/projects.ts`): `asset_file`, parent = its
  `project` document (removing the project removes its file documents); in
  `TAB_MODELS`. Document shape = the shared `AssetFile` type: `id`,
  `projectId`, `originalName`, `storedPath`, `mimeType`, `size`, `hash`,
  `isDeduplicated`, `createdAt`, `metadata` (object or null).
- **Stored class** (`StoredAssetFile`, `@stored` in `packages/backend/src/assets/stored.ts`): table
  `asset_files`, `clients: { read: true }` (tabs read; only the server writes),
  `persists` = the project row exists. Resource descriptor in
  `sync/resources.ts` (`assetRowToDoc` exported).
- **`file_mtime` is not in the document.** It stays a server-only column, the
  folder scan's freshness gate, written with `setAssetMtime`.
- **Writer API** — `packages/backend/src/assets/store.ts`:
  - `putAsset(a)` — add a file (or replace its document); fills defaults
  - `updateAsset(id, fields)` — sets whole fields, not a merge: new `metadata`
    replaces the old object; no-op for an unknown id
  - `removeAsset(id)` — removes the document (and row); deleting the file on
    disk is the caller's job
  - `assetDoc(id)` — current document (mesh, else the row)
  - `setAssetMtime(id, mtime)` — the server-only freshness column
  - All writes pass `undo: false`. Without a mesh (scripts, tests without one)
    they fall back to the resource's direct save/remove.
- **Every writer goes through the store:** `routes/assets.ts` (upload, Live2D
  bundle, delete), `routes/shared.ts` `discoverAssets` (uploads-folder scan,
  hash backfill, freshness self-heal), `presets/assets.ts`,
  `multiplayer/collabScene.ts` `recordCollabAsset`. Project import:
  the `asset_files` entry in `projectArchive/tables.ts` has `rtype:
  'asset_file'`, so imported rows are mirrored into the mesh (see
  [project-archive.md](project-archive.md)). Per the decision
  above, new code that writes `asset_files` goes through the store too; a
  direct SQL write would not reach open pages.
- **Startup scan:** `index.ts` runs `discoverAssets` for every own project
  (`owner_peer_id IS NULL`) at startup, because pages no longer trigger it
  through the REST list.
- **Folder watcher:** `assets/uploadsWatcher.ts` — one recursive `fs.watch`
  on `UPLOADS_DIR` (Node's own, no dependency). A change under
  `<projectId>/…` (not `thumbnails/`) schedules `discoverAssets` for that
  project, debounced 500 ms per project; `index.ts` runs it only for own
  projects. vspark's own uploads/deletes fire it too and find nothing new.
- **Missing files:** `asset_files.missing` (migration 058, document field
  `missing`). The scan sets it when a listed file is gone from disk and clears
  it when the file is back at the same path; the entry and its id stay, so
  whatever uses the file works again. The Assets dock shows a "File missing"
  badge. **Decided** (user, 2026-12-15): a file deleted by hand keeps its
  entry, marked missing, rather than being removed. Removing for good is a
  delete in the Assets dock.

See [mesh.md](mesh.md) for the mesh machinery.

## Backend — `routes/assets.ts`

### Storage layout

```
uploads/
  <projectId>/
    avatars/      .vrm, .glb, .gltf
    animations/   .fbx, .bvh
    images/       .jpg, .png, .webp, ...
    videos/       .mp4, .webm, .mov, .m4v, .ogv
    audio/        .mp3, .wav, .ogg, .m4a, .aac, .flac
    other/        everything else
```

Subfolder is inferred from file extension at upload time via `SUBFOLDER_BY_EXT` in
`routes/shared.ts`; matching MIME types come from `MIME_BY_EXT` there. Upload / list /
delete routes are generic and unchanged for the new kinds.

### DB table — `asset_files` (migration 001)

| Column | Type | Notes |
|--------|------|-------|
| id | TEXT PK | |
| project_id | TEXT FK → projects | cascade delete |
| original_name | TEXT | original filename from client |
| stored_path | TEXT | absolute path on disk |
| mime_type | TEXT | |
| size | INTEGER | bytes |
| hash | TEXT | for deduplication; also the freshness key for `metadata` |
| is_deduplicated | INTEGER | 0/1 |
| metadata | TEXT | Migration 034: JSON `VrmAssetMetadata` (`{ bones, materials, morphTargets, expressions }`) pre-extracted from VRM/GLB at upload via `vrm/metadata.ts`. Nullable. |
| file_mtime | TEXT | Migration 034: cheap freshness gate (with `size`) so `discoverAssets` avoids sha256-ing every file on every listing. Nullable. |
| created_at | TEXT | |

Index on `(project_id, hash)` for dedup and discovery lookups.

### Routes

```
GET    /projects/:projectId/assets
POST   /projects/:projectId/assets    body: { name, data (base64), mimeType }
DELETE /assets/:assetId
```

**GET** runs `discoverAssets()` before returning — scans `uploads/<projectId>/` subdirs and registers any files found on disk but not yet known. The route still exists for API users, but no page calls it any more (pages read `asset_file` documents), so the scan that matters for pages is the one at startup (see above).

`POST /projects/:projectId/assets/bundle` uploads a Live2D model folder; it registers the `.model3.json` manifest as the asset.

**POST** flow:
1. `sanitizeStem()` — strip path traversal, spaces, special chars
2. `allocateFilename()` — find non-colliding name (e.g., `model_2.vrm` if `model.vrm` exists)
3. `writeFileSync()` base64-decoded data to disk
4. `extractVrmMetadata()` (`vrm/metadata.ts`) on VRM/GLB → `metadata` JSON + record `file_mtime` (non-fatal; non-VRM `.glb` stores partial/empty metadata, never throws)
5. `putAsset(...)` (document + row) and `setAssetMtime`
6. Return asset record

**DELETE** deletes the file (and its cached thumbnail) from disk, then `removeAsset`.

### Key functions

- `sanitizeStem(name)` — removes path separators, spaces, and non-safe chars from the filename stem
- `allocateFilename(dir, stem, ext)` — increments suffix until a free name is found
- `discoverAssets(projectId)` (`routes/shared.ts`) — scans all subdirs under `uploads/<projectId>/` and adds missing files through `putAsset`. Extracts `metadata` for newly-discovered VRM/GLB files and runs a freshness/self-heal loop — `statSync` size+mtime gate trusts stored `hash`+`metadata`; on a mismatch it recomputes sha256 and, if the hash drifted, updates `hash`+`size`+`metadata` (`updateAsset`) and `file_mtime` (`setAssetMtime`) together. Also closes the existing gap where a file overwritten in place kept a stale hash (which broke preset re-linking by hash). See [backend-api.md](backend-api.md).

## Frontend — project files from the replica

`packages/frontend/src/mesh/assets.ts`:

- `useAssets()` — the open project's files, newest first (as the REST list
  was); one stable view object per document version (WeakMap), so unchanged
  files keep their identity across renders
- `assetsNow()` / `assetNow(id)` — imperative reads for handlers and callbacks
- `useAssetUrl(id)` — one file's URL, or null
- `assetFromDoc(doc)` — document → the editor's `AssetFile` view (`name`,
  `url`, `kind`, `metadata`, ...)

The editor store has no `assets` slice any more (`setAssets` / `addAsset` /
`deleteAsset` removed); `Editor`, `ViewerPage` and `AudioPage` no longer call
`api.getAssets`. After an upload or delete, the list updates from the document
the server writes. Tests seed files with `seedEditor({ assets })`, which seeds
`asset_file` documents. Tests: backend `test/mesh.assetFile.test.ts`, frontend
`test/meshAssets.test.tsx`.

## Frontend — `AssetManager.tsx`

Tabbed panel. Reads files with `useAssets()`; other state (`activeSceneId`, `selectedNodeId`, ...) from the editor stores (`useProjectStore`, `useSelectionStore`, …) and the replica hooks.

Upload `<input>`s (and the drop zone) accept **multiple** files: `handleUploadFiles(FileList | File[])` iterates and POSTs each, reporting any failures together. The same upload path backs OS image-file drag-and-drop onto the compose viewport (see [compose.md](compose.md)).

### Tabs

| Tab | Accepts | Asset kind |
|-----|---------|------------|
| Models | `.vrm`, `.glb`, `.gltf` | `model` |
| Animations | `.fbx`, `.bvh` | `animation` |
| Images | `.jpg`, `.png`, `.webp`, ... | `image` |
| Videos | `.mp4`, `.webm`, `.mov`, `.m4v`, `.ogv` | `video` |
| Audio | `.mp3`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.flac` | `audio` |
| Behaviors (formerly "Components") | — | (behavior kinds, not file assets) |
| Effects | — | (camera effect kinds, not file assets) |

`AssetThumb.tsx` renders a first-frame `<video>` poster for video assets and a 🔊 icon
for audio. The `BottomDockTab` store field gained `'videos'` | `'audio'`.

### Asset-to-scene actions

Each file card has one main button and a **⋯** (`MenuButton`, `vs-asset-more`) — B12,
DOCK-6/7. The ⋯ opens the same menu as right-click: the apply actions that fit the
selection first (`applyEntries`, passed to `ThemeSections` as `leadMenuItems`), then
Move to / Copy to, then **Delete file…** (`vs-asset-delete`). Where the card used to
show an inline "select … first" hint, the menu has a disabled entry with the hint as its
tooltip (`ContextMenuItem.title`). The menu-entry handles keep the old button names
(`vs-asset-apply-*`, `vs-asset-set-camera-bg`).

The main button's label names where the file goes: "Add to 3D scene" while the left dock
shows Stage, "Add to Compose scene" while it shows Compose (models and Live2D always go
to the 3D scene; their tab is hidden on Compose).

**Models (VRM/GLB/GLTF)**:
- Main: add → creates an `avatar` (VRM) or `model` (GLB/GLTF) node with `filePath`
- ⋯: Apply to the selected avatar/model

**Animations (FBX/BVH)**:
- Main: "Set as idle" (`vs-asset-apply-animation`) → `components.animation.idleUrl`;
  disabled (`aria-disabled`, hint tooltip) until an avatar or model is selected
  (**Decided**, plan D77)
- ⋯: "Set as base" → `properties.animation.base`

**Images**:
- Main: a `billboard` node on Stage, an image layer on Compose
- ⋯: Apply texture (billboard/particle), Set as BG (camera), Apply to the selected
  image/frame layer

**Videos**:
- Main: a `video` scene node on Stage, a video layer on Compose
- ⋯: apply-source onto a selected `video` node / compose layer

**Audio**:
- Main: an `audio` scene node on Stage, an audio layer on Compose (**Decided**, plan
  D78; the layer starts like one made from the palette)
- ⋯: apply-source onto a selected `audio` node / compose layer

**Empty file tabs** (DOCK-9): a tab with no files at all (not a search without hits)
shows a dashed drop area (`vs-empty-drop`) with a per-tab line (`empty.drop.<tab>`),
**Upload…** (`vs-empty-upload`, the main picker) and, on Models only, "Where do I get a
model?" (`vs-empty-help-link` → `avatar#get-a-model`). The drop itself stays on the dock
root.

See [media.md](media.md) for the `video`/`audio` node kinds, the compose video layer,
and how playback is driven.

**Behaviors tab** (formerly "Components"):
- Lists all `behaviorKinds` from store, filtered by applicability
- Prevents adding duplicate kinds to the same node
- "Add" → `POST /scene-nodes/:nodeId/behaviors` with default config from kind definition

**Effects tab**:
- Only active when a camera node is selected
- Lists all 16 camera effect kinds
- Prevents adding duplicate kinds to the same camera
- "Add" → `POST /scene-nodes/:nodeId/effects` with `{kind, enabled: true, config: {}}`

## Asset kinds (frontend classification)

Asset views carry a `kind` field derived from the file name's extension (`AssetKind` union
in `api/client.ts`, classified by `guessAssetKind` in `src/assetKind.ts`):
- `model` — VRM/GLB/GLTF
- `animation` — FBX/BVH
- `image` — raster images
- `video` — `.mp4 .webm .mov .m4v .ogv` (`video/*`)
- `audio` — `.mp3 .wav .ogg .m4a .aac .flac` (`audio/*`)
- `live2d` — a `.model3.json` manifest

This is set client-side from the file name; it is not stored in the DB or the document.

## Theme assets

Implemented; theme-side detail (ownership doc, theme files, deletion) is in
[looks.md](looks.md#theme-assets), plan [../plans/theme-assets.md](../plans/theme-assets.md).
The asset manager lists files in one section per theme (theme order) plus a Project
section (files in no theme), via `components/editor/ThemeSections.tsx`. Dropping a file
onto a section moves it; Ctrl/⌘-drop copies it through the `library_command`
`copy_asset` control command (server-side copy, Live2D folders included). **Decided**
(user, 2026-12-17): a file belongs to at most one theme, copies allowed; every asset kind,
models included, can be theme-owned.

Each item in a section has a context menu (`components/ContextMenu.tsx`) with
**Move to** and **Copy to** submenus listing the project and every theme; Move to leaves
out the item's current place. Section headers collapse (button `vs-section-toggle`; a
collapsed header shows the item count). Both are described with the `ThemeSections`
component in [looks.md](looks.md#theme-assets).

### Selecting several files

Phase 2 of [../plans/multi-select.md](../plans/multi-select.md); the selection model
(`asset` kind, `useListSelection`) is described in
[frontend.md](frontend.md#multi-selection--storelistselectionts).

- **Clicks** — plain / Ctrl/⌘ / Shift / Ctrl+Shift on cards (`vs-asset-card`, selected
  cards also `vs-asset-card-selected`), in grid order across sections. A click on empty
  space in the grid (`vs-asset-grid`) clears. Keys on the grid: Esc clears, Ctrl+A selects
  every shown card, Delete deletes the selected files after a confirmation and stops the
  editor's global Delete handler.
- **Only visible cards stay selected** — the set is pruned when the tab, the search or a
  section's collapsed state changes, and after a delete.
- **Drag** — dragging a selected card carries the whole selection as `DND_ASSETS` (JSON
  array of ids) next to the single-file `DND_ASSET`; a theme section drop moves (or
  Ctrl/⌘-copies) all of them.
- **Menu** — `ThemeSections` takes optional `onItemMenu`, `menuCount` (the submenus read
  "Move N items to" / "Copy N items to"), `leadMenuItems` (before Move/Copy) and
  `extraMenuItems` (after). `renderItem(item, menu)` gets a `menu()` that runs
  `onItemMenu` and returns the same entries right-click shows, so a button on the item
  (the file cards' ⋯) can open them.
- **Batch helpers** (`frontend/src/mesh/themeAssets.ts`): `moveAssets(ids, to)` writes
  every ownership change in one `meshBatch` (one undo step). `copyAssets(ids, to)` sends
  `library_command` `copy_assets`, then records an undo step with
  `meshRecordUndoStep` (undo → `delete_assets` of the copies, redo → `copy_assets` again
  with the same ids) in the same batch as the theme-ownership writes for the copies.
  `deleteAssets(ids)` sends `delete_assets`; the card's ⋯ → Delete file… uses it too.
  **Decided** (user, 2026-12-17): batch copy is undoable; delete asks for confirmation
  and is not undoable. **Decided** (user): the copy's undo is a custom mesh undo step
  ([mesh.md](mesh.md#undo--redo-per-peer)) rather than asset documents authored by the tab.
- **Backend** — `copy_assets` / `delete_assets` are described with the library commands
  in [looks.md](looks.md#theme-assets). `deleteAssetFiles` (`backend/src/assets/fileAssets.ts`)
  removes the row, the file on disk (or the whole Live2D folder) and the cached thumbnail.
- **i18n / help** — `assets.json` keys `sections.moveToN`, `sections.copyToN`,
  `selection.*`; help `assets.md` `{#select}` (en/de), linked from `looks.md`.
- **Tests** — `frontend/test/assetBatch.test.ts`, the `ThemeSections` test,
  `backend/test/libraryCommands.test.ts`, e2e `e2e/tests/cov-asset-multiselect.spec.ts`.

### File pickers grouped by theme

`components/editor/AssetOptions.tsx`:

- `AssetOptions` renders the `<option>`s of a `<select>`: the project's own files (in no
  theme) first, then one `<optgroup>` per theme in theme order.
- `AssetUrlInput` is a file field that takes a picked file or a typed URL, backed by a
  `<datalist>` (no group headings, so theme files are labelled `name (Theme)`). It shows
  the file's name rather than its storage path (the path is the tooltip); typing or
  picking a name commits that file's URL, anything else is taken as a URL; it commits on
  blur, `''` when emptied. It replaced `AssetSuggestions` (which only offered the
  datalist), so the field no longer shows storage paths.

Both use `pickerGroups(items, themes)` from `mesh/themeAssets.ts`. Used in
`LookVarsEditor`, `CompositeSettings`, `ComposeLayerProperties` (image / video / audio
layers, compose background), `PropertiesPanel` (Live2D model select and the `AssetUrlInput` file fields)
and the actions `FieldEditor`.

**Decided** (user, 2026-12-17): in pickers, themeless files come first, then the themes in
theme order. (The Assets dock and the preset library put the theme sections first.)

### Thumbnails

Image previews in `AssetThumb.tsx` sit on a mid-grey checkerboard, so dark or transparent
images (e.g. black SVG icons) stay visible.

`backend/src/assets/fileAssets.ts` holds the file helpers used by copy and theme import:
`copyAsset`, `addAssetFromFile`, `addLive2dFromFolder` (hash reuse of an identical file is
gated by a `reuse(id)` predicate, so theme import never takes a file away from another
theme), `hashFileStreamed`, `live2dFolderOf`.
