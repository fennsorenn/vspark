# Plan: UX layout (B bundles) — the approved mockup boards, built

> **Status:** design-only — produced 2026-12-28 by an analysis workflow that mapped
> the nine mockup boards (artifact `2333f0ac-…`, local copy
> `~/projects/vspark-wt/ux-layout-mockups/`, per-item data in `board-items.json`
> there) onto dev @ 96c3286b.
>
> **Implemented 2026-12-28** on `feature/ux-b-integration` (all bundles), merged
> into `dev` as `25539b47`; open questions in
> [ux-layout-b-open-questions.md](ux-layout-b-open-questions.md).
>
> **Decided (user, 2026-12-28):** every recommendation in section 3 is accepted
> as written. Follow-ups the user asked to be reminded of once the B bundles are
> done: the "on air" indicator in the Output popover (decision 23, option b), and
> refining the bone picker (decision 7's zoomed finger view and the rest of the
> picker polish).


I spot-checked the places where boards overlap. Everything below holds on dev:
- **No shared building blocks yet.** There is no shared floating-window, switch or section-header component. Every window drags in its own way.
- **ContextMenu** is at `components/editor/ContextMenu.tsx` and 10 files use it.
- **Language picker** is still in the top bar (`TopBar.tsx:343`).
- **SettingsTab** has no `general` entry yet (`editorStore.ts:128`).
- **Sharing hook:** `useShareWithItem` lives inside `SceneGraph.tsx:358`.
- **Escape stack:** `overlayOpen()` (`useEscapeKey.ts:52`) makes the compose view ignore keys (`composeKeys.ts:37`).
- **File sizes:** `PropertiesPanel.tsx` is 11,430 lines, `SceneGraph.tsx` 3,722, `AssetManager.tsx` 2,265, `ComposeTree.tsx` 1,447.

Some items appear on two boards. Each is planned once:
- MAIN-7 and WIN-9: General tab.
- MAIN-2 and WIN-10: rename to Multiplayer.
- MAIN-12 and TREE-2/COMP-3: viewer links.
- MAIN-13 and COMP-1: Add to OBS.
- TREE-16 and COMP-8: the compose layer menu.
- PROP-9, LOOKS-10 and WIN-1: floating windows.

---

## 1. Bundles, order and parallel work

Rules that apply to every bundle:
- All UI text in en and de.
- A HelpButton plus help prose for new concepts.
- `vs-` handles on new controls, then `controls.mjs bless`.
- No new REST routes. Controls bind to mesh document fields, with no local copies.

### Order (dependencies first, then value)

| # | Bundle | Items | Size | Depends on |
|---|---|---|---|---|
| B1 | Shared UI building blocks | groundwork for PROP-1, TREE-4, HOME-1/2, TREE-5, DOCK-5/7, MAIN-8, WIN-12 | 1 d | – |
| B2 | One floating window | WIN-1…7 | 2–3 d | B1; decisions D1–D3 |
| B3 | Top bar + Settings | MAIN-1, 2/WIN-10, 3, 7/WIN-9, 8, 9, 10, 16-cosmetic, WIN-8 | 2–3 d | B1 |
| B3b | Media capture indicator | MAIN-4, 5, 6 | 1–2 d | B2 (MediaInputWindow), B3 (TopBar) |
| B4 | Multiplayer window | WIN-11…15 | 2–3 d | B2, B3 (rename) |
| B5 | Output / OBS popover | MAIN-11…14 | 2–3 d | B3, D-OBS |
| B6 | Home page | HOME-1, 2, 4, 5 | 1–2 d | B1 |
| B6b | Duplicate project (backend) | HOME-3 | 1–2 d | B6, D50 |
| B7 | Stage tree rows | TREE-1…6 | 2–3 d | B1 |
| B8 | Compose tree rows | TREE-12…17 | 2 d | B1 |
| B9 | Compose canvas toolbar + view | COMP-1, 2, 3, 4, 5, 6, 7 | 3 d | – |
| B10 | Compose layer menu | COMP-8, 9, 10, 11 | 2 d | B8, B9 |
| B11 | Dock tab bar + Upload | DOCK-1…5 | 2–3 d | B1 |
| B12 | Dock cards + Create tiles + empty tabs | DOCK-6…9 | 2 d | B11 |
| B13 | Properties: section headers + avatar regroup | PROP-1, 2, 3, 4, 6, 7, 8, 10, 15 | 3 d (+1 for the extraction refactor) | B1 |
| B14 | Properties: behavior panel | PROP-11, 12, (13, 14) | 2 d | B13 |
| B15 | Materials window | PROP-9 (+ PROP-5) | 2–3 d | B2, B13 |
| B16 | Logic canvas: header, cards, legend, palette | LOGIC-1, 2, 5, 7, 10, 11, (3, 4) | 3 d | – |
| B17 | Logic plain labels | LOGIC-6 | 3–5 d (writing labels) | D41 |
| B18 | Logic node inspector + Compact | LOGIC-9, (8) | 2–3 d | B16; B13 merged (PropertiesPanel) |
| B19 | Looks editor: trail + folding | LOOKS-1, 2, 3, 4, 5, 7, 13 | 3 d | B1 |
| B20 | Colour sets: strip, New…, usage | LOOKS-8, 9, 12 (+6) | 2 d | B19 |
| B21 | Formula window + restyling diagram | LOOKS-10, 11 | 2 d | B2, B19 |
| B22 | Getting-started card | MAIN-15 | 2 d | B5 (OBS step), D15 |
| B23 | Bone workflow | TREE-7, 8, 9, (10) | 3–5 d | B7, B13; decisions 6–12 |
| B24 | Later and larger | COMP-12 (Group), COMP-13 (3D glow) | 2–3 d each | B10; decisions |

### Files several bundles touch

