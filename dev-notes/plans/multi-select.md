# Plan: App-wide multi-selection

> **Status:** adoption steps 1–9 done (steps 1–4 merged into `dev` 2026-12-17; step 5
> merged in `6d65eef1`, step 6 in `075400ca`, step 7 in `84e95347`, all 2026-12-17;
> step 8 merged in `980df0f1` and `12c9cbb0`, 2026-12-18; step 9 — further lists, Q7
> answered 2026-12-19 — merged in `0c0f3523`, 2026-12-19).

> Branch: `feature/multi-select` (suggested)
> Drafted 2026-12-17; the user answered most open questions the same day (recorded as
> **[decided]** below). Q7 answered 2026-12-19 (step 9).

## Goal

Let the user select several items in a list and act on them together — drag, context
menu, delete, duplicate, copy, save as preset — through one mechanism shared across the
app rather than one per panel. First consumers named by the user: the Assets dock
(several files → a theme section, or *Move to / Copy to* from the context menu) and
creating a preset from several elements.

## Constraints

- **[decided]** (user, 2026-12-17) A plan first, before any code.
- **[decided]** (user, 2026-12-17) App-wide scope: multi-select is a shared capability,
  not an Assets-dock feature.
- **[decided]** (user, 2026-12-17, revised the same day) What may be selected
  together: several 3D nodes, or several compose layers, or files of any types in the
  Assets dock. Never 3D nodes with compose layers ("mixing 3D and 2D doesn't make much
  sense"), never files with elements.
- **[decided]** (user, 2026-12-17) Ctrl/⌘-click toggles an item (the standard
  multi-select), Shift-click selects a range.
- **[decided]** (user, 2026-12-17) Plain click selects only that row, in every tree —
  the scene tree's "click a selected row to deselect" goes; Ctrl-click, Esc or a click on
  empty space deselect.
- **[decided]** (user, 2026-12-17) Undo/redo does not restore the selection.
- **[decided]** (user, 2026-12-17) Viewports show the multi-selection, with one shared
  gizmo for all selected items. **[decided]** (user, 2026-12-17, "shared editing like
  you said"): in 3D the gizmo sits at the selection's centre and applies its delta to
  every node; on the compose canvas all selected layers are outlined and moved together
  by one bounding box; either commits as one undo step.
- **[decided]** (user, 2026-12-17) Properties panel: the primary item plus "N selected"
  is enough at first. Early wins after that: transforms and edits across several items
  of the same kind; full common-field editing can come later.
- **[decided]** (user, 2026-12-17) Bulk operations are batches that undo in one step —
  including copying several files (a batch library command, not N separate copies).
- **[decided]** (user, 2026-12-17, revised the same day) Presets keep their format
  (v2, with `rootKind`): a preset from several elements of one kind is several top-level
  entries in its list. No v3, no mixed 3D/2D presets.
- **[observed]** All editor selection is single, in per-kind fields of
  `packages/frontend/src/store/editorStore.ts` (see Inventory). Undo is mesh-native
  (`mesh/peer.ts` `meshUndo`/`meshRedo`) and does not touch selection.
- **[observed]** `meshBatch(fn)` (`mesh/peer.ts`) groups mesh writes into one undo step;
  `commitNodeDeleteKeepChildren` (`mesh/writes.ts`) and `moveAsset`
  (`mesh/themeAssets.ts`) already use it.
- **[observed]** `selectNode` does not clear `selectedComposeLayerId`, so a scene node and
  a compose layer can both be selected; Delete, Ctrl+C and preset save then prefer the
  compose layer (`hooks/useDeleteElement.ts`, `pages/Editor.tsx`, `PresetLibrary.tsx`).
- **[observed]** A plain click on the selected scene-tree row deselects it
  (`SceneGraph.tsx`: `selectNode(isSelected ? null : node.id)`); a compose-tree row click
  always selects.
- **[observed]** The signal-graph canvas already multi-selects through React Flow's own
  `selected` flags, local to the canvas; `selectedSignalNodeId` has no readers outside
  the store.
- **[observed]** `ThemeFromElementsDialog.tsx` picks several items with a local
  `Set<string>` and checkboxes (a dialog, not list selection).
- **[observed]** Modifier keys already in use: Ctrl/⌘ while *dropping* = copy instead of
  move (`ThemeSections.tsx`, `ComposeTree.tsx`, `SceneGraph.tsx`); Shift on a
  compose-viewport drop = add a layer instead of replacing (`ComposeView.tsx`);
  Shift/Ctrl on the compose wheel change 3D dolly (`ComposeEventCapture.tsx`).
- **[observed]** The UI-control channel (`dispatchUiAction` → `select_entity`) and the
  MCP tools select exactly one entity.
- **[observed]** The shared `ContextMenu.tsx` supports submenus and has
  `role="menu"`/`menuitem` (theme sections' *Move to / Copy to* use it).

## Inventory: where single selection lives

### Store (`editorStore.ts`)

| Field | Setter / notes |
| --- | --- |
| `selectedNodeId` | `selectNode` — clears behavior, effect, lookEditing, sceneSelected |
| `sceneSelected` | `setSceneSelected` |
| `selectedBehaviorId` | `selectBehavior` |
| `selectedSignalNodeId` | `setSelectedSignalNode` (cleared in `setActiveLogic`) |
| `selectedEffect {nodeId, kind}` | `selectEffect`, `clearSelectedEffect` |
| `selectedComposeLayerId` | `selectComposeLayer` — clears lookEditing |
| `lookEditing` | `editLook` |
| `selectedTrackClipId` | `selectTrackClip` |
| `active*Id` (logic, action, compose scene, scene) | "open" items, highlighted like a selection |

### Scene nodes (`selectedNodeId`)

- Writers: `SceneGraph.tsx` (row click toggles, scene row clears), `dnd.ts`,
  `CreatePalette.tsx`, `ComposeTree.tsx` (clear), `composePickCycle.ts`.
- Readers: `PropertiesPanel.tsx`; the 3D gizmo in `Viewport.tsx` (one
  `TransformControls` on the selected node's group, committed on mouse-up); camera
  visuals; compose-canvas 3D drag/wheel (`ComposeEventCapture.tsx`,
  `ComposeSceneInteractions.tsx`); asset *apply* buttons (`AssetManager.tsx`);
  track-clip target (`TrackClipTimeline.tsx`); presets (`PresetLibrary.tsx`); delete
  (`useDeleteElement.ts`); keyboard Delete / copy / paste parent (`Editor.tsx`).

### Compose layers (`selectedComposeLayerId`)

- Writers: `ComposeTree.tsx`, `ComposeView.tsx`, `ComposeEventCapture.tsx`,
  `composePickCycle.ts`, `composeSendTo3D.ts`, `createKinds.ts`, `AssetManager.tsx`,
  `CreatePalette.tsx`.
- Readers: tree highlight, `ComposeLayerStack.tsx` (canvas outline and handles),
  `ComposeView.tsx`, `ComposeEventCapture.tsx` (drag/resize), `PropertiesPanel.tsx`,
  `AssetManager.tsx`, `TrackClipTimeline.tsx`, `PresetLibrary.tsx`,
  `useDeleteElement.ts`, `Editor.tsx`.

### Others

- Behaviors / camera effects / scene row: `SceneGraph.tsx`, `PropertiesPanel.tsx`.
- Track clips: `ClipsSection.tsx`, `TrackClipTimeline.tsx` (keyframe selection is local
  state), `useTrackClipRecorder.ts`.
- Assets dock: no selection. Cards drag one id (`DND_ASSET`, `assetDrag.current`);
  `ThemeSections` drop → `moveAsset` / `copyAsset` for one id; each card has its own
  delete button.

### Keyboard, clipboard, presets

- `pages/Editor.tsx` global keydown: Ctrl+Z/Y undo, Delete → `deleteSelected`, Ctrl+C →
  `serializePreset(rootKind, rootId)` to the clipboard, Ctrl+V → instantiate under
  `selectedNodeId`. No Ctrl+A, no Esc-to-deselect, no duplicate shortcut.
- `clipboard.ts`: scene-node / compose-layer payloads carry one preset.
- Presets are single-root end to end: `createPreset({rootKind, rootId})`
  (`PresetLibrary.tsx`); shared `schema.ts` (`createPresetSchema.rootId`,
  `serializePresetSchema.rootId`, `exportedFrom.rootId`); backend `routes/presets.ts`,
  `presets/serialize.ts` (one root + descendants). `presets/deserialize.ts` already gives
  every parentless entry `target.parentId`, but returns only the first root id and
  computes compose order keys for one root.

## Options for the selection model

### (a) One generic slice replaces the per-kind fields

`selection: { kind, ids: string[], anchor }`, with the old `selectedXId` derived.

- One source of truth; mixed kinds impossible by construction; Ctrl+A / Esc / menus
  written once.
- About 60 read and 35 write sites change in one pass; nested selection (an effect is
  `{nodeId, kind}`) needs composite ids; the Properties panel's precedence must be
  re-expressed. Large, risky diff.

### (b) Keep per-kind primary fields, add a multi-set beside them — recommended

Keep `selectedNodeId` etc. as the *primary* (focused) item and add
`selection: { kind, ids, anchor } | null`. One action
`select(kind, id, mode: 'replace' | 'toggle' | 'range', orderedIds?)` updates both, with
the rule `selectedKId === ids.at(-1)` while `selection.kind === K`; old setters call it
with `'replace'`.

- No reader changes on day one; each list opts in (highlight reads `ids.includes`,
  clicks pass modifiers), and bulk actions change as their list adopts.
- Two representations to keep in step — the setters are the only writers, and a unit
  test pins the rule.

### (c) Per-list local selection hooks

`useListSelection(orderedIds)` in component state, like the React Flow canvas.

- Smallest change; fits purely local lists (Assets dock, preset cards, Looks).
- Global keys (Delete, Ctrl+C), the Properties panel and the viewports cannot see it;
  lost when a dock tab unmounts. Does not fit the scene and compose trees.

### Recommendation

Per Q1's answer a selection holds one kind — `scene_node`, `compose_layer` or `asset`
(files of any type) — so the slice's `kind` is that kind; selecting another kind
replaces the selection.

(b) for editor entities (scene nodes, compose layers, later track clips and behaviors),
with (c)'s helper as the shared click/toggle/range logic so every list behaves alike. The
Assets dock can keep its set in the slice (kind `asset`) or locally, depending on Q1.

### Properties panel with N items

1. First: the primary's panel as today, under a header "3 selected — showing <name>".
2. Later: common fields for same-kind items (transform, opacity, visibility), mixed
   values shown blank, edits written to all ids in one `meshBatch` — needs a
   multi-target `useMeshField`. Largest piece; scope separately.

### Mesh and undo

- Bulk actions wrap their loop in `meshBatch` (one undo step).
- Backend round trips (asset copy, preset create) are not tab-undoable today; copying N
  files stays N copies unless a batch `copy_assets` library command is added (Q8).
- Undo does not restore selection (Q4). Deleted ids are pruned from the selection,
  including remote deletes.

## Interaction conventions (proposal)

- **Click**: replace the selection, set the anchor.
- **Ctrl/⌘-click**: toggle the item, set the anchor.
- **Shift-click**: range from the anchor in visual order (depth-first visible rows,
  collapsed subtrees skipped); Ctrl+Shift adds the range.
- **Ctrl+A** / **Esc**: select all / clear in the focused list (the panel that last had
  a pointer-down); never inside text inputs, and Esc must not fight open dialogs.
- **Drag**: dragging a selected item drags the selection; dragging an unselected item
  replaces the selection first. Payloads carry an id list. Ctrl at *drop* time still
  means copy.
- **Context menu**: on a selected item it acts on the whole selection ("Delete 3
  items"); on an unselected item it replaces the selection first.

## Adoption order

1. **[done 2026-12-17] Helper + store slice** — `select`, `clearSelection`, `useListSelection`, unit tests
   (toggle, range across nesting, anchor, pruning). No visible change.
2. **[done 2026-12-17] Assets dock** — click / Ctrl / Shift on cards (grid order across sections),
   selected style; multi-drag to theme sections (`moveAssets(ids, to)` in one
   `meshBatch`); the existing *Move to / Copy to* menu and a *Delete N* entry act on the
   selection. Preset cards share `ThemeSections` and can follow right after.

   *As built (2026-12-17):* steps 1–2 are described in
   [frontend.md](../modules/frontend.md#multi-selection--storelistselectionts) and
   [asset-management.md](../modules/asset-management.md#selecting-several-files).
   Delete acts on the selection through the Delete key and a *Delete* / *Delete N files*
   context-menu entry (both confirm first). Preset cards were not part of this pass.
3. **[done 2026-12-17] Compose tree** — multi-highlight (tree and canvas outline), multi-delete (loop in
   `meshBatch`, composite-part protection per id), multi-drag reparent/reorder keeping
   relative order. **[decided]** (user, 2026-12-17): copying several layers (Ctrl+C,
   Ctrl-drag, cross-scene drag) moves to step 5, which builds the multi-root preset it
   needs; until then a copy takes the primary. Delete asks once ("Delete N layers?"),
   and the with/without-children choice once for all; layers inside another selected
   layer go with it; composite parts are skipped and counted. With several selected,
   the row menu shows only entries that act on all (Delete N); single-layer entries
   are hidden. Canvas: outlines on all, handles on the primary until step 7;
   Properties: "N selected — showing <name>".

   *As built (2026-12-17):* described in
   [compose.md](../modules/compose.md#selecting-several-layers) and
   [frontend.md](../modules/frontend.md#multi-selection--storelistselectionts)
   (`topmostIds`, `SelectionHeader`). A plain same-scene drop of several selected rows
   moves them together; copy and cross-scene drops still act on the row under the
   pointer only.
4. **[done 2026-12-17] Scene tree** — the same; the gizmo stays on the primary.

   *As built (2026-12-17):* described in
   [scene-graph.md](../modules/scene-graph.md#selecting-several-nodes) and
   [frontend.md](../modules/frontend.md#multi-selection--storelistselectionts).
   **[decided]** (user, 2026-12-17): a plain click on a selected row keeps it selected
   (no click-to-deselect), as in the Q2 answer above. Batch delete and move go through
   the new `mesh/elementBatch.ts`, generic over `scene_node` / `compose_layer` (the
   compose tree's `layersDeletePlan` / `commitLayersDelete` are now thin wrappers over
   it). Scene nodes have no stored sibling order, so a before/after drop of several
   just joins the target's parent group. Ctrl-copy and cross-scene drops still act on
   the dragged row only (copying several is step 5); the gizmo stays on the primary
   (step 7).
5. **[done 2026-12-17] Multi-root presets and clipboard** (format unchanged, v2; also copying several
   layers / nodes — Ctrl+C, Ctrl-drag, cross-scene drag) — the create / serialize
   requests take `rootIds: string[]` of one `rootKind` (`rootId` kept as an alias);
   serialize walks each root, drops roots nested under another selected root and keeps
   visual order; `exportedFrom.rootIds` is added as an optional field (older builds
   ignore it and already place several parentless entries). Instantiate returns the new
   root ids and gives sibling roots their own order keys. The clipboard carries such a
   preset unchanged. *Save preset from N selected*.

   *As built (2026-12-17, commits `4d02fc33`, `4a23e2e0`):* described in
   [presets.md](../modules/presets.md#several-roots-in-one-preset),
   [clipboard.md](../modules/clipboard.md),
   [frontend.md](../modules/frontend.md#multi-selection--storelistselectionts)
   (`elementRoots`), [compose.md](../modules/compose.md#selecting-several-layers) and
   [scene-graph.md](../modules/scene-graph.md#selecting-several-nodes). The requests
   accept `rootIds` beside `rootId` (shared schema: either is required); a single
   `compose_scene` root keeps the whole-scene path. Instantiate returns `rootIds` (every
   entry without a parent). The row menus get *Copy N nodes* / *Copy N layers*;
   Ctrl-drag and cross-scene drops of a selection transfer all of it and select the new
   roots. `clipboard.ts` needed no change.
6. **Duplicate** (Ctrl+D / menu) on the selection. **Done.**

   *As built (2026-12-17, commits `a962115d`, `bd741fce`; merged in `075400ca`):*
   `mesh/duplicateElements.ts` — `duplicateGroups` (pure) drops scenes, nested ids and
   composite parts, and groups the rest by scene, parent and (nodes) bone;
   `duplicateElements` runs one multi-root preset serialize + instantiate per group and
   selects the new roots. Entry points: Ctrl+D in the editor (through `elementRoots`),
   *Duplicate node* / *Duplicate N nodes* and *Duplicate layer* / *Duplicate N layers*
   in the row menus. Described in
   [scene-graph.md](../modules/scene-graph.md#selecting-several-nodes),
   [compose.md](../modules/compose.md#selecting-several-layers) and
   [frontend.md](../modules/frontend.md#multi-selection--storelistselectionts).
   Observed, not decided: a duplicate is not undone by Ctrl+Z (instantiate is a
   server-side REST write, as with paste), and new layers land where instantiate places
   sibling roots, not necessarily right after the original.
7. **Viewports and same-kind edits** (early wins, user 2026-12-17) — the shared
   gizmo in 3D and on the compose canvas; transforms and edits across several items of
   the same kind. **Done.**

   *As built (2026-12-17, commit `39b061e8` + an e2e commit; merged in `84e95347`):*
   - *3D.* `components/editor/multiTransform.ts` (pure three.js) — `selectionCentre`,
     `startMultiDrag` / `applyMultiDrag` (each node keeps its world transform relative to
     a pivot). `Viewport.tsx` `TransformGizmo` uses `MultiTransformGizmo` when several
     scene nodes including the primary are selected (gizmo on a pivot at the centre of
     the topmost selected nodes), else the old single gizmo. Mouse-up commits all nodes
     in one `meshBatch` = one undo step. Described in
     [scene-graph.md](../modules/scene-graph.md#selecting-several-nodes).
   - *Compose canvas.* Dragging a selected layer while several are selected moves the
     topmost selected layers by the same screen delta (`startDragMany` /
     `movedLayerPosition` in `composeLayerInteractions.ts`); locked layers stay; one undo
     step. A dashed group box surrounds the selection; resize / rotate handles stay on
     the primary — group resize / rotate is not built. Described in
     [compose.md](../modules/compose.md#selecting-several-layers).
   - *Same-kind edits.* New `mesh/sameKindEdits.ts`: an edit in the Properties panel is
     copied to the other selected items when they all share the primary's `kind` — only
     the leaf values that changed. Covers the compose layer panel's `commit` fields and
     the node transform. *Replaced in step 8* by `mesh/multiEdit.ts` and the
     multi-selection Properties panel (below); `sameKindEdits.ts` and `SelectionHeader`
     are gone.
   - *Proposals, not user decisions* (chosen by the implementing agent): a multi-layer
     drag does not snap; edits apply to all same-kind items automatically (Figma-style)
     rather than behind a toggle; a mixed-kind selection edits only the primary.
   - The 3D multi-gizmo drag has no e2e (WebGL); the compose group drag and edits are
     covered by `e2e/tests/cov-compose-group-edit.spec.ts`.
8. **Common-field editing, track clips, `select_entity` ids** — **Done.**

   **[decided]** (user, 2026-12-18): the Properties panel for several items shows basic
   props (position etc.) on top, then a list of kinds with counts ("3 Image · 4
   Alert"); clicking one opens the fields for that kind only, with "mixed" where values
   differ; with one kind it is open by default. **[decided]** (user, 2026-12-18): the
   per-kind fields reuse the existing panels (no per-kind field schemas); with several
   selected the name field and the behaviors / effects / clips / logic lists are hidden.
   **[decided]** (user, 2026-12-18): "track-clip multi-select" means both clips in the
   clip list and keyframes in the timeline.

   *As built (2026-12-18; merged in `980df0f1` and `12c9cbb0`):*
   - *MCP* (`1f270172`). `ui_select_entity` takes `ids` (one kind, `scene_node` or
     `compose_layer`; last is primary) besides `id`; the editor's `select_entity` UI
     action calls `setSelection` when `ids` has more than one. Not built: the assistant
     cannot read the selection (sessions do not report it). See
     [mcp-assistant.md](../modules/mcp-assistant.md).
   - *Track clips* (`e602e055`, e2e `e25e2170`). Selection kind `track_clip` for the
     clip list (only "Delete N clips"; no "Copy N clips", the clipboard holds one clip);
     keyframes multi-select in the timeline (local view state, group drag in time, Delete,
     Esc, Ctrl+A). See [track-clips.md](../modules/track-clips.md#selecting-several-clips-and-keyframes).
   - *Properties panel* (`566d8916`, `9ea43664`, `49af6caa`).
     `MultiSelectionProperties.tsx` + `mesh/multiEdit.ts` (replaces step 7's
     `sameKindEdits.ts`) + `mixedValues.tsx`. See
     [frontend.md](../modules/frontend.md#multi-selection--storelistselectionts).

9. **Further lists: presets, Looks, actions, logic graphs, behaviors / effects** — **Done.**

   **[decided]** (user, 2026-12-19, Q7): all of them — preset cards, Looks, behaviors /
   effects, logic graphs, actions. **[decided]** (user, 2026-12-19): one selection of
   behaviors (or of effects) can span several nodes; the clipboard holds several items
   (paste creates them all in one undo step); several preset cards can also be used
   (inserted) and exported (one file each); the missing Paste for behaviors / effects in
   the scene tree is fixed as part of this step.

   *Proposal (implementing agent, not decided by the user)*, following steps 1–8: a plain
   click keeps its current meaning (open the item; preset cards have none today and get
   selected); Ctrl/Shift select; the menu with several shows only actions that work on
   all; delete asks once. One selection kind per list (`preset`, `look`, `action`,
   `logic`, `behavior`, `camera_effect`); behaviors and effects are separate kinds.
   Order: presets → Looks → actions → logic graphs → behaviors / effects.
   - *Presets*: delete (project presets via REST, not undoable — theme presets are),
     Move to / Copy to, Add to theme, Use all, Export all; built-ins selectable but not
     deletable.
   - *Looks*: a new chip context menu — delete (the keep/switch question once for all
     used looks), move to theme, duplicate. Themes are not selectable.
   - *Actions*: a new row context menu — enable / disable, delete.
   - *Logic graphs* (tree and Graphs tab): enable / disable, copy, delete; action and
     behavior graphs are not deletable on their own.
   - *Behaviors / effects*: enable / disable, copy, remove.

   *As built (2026-12-19; merged in `0c0f3523`).* The proposal above was built as
   written. New `SelectionKind`s `preset`, `look`, `action`, `logic`, `behavior`,
   `camera_effect`. Most lists show "N selected" with a `HelpButton` to a
   `{#select-several}` anchor and handle Esc / Ctrl+A / Delete on their container; bulk
   writes are one `meshBatch` (one undo step) unless noted.
   - *Presets* (`0b348c3d`, `PresetLibrary.tsx`). Selection ids `<themeId>/<key>`
     (theme preset), the preset id (project), `builtin:<id>` (built-in; selectable,
     never deleted). Card menu (via `ThemeSections` `extraMenuItems` / `onItemMenu` /
     `menuCount`, plus its own `ContextMenu` for built-in cards): Use N (instantiated
     one after another over REST), Export N (one `.json` download each), Add to theme
     (project presets; theme asked once; one batch), Move to / Copy to, Delete N
     (confirm once; theme presets undoable, project presets deleted over REST and not
     undoable — the dialog says so). Dragging a selected card carries a `DND_PRESET`
     array of `PresetSource`. See [presets.md](../modules/presets.md#selecting-several-presets).
   - *Context menus* (`abd0e4fc`). `ContextMenu.tsx` clamps itself into the window
     (opens left / up near the edges); a pre-existing bug the longer bottom-dock menus
     hit.
   - *Looks* (`cb8f9139`, `LooksLibrary.tsx`). New chip menu: Duplicate N (into each
     look's theme, built-ins into the own theme; one batch), Move to theme, Delete N
     (confirm when unused, else the keep/switch chooser once). `removeLooksWithUses`
     takes `{ lookIds }` and does the keep/switch changes and the removal in one batch
     (also for a theme or a single look — previously two undo steps). Themes are not
     selectable. See [looks.md](../modules/looks.md#selecting-several-looks).
   - *Actions* (`c54426e0`, `ActionsPanel.tsx`). New row menu: Enable N / Disable N /
     Delete N (confirm once; each action removed with its graph; one batch). Rows carry
     `aria-selected` (multi) beside `aria-pressed` (open). See
     [actions.md](../modules/actions.md#selecting-several-actions).
   - *Logic graphs and the clipboard* (`ffa47a57`). `hooks/useLogicSelection.ts`,
     shared by `LogicSection` (tree) and `LogicListPanel` (Graphs tab); only graphs
     owned by a scene node, compose layer or the project are selectable. Menu Copy N /
     Enable N / Disable N / Delete N. The clipboard holds several items
     (`ClipboardContent`, a `{ kind: 'many', items }` wrapper — an implementation
     choice by the agent; the user decided only that the clipboard holds several);
     every graph paste site goes through `mesh/logicWrites.commitLogicPaste` (one
     batch). See [project-graphs.md](../modules/project-graphs.md#selecting-several-logic-graphs)
     and [clipboard.md](../modules/clipboard.md#several-items).
   - *Behaviors / effects* (`7faaa158`). `hooks/useComponentSelection.ts` (kinds
     `behavior`, `camera_effect`; spans nodes, per the user's decision) in
     `BehaviorsSection` / `CameraEffectsSection`: Copy N / Enable N / Disable N /
     Remove N (confirm only for several, as a single remove never asked).
     `pasteBehaviors` / `pasteEffects` (one batch; effects skip kinds the camera has
     and duplicates). Paste fix (user decision): the tree's "+ Add…" menu
     (`MergedSections`) offers "Paste behavior(s)" / "Paste effect(s)". See
     [scene-graph.md](../modules/scene-graph.md#selecting-several-behaviors-or-effects).
   - *Follow-up fixes* (`9c9d9097`, merged into `dev` as `7e8fac64`; the user asked for
     the three items first recorded here as "observed, not fixed", 2026-12-19):
     behavior / effect rows are focusable (`tabIndex -1`) and
     `useComponentSelection.onRowKeyDown` handles Delete / Backspace (removes the row's
     item, or the selection it is in — several ask once — and stops propagation so the
     editor's document-level Delete in `pages/Editor.tsx` does not delete the node) and
     Esc (clears the selection); the Graphs tab (`LogicListPanel`) shows "N selected"
     (`role=status`) with a `HelpButton` to `logic.md` `{#select-several}` (string
     `sceneGraph` `logic.selectSeveral`); `sceneGraph` `behaviors.ctxCopy` /
     `ctxRemove` / `pasteTitle` (en) say "behavior" instead of "component". e2e
     `cov-behavior-multiselect` / `cov-logic-multiselect` cover them; help `scene.md`
     `{#select-components}` mentions the keys.
   - *Verification:* frontend 1066 tests pass; 98 related e2e specs pass.

## Files in scope

- `packages/frontend/src/store/editorStore.ts` — slice and setters.
- New `packages/frontend/src/hooks/useListSelection.ts`.
- `components/editor/AssetManager.tsx`, `ThemeSections.tsx`, `dnd.ts`,
  `mesh/themeAssets.ts`.
- `components/editor/ComposeTree.tsx`, `ComposeLayerStack.tsx`, `SceneGraph.tsx`,
  `hooks/useDeleteElement.ts`, `pages/Editor.tsx`, `PropertiesPanel.tsx` (header),
  `PresetLibrary.tsx`, `clipboard.ts`.
- `packages/shared/src/schema.ts`, `types.ts`, `looks.ts`;
  `packages/backend/src/routes/presets.ts`, `presets/serialize.ts`,
  `presets/deserialize.ts`.
- i18n (en/de) and help pages for new menu entries and shortcuts.

## Out of scope (proposal)

- Signal-graph canvas selection (React Flow already does it).
- Marquee selection in trees or viewports.
- Sharing selection with multiplayer peers.

## Acceptance

- `pnpm lint`, `pnpm test`; unit tests for the helper.
- e2e: existing selection specs unchanged; new specs — Ctrl-click two files, drag to a
  theme section, both owned; Shift-range in the compose tree, Delete, Ctrl+Z restores all
  in one step; preset from two nodes instantiates as two sibling roots.
- `node e2e/scripts/controls.mjs check`, bless new handles.

## Open questions

Answered 2026-12-17 (see Constraints; Q1 and Q3 revised the same day — no mixing of
3D and 2D, presets keep their format): Q1, Q2, Q3, Q4, Q5 (Ctrl/⌘ to add, Shift for a
range; viewports show the selection with one shared gizmo), Q6, Q8; Q6 extended 2026-12-18 by the step 8 panel decisions. **Q7** answered 2026-12-19 (step 9). Original questions:

- **Q1 Scope of a selection.** One selection for the whole app (selecting files clears
  the scene/compose selection) or one per list? If app-wide, may it mix kinds (scene
  nodes and compose layers in one preset)?
- **Q2 Click on a selected scene row.** Keep "click again deselects", or the common
  convention (click keeps it; Ctrl-click / Esc deselect)?
- **Q3 Multi-root preset format.** v2 with several parentless entries, or a new
  `vspark.preset.v3` with explicit `rootIds`? Show such presets differently ("3
  elements")?
- **Q4 Undo and selection.** Should undo/redo restore the selection?
- **Q5 Viewports.** Show a multi-selection in 3D and on the compose canvas? Ctrl/⌘-click
  there (Shift is taken)? A gizmo for several nodes?
- **Q6 Properties.** Is "primary + N selected" enough at first, or is common-field
  editing needed early?
- **Q7 Which other lists**, in what order after assets / compose / scene: preset cards,
  Looks, track clips, behaviors/effects, logic graphs, actions?
- **Q8 Copying files.** N separate, non-undoable copies acceptable, or a batch copy
  command?
