# Frontend

React + React Three Fiber application. Entry: `packages/frontend/src/`.

## Routes — `App.tsx`

| Path | Component | Purpose |
|------|-----------|---------|
| `/` | Home | Project list and selection |
| `/editor/:projectId` | Editor | Main workspace |
| `/viewer/:projectId/compose/:composeSceneId` | Viewer | A compose scene's output (OBS browser source / output window) |
| `/viewer/:projectId/:nodeId` | Viewer | Read-only 3D view |
| `/media-input/:projectId` | MediaInput | Mic + camera capture page |
| `/docs`, `/docs/:topic` | DocsPage | The help pages as a full page |
| `/audio/:projectId` | AudioPage | Audio-only page of a project (audio modes `web` / `app`); see [audio-output.md](audio-output.md) |
| `*` | NotFound | Any unknown address: "not found" with a link home (`components/NotFound.tsx`, `what="page"`) |

A project id that does not exist (a stale bookmark, a project deleted in another tab) also shows `NotFound` (`what="project"`): the Editor, viewer and media-input pages check `useProjectsLoaded()` ([projects.md](projects.md#frontend)) first, so a project that has not arrived yet in the replica is not mistaken for a missing one. Home creates a project and then navigates straight into its editor; the page itself is a scroll container.

## State — `store/` (editor view stores)

The editor session's **view and UI state** lives in small Zustand stores, one per
domain, in `src/store/`. Synced documents are not in them: since step 3 of
[plans/mesh-store-surface.md](../plans/mesh-store-surface.md) the tab's mesh replica
is the document store (it holds the open project and what belongs to the whole server,
see [mesh.md](mesh.md#what-a-tab-holds)), read through the hooks in `src/mesh/` (the per-domain
`*Reads.ts`, `compose.ts`, `nodes.ts`, `runtime.ts`, `assets.ts`) and written through
`src/mesh/*Writes.ts` — see [mesh.md](mesh.md#the-replica-is-the-store). Document
edits are not store actions; actions are plain Zustand setters.

**Decided** (user, 2026-12-29, hub-split step 4): separate stores, not slices of one
store. The former single `store/editorStore.ts` (`useEditorStore`) is deleted; its
slices moved into the stores below (branch `feature/split-editor-store`). Separate
stores mean a component re-renders only for the store it reads.

| Store (`src/store/…`) | Holds |
| --- | --- |
| `projectStore.ts` (`useProjectStore`) | `projectId`, `projectName`, `activeSceneId`; `setProject`, `setActiveScene` |
| `selectionStore.ts` (`useSelectionStore`) | `selectedNodeId`, `selections` (multi-select, see [below](#multi-selection--storelistselectionts)), `sceneSelected`, `selectedBehaviorId`, `selectedEffect`, `selectedComposeLayerId`, `selectedTrackClipId` and their setters |
| `lookEditStore.ts` (`useLookEditStore`) | `lookEditing` (origin + trail) and `editLook` / `pushLookEdit` / `replaceLookEdit` / `lookEditBack` / `lookEditTo`; see [looks.md](looks.md#frontend) |
| `layoutStore.ts` (`useLayoutStore`) | `leftTab`, `bottomTab`, `bottomTabFlash`, `focusNameNonce`, `bottomDockHeight`, `collapsedSections` |
| `logicViewStore.ts` (`useLogicViewStore`) | `activeLogicId`, `activeLogicWritable`, `selectedSignalNodeId`, `logicCompact`, `placeSignalNodeRequest`, `selectedGraphWire` |
| `actionsViewStore.ts` (`useActionsViewStore`) | `activeActionId`, `actionDrawerMode`, `actionGrouping` |
| `windowsStore.ts` (`useWindowsStore`) | Settings window (`settingsOpen`, `settingsTab`, `openSettings`, `closeSettings`, `accountsFocus`, `openAccounts`), `learnedPreviewBehavior`, `connectionsModalOpen` |
| `mediaStore.ts` (`useMediaStore`) | `editorAudioPreviewEnabled`, `outputAudio`, the media modal and capture (`mediaModalOpen`, `mediaCapture`, `mediaStopNonce`) |
| `composeViewStore.ts` (`useComposeViewStore`) | `activeComposeSceneId`, `composeSnapEnabled`, `composeAttachEnabled` |
| `viewportStore.ts` (`useViewportStore`) | `previewEffectsCamera`, `workLightEnabled` |
| `rigStore.ts` (`useRigStore`) | per-avatar rig metadata (`vrmBonesByNode`, `skeletonByNode`, `vrmExpressionsByNode`, `vrmMorphTargetsByNode`, `vrmMaterialsByNode`), `hoveredBoneName` / `hoveredBoneNodeId`, `bodyMapNodeId`, `fbxDebugVisible` |
| `overridesStore.ts` (`useOverridesStore`) | ephemeral `nodeTransformOverrides`, `composeLayerOverrides`, `suppressedOverrides` |
| `liveViewStore.ts` (`useLiveViewStore`) | `liveNodes` / `liveLayers` (gesture + preview tween overlay over the replica) |
| `projectedNodesStore.ts` (`useProjectedNodesStore`) | `projectedNodes` (placed remote objects, until W7) |
| `catalogStore.ts` (`useCatalogStore`) | non-document lists loaded over REST: `behaviorKinds`, `signalKindMeta` (node catalog, loaded by `Editor.tsx`), `presets`, `overliveAccounts`, `obsConnections` |
| `clipboardStore.ts` (`useClipboardStore`) | `clipboardPayload` (sync mirror of the OS clipboard for context-menu gating; see [clipboard.md](clipboard.md)) |
| `updateStore.ts` (`useUpdateStore`) | `updateAvailable`, `updateInfo`, `pendingReload` (set after an update is applied; triggers a reload on the next WS reconnect) |

Next to them:

- `uiActions.ts` — `dispatchUiAction(action)`, a plain function (not a store action)
  that routes inbound `ui_action` messages across the stores; see
  [mcp-assistant.md](mcp-assistant.md).
- `editorTypes.ts` — the frontend model types formerly exported from the store
  (`NodeProperties`, `StageObject`, `Behavior`, `SceneItem`, `ScheduledAnimation`,
  `ClipPlayback`, …).
- `prefs.ts` — the `localStorage` keys (`LS`) and guarded `lsGet` / set helpers for
  the persisted view prefs (left / bottom tab, dock height, compose snap / attach,
  work light, collapsed sections, logic view).
- Stores that predate the split keep their own files: `assistantStore`,
  `connectionsStore`, `toastStore`, `renameStore`, `loadErrorStore`; `dockTabs.ts`
  and `listSelection.ts` are helpers, not stores.

**Cross-store calls** (as built): `uiActions` → many stores; `selectionStore` →
`lookEditStore` (selecting something clears `editLook`); `logicViewStore` →
`layoutStore` (`setActiveLogic` switches the left tab); `layoutStore` → `dockTabs`.

**Tests and dev handles.** `test/helpers/stores.ts` `setEditorState({ field: … })`
seeds or resets editor state by field name, routing each key to the store that holds
it. In dev builds `globalThis.__projectStore` exposes `useProjectStore` (it replaced
`__editorStore`).

Notes on what lives where:

- Scenes and nodes: replica (`useScenes` / `useSceneNodes` / `useSceneNode` in `mesh/nodes.ts`).
- Behaviors: replica (`useNodeBehaviors` / `useAllBehaviors` in `mesh/behaviorReads.ts`); receiver connected/tracking: `useTrackingStatuses` (`server_status` documents).
- Avatar animation (see [animation.md](animation.md)): schedules (`scheduled_animation`) and registered `animation_clip` rows are replica reads (`useNodeSchedule`, `useAnimationClips` in `mesh/animationReads.ts`); Idle is content-addressed on the node itself: `node.properties.animation.idle = { clipId, speed }`.
- `vrmMaterialsByNode` is written reactively after `vrmRegistry.set` so the Material section populates on first load (`MaterialSection` subscribes to it instead of reading the registry).
- Default per-avatar expression weights are stored on the scene node: `node.properties.defaultExpressions` (`Record<expressionName, number>`, only non-zero weights kept), mirrored on `NodeProperties` in `editorTypes.ts` and in the api client; the shared field is `SceneNodeProperties.defaultExpressions`.
- `selectedGraphWire` (`{graphId, edge, fromLabel, toLabel, writable} | null`) is written by `SignalGraphCanvas` (cleared on graph switch / unmount) and read by `GraphWireProperties`; see [signal-graph.md](signal-graph.md).
- `outputAudio: {media, cues, sinkId}` — what this page plays according to the project's audio route, written by `useAudioOutput` (`src/audio/output.ts`); see [audio-output.md](audio-output.md).
- Project files (`asset_file` documents): replica (`useAssets()`, `assetsNow()`, `assetNow(id)`, `useAssetUrl(id)` in `mesh/assets.ts`); see [asset-management.md](asset-management.md#frontend--project-files-from-the-replica).
- Camera effects: replica (`useCameraEffects` in `mesh/effectReads.ts`); 16 effect kinds: ToneMapping, Bloom, Vignette, DOF, ChromaticAberration, SSAO, Outline, Noise, Scanline, Pixelation, ASCII, DotScreen, Glitch, SMAA, TiltShift, Water.

## Multi-selection — `store/listSelection.ts`

Steps 1–9 of [plans/multi-select.md](../plans/multi-select.md), all merged into `dev`. Three layers:

- **`store/listSelection.ts`** — pure click rules, no React or store. `SelectionKind =
  'scene_node' | 'compose_layer' | 'asset' | 'track_clip' | 'preset' | 'look' | 'action'
  | 'logic' | 'behavior' | 'camera_effect'` (the last six since step 9, see *Further
  lists* below; `track_clip` since step 8;
  `applySelection` keeps `selectedTrackClipId` as its primary and `selectTrackClip` goes
  through `primaryOf`, see [track-clips.md](track-clips.md#selecting-several-clips-and-keyframes)); `ListSelection {ids, anchor, primary}`.
  `selectModeOf(e)` maps a pointer event to a mode: plain click = replace, Ctrl/⌘ =
  toggle, Shift = range from the anchor, Ctrl/⌘+Shift = add range. Helpers:
  `nextSelection`, `pruneSelection` (drop ids no longer present), `singleSelection`,
  `inOrder`, `topmostIds(ids, parentOf)` (the ids with no ancestor among `ids`),
  `elementRoots(state)` (step 5: the elements a copy or preset acts on — the compose
  layer selection if a layer is selected, else the scene node selection; all selected
  ids only when the primary is part of a multi-selection, else the primary alone; used
  by Preset Library Save / Copy and Editor Ctrl+C / Ctrl+D). Range selection works on the visual order the caller passes in.
- **`selectionStore`** — `selections: Partial<Record<SelectionKind, ListSelection>>` with
  actions `select(kind, id, mode, order)`, `setSelection`, `clearSelection`,
  `pruneSelection`. For `scene_node` and `compose_layer` the set's `primary` stays in step
  with the existing `selectedNodeId` / `selectedComposeLayerId`: the old setters
  `selectNode` / `selectComposeLayer` replace the set, or move focus within it when the id
  is already selected. Setting the set of one of those two kinds drops the other kind's
  set (the primary fields are left alone). The `asset` set is independent and coexists
  with either. **Decided** (user, 2026-12-17): selection is view state and not undoable.
- **`hooks/useListSelection.ts`** — `useListSelection(kind, visualOrder)` returns `ids`,
  `primary`, `isSelected`, `onItemClick`, `ensureSelected` (select an unselected item
  before a context menu or drag acts on it), `selectAll`, `clear`.

*Extension point:* a new list opts in by calling `useListSelection` with its kind and
its items in display order, and wiring `onItemClick` / `isSelected` to its rows. A list
with a new kind of item adds it to `SelectionKind`. Users: the Assets dock
([asset-management.md](asset-management.md#selecting-several-files)) and the compose
tree ([compose.md](compose.md#selecting-several-layers)). The scene tree
([scene-graph.md](scene-graph.md#selecting-several-nodes)) calls the store's `select`
directly with `selectModeOf(e)` and a row order read from the rendered tree, rather
than `useListSelection`.

**Further lists** (step 9). Users of the same model: preset cards
([presets.md](presets.md#selecting-several-presets)), Looks
([looks.md](looks.md#selecting-several-looks)), actions
([actions.md](actions.md#selecting-several-actions)), logic graphs
([project-graphs.md](project-graphs.md#selecting-several-logic-graphs)), behaviors and
camera effects ([scene-graph.md](scene-graph.md#selecting-several-behaviors-or-effects)).
The pattern they share (proposed by the implementing agent, following steps 1–8; the
user decided which lists, not the pattern): a plain click keeps its old meaning (open /
edit the item; preset cards had no click action, so a click selects); Ctrl/Shift
select; the context menu on a selected item acts on all of them; delete asks once; bulk
writes are one `meshBatch` (one undo step). Most lists show "N selected" with a
`HelpButton` to a `{#select-several}` help anchor and handle Esc / Ctrl+A / Delete on
their container. Two hooks build on `useListSelection` for lists whose items span owners:

- `hooks/useLogicSelection.ts` — kind `logic`, shared by `LogicSection` (tree) and
  `LogicListPanel` (Graphs tab in `SceneGraph.tsx`).
- `hooks/useComponentSelection.ts` — kinds `behavior` / `camera_effect`; one selection
  can span several nodes (**decided**, user, 2026-12-19). Also exports `pasteBehaviors` /
  `pasteEffects`.

`useAllCameraEffects()` in `mesh/effectReads.ts` (new in step 9) returns every camera effect in the
replica, used for selections across nodes. `ContextMenu.tsx` clamps itself into the
window (opens left / up near the edges; `abd0e4fc`).

The clipboard can hold several items since step 9 (**decided**, user, 2026-12-19) —
`ClipboardContent`, `clipboardItems`, `clipboardOf`; see
[clipboard.md](clipboard.md#several-items).

The Properties panel for several selected nodes or layers is described under
*Properties panel for several items* below (step 8; it replaced step 7's
`SelectionHeader`).

**Batch writes** — [mesh/elementBatch.ts](../../packages/frontend/src/mesh/elementBatch.ts),
generic over `rtype` `'scene_node' | 'compose_layer'`: `elementsDeletePlan(rtype, ids)`,
`commitElementsDelete(rtype, ids, keepChildren)` (moved here from `layerWrites`, whose
`layersDeletePlan` / `commitLayersDelete` now wrap it), `parentIn(rtype)`, and the
scene-node-only `commitNodesMove(ids, parentId, bone)`. On the delete side,
`hooks/useDeleteElement.ts` has a generic `deleteMany(rtype, ids, single)` behind
`deleteComposeLayers(ids)` and `deleteSceneNodes(ids)`.

**Duplicate** (step 6) — [mesh/duplicateElements.ts](../../packages/frontend/src/mesh/duplicateElements.ts),
generic over the same two rtypes:

- `duplicateGroups(rtype, ids, docs, isPart)` — pure. Drops unknown ids, scenes
  (a 3D scene is no `scene_node`; `compose_layer` kind `compose_scene`; those have their own
  Duplicate) and ids nested in another selected id (`topmostIds`); counts composite parts
  as skipped; groups the rest by scene / compose scene, parent, and for nodes
  `boneAttachment`.
- `duplicateElements(rtype, ids)` — per group, one multi-root preset serialize +
  instantiate ([presets.md](presets.md#several-roots-in-one-preset)) with that group's
  parent, bone and scene; toasts `composites:partDuplicateSkipped` when parts were
  skipped (`common:selection.duplicateFailed` on failure); selects the new `rootIds`
  with `setSelection` and returns them.

Entry points: Ctrl+D in `pages/Editor.tsx` (via `elementRoots`, so a compose layer
selection takes precedence), and the scene / compose tree row menus. Observed (inferred
from the implementation, not decided): a duplicate is not undone by Ctrl+Z, because
instantiate is a server-side REST write, as with paste.

**Properties panel for several items** (step 8). **Decided** (user, 2026-12-18): basic
props on top, then the kinds with counts ("3 Image · 4 Alert"); clicking a kind opens the
fields for that kind only, with "mixed" where the values differ; with one kind it is open
by default. **Decided** (user, 2026-12-18): the existing panels are reused (no per-kind
field schemas); the name field and the behaviors / effects / clips / logic lists are
hidden (those lists live in the trees); composite settings stay.

- [components/editor/MultiSelectionProperties.tsx](../../packages/frontend/src/components/editor/MultiSelectionProperties.tsx)
  — `kindGroups` groups the selection by kind. Basic section: for nodes position /
  rotation (degrees) / scale on `components.transform.*`; for layers x/y, width/height,
  rotation; written to every selected item via `multiEdit.commitAll` (one batch). Kind
  chips `vs-multi-kind`. The open kind renders `<PropertiesPanel embeddedNodeId={rep} />`
  (embedded mode: no shell / header, name or transform) or `<ComposeLayerProperties
  layer multi />` (`multi` hides name, position, size, rotation, stack order). The
  representative is the primary if it is of that kind, else the kind's first id. Kind
  labels come from the `kinds` i18n namespace; the component does not import
  `createKinds` (that pulls remote-edit wiring into component tests).
- [mesh/multiEdit.ts](../../packages/frontend/src/mesh/multiEdit.ts) (replaces step 7's
  `sameKindEdits.ts`) — a module-level scope `{rtype, ids, representativeId}`, set by
  `MultiSelectionProperties` while a kind is open. Wrappers `commitNodePath` /
  `commitNodePatch` / `commitLayerPath` / `commitLayerPatch` are what the panel files
  import instead of `mesh/writes` / `mesh/layerWrites` (`PropertiesPanel`,
  `ComposeLayerProperties`, `TextLookSection`, `ImageLookSection`,
  `Text3dLookSection`, `TrackingMix`). A write to the representative also writes the
  changed leaves (`changedLeaves` / `pathLeaves`, a diff against the representative's
  committed doc, `committedDoc(rtype, id)` in `mesh/docs.ts` = `peer.store().get`, with
  previews left out) to the other ids, in one `meshBatch`. Own fields (`id`, `name`, `kind`,
  `boneAttachment`, `orderKey`) are never copied. `commitWithScope` covers text drafts bound with `useLayerField`
  (url / content / template / css): copied on blur only if the value changed. Previews
  (a drag in flight) show only on the representative. Why a leaf diff: some panels
  still write whole objects such as `config: {...layer.config, opacity}`; copying the
  object would copy the representative's other settings too. Light and camera now write
  single fields, so for them the diff is just that one leaf. Why the committed doc:
  controls preview a value while it is typed or dragged, so the replica already shows
  the new value at commit time; a diff against `collectionOf().get` found no change and
  copied nothing to the other items. `commitWithScope` diffs the same way.
- [components/editor/mixedValues.tsx](../../packages/frontend/src/components/editor/mixedValues.tsx)
  — `MixedValuesProvider` (the docs), `isMixed` (JSON compare of `getPath`; a missing
  value counts as its own value), `useMixed`, `MixedMark` badge (`vs-mixed-mark`).
  `NumInput` `mixedPath` / `VecInput` `mixedPaths`: empty with placeholder "mixed"; a
  mixed field starts empty on focus, so leaving it untouched commits nothing.
- **Tagged as mixed-aware so far:** the basic fields; layer visible, clip contents,
  opacity, blend, asset, fit, autoplay, loop, on-end, muted, volume, font size (field),
  colour, align, weight, lock; node light type / colour / intensity / castShadow /
  mapSize / bias / area, camera projection / fov / size / shadow quality / env intensity
  / background, transform opacity. Untagged fields still edit all items but show the
  representative's value.
- **Light and camera controls bind to doc fields (implemented on
  `bugfix/multi-light-colour-reset`, 2026-12-27).** Before, `PropertiesPanel`'s light and
  camera sections held a local React copy of `components.light` / `components.camera`,
  seeded only on a node-id change, and wrote the whole object back on every edit. That
  reverted outside changes (another tab, REST, undo), and in multi-edit stale fields (for
  example colour `#ffffff`) went to every selected light. Now `light =
  getLightProps(node)` / `camera = getCameraProps(node)` are derived from the live doc
  each render (defaults fill missing fields). Commits go through `setLightField` /
  `setCameraField` → `multiEdit.commitNodePath('components.light.<key>')` (camera
  likewise); `NumInput` `onChange` (typing / drag) and the colour picker's `onPreview` go
  through `previewLightField` / `previewCameraField` → `previewNodePath` on the same
  path. There is no whole-component fallback: light nodes are created with the component
  (`createKinds.ts`) and the renderer (`Viewport`) defaults every field. (The transform
  section was moved to the same pattern on `bugfix/panel-shadow-copies`, see below.) Tests:
  `components.propertiesPanel.test.tsx` "light fields follow the document",
  `multiEdit.test.ts` "a value previewed before its commit is still copied", e2e
  `cov-multi-properties.spec.ts` "a light edit keeps a colour changed elsewhere".
  **Decided** (user, 2026-12-27): panels keep no local shadow copies of mesh docs — the
  doc is the only truth, and controls bind to fields. A follow-up audit lists further
  shadow copies / whole-object writes in `PropertiesPanel` (VMC `MapperSection` +
  `mapperConfigs`, lipsync sensitivity / pipewireSource / calibration draft, VMC / iFM
  host fields, transform).
- **Remaining `PropertiesPanel` shadow copies removed (implemented on
  `bugfix/panel-shadow-copies`, 2026-12-27, commits 295cdcc2, bb1164e1).** The user asked
  to fix all of the audit's findings; same approach as light / camera — controls read the
  live doc and write single fields, committing only on change.
  - New helpers: `useBehaviorField(behaviorId, path, fallback, opts)` in
    `hooks/useMeshField.ts` (mesh-react field binding on the behavior collection; commit
    is a no-op when the value equals the committed one) and `previewBehaviorPath` in
    `mesh/behaviorWrites.ts` (preview channel only). Previews never rebuild signal
    graphs: the backend's behavior refresh re-reads DB rows after committed writes only.
  - VMC / iFacialMocap mappers: shared `mapperConfigsOf(nodeConfig)` +
    `writeMapperNode(behaviorId, nodeId, patch)`. A switch writes
    `config.nodeConfig.<id>.enabled`; a mapping writes `config.nodeConfig.<id>.mapping`
    as a path write, because mesh `set` on a path replaces the subtree while `update`
    merge-patches and can never remove a key. An empty mapping is stored as `null`.
    `MapperSection` derives its rows from the stored mapping; the JSON text is a draft
    only while it is being edited.
  - VMC host, iFM deviceHost, lipsync sensitivity / pipewireSource use
    `useBehaviorField` (`livePreview: false`).
  - VMC / iFM port / blend / mirror / invert, LearnedTracker port / refineFx, Breathing
    amplitudes read from `config`; `NumInput` drags preview via `previewBehaviorPath`.
  - The touched panels' `save(patch)` sends `{config: patch}` with only the changed keys,
    instead of `{config: {...comp.config, ...patch}}` (which re-stamped every config
    field).
  - `LipsyncCalibration` keeps only the vowels recorded since the last save
    (`recorded`), merged over the stored templates for display and save; it is keyed
    `key={comp.id}`. Save / Reset write `config.vowelTemplates` by path; Reset stores
    `null` (the backend falls back to defaults). Before, Reset wrote `undefined`, which
    never reached the doc, so Reset did nothing.
  - Transform: no local copy / ref / re-sync effects; `transform = getTransform(node)`
    (`node` includes the `liveNodes` overlay). A drag previews only the edited axis —
    previewing all three let the overlay mask a value another tab changed meanwhile.
    Commit is `commitTransform({<axis>: v})` → `multiEdit.commitNodePatch`, a
    merge-patch of that field.
  - `mesh/writes.ts` `commitNodePatch`: for a projected remote node (REST takes whole
    top-level fields) the patch's nested fields are deep-merged into the node first
    (`mergeFields`); before, a nested patch replaced the node's whole `components`.
  - Tests: `components.propertiesPanel.test.tsx` (transform with an outside change
    mid-edit, VMC mapper switch, VMC host, lipsync sensitivity), `nodeWrites.test.tsx`
    (projected nested patch).
  - ManualCalibration `resetBone` (noted here as open after this pass) is fixed in the
    follow-ups below: the bone map is written as one field.
- **Follow-ups to the shadow-copy fixes (implemented on `bugfix/whole-object-writes`,
  based on `dev` a5209837, 2026-12-28, commits 2751f9e1, 3f1a647d, 62185c42; e2e
  pending).**
  - **VMC / iFacialMocap default mapper settings.** `@vspark/shared/arkit`
    (`arkit_tables.ts`) exports `ARKIT_MAPPER_DEFAULTS` / `defaultArkitNodeConfig()`,
    the one source of the defaults. The `vmc_receiver`, `vmc_receiver_2d` and
    `ifacialmocap_receiver` kinds carry `nodeConfig` in their `defaultConfig`, so a new
    receiver gets the mapping in the same undo step as adding it. `PropertiesPanel`'s
    `useMapperDefaults` still fills a missing `config.nodeConfig` — on open and when it
    goes missing while the panel is open — through `fillBehaviorPath`
    (`mesh/behaviorWrites.ts`), which writes with `undo: false`; `setField` in
    `mesh/docs.ts` takes `opts.undo` for this. Reason for the creation defaults: mesh
    guarded undo compares the whole doc, so an `undo: false` write right after adding a
    receiver would make Ctrl+Z on "add behavior" a silent no-op (see
    [mesh.md § Opting out](mesh.md#undo--redo-per-peer)).
    **Decided** (user, 2026-12-27): the panel keeps writing the default mapping when it
    is missing, so the mapping is explicit (this also covers a mapping the user removed),
    and that write is not an undo step.
  - **Multi-edit edge cases** (`mesh/multiEdit.ts`). `commitTyped(path, fn)`: a
    `NumInput` with `mixedPath` wraps a typed commit in it, so a value typed into a
    "mixed" field reaches every selected item even where it equals the
    representative's value (an untouched mixed field still commits nothing; text drafts
    keep the old rule). An object the representative lacks (first edit of a godray
    caster or material slot, a layer without visibility) is diffed leaf by leaf, so the
    other items keep their own fields.
    **Known limit** (inferred by the implementing agent, not raised with the user): a key
    *removed* inside a written map (a `TrackingMix` prune, a cleared colour in a colour
    set) is not copied to the other items of a multi-edit, because the diff only sees
    keys present in the new value.
  - **Panels write only the fields they edit.** Helpers in `PropertiesPanel`:
    `saveComponentFields` (one path per edited component field, no panel defaults
    stored) and `NodeTextField` (text inputs bound to the doc, so blur no longer writes
    stale text back). Used by text, feed, billboard, particle and Live2D (Live2D used to
    re-send all components, committing an in-flight transform). Video / audio send only
    the patch. Maps written as one path so removals work: Manual Calibration bones (fixes
    `resetBone`), Stylized Tracking rig bake, blendshape limits, colour set
    (`config.colours`). Effect, Mediapipe, Stylized, Emotion Detection and compose-layer
    saves send only the patch (the whole config carried other tabs' previews). Compose
    scene `previewBg` / `obsWindowCapture` write their own fields. `MaterialRow` reset
    writes `null` to its slot (`MaterialOverrides` allows `null`), also in a multi-edit.
    `VisibilitySection` commit takes a partial. The Emotion profile name binds via
    mesh-react `useMeshField`. Compose canvas drag / wheel commits go through
    `commitTransform` (a transform merge-patch; they used to set all of `components`
    and dropped transform opacity / shadows) — see
    [compose.md](compose.md#scene-side-module-handles). Graph node drag:
    `commitGraphNodePosition` / `previewGraphNodePosition` in `mesh/logicWrites.ts`
    (the whole-node `previewGraphNode` is removed) — see
    [project-graphs.md](project-graphs.md#signalgraphcanvas--writable).
  - Tests: `packages/frontend/test/wholeWrites.*.test.ts(x)` (multiEdit, propertiesPanel,
    composeDrag, emotionDetection, visibility), `components.propertiesPanel.test.tsx`
    (mapper defaults), `mixedNumInput.test.tsx`, `logicWrites.test.ts`, backend
    `api.behaviors.test.ts`.

i18n: `common:selection.{count,help,position,rotation,scale,size,kinds,pickKind,editingKind}`,
`misc:{mixed,mixedTitle}`, `kinds` gained `node.light` / `node.audio` / `node.live2d`;
`common:selection.showing/allTransform/allMost` were removed with `SelectionHeader`.
Help: `scene.md` `{#select-nodes}`, `compose.md` `{#select-layers}` (en/de).

*Extension point:* to make another field show "mixed", pass `mixedPath` (`NumInput`) /
`mixedPaths` (`VecInput`) or use `useMixed` + `MixedMark` for other controls. A new
panel file that writes node or layer docs imports the `multiEdit` wrappers instead of
`mesh/writes` / `mesh/layerWrites`, so its edits reach the whole selection.

Shared 3D gizmo and compose group drag: see
[scene-graph.md](scene-graph.md#selecting-several-nodes) and
[compose.md](compose.md#selecting-several-layers).

Tests: `packages/frontend/test/listSelection.test.ts`, `packages/frontend/test/nodeBatch.test.ts`,
`packages/frontend/test/multiEdit.test.ts`, `multiSelectionProperties.test.ts`,
`mixedNumInput.test.tsx`; e2e `cov-multi-properties.spec.ts` (mixed kinds, two lights
keep their own colours, one undo), `cov-compose-group-edit.spec.ts` (shared X "mixed",
then a typed value), `cov-compose-multiselect.spec.ts`.

## Dialogs — `components/DialogProvider.tsx`

App-wide replacements for `window.confirm` / `prompt`: `useConfirm()`, `usePrompt()`, `useChoose()` return promise-based functions; the provider is mounted once in `App.tsx` and shows one dialog at a time (`vs-dialog-confirm`, `vs-dialog-cancel`, `vs-dialog-choices`). Options: `title`, `message`, `confirmLabel`, `cancelLabel`, and `danger` (confirm) or a per-choice `danger` (choose).

Keyboard and accessibility behaviour:

- The panel is `role="alertdialog"` (`dialog` for a prompt) with `aria-modal`, labelled by its title and described by its message.
- A `danger` confirm, or a choose dialog with a danger choice, starts with focus on Cancel, so Enter does not run the destructive action; otherwise the confirm button (or first choice) has focus, and a prompt focuses its input. Focus returns to the previous element on close.
- A capture-phase `keydown` listener makes the dialog modal for the keyboard: Tab wraps inside it, Escape cancels only the dialog (it stops propagation, so a panel underneath does not close too), and keys aimed outside are swallowed, which pauses editor shortcuts (Delete, Ctrl+Z, …) while a dialog is open.
- Each dialog gets a fresh host (`key`), so one opened in the same render that closes another starts clean.

Destructive actions that ask first through it include deleting an asset (×), a project preset, a look or theme from the look editor, a compose scene; timer Reset / Restart while time is left; unsharing an object; removing a plugin registry; "Detach and edit code…" when leaving a look; and Update Now (it downloads and restarts vspark). Tests: `components.ui.test.tsx` covers the dialog behaviour.

## WebSocket sync — `hooks/useWsSync.ts`

Maintains a persistent WS connection to `/ws` (auto-selects `wss` on HTTPS). Auto-reconnects every 3 seconds.

Incoming message handlers:
| Kind | Effect |
|------|--------|
| `vmc_pose` | Writes pose data into `vmcPoseStore.ts` (module-level maps, not Zustand) for Viewport to consume |
| `vmc_blendshapes` | Writes blendshape weights into `vmcPoseStore.ts` |
| `sync` (envelope) | Routed through `applyRemote` — currently only `scene_node` (node_added/updated/removed). Document rtypes are read from the mesh replica (see [mesh.md](mesh.md#the-replica-is-the-store)). |
| `server_update` | Sets `updateAvailable` + `updateInfo` in store |

Receiver connected/tracking state is no longer a WS message: it arrives as `server_status` mesh documents, read with `useTrackingStatuses` (`mesh/behaviorReads.ts`) / `useServerStatus(es)` (`mesh/runtime.ts`).

**pendingReload-on-reconnect**: a `pendingReloadRef` (not store state — avoids re-render) is set when a `server_update` message carries `reloadOnReconnect: true`. On the next `ws.onopen`, if the ref is set, the page is reloaded. Normal reconnects are unaffected.

*Historical — deleted in mesh-store-surface step 3 (the replica is now the store):* **Mesh store feeder — `sync/meshStoreFeeder.ts`** (commits 0d21329, c4e4f04): four of five synced rtypes now feed the store via the tab's mesh replica rather than WS envelopes. The feeder calls `collection.observe('**')` on each collection and writes upserts/removes directly into the Zustand store slices. Migrated: `behavior`, `camera_effect`, `compose_layer` (incl. `compose_scene` kind branch), `track_clip`, and `scheduled_animation` (the avatar clip timeline → `scheduledAnimations` slice; see [animation.md](animation.md)). The remaining rtype (`scene_node`) stays on the legacy envelope until step 4 of the §11 plan. Foreign docs (placed-object subscriptions) are filtered by the parent node's `remote` flag. The feeder is started from both Editor.tsx and ViewerPage. See [sync.md](sync.md) and [mesh.md](mesh.md).

## Error and notice feedback — `lib/notify.ts`

No native `alert()` remains; failed UI actions go through `notifyError(headline, err?, { sticky? })` and notices through `notifyInfo(message)`, both raising toasts (`store/toastStore.ts`, `components/Toasts.tsx`).

- **Headline + reason + detail.** The caller passes a translated headline ("Couldn't create the node"). `describeError(err)` adds a translated reason when it recognises the error — a known server / mesh code in `CODE_KEYS` (`NOT_FOUND`, `VALIDATION_ERROR`, `not_ready`, `missing_file`, `too_large`, …), HTTP 413 / 5xx, an unreachable server, a mesh refusal code via `reasonText` — and keeps the raw text as `detail`. A raw backend message is never the headline. To give a new error code a plain-language reason, add it to `CODE_KEYS` with a `misc:errors.reason.*` key (en + de). `errorMessage()` returns the same text for surfaces that show an error inline instead of as a toast.
- **No double toasts.** The tab peer's observer (`observeOutcomes` in `mesh/writeFeedback.ts`) tells the user about every mesh write that is refused or never answered. Mesh helpers that throw in that case (`createDoc` in `mesh/docs.ts`, `createProject`, `commitPromoteLayerToNode`) therefore throw a `ReportedError`; `notifyError` skips errors for which `isReported(err)` is true, so a caller can always `catch (e) { notifyError(…, e) }` (see [mesh.md § Write outcomes are visible](mesh.md#write-outcomes-are-visible)).
- **Toasts.** `pushToast(kind, message, { detail?, sticky? })`. A toast with `detail` shows a "Details" toggle (`vs-toast-details`); opening it calls `pin(id)`, which stops the auto-dismiss timer. `sticky` toasts have no timer. Identical messages on screen still collapse into one.
- **Model / animation load errors** (`store/loadErrorStore.ts`). The viewport loaders record per-node, per-slot (`model` | `animation`) failures with `reportLoadError(nodeId, slot, url, err)` (`code` `notFound` for HTTP 404, else `unreadable`) and clear them on success. The Properties panel shows them under the Model field and the scene tree marks the row. Runtime-only state for this tab, not a document.
- **Refused logic wires** (`components/editor/signal/connectRefusal.ts`). `refusalText()` turns the type-inference refusal ("Event<Float> is not assignable to Bool") into a sentence with plain type phrases (`typePhrase`, `signalGraph` namespace); the canvas shows it in a banner, with the raw reason as tooltip.
- Other surfaces using it: the camera tracking window shows device errors inline (permission denied, not found, disconnected) with a Retry; the OBS connection Test shows "Testing…" and then the outcome from the next status document (timeout 12 s); batch uploads in the Assets dock show a count while uploading and name each failed file with its reason.

Tests: `notify.test.tsx`, `loadErrorStore.test.ts`, `connectRefusal.test.ts`, `accounts.obsTest.test.tsx`.

## Browser uplinks

### `hooks/useLipsyncUplink.ts`
Polls mic analysis at ~30fps (33ms throttle). Reads `mic.getVisemes()` and sends `{ kind: 'lipsync_input', behaviorId, visemes }` over WS.

### `hooks/useTrackingUplink.ts`
Wires MediaPipe camera result callback. On each frame, sends `{ kind: 'tracking_input', behaviorId, ...result }` over WS. Rate is set by MediaPipe's native output (~30fps).

## Shared UI helpers

- **`components/CopyButton.tsx`** — copies `text` and shows ✓ (copied) or ✕ (the browser refused) for a moment, with a matching tooltip. Props: `text`, `className` (the `vs-` handle), `label` (default ⎘), `title` (default "Copy"; give a specific one, e.g. "Copy the redirect URL", when other Copy buttons are near), `style`.
- **`hooks/useDocumentTitle(...parts)`** — sets the browser tab title to the parts, most specific first, then the app name ("My Project — Editor — vspark"), so several vspark tabs tell apart. Home, Editor, viewer, media input, audio and docs pages call it; a new page can too.
- **Toast action** — `pushToast(kind, message, action?)` (`store/toastStore.ts`) takes an optional `{ label, run }`; the toast shows a button that runs it and dismisses the toast. Send to 3D (`composeSendTo3D.ts`) uses it: the toast says which scene the new node went to, and "Show in 3D" switches to that scene on the Stage tab and selects the node.
- **Shared building blocks** (B1 of [the UX layout plan](../plans/ux-layout-b-bundles.md)), styled by `components/ui.css`; each forwards `className` for a `vs-` handle:
  - `Switch` — a native `<input type=checkbox role=switch>` drawn as a 26×14 track, so `.checked` and `.click()` work as for a checkbox. Controlled (`checked`, `onChange(next)`); optional visible `label`. Its clicks don't reach the row around it.
  - `FoldHeader` / `FoldSection` — a `<button aria-expanded>` with caret, title and `count`; `help` and `action` sit beside the button, so they never fold the section. `FoldSection` remembers open / closed with `useFold('section:<fold>')`; the Properties panel's sections use it through `PropSection` (see [Properties panel layout](#properties-panel-layout--propertiespaneltsx--componentseditorproperties)).
  - `MenuButton` — opens `ContextMenu` below itself (click, Enter, Space, ArrowDown); a second click, Escape or an outside click closes it and focus returns to the button. `items` may be a function, built when the menu opens. The menu's clicks and keys don't bubble to the surrounding row.
  - `ContextMenu` lives in `components/ContextMenu.tsx`; `components/editor/ContextMenu.tsx` re-exports it.
- **`components/FloatingWindow.tsx`** (B2 of the UX layout plan) — the shell of every floating window (Help, Media Inputs, Connections, Assistant, Learned camera preview; Face calibration is left alone, plan D67). Title bar: optional `icon`, `title`, a `headerExtra` slot (status badges, the Assistant's ⟲), then − / + (`collapsed` + `onToggleCollapse`), ↗ (`onPopOut`), ? (`help`), ✕ (`onClose`, labelled `common:window.close` "Close (Esc)") — each only when given, always in that order. Handles: `vs-window-close/-collapse/-popout/-resize` plus per-window classes through `className` / `closeClassName` / `collapseClassName` / `popOutClassName` / `resizeClassName`. The title bar drags it (`movable`, default on); `hidden` hides it with CSS while staying mounted (Media keeps capture running). `escape`: `focus` (default; Escape only while focus is inside it, see the escape stack below), `global` (Help, as before) or `none`. A focus-scoped window focuses itself when it opens (`focusOnOpen`), so Escape works at once.
  - **Places** (`lib/windowPlaces.ts`): position, and size for `resizable` windows, per window `id` under localStorage `vspark.windows`. **Decided** (user, 2026-12-28, plan D65): per browser, not per project. As built: written when a drag or resize ends; `clampPlace` keeps the whole window on screen when it fits (else its top-left corner), on show, on collapse and on browser resize, without overwriting the remembered place.

## 3D Viewport — `components/editor/Viewport.tsx`

React Three Fiber canvas. Responsible for the entire 3D scene.

**Registries** (module-level Maps, not React state — for performance):
- `nodeGroupRegistry: Map<nodeId, THREE.Group>` — scene node → 3D object
- `vrmRegistry: Map<nodeId, VRM>` — avatar nodes → loaded VRM instance
- `godrayCasterRegistry: Map<nodeId, THREE.Mesh>`

**Material overrides (implemented)**: after VRM load and whenever `node.properties.materialOverrides` changes (effect keyed on `JSON.stringify` of the record; VRM-loaded signal is `vrmBonesByNode`), Viewport calls `applyMaterialOverrides(vrm, overrides)` from `components/editor/materialOverrides.ts` to switch each material between MToon and PBR and apply per-material param overrides. `disposeMaterialOverrides(vrm)` is called on VRM unload to free the lazily-built PBR materials. See [material-overrides.md](material-overrides.md).

**Per-frame work** (`useFrame`):
1. Read the latest pose from `vmcPoseStore` (`getVmcPose`) → apply quaternions to VRM bones
2. Apply expressions/blendshapes (see below)
3. Advance clip animation via the **clock-anchored avatar driver** (`_resolveAvatarAnimation` + `_anchoredTime`): the mixer is stepped with `update(0)` and each action's `time` is driven from the active `scheduled_animation` entry (or the idle base loop) against the synced clock, so it never free-runs and stays in phase across clients. See [animation.md](animation.md).
4. Simulate particles

**Expression/blendshape application** (pre-`expressionManager.update()` pass): default expression weights (`node.properties.defaultExpressions`) are applied first via `vrm.expressionManager.setValue` as a per-frame baseline, then the latest broadcast blendshapes (`getVmcBlendshapes`) are overlaid on top. So live broadcasts (VMC, lipsync, tracking) override the defaults per-key, and the defaults re-assert when the bus emits an empty record (no active producer). The morph-target-name guard (`!morphMap.has(name)`) is preserved.

**Stale-key release (don't remove)**: blendshapes drive two distinct targets — VRM expressions (`expressionManager.setValue`, pre-`update()`) and morph influences (`mesh.morphTargetInfluences`, post-`update()`). three-vrm persists an unset expression weight / morph influence, so only writing the *current* frame's keys would freeze any target that the producer stops emitting. Each frame collects the set of keys it actually drove, and any key driven last frame but not this frame is reset to 0. Two refs hold the previous sets: `prevExprKeysRef` and `prevMorphKeysRef` (`AvatarNode`). This is invisible during steady-state mocap (the arkit→VRM mapper emits a 0-valued entry for every current target, so the key set is stable); it only matters when the face-mapper config (`vmc_receiver` `nodeConfig.arkit_*_cfg.mapping` / `enabled`) is edited live and the *set* of output keys changes — without the release pass the dropped expressions/morphs would freeze at their last value. (The backend config pipeline hot-applies correctly; the freeze was purely a rendering issue.) Dropped expression keys never overlap `defaultExpressions` (those are re-applied every frame above), so resetting to 0 is correct.

**Pose gate (current rules, implemented)**: the `vmcCompRef` and tracking-lost gates were dropped. The broadcast pose is applied whenever `pose != null && Object.keys(pose).length > 0 && fresh`. The bus's fallback frame (empty `bones`) trips application off — that is the sole "stop applying" signal.

`blendMode` no longer gates whether the pose is applied; it selects the composition strategy inside Step 2:

- **override**: broadcast pose fully replaces the animation result (existing logic).
- **additive**: layered on top of animation per-bone. For each bone present in the broadcast pose:
  1. Read the bone's *rest raw* quaternion captured at avatar load (`restRawQ`).
  2. Treat the broadcast quaternion as the *posed raw* (`posedRawQ`).
  3. Extract the source-rig delta: `delta = restRawQ⁻¹ * posedRawQ`.
  4. Compose: `bone.quaternion = animQ * delta`, then slerp from `animQ` toward this result by `blend`.

  Bones absent from the broadcast pose are restored to `animQ`. This is how breathing (and any future additive producer) layers cleanly on top of an FBX-driven animation.

**Tracking ↔ animation stacking**: in `override` blend mode Step 2 runs a universal per-bone **stacking** loop (rest → base animation by the bone's Tracking Mix animation weight, `animWeightForBone`, then the already-weighted tracking delta stacked on top) via the pure `poseComposition.ts` `stackBoneRotation` helper. This replaced the old full-override `setNormalizedPose` + per-section branches. Tracking-source weights are applied in the backend bus, not here; a dedicated no-feed branch plays the idle **straight** (full strength, mix weights not applied) whenever there is no live tracking. See [animation.md](animation.md) (Tracking ↔ animation stacking, Tracking Mix).

`blendTransitionTime` is now read from the VRM avatar node's `properties.blendTransitionTime` (default 0.5s) and controls the ramp between blend modes (and between "apply" and "don't apply" when the bus drops the last producer).

**Motion filter** (implemented 2026-11-23): inside Step 2's broadcast-pose composition each bone runs through ONE per-avatar adaptive second-order filter, `PoseFilterBank` (`boneFiltersRef`, from `poseFilter.ts`): `filters.filter(bone, q, delta, resolvePoseFilter(node.properties?.poseFilter), newSample)`, `newSample` = the raw rotation changed. It also runs during the `TrackedPoseLatch` replay (held constant, `newSample` false), so the exit fade starts from where the avatar is. Replaced the One Euro `BoneFilterBank` + the Motion Snappiness `BoneDynamicsBank` (both deleted). Default preset Minimal (interpolation only). See [animation.md](animation.md) (Motion filter).

**Forearm twist bones**: after the IK solve + pose application (`setNormalizedPose`/`update`) and before the spring updates, `driveForearmTwist(node.id)` (from `components/editor/twistBones.ts`) routes the `lowerArm` roll onto a forearm twist bone so it spreads along the forearm instead of pinching at the elbow. Setup/teardown run in an `AvatarNode` effect keyed on VRM load + the `node.properties.forceTwistBone` flag; the drive is a no-op when no twist bone is set up. Frontend-only, additive over the backend's `ARM_ROLL_UPPER_SHARE` split. See [twist-bones.md](twist-bones.md).

**Spring-bone settling** (implemented; `components/editor/springSettle.ts`, used in `Viewport.tsx` `AvatarNode`): instead of the normal `springBoneManager.update(delta)`, a `SpringSettler` per avatar decides once per frame whether to fast-forward the spring bones (hair, clothes) with `settleSpringBones` — `SETTLE_SECONDS` (2 s) of physics in fixed `SETTLE_STEP` (1/60 s) steps — so they don't visibly fall and swing into place. It settles (a) on the first frame after a VRM loads, (b) again on the first pose (animation or tracking) within `POSE_WAIT` (3 s) of the load — later the hair is already moving and a settle would be a visible snap, and (c) with a reset to rest first when the model root moves more than `JUMP_DISTANCE` (0.5 m) in one frame, so the tails don't whip across the distance, and (d) on the first frame after the page's frame cap is lifted: `useFrame` compares `frameResumes()` (from `components/frameBudget.tsx`) with the last value seen and calls `SpringSettler.resumed()`, so the next frame settles (with the reset if the avatar jumped) instead of taking the whole capped rest as one physics step (see [video-output.md](video-output.md)). Tests: `packages/frontend/test/springSettle.test.ts`.

**Client-side pose watchdog**: `POSE_TIMEOUT_MS = Math.max(0.1, node.properties?.trackingGracePeriod ?? 2) * 1000`. It exists only to cover the **server→client leg** — pose updates that stop arriving without a matching transition message (e.g. a WS reconnect mid-deactivation); the tracking sources hold their own grace period server-side. Reading the node property rather than a hardcoded 2s is load-bearing: at a fixed window any longer server-side setting was overruled before it had elapsed, dropping the avatar to idle early. See [animation.md](animation.md) (Tracking-loss grace period).

**Animation retargeting**: FBX/BVH bone names → VRM bone names. Supports Mixamo and UE4 rig conventions. World-space delta retargeting (not local-space — see memory `feedback_fbx_retargeting.md`).

**Calibration**: `VmcCalibration` data (body offsets, arm IK params) is applied as post-processing on incoming poses before setting VRM bones.

**Post-processing effects**: Applied per camera node's `cameraEffects` list. Each effect kind maps to a `@react-three/postprocessing` effect.

**Particle system**: Emission and simulation handled entirely within Viewport via a custom particle buffer.

### Default lighting and work light — `components/defaultLights.tsx`

Implemented in commit `720da12a` (branch `feature/work-light-and-live-marker`, merged into `dev` at `796328d9`).

- `DefaultLights` — ambient (0.4) + one directional light (0.8, from `[5, 10, 5]`, optional shadows). These are the lights the editor viewport used to add unconditionally.
- `sceneHasLights(nodes, sceneId)` — true when the scene has a `light` node (found with `rootsIn`) that isn't hidden.
- `SceneDefaultLights({ sceneId, shadows, force })` — renders `DefaultLights` only while the scene has no shown lights of its own, or always with `force`. A separate component so node edits re-render it alone, not the canvas.

Used in the editor `Viewport.tsx`, `pages/ViewerPage.tsx` and `CameraCanvas.tsx` (compose camera views had no default lights before). Before this, the editor always added the default lights on top of the scene's own lights, washing out coloured lights.

**Work light**: store `workLightEnabled` / `setWorkLightEnabled` (persisted per browser in `localStorage` key `vspark.workLight`, default off). Toggle button `vs-work-light` in the viewport gizmo toolbar; passed as `force` to the editor's `SceneDefaultLights` only — it does not affect viewers or camera views. Help: `lighting#work-light`. Tests: `packages/frontend/test/liveMarkAndWorkLight.test.tsx`, e2e `e2e/tests/cov-work-light.spec.ts`.

**Decided** (user, 2026-12-22): the default light is used only when the scene has no light elements, in the viewer as well as the editor; plus a work-light toggle in the editor.

### Render loop and frame budget — `components/frameBudget.tsx`

Every R3F canvas (editor viewport, compose camera views via `CameraCanvas`,
the single-camera output in `ViewerPage`) runs `frameloop="never"` and is
rendered by one page-wide loop through `<FrameBudget active />`. After a frame
whose rendering took `c` ms, the next waits until `c / share` ms after that
frame started, so rendering takes at most `share` of the main thread; a scene
within budget renders every refresh. `share` comes from `FrameBudgetContext`:
0.75 by default, 0.9 on the output page (`OUTPUT_FRAME_SHARE`, no editor UI).
**Decided (user, 2026-10-04):** the budget exists so an overloaded scene can
never starve the main thread's queued tasks (mesh messages, input, timers);
before it, another tab's drag previews arrived in bursts with stalls up to
~1.7s. Global R3F effects run once per frame, not once per canvas. Measured
(headless, a scene burning 40ms per frame): main thread 100% → 73% busy, a 5ms
timer's median delay 94ms → 0ms.

`setFrameCap(fps | null)` puts a page-wide cap on the same loop (at most `fps`
frames per second; 0 = no frames; `null` lifts it). `frameResumes()` counts how
often a cap has been lifted (`setFrameCap(null)` after a cap); the avatar spring
settle uses it to notice a resume. Used by the off-air
throttle (`video/offAir.ts`, viewer page only); see
[video-output.md](video-output.md).

Hidden nodes skip their per-frame work entirely (`components/editor/nodeActive.tsx`:
a node is active only while it and every ancestor are visible).

## TopBar — `components/editor/TopBar.tsx`

TopBar checks update status on mount (`GET /api/update-status`). When an update is available it shows an amber "↑ Update" badge (`vs-topbar-update-available`) that opens the Settings window on the Updates tab. The Settings button (`vs-topbar-settings`, labelled "Settings") is always visible and opens the Settings window on its last tab; it carries the plugin badge (`usePluginBadge()`). The former Accounts and Plugins top-bar buttons are gone (`vs-topbar-accounts` removed); Connections, media pickers, undo/redo, the assistant toggle and the audio preview switch stay in the top bar (**Decided (user):** Connections stays out of Settings).

TopBar also hosts the editor sound switch (`AudioPreviewToggle`, "Sound on / Sound off", `vs-topbar-audio-preview`), which flips the session-only `editorAudioPreviewEnabled` store flag; see [media.md](media.md#audibility-gate).

Layout, left to right: `← vspark` (`vs-topbar-home`), the project name, undo/redo (`vs-topbar-undo` / `vs-topbar-redo`, mesh-native), then on the right Sound | Media | Multiplayer | Output | server status | Update | Settings | Assistant | `?`.

- **Project name** (`ProjectName`): read from the project document (`useProjectDoc`). Clicking it (`vs-topbar-project-name`) renames it in place through `EditableName` (`vs-topbar-project-name-input`; Enter commits via `updateProject`, Esc cancels).
- **Media** is a split button: the left half (`vs-topbar-media`) toggles the floating `MediaInputWindow` (store flag `mediaModalOpen`), the right half (`vs-topbar-media-newtab`) opens `/media-input/:projectId` in a new tab.
- **Multiplayer** (`vs-topbar-connections`, label "Multiplayer", formerly "Connections") toggles `ConnectionsWindow`; the people icon turns green while at least one peer is connected, a red counter shows incoming requests.
  - The window (UX bundle B4), top to bottom: device code; a status line (`vs-connections-status`: Ready to connect / Connecting… / Offline) with **Share…** (`vs-connections-share`); your name; incoming requests (only while there are any); then fold sections *Pair with someone* (`vs-connections-section-pairing`; opens on its own while there are no contacts, without writing the fold), *Contacts* (online then offline, `vs-contact-connect|disconnect|unpair|unpair-confirm`), *Shared by you* and *Advanced · direct connections* (mesh and rendezvous status). Pairing errors from the rendezvous (`pair_invalid`, `pair_creator_offline`) are translated and shown next to the code field.
  - **Share…** reuses the tree's share picker through `useShareWithItems(targets, enabled)` in `components/editor/useShareWith.tsx` (the tree's `useShareWithItem` is a one-target wrapper). Targets: the selected scene nodes that are ours (not `remote`, not `remote_object`), or with nothing selected the active scene unless it is a mount. It still uses the REST share calls (`shareObject` / `shareCollabScene`), existing debt against the mesh-only rule.
  - Help: the old anchor `multiplayer#connected` was merged into `#contacts`; `resolveAnchor` in `help/docs.ts` maps it (an alias table per topic, used by `DocViewer`).
- **Output** (UX bundle B5, `components/editor/OutputPopover.tsx`, `vs-topbar-output`) shows the open project's OBS connection from its `server_status` documents of kind `obs_connection` (`useObsLink`): plain "Output" with none, green "Output · OBS connected" while one is up, amber "Output · OBS offline" otherwise. A click toggles a popover (`vs-topbar-output-popover`; Escape / outside click close it): an OBS status row with OBS's error message and **Connection…** / **Set up…** (`vs-output-obs-connection`, `openAccounts()`); a row per compose scene with **Add to OBS** (`vs-output-add-to-obs`, through the shared `useAddToObs` hook from `AddToObsSection.tsx`, always into OBS's current scene, disabled while OBS is not connected), **Open** (`vs-output-open-link`) and **Copy link** (`vs-output-copy-link`, `CopyButton`); and a row per camera of this project (not projected peer objects) with Open and Copy link. The tree ↗ viewer links stay. No on-air label and no OBS version (**Decided (user), D23 (c):** left out for now; on-air is a planned follow-up). Help: `obs.md#output-button`.
- **Server status** (`ServerStatus`) reads `useServerLink()` from [`mesh/serverLink.ts`](../../packages/frontend/src/mesh/serverLink.ts), which watches the tab mesh peer's link to its server through the peer's status observers: `online` (green dot), `offline` (red pill; the transport reconnects by itself) or `refused` (the server refused the link because the versions differ). TopBar opens no WebSocket of its own for this; the earlier TopBar `/ws` socket was replaced by the mesh link.
- **Help** (`HelpMenu`, `vs-topbar-help`, menu `vs-topbar-help-menu`) is a `MenuButton` with five entries: help for the current left-dock tab (`vs-topbar-help-screen`), getting started (`vs-topbar-help-start`), keyboard shortcuts (`vs-topbar-help-keyboard`), undo help (`vs-topbar-help-undo`) and all help pages in a new `/docs` tab (`vs-topbar-help-all`).

## Getting started card — `components/editor/GettingStartedCard.tsx`

UX bundle B22 (MAIN-15). Mounted by `Editor.tsx` in the main-view container while the Stage tab is showing (`vs-getting-started`), top-left over the 3D view. Four steps, each derived live from mesh hooks by `gettingStartedDone()` (no copies): an `avatar` / `live2d` node of ours (not `remote`), such a node with a `filePath`, an enabled tracking behavior on one (`vmc_receiver`, `vmc_receiver_2d`, `ifacialmocap_receiver`, `mediapipe_tracker`, `learned_tracker`), and a connected OBS connection (`useObsLink` from `OutputPopover.tsx`). **Show me** (`vs-getting-started-show-<avatar|model|tracking|obs>`) switches to the Stage tab, flashes the step's dock tab, selects an avatar for the tracking step, opens the help section and pulses the control via `highlightControl` (`lib/uiHighlight.ts`). **Hide** (`vs-getting-started-hide`).

- **Decided (user, plan D26):** Hide is remembered per project in this browser (localStorage `vspark.gettingStarted.<projectId>` = `hidden`); step 4 is done while an OBS connection is connected; Show me highlights plus opens help; only new projects show the card.
- "New" is implemented (inferred, not specified further by the plan) as the project document's `createdAt` on or after `GETTING_STARTED_SINCE` (`2026-12-28`, the day the card shipped). Finishing every step writes `done` to the same key, so the card does not return when a step later falls back (OBS closed).
- The card container has `pointer-events: none`; only its buttons and `?` take the pointer, so viewport clicks, gizmo drags and dock drops reach the canvas underneath.
- Help: `overview.md#first-session` (the OBS step and the card).

## Settings window — `components/editor/SettingsWindow.tsx`

One modal window with tabs, mounted once in the editor (`vs-settings-window`; tabs `vs-settings-tab-<video|audio|accounts|updates|plugins>`; close `vs-settings-close`). Each tab renders a frameless panel — the content of the former separate windows moved in unchanged:

| Tab | Panel | Formerly |
| --- | --- | --- |
| Video | `VideoPanel.tsx` (`VideoPanel`) — off-air throttle switch and fps, status; see [video-output.md](video-output.md) | (new, off-air throttle) |
| Audio | `AudioPanel.tsx` (`AudioPanel`) — mode, scenes, audio page URL, app status, output device, "Playing now"; see [audio-output.md](audio-output.md) | (new, step 2) |
| Accounts | `AccountsPanel.tsx` (`AccountsPanel`; still exports the shared row/button styles other files import) | `OverliveAccountsModal.tsx` |
| Updates | `UpdatesPanel.tsx` (`UpdatesPanel`, prop `onBusyChange`) | `UpdateDialog.tsx` |
| Plugins | `PluginsPanel.tsx` (`PluginsPanel`) | `PluginsWindow.tsx` |

The **Audio** tab came with step 2 of [plans/setup-session-fixes.md](../plans/setup-session-fixes.md) workstream I (the audio output); details in [audio-output.md](audio-output.md). The **Video** tab (first tab) came with the off-air throttle; details in [video-output.md](video-output.md).

Store (`windowsStore.ts`): `settingsOpen`, `settingsTab: SettingsTab` (`'video' | 'audio' | 'accounts' | 'updates' | 'plugins'`, initial `'accounts'`), `openSettings(tab?)` (no tab keeps the last one), `setSettingsTab`, `closeSettings()` (also clears `accountsFocus`). `openAccounts(provider)` opens the Accounts tab scrolled to a provider. These replace the former `accountsModalOpen` / `pluginsModalOpen` / `updateDialogOpen` flags. The plugin badge (`usePluginBadge()`, exported from `SettingsWindow.tsx`) shows on both the top-bar Settings button and the Plugins tab.

Esc / backdrop / × close the window, except while `UpdatesPanel` reports busy via `onBusyChange` (an update is downloading): the panel polls and applies the download, so it stays mounted. While busy the × and the other tabs are disabled too (tooltip `settings.busy`), since leaving the Updates tab would also unmount the panel.

Assistant / MCP: the `open_window` names `video` / `audio` / `accounts` / `update` / `plugins` map to the tabs; closing one of them closes the window only while that tab is showing. The backend `UI_CONTROLS` list has a `settings` group with the tab handles; prompts refer to "Settings → Accounts". See [mcp-assistant.md](mcp-assistant.md). Help: `overview.md` `{#settings}` (en/de).

### Updates tab (`UpdatesPanel`)
- Displays current version, latest version, and scrollable release notes.
- **Channel selector**: dropdown for `stable` / `recent` / `experimental`; saves to `config.json` via `PUT /api/config`.
- **Update Now flow**: `POST /api/update/download` → polls `GET /api/update-status` until `downloadReady` → `POST /api/update/apply` (server exits; client reloads on reconnect via `pendingReloadRef`).

Tests: `packages/frontend/test/settingsWindow.test.tsx`, `plugins.panel.test.tsx` (renamed from `plugins.window.test.tsx`); e2e `cov-preset-topbar`, `editor-overlive`, `cov-plugins`.

## Remembered open/closed state — `lib/folds.ts`

Implemented on `feature/remember-collapse` (`1db9f319`).

**Decided** (user, 2026-12-26): everything collapsible remembers whether it is open; the state is stored per browser (`localStorage`), not synced.

Storage: two `localStorage` keys — `vspark.folds` (open/closed flags by key) and `vspark.foldSets` (named sets of ids). Only states that differ from the default are kept; at most 2000 entries, oldest dropped.

API:
- `useFold(key, default)` → `[open, setOpen]` — one collapsible control.
- `useFoldMap(prefix)` → `{ isOpen(key, dflt), toggle(key, dflt) }` — many folds under one prefix (per-item lists).
- `useFoldSet(name)` → `[ReadonlySet, updater]` — a set of open ids.
- `foldOpen` / `setFoldOpen` / `foldsWithPrefix` — non-hook access.
- `resetFoldsForTests` — called (with `localStorage` cleanup) in `packages/frontend/test/setup.ts` `afterEach`.

Keying, as built (implementation choices, not user decisions):
- Sections every object has are keyed by section, not by object: `PropSection` (and the `CollapsibleSection` wrapper around it) in the Properties panel takes a required `fold` prop (usually its i18n title key, e.g. `light.header`; avatar sections use `avatar.model|animation|tracking|face|advanced`, Transform `transform`, Materials `material.header`); the Multiplayer window (`ConnectionsWindow`) uses `FoldSection` (`section:connections.contacts|sharedByYou|advanced`) and keeps `connections.pairing` for its pairing section.
- Per-item folds are keyed by id: scene graph sets per project (`sceneGraph.scenes|nodes|bones|components:<projectId>`), `material:<node>:<slot>`, `mapper:<behavior>:<mapper>`, `calibration:` / `rigBone:<behavior>:<bone>`, `compose.scene:<id>`, `connections.member:<peer>`, `plugin.setup:<provider>`, `colourSet.single:<element>`, `lookVars.group:<group>`, `trackingMix:<tab>:<group>`.
- Content-dependent defaults (e.g. open when there is something to show) apply until the user toggles that fold.

Not converted: SchemaForm `RecordsEditor` (keyed by array index, which is not stable). The two older persisted folds keep their own storage: `layoutStore` `collapsedSections` (`vspark.collapsedSections`) and LooksLibrary (`vspark.looksDock.collapsed`).

*Extension point:* a new collapsible control uses `useFold` (or `useFoldMap` / `useFoldSet` for per-item lists) with a stable key instead of `useState`.

Help: `overview#remembered` (`help/content/{en,de}/overview.md`).

## Editor panels

### `SceneGraph.tsx`
Node hierarchy tree. Context menu: Add Child, Move Into, Unparent, Delete. The Move Into submenu lists `moveIntoTargets()` (`components/editor/moveIntoTargets.ts`): nodes of the same scene that are not the node itself, its current parent or one of its descendants, each with its ancestor path so same-named nodes tell apart. Bone-attached children carry an "on <bone>" note; attaching goes through the body map (`BoneBodyMap.tsx`, see [scene-graph.md](scene-graph.md), "Body map"). Hidden node toggle.

### Main view ↔ tab binding
The center view is bound strictly to the left-dock tab (`leftTab`, `Editor.tsx`): **Scene** → 3D `Viewport` (kept mounted, just hidden under other tabs, to preserve the WebGL context), **Logic** (the tab labelled "Logic"; `leftTab` value is still `'graphs'`) → `SignalGraphCanvas` (or a placeholder when no logic is open), **Compose** → `ComposeView`. The bottom dock shows the signal `NodePalette` on the Logic tab and the `AssetManager` otherwise. Opening any logic routes through `setActiveLogic`, which also switches `leftTab` to `'graphs'` (see [project-graphs.md](project-graphs.md)).

### Properties panel layout — `PropertiesPanel.tsx` + `components/editor/properties/`

B13 of [the UX layout plan](../plans/ux-layout-b-bundles.md) (implemented on `feature/ux-b13-properties-headers`). The node part of the panel is split into files under `components/editor/properties/`:

- `NameRow.tsx` — kind icon (kind name as tooltip / accessible name), the name field (`vs-node-name`) and a `HelpButton` from `kindHelp.ts` (`NODE_KIND_HELP`, per node kind; fallback `scene#nodes`). Hidden in the embedded (multi-selection) panel. The old "Properties" title bar and kind badge are gone.
- `PropSection.tsx` — one section: `FoldSection` (components/FoldHeader.tsx) drawn edge to edge across the panel padding, toggle handle `vs-section-<fold>` (dots → dashes), body a flex column (`bodyStyle` overrides; the converted node-kind sections pass `display: 'block'` to keep their old layout). Every node kind's sections use it (default open); `CollapsibleSection.tsx` wraps it for the behavior panels.
- `SubHeading.tsx` — a small non-folding group heading inside a section (Idle animation, Motion filter, Tracking mix…).
- `LabelRow.tsx` — the label column (`LABEL_COL` = 104 px) of the avatar and behavior panels, plus `UnderControl` for content lined up with the control column. The control column has class `ui-label-row-ctl` (`ui.css`: `> * { min-width: 0 }`) and `NumInput`'s wrapper has `minWidth: 0`, so fields shrink to their column and the 280 px panel does not scroll sideways (before `bugfix/ux-b-layout-fixes`, 2026-12-29, the VMC Host / Port fields were 165–173 px in a 139 px column). e2e `cov-behavior-panel` and `cov-colour-sets` assert no sideways overflow. Light and camera rows use `LabelRow` too (`feature/vector-rows`, 2026-12-29), so they line up with the avatar panel.
- `VectorRow.tsx` (`feature/vector-rows`, 2026-12-29) — every vector field of the Properties panels: node transform, particle direction / gravity, compose layer vectors, multi-selection, manual calibration, stylized tracking drivers. A label line (label, help, `LiveMark` live value, the whole-vector keyframe ◆ in timeline mode) with the component cells on their own full-width line below. With `target` + `paths` it suppresses the clip override on the edited component, shows the live value and offers per-component and whole-vector keyframes (`noKeyframes` turns them off); `mixedPaths` shows "mixed" in a multi-selection. `VecInput` (`numericInputs.tsx`) is only the joined cells now; `VectorRow` is its one caller (the earlier `labelColumn` variant is gone).
- `TransformSection.tsx` — position / rotation / scale (one `VectorRow` each, the same for every node kind; no per-kind layout), opacity, shadows. Embedded mode shows only opacity and shadows.
- `avatar/` — `ModelSection` (field, ×, load errors, chips, File row), `AnimationSection` (Idle / Base / Switching: blend transition, idle after), `TrackingSection` (`PoseFilterSection` + `TrackingMixSection`), `FaceSection` (first `FACE_EXPRESSIONS_SHOWN` = 5 default-expression sliders + "N more…", morph-target list behind "Show list"; absent until the model's lists are known), `MaterialSection` (+ `MaterialRow`), `AdvancedSection` (forearm twist, FBX debug).

Avatar order: Model, Animation, Transform, Tracking, Face, Materials, Advanced; a `model` node shows Model, Animation, Transform. **Decided (user, 2026-12-28, plan section 3, D54–D58):** those section names and order; Model, Transform and Materials open by default; folding headers on every node kind, the label column only for the avatar and behavior panels; the kind name only as the icon's tooltip with the `?` opening the kind's help; a File row; a help button on Blend transition; no per-clip Pick…; five expressions before "N more…".

*Extension point:* a new section is a `PropSection` with a stable `fold`; rows in avatar/behavior/light/camera panels use `LabelRow`; a vector field uses `VectorRow`, never a hand-laid `VecInput` row.

**Behavior panel** (B14, `feature/ux-b14-behavior-panel`). A selected behavior (`selectedBehaviorId`) replaces the node panel (`SelectedBehaviorPanel` in `PropertiesPanel.tsx`), checked before the scene-settings branch; several selected nodes keep the multi-selection panel instead. `properties/BehaviorHeader.tsx` is the one header for every kind: "← owner / behavior" (`vs-behavior-back`; the owner is the behavior's parent — a scene node via `selectNode`, a scene via `setSceneSelected` — and the line is left out when the owner is in neither list), icon, name, `?` from `BEHAVIOR_KIND_HELP` (`kindHelp.ts`, anchors in `behaviors.md`, fallback the page intro), an On / Off switch (`vs-behavior-enabled`, `commitBehaviorPatch({ enabled })`, same as the tree row's dot), the description and a status line (`behaviorStatusText`: connection / tracking from `useTrackingStatuses`, no fps). `BehaviorStatus.tsx` (`behaviorLiveStatus` + `BehaviorStatusDots`) is shared by the Stage tree's behavior rows, the header and `avatar/BehaviorsSection.tsx` (the list at the end of an avatar's panel, `Settings ›` = `vs-avatar-behavior-open`, hidden with no behaviors and in embedded mode). The receivers' shared sections fold: `GazeSection` (`EyeRangeSettings.tsx`, fold `behavior.gaze`, closed by default), `FaceMappersSection` (`behavior.faceMappers`) and `CalibrationSection` (`behavior.calibration`), in VMC, iFacialMocap and Learned Tracking. **Decided (user, 2026-12-28, plan section 3, D60–D62):** calibration is only re-laid out (its captured dots stay per-session local state); the On pill is a toggle; the status line shows connection / tracking without fps; the avatar's Behaviors list is a list only (no add).

The right-hand `PropertiesPanel` is likewise tab-scoped: **Scene** targets 3D scene nodes (and their behaviors / camera effects / scene settings) only, **Compose** targets compose layers (or, with no layer selected, a 3D node picked in a camera view — see [compose.md](compose.md#frontend-pieces)), **Logic** shows a placeholder (signal nodes are edited inline on the canvas). A leftover selection from another tab never leaks into the inspector.

The editor-wide Delete key (`Editor.tsx`) deletes the selected scene element or compose layer only while the Scene or Compose tab shows and the key did not come from an element with its own keys (`deleteKeyDeletesElement(leftTab, target)` in `hooks/useDeleteElement.ts`, built on `hasOwnClipboardKeys`, see [clipboard.md](clipboard.md#keyboard-and-menus)). The Logic canvas and the Actions tab delete their own items, and the selection behind them stays.

### Left dock — Compose tab
Second tab in the editor's left dock alongside Scene Graph (and Logic). `leftTab` state (`'scene' | 'compose' | 'graphs'`; the `'graphs'` value drives the "Logic" tab) lives in the store. The tab is disabled until at least one camera node exists. Selecting it swaps the centre viewport to `ComposeView`, which renders the chosen camera's output: 3D canvas sandwiched between two `ComposeLayerStack` DOM stacks (behind / in front), reusing `<SceneNodes>` + `<CameraEffects>` so it matches `ViewerPage`. The same `ComposeLayerStack` runs in `ViewerPage` (in `mode='viewer'`) so the streamed output matches the editor preview. Per-layer fields are edited via `ComposeLayerProperties` in `PropertiesPanel`. See [compose.md](compose.md) for the data model, ordering scheme, and anchor-aware drag/resize math.

### `PropertiesPanel.tsx`
Inspector for the selected node. Sections:
- **Transform**: position, rotation, scale with drag-to-adjust (ns-resize NumInput)
- **Light**: type, color, intensity
- **Live marker**: under each field a graph can override (transform, opacity, text, light colour/intensity), a `LiveMark` line shows the runtime value in use; the field keeps the saved value. See [runtime-overrides.md](runtime-overrides.md#read-paths).
- **Camera**: fov, near, far
- **Behaviors** (tab labelled "Behaviors"): per-kind config editors for VMC receiver, breathing, lipsync, tracking, manual_calibration; calibration wizard (head neutral, arm reach captures)
- **Avatar**: VRM-node controls — content-addressed idle picker (`properties.animation.idle = { clipId, speed }`, speed only — offset + local pause/seek/stop transport were removed under the synced timeline; see [animation.md](animation.md)); **Default Expression** sliders; read-only **Morph Targets** list
- **Animation clips**: clip selection and playback
- **Camera effects**: add/configure post-processing per camera
- **Particle emitter**: emitter config
- **FBX debug**: toggle debug model visibility

**Blend-time relocation + breathing UI (implemented)**:
- `blendTime` removed from the vmc_receiver behavior UI.
- New **Blend transition** input on VRM avatar nodes writes to `node.properties.blendTransitionTime` (persisted via the `scene_nodes.properties` JSON column, migration 007). Default 0.5s. Controls the Viewport ramp between blend modes and between apply/don't-apply.
- New `BreathingProps` panel for breathing behaviors: **Chest amplitude** + **Shoulder lift** fields, writing to behavior config `chestAmplitude` / `shoulderAmplitude`. See [component-managers.md](component-managers.md) BreathingManager.

**Manual calibration panel (implemented)**: `ManualCalibrationProps` (dispatcher case `manual_calibration`) lists ALL VRM bones (`VRM_BONE_NAMES`), each a collapsible section with **Multiplier** (X/Y/Z, default 1) and **Offset** (X/Y/Z, in degrees, default 0) `VecInput`s, a per-bone reset, a **Reset all** button, and a modified-bone marker (●) + count. Persists only non-default bone entries into behavior config `calibrations`. See [component-managers.md](component-managers.md) ManualCalibrationManager.

**Expression limits panel (implemented)**: `BlendshapeLimiterProps` (dispatcher case `blendshape_limiter`) edits the behavior's `limits` rule set. Layout: a master **Limits active** switch + **Reset to defaults**, an *Exclusive groups* section (per-group card: enable, label, mode `suppress`/`normalize`, strength, then one row per member with its name patterns), a *Clamp rules* section (per-rule card: enable, label, driver, targets, min/max, threshold, ramp), an *Emotion overlap* section (switch, strength, one row per emotion with a name, its spellings, a strength slider and remove ×, an **+ Add emotion** button, then the "Shifted shapes" names), and a collapsed *Raw JSON* section with **Apply**/**Discard** for copying a tuned configuration between avatars. Name patterns are edited with `NameListEditor` — removable chips plus an add-field backed by a shared `<datalist>` of the loaded avatar's real expression + morph-target names (via `assetMetaForNode` / `liveOrMetaList`, so it populates before the viewport loads the model), while still accepting a typed `*` wildcard the model list can't offer. The panel renders through `normalizeBlendshapeLimits`, so a malformed stored document shows as "fewer rules" rather than blowing up, and the JSON editor keeps its draft in local state until Apply so half-typed documents are never written. Controls carry `vs-bslimits-*` handles. See [component-managers.md](component-managers.md) BlendshapeLimiterManager.

**Avatar section (implemented)**:
- The inline animation-asset list (the grid of clickable animation buttons) was removed. Animations are picked via the bottom-dock **Animations** tab; the Avatar section's **Pick…** button only flashes that tab. The idle picker now writes a content-addressed `properties.animation.idle = { clipId, speed }` (it reads either the new shape or the legacy `components.animation.idleUrl`, but editing always writes the legacy shape + clears the migrated idle so the frontend lazy migration re-derives a fresh clip id — a single edit path). The offset input and the local pause/seek/stop transport were dropped; playback is driven by the synced `scheduled_animation` timeline. See [animation.md](animation.md).
- The previously read-only **Expressions** list is now a **Default Expression** control: one 0..1 `SliderInput` per VRM expression. Weights are stored on `node.properties.defaultExpressions` (only non-zero kept) and persisted via `api.updateNode({ properties: { defaultExpressions } })`, which the backend shallow-merges (same mechanism as `blendTransitionTime`). The read-only **Morph Targets** list is unchanged.
- **Expression / morph-target name lists come from persistent asset metadata.** The expression and morph-target name lists (and the VMC-receiver suggestion lists) now read from `AssetFile.metadata` keyed by `node.filePath`, falling back to the live VRM data only when the viewport hasn't loaded the avatar — via helpers `assetMetaForNode(node)` / `liveOrMetaList(...)`. This is the same **live-vs-metadata fallback pattern** the SceneGraph bone button uses (see [scene-graph.md](scene-graph.md)) and decouples these lists from the async GLTF load, so they populate for avatars in a non-active scene. **Material editing intentionally stays on the live VRM** (it mutates `THREE.Material`) and is NOT sourced from metadata.

**Material section (implemented)**:
- New **Material** section on VRM avatar nodes plus a reusable `CollapsibleSection` primitive (default collapsed; open state remembered via a required `fold` prop — see [Remembered open/closed state](#remembered-openclosed-state--libfoldsts)); the **Default Expression** section is collapsible too. One collapsible row per material with a 3-way MToon/PBR/APBR shader toggle (APBR = `MeshPhysicalMaterial` advanced lobes under a nested **Advanced** disclosure), editable shader params (overlap + active-shader-only; PBR+APBR share roughness/metalness/envMapIntensity; normal scale only with a normal map, alpha cutoff only in mask mode, outline only when the material has one), and a per-material Reset. Overrides persist on `node.properties.materialOverrides` (same `node.properties` mechanism as `defaultExpressions`). The apply layer that mutates/swaps live three.js materials lives in `components/editor/materialOverrides.ts` and is invoked from `Viewport.tsx`. See [material-overrides.md](material-overrides.md).

**Force twist bone toggle (implemented)**:
- A **Force twist bone** checkbox on the avatar section writes the per-node `forceTwistBone` property (`SceneNodeProperties.forceTwistBone` on shared + Zod; mirrored on store + api-client `NodeProperties`), persisted via the same `node.properties` shallow-merge mechanism. When on, a forearm twist bone is synthesized for models that lack one (models with their own twist bone are driven regardless). i18n under `avatar.twistHeader`/`avatar.twistForce` + `help.twist`; `HelpButton topic="avatar" anchor="twist"` → `{#twist}` in `avatar.md`. See [twist-bones.md](twist-bones.md).

**Motion filter section (implemented 2026-11-23)**:
- `PoseFilterSection` on VRM avatar nodes (replaced the Motion Snappiness section): preset `<select>` (`vs-pose-filter-preset`: Minimal / Smooth / Springy / Custom) plus a collapsed "Advanced" toggle (`vs-pose-filter-advanced`) revealing `NumInput`s `vs-pose-filter-{smoothing,adaptation,damping,response}` and a `HelpButton`. Picking a preset commits its resolved values; editing a parameter switches the preset to Custom, starting from the preset's values. Persists `properties.poseFilter` (shared `PoseFilter`; mirrored on store + api-client `NodeProperties`). **Decided** (owner, 2026-11-23): preset dropdown for casual users, parameters hidden behind the collapsed Advanced toggle. i18n `avatar.poseFilter.*` + `help.poseFilter` (old `avatar.dynamics*`/`help.dynamics` removed); help `{#motion-filter}` in `avatar.md`. Tests: e2e `cov-properties.spec.ts` test 9; the `components.trackingMix` test ignores `<option>` elements when counting "Custom". See [animation.md](animation.md) (Motion filter).

**Tracking Mix section + mixer modal (implemented)**:
- `components/editor/TrackingMix.tsx` — `TrackingMixSection` on VRM avatar nodes (per-source master sliders, "Custom" + reset, "Open mixer…") and `TrackingMixModal` (Body/Face matrix of regions/bones or face groups/shapes × sources, source-order chips). Persists the per-node `properties.trackingMix` via `previewNodePath` / `commitNodePath`. Replaced the former **Partial Tracking** section (`vs-posesrc-*`, `poseSource`). Handles, i18n keys and help anchors are listed in [animation.md](animation.md) (Tracking Mix).

**Base Animation picker (implemented)**:
- New **Base Animation** control in the avatar Animation section — an animation picker (`vs-base-anim-url`), a clear button (`vs-base-anim-clear`), and a speed input (`vs-base-anim-speed`) plus a `HelpButton`. Persists `properties.animation.base = {url?, clipId?, speed?}` (distinct from `idle`): the base drives the anim layer while tracking is live, idle when tracking is absent. i18n keys `properties.avatar.baseAnimation` + `properties.help.baseAnimation` (EN/DE); help `{#base-animation}` in `avatar.md`. See [animation.md](animation.md).

**Colour fields (implemented)**: every colour input (20 call sites) uses the shared `components/ColorPicker.tsx` — see [Colour picker](#colour-picker--componentscolorpickertsx) below.

**Numeric inputs (implemented)**: `numericInputs.tsx` caps displayed precision at 3 decimals everywhere (`MAX_DISPLAY_DECIMALS`; an explicit `precision` prop is honoured but clamped to ≤3). Only the shown/editable text is rounded — the stored value keeps full precision. The mouse wheel steps a number field only while that field has focus; otherwise the wheel scrolls the panel. **Decided** (user, 2026-12-10): wheel-on-focus only, no setting.

### `AssetManager.tsx` (bottom dock)
The bottom dock. Tabs (`BottomDockTab` in the store, persisted to localStorage
alongside `leftTab` + dock height): **Create, Models, Animations, Images,
Behaviors, Effects, Timeline, Presets** (the "Behaviors" and "Timeline" tabs were
formerly labelled "Components" and "Clips"). File upload sends base64 to
`POST /api/projects/:id/assets`. Collections render as responsive tile grids.

- **Create palette** (`CreatePalette.tsx`) — node kinds (when the left dock is
  on Scene) or compose-layer kinds (when on Compose). The scene / compose-scene
  `+` buttons no longer open their own dropdowns; they switch to this tab and
  pulse it via `flashBottomTab` (a timestamp the dock watches to run a one-shot
  CSS flash on the active tab).
- **Shared kind registry** (`createKinds.ts`) — `NODE_KIND_DEFS` (defined in
  `nodeKindDefs.ts` with `nodeKindI18nKey(node)`, re-exported here; kept apart so
  naming a node's kind does not pull in the create / write paths) / `LAYER_KIND_DEFS`
  + `createSceneNode` / `createLayer` / `createNodeFromModelAsset` /
  `createBillboardFromImageAsset` / `nextNodeName` / `behaviorCompatibleWith`,
  consumed by the scene tree, compose tree, and Create palette so all three add
  entities the same way. Creation auto-names (deduped) in the UI language —
  `kinds:node.<i18nKey>` for nodes, `kinds:layerName.<kind>` for layers, the
  English label as fallback — selects the new entity,
  and `requestFocusName()` focuses the Properties name field for inline rename.
- **Drag-create** (`dnd.ts`) — Create tiles and asset cards are draggable onto
  the scene tree (root / node-as-child), the viewport (scene root), and — for
  layer tiles — a compose scene. Custom MIME types (`DND_CREATE_NODE` /
  `DND_CREATE_LAYER` / `DND_ASSET`) so they don't collide with the internal
  reparent drag; `handleSceneNodeDrop` is the shared drop handler.
- **Tab relevance** — tabs relevant to the current selection get an accent
  (non-destructive; nothing hidden/disabled). Behaviors are split into
  compatible vs "Other" via `behaviorCompatibleWith` (same split
  fixes the scene-tree inline add-behavior menu's prior over-filter).
- **Thumbnails** — `AssetThumb.tsx` previews images directly and lazily renders
  cached 3D thumbnails for models via the shared offscreen renderer in
  `modelThumb.ts`. Animation assets render their skeleton (`THREE.SkeletonHelper`,
  meshes hidden) at the clip's mid-frame and play it on hover via a single
  shared overlay canvas — see `animPreview.ts` (FBX + BVH). Model + animation
  thumbnails are persisted to the backend (`thumbCache.ts` → `PUT
  /api/assets/:id/thumbnail`, served from `/uploads/<project>/thumbnails/`), so
  the expensive WebGL render only happens once per asset rather than every
  session.
- **Pickers** — `PropertiesPanel` "Pick…" buttons (animation / texture /
  background) flash the relevant asset tab (flash-only; the tab's existing
  "Apply to <node>" buttons do the assignment).

### Colour picker — `components/ColorPicker.tsx`

One picker for all colour inputs. **Decided** (user, 2026-12-14): one library
picker (`react-colorful`, dependency approved) with an eyedropper, for all
colour inputs, with transparency.

- **Swatch** over a checkerboard, always shown (an empty value draws a red
  diagonal). Clicking opens a popover (portal) with `HexAlphaColorPicker` or
  `HexColorPicker`, a hex field, an eyedropper button (`window.EyeDropper`;
  hidden where the browser lacks it) and a help button → `overview#colours`.
- **Props:** `value`, `onChange` (settled pick only: pointer release, Enter,
  eyedropper pick, popover close), `onPreview` (live, while dragging), `alpha`
  (default `false`), `fallback`, `className`, `title`, `width`, `height`.
  Also exports `parseColor` / `formatColor`.
- **Output:** `#rrggbb` when opaque or when `alpha` is off, otherwise
  `#rrggbbaa`.
- **Where alpha is on:** CSS consumers — compose text colour, compose
  background, frame `color` / `color2`, feed node colour, composite look
  colours. Off for THREE.Color / troika / chroma-key shader / 3D text consumers
  and, by default, for plugin `SchemaForm` fields (they opt in with
  `FieldExtras.alpha`, see [plugins.md](plugins.md)).
- **Live while dragging, one write on release.** Every usage passes
  `onPreview`, which sends the in-between values over the mesh preview channel
  (`previewField`: lossy, not stored, not undoable, seen by every page);
  `onChange` commits once on release and clears the preview. Composite looks go
  through `previewSettingWrites` (`mesh/composites.ts`), action and plugin
  settings through `OnSetting(path, value, { preview: true })` →
  `previewActionSetting`, effects/layers/nodes through `previewEffectPath` /
  `previewLayerPath` / `previewNodePath`. **Decided** (user, 2026-12-15): all
  colour fields preview live via the mesh.
- Handles: the usage's own `className` on the swatch (`ColorPicker` is in the
  e2e `COMPONENTS` set), plus fixed `vs-color-picker-hex` / `-eyedropper` /
  `-area` inside the popover; see [testing.md](testing.md). Strings in
  `common:colorPicker.*` (en/de).

### `signal/SignalGraphCanvas.tsx`
Visual graph editor. Renders `SignalNodeCard` components connected by bezier edges. Node palette via `NodePalette`. Supports node drag, edge drawing, and live port value display (via `/api/signal/graphs/:id/node-states` polling).

**Kind-specific input editors** (`SignalNodeCard.tsx` `StaticInput`): a few kinds get their own editor for one input instead of the typed default — the System Hotkey's `key` uses the Actions' `ShortcutRecorder` (writing the combo's inputs at once via `onChangeMany`, one undo step), Chat Rank's `minRank` a dropdown of `CHAT_RANKS` (an unknown stored value stays visible, marked). Further ones are added as `nameCtx.kind` / `port.name` branches there.

**Node card warnings** (`signal/nodeWarnings.tsx`): a per-kind registry of warning hooks; `SignalNodeCard` renders warning rows only for kinds that register one. To add one, add a hook for the kind to the `WARNERS` map; it returns `NodeWarning` rows (`key` under `signalGraph` `nodeWarnings.*`, en + de, and a `help` topic/anchor for the row's `HelpButton`). A wired input is judged by the last value the node received on it. First user: Spawn Clip's looping-clip-without-timeout warning — see [spawn.md](spawn.md). Test: `packages/frontend/test/nodeWarnings.test.tsx`.

## AI Assistant window — `components/editor/AssistantWindow.tsx`

A draggable floating chat window (mirrors `HelpWindow`), mounted in `Editor.tsx` and toggled from the TopBar Assistant button (lucide `Bot` icon) (`vs-topbar-assistant`). It renders the conversation transcript plus a tool-activity trace, and probes `/api/config` on mount to learn whether an assistant LLM endpoint is configured (`available`).

State lives in a **standalone** `store/assistantStore.ts` (Zustand, mirroring `helpStore`'s self-contained pattern), not the main editor store. The transcript is a flat `entries` list of `user` / `assistant` / `tool` / `error` items; `tool` entries are created on call and patched in place when the result arrives. `useWsSync` gains `sendAssistantMessage` / `sendAssistantReset` helpers and inbound `assistant_text` / `assistant_tool_call` / `assistant_tool_result` / `assistant_error` / `assistant_done` handlers that feed the store. New `vs-` handles: `vs-assistant-input/-send/-close/-clear/-reset`. The agent itself runs server-side — see [mcp-assistant.md](mcp-assistant.md).

## Keyboard — overlays, menus, fields

- **Escape stack** (`hooks/useEscapeKey.ts`). Every overlay that calls `useEscapeKey(handler, enabled)` joins a module-level stack when it mounts (or when `enabled` turns true); one window `keydown` listener calls only the topmost entry, so Escape closes one layer at a time (a menu opened in Settings closes the menu, not Settings). A control that handles Escape itself (reverting a draft, closing its own popup) calls `preventDefault()`, and the stack then leaves the event alone. `overlayOpen()` tells view-wide key handlers (the compose arrows / Escape) that an overlay has the keys. A third argument, `scope` (a ref), makes an entry focus-scoped: it takes Escape only while focus is inside that element (otherwise the stack looks further down) and does not count for `overlayOpen()`; `inEscapeScope(target)` tells the compose keys to leave keys inside such a window alone. **Decided** (user, 2026-12-28, plan D64): long-lived non-modal windows take Escape only while focus is inside them. The assistant's attach mode (`AttachOverlay`) is a plain (global) entry, so its Escape comes first (D68). Effects run child-first, so overlays mounted in the same commit stack child below parent. `DialogProvider` dialogs handle Escape with their own capture-phase listener.
- **Shared key predicates** (`lib/keys.ts`): `isTypingTarget(target)` (input, textarea, select, contenteditable) and `isDeleteKey(e)` (Delete or Backspace outside text fields). The scene tree, Actions, preset and Looks lists and the editor-wide handler use `isDeleteKey`, so Backspace deletes wherever Delete does.
- **Context menus** (`components/ContextMenu.tsx`; `components/editor/ContextMenu.tsx` re-exports it). The generic menu takes focus on open and returns it on close; arrows move between items, Enter / Space run one, ArrowRight / ArrowLeft open and close a submenu, Tab closes, Escape goes through the stack. Item options: `shortcut` (a key hint shown on the right; also set as `aria-keyshortcuts`, with the visible hint in an `aria-hidden` span so it stays out of the accessible name), `keepOpen` (run without closing, for toggles), `danger`, `disabled`, `className`. A new menu gets keyboard support by using this component rather than its own markup; the scene tree's menus use it too (see [scene-graph.md](scene-graph.md)).
- **Number fields** (`numericInputs.tsx`). `NumInput`: Escape puts back the value the field had when it got focus (also undoing arrow / wheel commits made while focused); with nothing to undo it does not `preventDefault`, so Escape can close the window instead. `SliderInput`: a single click on the value opens the text editor; Enter / blur commit, Escape cancels.
- **Draft fields** (`components/editor/actions/draftInputs.tsx`). `DraftText` / `DraftNumber` commit on Enter / blur, revert on Escape (marking the event handled), and `DraftNumber` reverts an empty, invalid or below-`min` entry. A `style` prop replaces the Actions-form look, which is how the track clip name and duration fields use them. Logic node card fields (`SignalNodeCard` `StaticInput`) follow the same commit / revert rules with their own uncontrolled input.
- **Look chooser** (`components/looks/LookChooser.tsx`): Enter in the search picks the first match; Down moves into the tiles, arrows move between tiles by screen position (roving tab stop), Up from the top row returns to the search.

Help: `overview.md` `{#keyboard}`, `compose.md` `{#layer-keys}` (en/de). Tests: `components.contextMenu.test.tsx`, `hooks.test.ts`, `keys.test.ts`, `numericInputs.keys.test.tsx`, `draftInputs.test.tsx`, `signal.inlineFields.test.tsx`, `lookChooser.test.tsx`, `composeKeys.test.ts`.

## In-place rename

Logic graph, scene and Home project card names (and the project description) are edited where they are shown, not in a prompt dialog (branch `feature/ux-inline-rename`, 2026-12-27; decisions in [ARCHITECTURE.md](../ARCHITECTURE.md)).

- **`components/EditableName.tsx`** — the shared field. Shows the text until `editing` is true, then an input (a textarea with `multiline`) with the text selected. Enter or blur saves the trimmed value; an empty or unchanged value saves nothing, except that a `multiline` field may be emptied. Escape cancels. In the textarea Enter adds a line and Ctrl+Enter saves. Its `keydown` calls `stopPropagation`, so editor shortcuts and the window-level Escape stack do not see keys typed into it.
- **`store/renameStore.ts`** — a zustand store holding the key of the name being edited (`renameKey.logic(id)`, `.logicHeader(id)`, `.scene(id)`, `.layer(id)`, `.node(id)`). `startRename(key)` lets a context menu or F2 start editing a row from outside it.
- **`components/editor/RowNames.tsx`** — `LogicRowName` and `SceneRowName` wrap `EditableName` for tree rows. A single plain click (`detail === 1`, no Ctrl / Shift) on the name of the *open* row starts editing and stops the row's own click (so the open logic graph does not toggle closed). "Open" means the graph shown in the canvas, or the scene that is both active and selected (first click selects, second renames). Used in `SceneGraph`'s project and scoped logic lists, `LogicSection` and the scene rows. Action-graph rows show the action's name and are not renamable there. `ComposeLayerRowName` and `NodeRowName` (`feature/tree-fixes`, 2026-12-29) give compose layers and stage nodes the same gestures: a click on the name of the only selected row, the row menu's Rename…, F2. `startNodeRename` (`components/editor/nodeRename.ts`) unfolds the node's scene and ancestors in the stage tree first so the row exists to edit.
- **Menus** — the logic row menu (`useLogicSelection`) and the scene menu Rename… call `startRename` and show F2 as their shortcut hint (`common:shortcuts.rename`).
- **F2** — `pages/Editor.tsx` keydown: F2 without modifiers renames the open logic graph on the Logic tab, the selected scene or the one selected node on the Stage tab, or the one selected layer on the Compose tab.
- **Home card** — name and description are `EditableName`s (description `multiline`; "Add a description" when empty); the card's Rename… starts the name edit. See [projects.md](projects.md#frontend).

**Extending:** to make another row's name renamable, add a `renameKey` kind, render the name through `EditableName` (or a `RowNames`-style wrapper that decides when a click starts editing), and call `startRename` from its menu and, if wanted, the F2 handler.

i18n: `sceneGraph` `logic.nameLabel` / `logic.renameHint`, `scenes.nameLabel` / `scenes.renameHint`; home `edit.nameHint` / `edit.descriptionHint` / `edit.addDescription`; common `shortcuts.rename` (removed: `logic.promptRename`, `scenes.promptRename`, home `edit.save`). Help: `logic.md`, `scene.md`, `overview.md` `{#rename}` and `{#keyboard}` (en/de). Tests: `editableName.test.tsx`, `logicRename.test.tsx`, `components.panels` (scene rename), `projects.activation` (Home card); e2e `cov-inline-rename.spec.ts`.

## VRM loading

VRM files are loaded in Viewport using `@pixiv/three-vrm` with a GLTF loader plugin. On load, bone and expression names are extracted and written into the store (`vrmBonesByNode`, `vrmExpressionsByNode`). The `vrm/skeleton.ts` backend module mirrors this extraction server-side for use by `arm_ik_calibration`.