| File | Bundles | Recommendation |
|---|---|---|
| `PropertiesPanel.tsx` | B13, B14, B15, B18 (graphs branch ~7613), B23 (TREE-9), B9 (COMP-1 option b, compose branch ~7589) | Run B13→B14→B15 one after another. B18, B23 and B9 touch separate small branches and can rebase. B13 should first move the avatar sections into their own files; that makes every later rebase cheap. |
| `SceneGraph.tsx` | B7, B23, B4 (WIN-15 lifts `useShareWithItem` out of :352-494) | B7 then B23, one after another. Do B4's lift as a pure-move commit first, or after B7. |
| `ComposeTree.tsx` | B8, B10, B9 (COMP-3 tree ↗) | B8 → B10, one after another. |
| `ComposeEventCapture.tsx` / `ComposeView.tsx` | B9 (wheel/pan/hover), B10 (right-click) | B9 → B10. |
| `TopBar.tsx` | B3, B3b, B5 | One after another. |
| `MediaInputWindow.tsx` | B2, B3b | One after another. |
| `ConnectionsWindow.tsx` | B2, B4 | One after another. |
| `AssetManager.tsx` | B11, B12 | One after another. |
| `AddToObsSection.tsx` | B5, B9 (COMP-1) | Lift a `useAddToObs` hook out once, in whichever bundle merges first. |
| `LookEditorPanel.tsx` | B19, B20, B21 | One after another. |
| `editorStore.ts`, i18n JSON, help md, `e2e` controls manifest | almost all | Changes only add lines and are easy to merge. Re-run `controls.mjs bless` after every rebase rather than hand-merging the manifest. |

### Lanes that can run as parallel worktrees

1. **Lane A, frame:** B1 → B2 → B3 → B3b → B4 → B5 → B22.
2. **Lane B, trees:** B7 → B8 → B23.
3. **Lane C, compose:** B9 → B10 → B24.
4. **Lane D, dock:** B11 → B12.
5. **Lane E, properties:** B13 → B14 → B15 (B15 waits for B2).
6. **Lane F, logic:** B16 → B17 → B18 (B18 after B13).
7. **Lane G, looks:** B19 → B20 → B21 (B21 after B2).
8. **Lane H:** B6 → B6b. Independent; a good warm-up.

B1 has to merge before lanes A, B, D, E, G and H start. It is small.

Suggested value order if only 2–3 lanes run at once: B1 → (B13 ∥ B7 ∥ B11) → (B3 ∥ B16 ∥ B19) → B2 → the rest.

---

## 2. Bundle details

### B1 Shared UI building blocks
- **What the user sees:** nothing new yet. This bundle is the groundwork.
- **Build:**
  - `components/Switch.tsx`: a native checkbox with `role=switch`, so controlled-checkbox tests keep working.
  - `components/FoldHeader.tsx`: a `<button aria-expanded>`, a caret, slots for help, an action and a count, remembered state via `useFold`. Generalised from `CollapsibleSection` (`PropertiesPanel.tsx:474`).
  - `components/MenuButton.tsx`: opens ContextMenu anchored to the button's rect. Move ContextMenu to `components/` with a re-export.
- **Tests:** Vitest for all three (keyboard, aria, fold persistence).
- **Risk:** low.

### B2 One floating window (WIN-1…7)
- **What the user sees:** every floating window (Connections, Media Inputs, Help, Assistant, Learned preview, and Face calibration if D3 says so) has the same title bar: title, optional − collapse, optional ↗ pop-out, ?, and ✕ labelled "Close (Esc)". Escape closes it. Windows stay on screen and reopen where they were left.
- **Files:**
  - new `components/FloatingWindow.tsx`
  - `useEscapeKey.ts`, `composeKeys.ts`
  - the six window files
  - `common.json` / `media.json`, and `behaviors.md` (Media help)
- **Keep:** the Media status badges, the Assistant ⟲ clear button, and Help's resize grip and pop-out.
- **Tests:**
  - Vitest for FloatingWindow: clamping, persistence, Escape order.
  - A cov spec with `vs-window-close/-collapse/-popout/-resize` plus per-window handles (`vs-connections-close`, `vs-media-close`, …).
- **Risks:**
  - The Escape stack versus the compose keys (D1).
  - A remembered position on a smaller screen has to be clamped.
  - Face calibration runs in its own React root (D3).

### B3 Top bar + Settings (MAIN-1, 2, 3, 7, 8, 9, 10, WIN-8, 9, 10)
- **What the user sees:**
  - Media becomes a split button (the new-tab arrow joins it).
  - The bar is reordered and undo/redo get SVG icons.
  - "Multiplayer" gets a people icon and a green tint while someone is connected.
  - Server status comes from the mesh link ("Server online" / "Server offline · reconnecting…"); TopBar's own WebSocket goes away.
  - The project name in the top bar can be renamed in place (EditableName + `updateProject`, read from `useProjectDoc`).
  - The language picker moves to a new Settings › General tab.
  - The top-right ? becomes a help menu that also holds the undo help.
  - The keyboard help grows into "Keyboard and mouse".
  - Settings gets the shared title bar style and the "Updating…" pill.
- **Files:**
  - `TopBar.tsx`, `SettingsWindow.tsx`, new `GeneralPanel.tsx`, `LanguageSwitcher.tsx`
  - `editorStore.ts`, new `mesh/useServerLinkUp.ts`
  - `topbar.json` / `connections.json` en+de
  - `overview.md` / `multiplayer.md` en+de, the vocabulary table in `dev-notes/modules/i18n-help.md`
  - `backend/src/mcp/tools.ts` (description text; enum only if D11)
- **Tests:**
  - Vitest for `useServerLinkUp` with a fake peer.
  - Vitest for the TopBar rename.
  - Update `e2e/tests/editor-i18n-help.spec.ts:32` to open Settings › General.
  - A cov spec for `vs-topbar-project-name(-input)`, `vs-settings-language`, `vs-settings-tab-general`, `vs-topbar-help-*`.
  - Keep `vs-topbar-media-newtab` and `vs-topbar-connections`.
- **Risks:**
  - The stale-tab overlay would show "reconnecting" forever.
  - F2 in the editor versus the top-bar rename.

### B3b Media capture indicator (MAIN-4, 5, 6)
- **What the user sees:**
  - A red dot on Media while the mic or camera runs.
  - A Media popover with Show/Hide window and Stop all.
  - Media is hidden when the project has no lip-sync or camera-tracking behavior.
- **Build:** move `lipsyncActive` / `trackingActive` (`MediaInputWindow.tsx:275, 282`) into editorStore UI state, plus a stop-request action.
- **Tests:**
  - Store Vitest.
  - A cov spec for `vs-topbar-media-popover-window`, `vs-topbar-media-stop-all`.
- **Risk:** capture running on the standalone `/media-input` tab is not reflected in the editor.

### B4 Multiplayer window (WIN-11…15)
- **What the user sees:**
  - A plain status line plus a Share… button.
  - Mesh and rendezvous details under a folded Advanced section.
  - Section headers are buttons.
  - "Pair with someone" opens automatically when there are no contacts, shows the instruction line, uses CopyButton, and confirms with "✓ Paired with X".
  - One Contacts list (online + offline).
  - A collapsible "Shared by you".
- **Files:**
  - `ConnectionsWindow.tsx`
  - new `editor/useShareWith.ts`, lifted from `SceneGraph.tsx:352-494`
  - `connections.json`, `multiplayer.md` en+de
  - Merge `#connected` into `#contacts`; keep the old anchor as an alias.
- **Tests:**
  - A cov spec for `vs-connections-section-*`, `vs-contact-connect/-disconnect/-unpair`, `vs-connections-share`.
  - Update the multiplayer e2e specs.
- **Risk:** sharing still uses the existing REST calls (existing debt; no new routes).

### B5 Output / OBS (MAIN-11…14)
- **What the user sees:** an Output button showing the OBS state. Its popover has an OBS status row (with a link to the connection settings), a row per compose scene and per camera with Copy link, and Add to OBS per compose scene. Optionally it also shows which scene is on air and the OBS version.
- **Files:**
  - `TopBar.tsx`, new `OutputPopover.tsx`
  - `AddToObsSection.tsx` (lift `useAddToObs`)
  - `obs.md` en+de
  - MAIN-14 only: backend `obs/ws_manager.ts`, `onAir.ts`, `mesh/status.ts`, plus a backend test
- **Tests:** a cov spec for `vs-topbar-output`, `vs-output-copy-link`, `vs-output-add-to-obs`, `vs-output-obs-connection`.
- **Risk:** the board does not define what the button and popover look like when there is no OBS connection or it is down (D16).

### B6 Home (HOME-1, 2, 4, 5)
- **What the user sees:**
  - The Active checkbox becomes a switch with a fixed label and a state note.
  - A ⋯ menu per card (Rename…, Edit description…, Duplicate, Delete project…); the card row keeps only Open and Export….
  - An empty Home shows "Create your first project" with New, Import and a guide link.
  - "New project" in sentence case.
- **Files:**
  - `Home.tsx`
  - `ProjectArchive.tsx` (label/className props on ImportProjectButton)
  - `home.json`, `overview.md` en+de
- **Tests:**
  - Update `projects.activation.test.tsx` (the "Inactive" text assertion).
  - `cov-project-activation.spec.ts`.
  - New handles `vs-project-menu(-rename/-description/-duplicate/-delete)`, `vs-empty-new-project/-import/-guide`.
- **Risk:** low.

### B6b Duplicate project (HOME-3)
- **Build:** a backend `duplicate` action on the existing project-archive mesh command (export to a temp file, then `importArchive`). Frontend menu item with busy and error feedback.
- **Tests:** a backend Vitest for `runCommand('duplicate')`, plus an e2e test.
- **Risk:** large projects take time, so it needs progress feedback.

### B7 Stage tree rows (TREE-1…6)
- **What the user sees:**
  - One-line rows. Eye and trash show on hover, focus or selection (done in CSS, not React hover state).
  - Camera ✦/↗ stay visible only while on, otherwise they appear on hover.
  - A "⚙ N" pill replaces the gear.
  - Real switches on behaviors and effects.
  - Scene delete moves into a ⋯ menu.
  - The scene "+" behaves as D27 decides.
- **Keep on the one line:** the load-error triangle, the composite tag, the antenna, the chain badge, and the drop indicators.
- **Files:**
  - `SceneGraph.tsx`
  - `sceneGraph.json` en+de (also fix the wrong German tooltip "Verhalten anzeigen")
  - `camera-effects.md` en+de
- **Tests:**
  - e2e specs that click `vs-node-visibility`, `vs-node-delete`, `vs-scene-delete` must hover first.
  - New handles `vs-behavior-enable`, `vs-effect-enable`, `vs-scene-more`; bless.
- **Risk:** keyboard-only and touch users need focus or selection to reveal the buttons.

### B8 Compose tree rows (TREE-12…17)
- **What the user sees:**
  - Lock, hide and trash appear on hover; the 3D lock and the frame marker stay visible.
  - A second line shows the layer kind.
  - Groups can fold (`vs-layer-collapse`; Shift-range selection and Ctrl+A skip folded children; dropping onto a folded group unfolds it).
  - Clips and logic become links on the selected row (only if D35 says yes, and only once Properties hosts those sections).
  - Compose-scene × moves into ⋯.
  - The ? sits next to the "Compose scenes" title.
- **Files:**
  - `ComposeTree.tsx`
  - `ComposeLayerProperties.tsx` (only if D35: host ClipsSection / LogicSection)
  - `compose.json` en+de
- **Tests:** e2e hover-first for `vs-layer-lock` / `vs-layer-visibility` / `vs-compose-scene-delete`; bless.

### B9 Compose canvas toolbar (COMP-1…7)
- **What the user sees:**
  - Scene settings and Add to OBS in the toolbar; the resolution becomes a button.
  - Labelled Snap and "Attach to bone" toggles.
  - "↗ Viewer" in the toolbar.
  - Zoom −/%/+/Fit, plus Alt+wheel and Space+drag if D38 says yes.
  - Locked layers draw with no selection frame or handles.
  - A hover outline and a move cursor.
- **Files:**
  - `ComposeView.tsx`, `ComposeSelectionOverlay.tsx`, `ComposeEventCapture.tsx`, `composeHitTest.ts`
  - `PropertiesPanel.tsx` (COMP-1 option b only)
  - `compose.json` en+de: fix the out-of-date `view.snapOn` text
  - `compose.md` en+de: magnet/bone wording, locked layers, zoom
- **Tests:**
  - Vitest for the zoom/scale maths.
  - A cov spec for `vs-compose-zoom-in/-out/-fit`, `vs-compose-scene-settings`, `vs-compose-toolbar-add-to-obs`, `vs-compose-open-viewer`.
  - Re-check drops, click cycling and arrow nudge under zoom.
- **Risk:** every hit-test and drag conversion has to use the fit × zoom scale. This is the biggest regression area.

### B10 Compose layer menu (COMP-8…11)
- **What the user sees:** right-clicking the canvas opens the same menu as the layer's tree row (one shared builder in `composeLayerMenu.ts`, Arrange kept). Optional entries, each needing a yes: Lock / Lock 3D / Hide, Rename… F2 (in-place rename via renameStore), Bring to front / Send to back.
- **Files:**
  - `ComposeTree.tsx` (lift the LayerRow handlers out)
  - `ComposeEventCapture.tsx`
  - `ComposeLayerProperties.tsx` (lift the re-key helper out)
  - `Editor.tsx` (F2)
  - `composeKeys.ts`
- **Tests:** keep the existing tree-menu and Send-to-3D cov specs passing; a new cov spec for the canvas menu.

### B11 Dock tab bar (DOCK-1…5)
- **What the user sees:**
  - Grouped, labelled tabs, driven by a data list.
  - On Compose, 3D-only tabs are hidden and Create is called "Layers" (the stored tab is not overwritten).
  - One clear active-tab style, with a dot for "fits the selection".
  - Search and ? always in the same place.
  - One Upload split button: Files… / Upload Live2D / Live2D Zip.
- **Files:** `AssetManager.tsx`, `editorStore.ts`, `assets.json` en+de, `assets.md` / `scene.md` en+de.
- **Tests:**
  - Remove `vs-upload-model/-animation/-image/-video/-audio`; add `vs-upload`, `vs-upload-menu`, `vs-upload-files`; keep `vs-upload-live2d(-zip)`.
  - Update `cov-assetmanager.spec.ts`; bless.
  - Vitest for the tab-set selection.
- **Risk:** width, especially in German; needs a scroll or wrap rule. Ship DOCK-5 together with DOCK-2, or Live2D upload becomes unreachable on Compose.

### B12 Dock cards (DOCK-6…9)
- **What the user sees:**
  - "Add to 3D scene" / "Add to Compose scene".
  - Secondary actions move into a ⋯ menu.
  - Create tiles get help inside the tile and the composite tag on its own line (the tile becomes a div holding two buttons).
  - Empty file tabs become drop areas with Upload… and "Where do I get a model?".
- **Files:**
  - `AssetManager.tsx`
  - `ThemeSections.tsx` (expose a way to open the menu from a button)
  - `CreatePalette.tsx`, `CompositeTag.tsx`
  - `avatar.md` `{#get-a-model}` en+de
- **Tests:** `vs-asset-more`, `vs-empty-upload`, `vs-empty-help-link`; specs that click `vs-asset-apply-*` / `vs-asset-delete` must open ⋯ first.

### B13 Properties: section headers + avatar regroup (PROP-1…4, 6, 7, 8, 10, 15)
- **What the user sees:**
  - Every section uses the accessible FoldHeader, which remembers its state.
  - The avatar panel is reordered into Model / Animation / Transform / Tracking / Face / Materials / Advanced.
  - The name row shows the kind icon and a ?.
  - A File row under Model.
  - Unit labels such as "(s)" and "(°)".
  - A "Switching" sub-group in Animation.
  - Motion filter and tracking mix are joined under Tracking.
  - Expressions show the first few plus "N more…".
  - Forearm twist and debug go under Advanced.
  - A 104 px label column.
- **Files:**
  - `PropertiesPanel.tsx`: move each avatar section into `properties/avatar/*.tsx` first
  - `TrackingMix.tsx`, `EyeRangeSettings.tsx`
  - `numericInputs.tsx` (opt-in VecInput variant)
  - `properties.json`, `avatar.md` en+de
- **Tests:**
  - e2e specs for `vs-pose-filter-advanced`, `vs-mix-open`, `vs-base-anim-url` open the section first (or those sections default to open).
  - Vitest for FoldHeader in the panel.
- **Risks:**
  - In multi-select embedded mode, Opacity and Shadows must stay visible.
  - Renaming fold keys resets what users had remembered.

### B14 Behavior panel (PROP-11, 12, 13?, 14?)
- **What the user sees:** selecting a behavior replaces the panel. A "← <node>" breadcrumb goes back to the owner (via `behavior.nodeId`). One header component with a per-kind help map. The VMC panel is re-laid out, with folding Gaze / Face mappers / Calibration. Optionally an On pill, a status line and a Behaviors list (decisions 60–62).
- **Tests:** a cov spec for the back link; check that tree Delete/Esc on behavior rows still works.

### B15 Materials window (PROP-9, PROP-5)
- **What the user sees:** the panel shows a short list of materials plus "Edit materials…", which opens a FloatingWindow with every current material control. Optionally an empty-model drop area.
- **Risk:** the MixedValues context does not reach a portal, so multi-select editing must be checked. The window must close when the node or selection changes.

### B16 Logic canvas (LOGIC-1, 2, 3, 4, 5, 7, 10, 11)
- **What the user sees:**
  - A graph header: name renamed in place, owner, On/Off; for behavior graphs also the badges, Reset graph and Read-only.
  - A start prompt on an empty graph, and click-to-place if D43.
  - Port rows with the field on the same row and "← source" once wired; the wire labels go away.
  - A cleaner card header with translated timing text.
  - A legend.
  - Fixed-size palette cards.
- **Files:**
  - new `LogicGraphHeader.tsx`, `GraphLegend.tsx`
  - `SignalGraphCanvas.tsx`, `SignalNodeCard.tsx`, `FlashEdge.tsx`, `GraphWireProperties.tsx`, `NodePalette.tsx`, `BehaviorGraphBar.tsx`
  - `signalGraph.json`, `logic.md` en+de
- **Also fix:** inline fields ignore read-only today.
- **Tests:** cov handles `vs-logic-header-*`, `vs-logic-start-trigger`, `vs-palette-card`; Vitest for the header's graph→behavior mapping.
- **Risk:** give the header its own rename key, or two rename inputs open at once.

### B17 Plain port and setting names (LOGIC-6)
- Built per D41, with a fallback that humanizes the id.
- **Risk:** a large translation surface.

### B18 Node inspector + Compact (LOGIC-9, LOGIC-8)
- **Build:** move the field editors into `nodeInputs.tsx`, shared by card and inspector. One node-config write that patches only `nodeConfig.<node>.<port>`; this also fixes today's whole-config rewrite for behavior graphs. Make `kindMeta` reachable from Properties. Compact mode is a local view preference.

### B19 Looks editor (LOOKS-1, 2, 3, 4, 5, 7, 13)
- **What the user sees:**
  - "Edit look" next to each look chooser.
  - A trail header (← / element › look › theme › set / Esc / ×); `lookEditing` becomes an origin plus a trail.
  - "Edit ›" links to the theme and colour set.
  - Foldable Values / Frame / Colours / Edit variables / Code.
  - Standard colours show 9 with "6 more" folded, and own values are split out.
  - Foldable groups under Defaults.
  - The single-colours count stays visible when open.
- **Keep:** the frame preview, the built-in read-only state, and the header HelpButtons.
- **Tests:** the Escape-stack order; `PresetLibrary` / `AssetManager` read the current trail entry.

### B20 Colour sets (LOOKS-8, 9, 12, 6)
- **What the user sees:** strip previews of each set, "now <set>" for Inherited, "+ New colour set…" (created and assigned in one undo step), usage counts that include pick-refs. Plus the U111 outcome.

### B21 Formula window + diagram (LOOKS-10, 11)
- A FloatingWindow with before/after swatches. The window cancels if its row unmounts.
- The "How restyling works" diagram is checked against the colour order in `shared/looks.ts:722-735`.

### B22 Getting-started card (MAIN-15)
- A new `GettingStartedCard.tsx` in `Editor.tsx`. Step states come from mesh hooks. Add the OBS step to `overview.md#first-session`.
- **Risk:** the card must not block clicks on the viewport or gizmos.

### B23 Bone workflow (TREE-7…10)
- **Build:** new `BoneBodyMap.tsx`; attachments listed as "· on Head"; an "Attached to" field in Properties.
- **Keep:** paste onto bone, bone hover → viewport highlight, Ctrl-drop copy.
- Rewrite `scene.md#attach-bone`, keeping the anchor.
- **Gated on decisions 6–12.**

---

## 3. Decisions

**Gating** means the answer is needed before that bundle starts.

**Open comment threads**
1. **Full Properties (gating B13).** I checked every avatar-panel control against the board. All of them are placed, apart from the gaps listed in section 4, which I keep. Do you accept the board as complete on that basis? Recommend: yes.
2. **Looks overrides (gating B19).** The final board keeps today's per-element overrides unchanged (source icons, paler inherited rows, Edit code, Save as look, single colours). Is that acceptable? Recommend: yes.
3. **Formula colours (gating B21).** Formula rows stay everywhere, and the formula editor moves into a window. OK? Recommend: yes.
4. **Compact logic (B18).** (a) Build Detailed/Compact, where only the selected node shows everything; (b) don't build it. If (a): store the mode as a local view preference, or per graph in the document? Recommend: (a), local preference, built after B16.
5. **Tree row buttons (gating B7/B8).** Every compose row shows lock/hide/delete on hover, focus or selection. When idle, a locked layer shows a grey lock and a hidden layer a red eye; the 3D lock stays visible. Stage rows follow the same rule. Confirm? Recommend: yes, revealed by CSS including keyboard focus and multi-selection.

**Bone workflow (open thread, gating B23)**
6. **Approach.** (a) Body-map drop target and the "· on Head" list, removing bone rows; (b) keep bone rows. Recommend: (a), shipped in the same bundle as the body map and "Attached to".
7. **Fingers.** (a) A zoomed finger view when hovering a hand; (b) only "Type a bone…" search. Recommend: (b) first, (a) later.
    - **Shipped** (2026-12-29, branch `feature/bone-picker-skeletons`, merged into `dev`): (a) was built after (b), as detail views of each hand (and the head) in the body map, opened by holding a drag on the dot or by its magnifier button, with a back arrow. See [scene-graph.md § Body map](../modules/scene-graph.md#body-map-bonebodymaptsx-b23).
8. **Search during a drag.** HTML drag blocks typing. (a) The map stays open after a drop on the row so you can search or click; (b) search only in the Properties "Attached to" picker. Recommend: (b).
9. **Paste onto a bone.** Once bone rows are gone, put it in the avatar right-click menu as "Paste onto bone…", which opens the map? Recommend: yes.
10. **3D-view drop.** (a) Skip; (b) only add hover highlighting to the existing Compose attach-on-drop; (c) a full drop from tree rows onto the viewport. Recommend: (b).
11. **Re-attaching from Properties.** Keep the world placement (no jump) or keep the local transform? Recommend: keep the world placement.
12. **Attached row icon.** Keep the kind icon and put the chain only in the note, or replace the icon with the chain? Recommend: keep the kind icon.

**Top bar / Settings**
13. **Multiplayer name (yellow).** (a) Rename the window and the button everywhere (help, vocabulary table, German term such as "Mehrspieler"); (b) only the button; (c) keep "Connections". Recommend: (a). One name per concept.
14. **Settings default tab.** Open on General or stay on Accounts? Recommend: Accounts (no change).
15. **Assistant and the General tab.** Add `general` to the assistant's `ui_open_window`? Recommend: no.
16. **Multiplayer tint.** When the window is open and someone is connected, does the blue "open" tint or the green "connected" tint win? Recommend: green border with the blue fill.
17. **Media popover trigger.** (a) Always open the popover; (b) open it only while the mic or camera runs, otherwise toggle the window as today; (c) only from the dot or a chevron. Recommend: (b).
18. **Media hide rule edge cases.** Keep Media visible while capture still runs after the last behavior is deleted? Count disabled behaviors? Recommend: keep it visible while capturing; count enabled behaviors only.
19. **Media ✕.** Does ✕ only hide the window, or also stop capture? Recommend: hide only; the red dot (B3b) shows capture is still running.
20. **Help menu targets.** "Help for this screen" follows the active left dock tab. "Getting started" opens `overview#first-session`. "All help pages" opens the `/docs` route in a new tab. OK? Recommend: yes.
21. **Keyboard help.** Extend `overview#keyboard` into "Keyboard and mouse", keeping the anchor, or add a new `keyboard.md`? Recommend: extend.

**Output / OBS**
22. **Output button states.** What does it show with no connection and with OBS down? Recommend: plain "Output" when none; amber "Output · OBS offline" when down.
23. **On air and OBS version.** (a) Both; (b) on air only; (c) neither (removes the backend work). Recommend: (c) now, (b) as a follow-up.
24. **Add to OBS in the popover.** (a) Always adds to OBS's current scene; (b) a small inline target choice; (c) jump to Properties. Recommend: (a), with the full choice kept in Properties.
25. **Viewer links.** Keep the existing tree ↗ links? Add "Open" next to "Copy link"? Recommend: keep both, add Open.

**Getting started (B22)**
26. **Card behaviour.** Where is "Hide" remembered: localStorage per project (recommend), or the project doc? When is step 4 done: an OBS connection is connected (recommend)? What does "Show me" do: highlight the control plus open the help anchor (recommend)? Which projects show the card: new projects only (recommend)?

**Trees**
27. **Scene "+".** The board contradicts itself. (a) Keep today's routing to the palette; (b) an in-place kind menu on Stage; (c) on both trees. Recommend: (a).
28. **⚙ pill count.** Behaviors only, behaviors + effects, or everything? Recommend: behaviors + effects.
29. **⚙ pill at N = 0.** The board shows none, which leaves "+ Add…" unreachable. (a) A dim "⚙ 0" always; (b) show it on hover or selection only. Recommend: (b).
30. **Scene ⋯ contents.** Only Delete, or the full right-click menu? Applies to Stage and Compose. Recommend: only Delete (plus "Remove" for scenes mounted from a peer); the right-click menu stays.
31. **Compose clips and logic as links (yellow).** Yes or no? If yes, ComposeLayerProperties gets the full Clips and Logic sections and the links scroll to them. Recommend: yes, in the same bundle (B8), with no controls lost.
32. **Compose kind line.** Two-line compose rows while Stage rows go to one line: OK? Should the Properties header also show the kind (U94)? Recommend: yes to both.

**Compose canvas**
33. **Scene settings and Add to OBS targets.** (a) Clear the selection (same as clicking the scene row); (b) a scene mode in the inspector that keeps the layer selection; (c) a popover. Recommend: (c), a popover hosting ComposeSceneProperties, which shares the hook with B5.
34. **Zoom details.** A fixed ladder (10…200%), click the % label for 100%, reset to Fit on scene change, not remembered? Recommend: yes.
35. **Alt+wheel zoom and Space+drag pan (yellow).** Yes or no? Should middle-mouse drag pan too? Recommend: yes, including middle-mouse.
36. **Hover outline.** Show the layer name on hover too? Recommend: outline only.
37. **Right-click on a 3D object or empty stage.** (a) The camera-view layer's menu; (b) only suppress the browser menu. Recommend: (a) over a camera view, (b) on empty stage. Arrange is kept.
38. **Extra menu entries (yellow).** Answer each yes or no:
    - Lock / Lock 3D / Hide (recommend yes, also for multi-selection)
    - Rename… F2, in place in the tree row (recommend yes)
    - Bring to front / Send to back (recommend yes; shortcuts match `e.code` for German keyboards)
      - **Note** (2026-12-29, `feature/tree-fixes`): the shortcuts no longer match `e.code` (`[` / `]`); they are Ctrl/⌘+Shift+↑/↓ (to front / back) and Ctrl/⌘+↑/↓ (one step), matched on `e.key` in `components/editor/composeKeys.ts`. **Decided** (user, 2026-12-29): the `[` / `]` keys do not work on German keyboards.
39. **Group selection, Ctrl+G (yellow).** Now, later or never? With Ungroup? Recommend: later (B24), with Ungroup, keeping units and recomputing positions.
40. **Warm glow on a selected 3D model (yellow).** Yes or no? Technique: (a) a postprocessing outline pass (new dependency); (b) an emissive or inverted-hull tint; (c) a screen-space glow behind a 2D bounding box. Recommend: yes, with (c) and a name tag, editor-only.
    - **Superseded** (user, 2026-12-29, branch `bugfix/compose-model-outline`): (c) was built, but the box glow lit up the camera background rather than the model. The selected model is now outlined along its silhouette with postprocessing's `OutlineEffect` in the camera's existing composer; the name tag stays. Option (a) needed no new dependency after all: `postprocessing` and `@react-three/postprocessing` were already dependencies.

**Logic**
41. **Plain label source (gating B17).** (a) Frontend i18n keys per kind/port; (b) backend `portLabels` metadata (English only for plugins); (c) (a) for built-in kinds and (b) for plugins. Recommend: (c). Translate node names too (U68)? Recommend: later.
42. **Header for action and behavior graphs.** Plain title, with the action-graph header mirroring the list's on/off? Should the owner caption link to the owner? Recommend: plain title, mirrored on/off, caption as plain text.
43. **Click-to-place and the start prompt (yellow).** Yes or no? Which three starter nodes? Drop "start from an example" (no examples exist)? Recommend: yes; chat message / raid / hotkey; drop examples.
44. **Value handle shape.** Keep diamonds (matches help and SVG) or switch to circles as drawn? Recommend: diamonds. Remove the wire labels? Recommend: yes.
45. **Inspector "Label" row.** Add a per-node user label (new document field) or drop the row? Recommend: drop it for now.
46. **Small choices.** How many settings show on a card before "+N more" (recommend 3)? Where does the node ? point (recommend a per-kind map with `logic#nodes` as fallback)? Can the legend collapse (recommend yes, remembered)?
47. **Refused-wire banner.** The board's caption ("goes away on its own", raw text) contradicts what A4 shipped. Keep the A4 behaviour? Recommend: yes.

**Looks**
48. **U111, theme standard colours (yellow).** (a) Remove them and link to the default colour set; (b) show them read-only "from colour set X" with Edit ›; (c) write edits into the default set; (d) leave as today. Recommend: (b).
49. **Look-editor details.** Placement (U120): colour sets inside Defaults (as drawn) or a separate "Colours of this theme" section? Recommend: a separate section. "Edit ›" on Inherited: open the set it resolves to? Recommend: yes. Trail opened from the dock: no element crumb, and ← at the root closes? Recommend: yes. Keep the header HelpButtons? Recommend: yes.
50. **Colour set chooser style.** (a) Keep the tile window, with strips; (b) a dropdown for colour sets only; (c) dropdowns everywhere. Recommend: (a).
51. **"+ New colour set…".** It goes into the theme of the current look (or the project's own theme when opened from an element), is assigned, and opens on the trail. The dock entry stays. OK? Recommend: yes.
52. **Restyling diagram in the theme editor.** A foldable box or a link only? Recommend: a link only, with the diagram in help.
53. **What counts as "used" for a colour set.** Pick-refs plus looks only (recommend), or inherited elements too?

**Properties**
54. **Section names and order (yellow).** Model, Animation, Transform, Tracking, Face, Materials, Advanced, with Tracking joining motion filter and mix. Default open: Model, Transform, Materials. Recommend: yes. Header for Tracking points to a new `avatar.md` "Tracking" intro.
55. **Fold scope.** Use the new headers on all node kinds, or only avatar/behavior for now? Recommend: all kinds for headers; the label column for avatar/behavior only.
56. **Label column.** A VecInput variant with the label on the left and keyframe at row end? Panel width 280 or 300? Recommend: the variant; keep 280.
57. **Name row.** Kind name as a tooltip only? The ? opens the kind's help? Recommend: yes to both.
58. **Small additions.** File row (recommend yes). Blend-transition ? (recommend yes). Per-clip Pick… (recommend no). "N more…" for expressions, showing 5 (recommend yes).
59. **Empty-model drop area.** (a) Dock drags only; (b) also files from the OS via the existing upload; (c) a button only. Recommend: (b).
60. **Calibration state (U48).** Fix it inside B14, or only re-lay it out? Recommend: only re-lay it out.
61. **Behavior "On" pill and status line.** Pill: a toggle (recommend) or read-only. Status: connected/tracking without fps (recommend), or add fps on the backend?
62. **Behaviors list at the bottom of the avatar panel.** Add it (list only), or not? Recommend: add it, list only.
63. **Materials window.** List click scrolls to and opens that card (recommend). Sub-headings Surface / Glow / Toon / Rim / Outline OK (recommend yes). Multi-select editing kept (required).

**Windows**
64. **Escape for long-lived windows (gating B2).** (a) Take Escape only while focus is inside the window; (b) join the stack but not count toward `overlayOpen()`; (c) behave like a modal. Recommend: (a).
65. **Remembered window position.** Per browser in localStorage (recommend) or per project?
66. **Settings ✕ during an update.** (a) Keep it disabled as the U3 fix does; (b) move the update polling into an always-mounted hook so ✕ and the tabs stay usable. Recommend: (a) now. Settings stays a centred modal? Recommend: yes.
67. **Face calibration window.** Adopt the shared chrome (and translate its title) or leave the developer tool alone? Recommend: leave it.
68. **Assistant Escape.** Escape cancels attach mode first, then closes on a second press? Recommend: yes. Should the Help window get its own ?? Recommend: no.
69. **Pairing texts.** Leave the code lifetime out (the client doesn't know it)? Translate the known rendezvous error codes? Show errors next to the pairing controls? Recommend: yes to all three. Status texts: "Connecting…" / "Offline".
70. **Share… button.** With nothing selected, share the active scene? With several selected, share all? Same popover as the tree submenu? Disabled when nobody is connected? Recommend: yes to all four.
71. **Plugin rows.** Move Uninstall into the expanded details (recommend yes). Keep Enabled hidden while a change is pending (recommend yes).
72. **Account rows (U175).** Only give each remove button its own label (recommend), do the full shared row, or skip it?

**Dock**
73. **Group names (yellow).** "Add · Files · Attach · Libraries", with Timeline last and unlabelled? Recommend: yes.
74. **Hidden tab on Compose.** When something sends you to a tab Compose hides (a picker, the assistant, the jump after an upload), recommend switching the left dock to Stage and opening the tab.
75. **One Upload button that works out the file type (yellow).** Yes or no? Should a .zip picked through Files… be checked for a Live2D model the way a dropped one is? Recommend: yes to both.
76. **Search on tabs that are not file tabs.** Hidden or disabled there, or make it filter tiles and cards? Recommend: disabled, in a fixed place.
77. **Card ⋯ menu.** Same menu as right-click (recommend)? Animation card primary action: "Set as idle", disabled with a hint when nothing fits (recommend)? Show an apply action on the card face when it fits the selection? Recommend: no.
78. **Audio on Compose.** Add an audio layer (recommend) or keep adding a 3D audio node?
79. **Create tiles help.** A ? on every tile (new help per kind) or only on the three that have help? Recommend: only the three for now.
80. **"Where do I get a model?".** Add `avatar.md#get-a-model` (VRoid Studio / Hub, licences), Models tab only? Recommend: yes.

**Home**
81. **"Running" instead of "Active" (yellow).** Rename everywhere (help, editor inactive strip, vocabulary), or keep "Active" with the state note? Recommend: keep "Active" and add the note.
82. **Duplicate (yellow).** Yes or no? If yes: copy logins too, name it "<name> (copy)", start inactive, stay on Home with a notice. Recommend: yes, with those defaults.
83. **Home details.** Guide link opens `#first-session` (recommend). Hide the empty block while the New form is open (recommend). Sentence case "New project" (recommend yes). Keep the error toast rather than the board's inline banner (recommend toast).

---

## 4. Features today that no board places (keep them, and where they go)

**Top bar and windows**
- Undo/redo shortcut tooltips → keep on the new icons.
- Media window per-device controls → stay in the window.
- The assistant's `ui_open_window media` and highlight when Media is hidden → update the tool description and fall back to opening the window.
- Top-bar incoming-request badge → stays on Multiplayer.
- Media status badges, Assistant ⟲ → the FloatingWindow header slot.
- Standalone `/media-input` page → alwaysExpanded, no ✕ and no drag.
- Modal dialogs (TrackingMix, Live2D report and picker, Theme from elements, Accounts sub-dialogs, confirms) → unchanged. They are not floating windows.
- Updates release notes and "up to date" text, plugin "What's new", registries skipped count and Loading → unchanged.

**OBS**
- Add to OBS target choice and scene name → stay in compose-scene settings.
- OBS "set up a connection" path → the Output popover's disconnected state links to Settings › Accounts.

**Properties**
- Per-axis keyframe buttons, LiveMark per row, Opacity MixedMark → keep, in the VecInput variant and Transform.
- Base-animation Speed, tracking-mix hint, motion-filter tooltips → keep in their sections.
- Materials "no model" / "failed" messages → keep in the panel.
- Behavior selected without its node → breadcrumb omitted; the header alone.
- Other behaviors, the vmc_receiver_2d variant, calibration flash messages → reflow under the shared header with no removals.
- The `model` kind → only Model, Animation, Transform.
- Light, camera and other node kinds → unchanged except the new headers (D55).

**Dock**
- Apply actions, the delete ×, the inline "select X first" hints → the ⋯ menu, with hints as disabled-item tooltips.
- Card drag to scene, viewport or compose → unchanged.
- Upload progress label, the full-dock drop overlay, Live2D report and manifest picker → unchanged.
- Empty-theme drop target, palette noScene hints, the Behaviors "Other" section and "Added" state, Presets and Looks toolbars → unchanged.
- Logic and Actions palettes → unchanged.

**Trees**
- Load-error triangle, Clapperboard scene icon, multi-select highlight, drop indicators → kept on the one-line rows.
- Bones toggle and its HelpButton → the body map's ? (only if D6 is (a); otherwise unchanged).
- Bone-row paste, bone hover highlight, Ctrl-drop copy → the body map (D9).
- Per-bone folds → dropped with bone rows (acceptable).
- Zero-behavior ⚙ → D29.
- Mounted-scene "Remove" → the ⋯ menu.
- Compose inline Clips and Logic controls → ComposeLayerProperties (D31).
- Duplicate scene / Paste in the compose-scene menu, Rename / Add node / Move into in the Stage menu → stay in the right-click menus.

**Compose**
- Arrange ▸ → kept in both multi-select menus.
- Tree ↗ broadcast viewer → kept.
- Scene-settings contents → the popover (D33).
- Arrow nudge, Escape, 3D wheel and Ctrl-drag gestures → unchanged; re-test under zoom.

**Logic**
- Palette resize handle → kept.
- Specialized inline editors (account, scene and layer pickers, ShortcutRecorder, rank, path, datalists) and the five other field-editor kinds → moved into the shared `nodeInputs.tsx`.
- "idle" age, multi-node selection in Properties → keep today's text.
- Category tags and kind footer → the inspector.

**Looks**
- Frame-look Preview, built-in read-only state, "no longer exists" state → kept.
- Header and theme-files HelpButtons, plugin widget default groups, widget table headers → kept.
- Formula "waiting for" hint → kept under the row.
- Formula help → the window's ?.
- Colour-set "Pick each" source icons, Make dark, spread slider → kept.
- Element Frame and Visibility sections → unchanged.
- Dock Looks entry points → unchanged.
- "Edit variables" controls → inside the fold.

**Home**
- The import notice's "Open" button (`vs-project-notice-open`) → kept.
- The Delete button gets a handle in the ⋯ menu.

---

## 5. Already done on dev (drop these)

- **Top bar:** MAIN-16 (Update, plugin dot, Assistant, Sound, Multiplayer badge and tooltip). Home-card rename and the basic Keyboard help section (part of MAIN-9 and MAIN-10).
- **Properties:** PROP-16 (the panel scrolls), PROP-17 (model load errors, U47), PROP-18 (folds remember their state).
- **Dock:** DOCK-10 (theme sections, badges, no-match message, resize strip, tab flash, multi-select, "Add to <scene>", German fixes U155).
- **Trees:** TREE-11 (the section under an object with "+ Add…", the scene's own section), TREE-18 (badges, empty states, Stage help, right-click menus), U33/U47/U105.
- **Compose:** COMP-14 (drops, click cycling, Alt/Shift while dragging, locked layers skipped by click-picking, arrow and Escape keys).
- **Windows:** WIN-18 (tab dots, Plugins and Registries flows with confirms, Updates with confirm U2, device code, Accept/Reject, Unshare confirm U166, version warning, pairing labels U158, Escape stack U181, translated close names U197, CopyButton U63, help drift U164, Settings locked during a download U3).
- **Logic:** LOGIC-12 (controls, minimap, help, no-graph state), LOGIC-13 (plain-words refused-wire banner, U66), LOGIC-14 (live indicators, missing-kind cards, warnings, wire panel, Ctrl+C/V, Delete, read-only canvas), plus palette search, the read-only label and rename in the list.
- **Looks:** LOOKS-14 (U116, U115, U132, U118, U201, U124, U129).
- **Home:** HOME-6 (scrolling U1, editing name and description in place U13, Delete confirm, Created date, ?, export panel, New form, loading line, import notice and popover, errors as toasts).

Things on the boards that no longer match the code:
- The snap tooltip `compose.json view.snapOn` doesn't mention sibling snapping; B9 fixes it.
- The Compose board's caption calls Arrange unmerged, but it is merged.
- The Logic board's refused-banner caption contradicts A4 (D47).
- The Home board's inline error banner contradicts A4's toasts (D83).
