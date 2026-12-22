# Audit: sidestepped and parallel systems (2026-12-22)

> **Status:** findings, as of `feature/work-light-and-live-marker` (dev after v0.24.0 plus
> that branch). This is a read-only code review, not a plan.
>
> **Asked by the user:** look for "solutions that sidestepped existing systems or
> different systems that address the same domain. Basically code where an AI agent
> neglected to check what already exists or ignored conventions."
>
> **Method:** three parallel reviews:
> - editor UI;
> - frontend rendering, media and sync;
> - backend.
>
> Each review first mapped the existing systems from the code and `dev-notes/`, and
> skipped anything already in
> [2026-12-22-core-workarounds.md](2026-12-22-core-workarounds.md),
> [2026-12-22-surfaces-dead-options-drift.md](2026-12-22-surfaces-dead-options-drift.md)
> or `plans/mesh-sole-channel.md`. Some main claims were then re-checked by hand.
>
> **Labels:**
> - **[checked]**: re-read by hand after the review.
> - **[verified]**: the reviewer read the code.
> - **[inferred]**: a likely consequence, not reproduced.
>
> Duplicated code is covered separately in
> [2026-12-22-duplication.md](2026-12-22-duplication.md).

## Likely bugs found on the way

1. **Deleting a scene in the editor skips the collab unmount.** [checked path; consequence
   inferred]
   - `multiplayerManager.unmountCollabScene` (`multiplayer/manager.ts:646`) should run
     before a local delete. Only REST `DELETE /scenes/:id` calls it
     (`routes/scenes.ts:430`).
   - The editor deletes through the mesh: `commitSceneDelete` (`mesh/writes.ts:221`).
   - Likely result: deleting a mounted collab scene sends the removes to the author, and
     leaves the `collab_scenes` rows and share grants behind.
   - Direction: move the unmount into the `scene_node` `onRemoving` hook for scene roots.
2. **Spawned copies never reach a tab.** [checked]
   - `spawn/manager.ts:236-241, :397-400` send `node_added`, `compose_layer_added`,
     `track_clip_*` and `node_removed` over `/ws`.
   - Nothing in the frontend handles them. They were removed in `719e720b`
     (2026-10-04).
   - `dev-notes/modules/spawn.md` still describes them.
   - Direction: carry spawned entities as volatile mesh documents. Plan W7 lists the
     move, but not that the feature is already broken.
3. **There are two clipboard formats.** [checked]
   - `clipboard.ts` wraps the payload as `vspark.clipboard.v1`. The tree menus use it.
   - Ctrl+C/V (`pages/Editor.tsx:201,220`) and `PresetLibrary.tsx:517,526` write and read
     the raw preset.
   - So a tree-menu Copy followed by Ctrl+V does nothing. Ctrl+C followed by the tree's
     Paste is also rejected.
4. **Registries keyed by node id break when a node is drawn in several canvases.**
   [verified code; consequence inferred]
   - `nodeGroupRegistry` already handles this per canvas (`getNodeGroupForScene`).
   - These don't:
     - `vrmRegistry` (`vrmRegistry.ts:4`). The last load wins, and any unmount deletes
       the entry.
     - `godrayCasterRegistry` (`Viewport.tsx:495`).
     - The store slices `vrmBonesByNode`, `vrmExpressionsByNode`,
       `vrmMorphTargetsByNode` and `vrmMaterialsByNode`.
     - `_sendExpressionsReport(id, [])`. It is cleared or sent by whichever copy
       unmounts (`:2485-2496`).
     - `ComposeSceneInteractions.tsx:504, 578, 650, 700, 1094` use `getNodeGroup`.
   - Likely result: closing a compose camera view empties the editor's bone, expression
     and material lists, and tells the server the avatar has no expressions.
5. **Compose geometry ignores clip and graph overrides outside the stack.** [verified]
   - The stack folds the overrides with `compositeScalars` (`ComposeLayerStack.tsx:125`).
   - `composeHitTest.layerFrame` / `childFrame` (`:72-90`) use the saved values. So do
     their users: `ComposeView.tsx:658` and `composeSendTo3D.ts:43,113,122`.
   - `ComposeSelectionOverlay.tsx:77,107-114` merges clip x/y/rotation only.
   - Result: a layer that a clip or graph has moved is clicked, outlined and sent to 3D
     at its saved place.
   - Direction: one "effective layer geometry" helper.
6. **3D feed widgets freeze.** [verified code; freeze inferred]
   - `FeedCanvasNode` captures only when its inputs change. The 250 ms timers in
     `Countdown` / `Progress` (`feedTemplate.tsx:118,235`) update the hidden DOM, which
     is never captured again.
   - The rasterisation is implemented three times: `FeedCanvasNode` (html-to-image),
     `lib/captureFeed.ts` (a copy) and `TextCanvasNode` (html2canvas, which can't draw
     border-image).
7. **Already fixed on `feature/work-light-and-live-marker` (`821cfc4f`):** the
   default-light check now uses the renderer's visibility rule (graph overrides, hidden
   ancestors, scene instances).

## Editor UI

8. **Native `alert()` / `confirm()` are used instead of the toast store and
   `DialogProvider`.** [verified]
   - There are about 90 `alert(...)` calls: AssetManager 29, AccountsPanel 16,
     SceneGraph 13, ComposeTree 11, dnd.ts 5.
   - Native `confirm` is used in `ComposeTree.tsx:1003` and
     `EmotionDetectionProps.tsx:182`. The row next to the first one uses `useConfirm`.
   - These alerts have hard-coded English: `createKinds.ts:459,510,555`,
     `AssetManager.tsx:664`, `dnd.ts:45`, `ComposeView.tsx:437`,
     `composeSendTo3D.ts:268`.
   - `pushToast` has 6 callers, all in `mesh/`.
9. **The Live2D properties panel follows none of the UI conventions**
   (`PropertiesPanel.tsx:6905-~7230`). [verified]
   - It has no `t()` call, no `HelpButton` (although `help/.../live2d.md` exists) and no
     `vs-` handles.
   - The parameter map commits on every keystroke.
   - License consent is stored twice: REST `api.patchConfig` and a localStorage flag in
     `coreLoader.ts:38`.
10. **Some inputs commit on every keystroke or drag tick instead of using
    NumInput / SliderInput.** [verified]
    - NumInput / SliderInput commit once per gesture, which gives one undo step.
    - Raw inputs instead:
      - the camera `envIntensity` range (`PropertiesPanel.tsx:8637`);
      - compose audio and video volume (`ComposeLayerProperties.tsx:867,1041`);
      - 5 raw number fields in `TrackClipTimeline.tsx`;
      - hand-made sliders in ColourSetEditor:195, ColorFormulaField:248,
        CompositeSettings:652 and FieldEditor:249.
    - Result: undo history floods.
11. **Behaviour panels still use the local-draft pattern that `useMeshField` replaced.**
    [verified]
    - Locations: VMC `:2165-2184`, the panels whose re-sync effects end at :2518, :3133
      and :4334, lipsync sensitivity, and the scene broadcast rate (:6847).
    - The VMC mount effect writes a default config, so selecting the behaviour can
      create a mesh write and an undo entry.
    - `useMeshField` has no behaviour or effect variant.
12. **The scene tree has its own context menus** (`SceneGraph.tsx:511, :694`). They don't
    use the generic `ContextMenu`, which has submenus and keeps itself inside the window.
    [verified]
    - The comment at `:690` is stale.
13. **Asset references are stored two ways.** [verified; consequence inferred]
    - Scene nodes store a URL text (video, audio, billboard, Live2D, camera background,
      model).
    - Compose layers store an `assetId`.
    - The lookup is repeated too: `ComposeLayerStack.resolveAssetUrl:91`,
      `AudioPage:65`, `ComposeView.previewBgStyle:75` and `LookView.useAssetUrlOf`
      sit beside `mesh/assets` `useAssetUrl`.
    - Archive and share have to rewrite the URLs (`projectArchive/remap.ts`,
      `meshProjection.registerAssetUrls`).
    - **Decided** (user, 2026-12-22): asset id or web address, the same in 2D and 3D,
      through one shared asset service; a reference grants read access to the asset
      it names. Plan: `plans/asset-references.md` on `feature/asset-references`.
14. **Moving nodes to another scene deletes them two ways** (`SceneGraph.tsx:2866-2869`).
    One node goes through REST `api.deleteNode`; several go through the mesh. Undo
    therefore depends on how many were moved. [verified]
15. **UI preferences are kept several ways.** [verified]
    - The store's `LS` table and `collapsedSections` is the existing system.
    - Beside it:
      - LooksLibrary and LearnedPreviewWindow have their own localStorage keys.
      - `PropertiesPanel CollapsibleSection`, `ConnectionsWindow Collapsible` and
        `ActionEditor Section` don't remember their state at all.
16. **Account lists (`overliveAccounts`, `obsConnections`) are editor-store slices filled
    over REST.** They don't update across tabs (`Editor.tsx:263`,
    `AccountsPanel.tsx:104`). [verified]
17. **Smaller items.**
    - About 10 hand-rolled modal overlays and no shared Modal. `useEscapeKey` has 6 users,
      while about 14 files handle Escape themselves.
    - Three upload loops (dnd.ts, ComposeView, AssetManager).
    - Ids are made with `Math.random` in `SignalGraphCanvas.tsx:66,1063`, and there are
      two own UUID fallbacks. `randomUUID` from `@vspark/shared/sync` exists.
    - `MediaInputWindow` has no `vs-` handles.

## Frontend runtime

18. **The audio page has its own copy of the media rules** (`AudioPage.audioEntities:52`).
    It repeats the loop, mute and volume defaults, and it skips scene instances.
    [verified]
19. **Chroma-keyed video runs its own rAF loop and WebGL context**
    (`ChromaVideoCanvas.tsx:109,143`). It is outside `frameBudget` and the off-air cap.
    [verified]
20. **The server still sends every committed document as a legacy `sync` envelope over
    `/ws`** (`backend/mesh/index.ts:1007,1016`). Nothing binds to it, so each change
    travels twice. [verified]
21. **Two files are unused:** `components/Avatar.tsx` (its own VRM loader) and
    `components/Scene.tsx` (a third lighting setup). [verified]

## Backend

22. **"Deliver an outside event into logic graphs" exists six times.** [verified]
    - Copies: `triggers/router.ts:48`, `hotkeys/manager.ts:218`,
      `overlive/manager.ts:703`, `obs/manager.ts:80`, `obs/ws_manager.ts:393` and
      `plugins/context.ts:203`.
    - Only the plugin copy reads wired filter ports. This is the root cause of
      surfaces-audit #20.
    - Direction: one `logicManager.deliver(...)`.
23. **Mounting a collab scene writes its nodes by raw SQL**
    (`multiplayer/collabScene.ts:338-359`). In the same function, clips and effects go
    through the mesh. `ensurePeerProject` (`:310`) also uses SQL. [verified]
    - Result: no `validate` or `onSaved`, and no tombstone clear.
24. **OBS connections are a third account and secret system.** [verified]
    - The existing pattern is `plugin_account`: a mesh document, a SQL secret column and
      `server_status`.
    - OBS uses REST plus SQL and its own redaction (`routes/obs-connections.ts`).
      Its status is written both to SQL columns and to `publishStatus`.
    - The assistant `apiKey` in `config.json` is a fourth secret store.
25. **Five nodes start from `setTimeout(0)` boot timers instead of `onGraphStart`.**
    [verified pattern]
    - Nodes: `variable.ts:73`, `tally.ts:106`, `colour_set.ts:54`,
      `overlive/goal.ts:107`, `deadline.ts:142`.
    - `onGraphStart` exists since SDK 0.2.6.
26. **The mesh command-handler boilerplate is repeated six times.** The copies are hotkey,
    obs, library, projectArchive and themeFile, plus `plugin_command`. [verified]
27. **There are two blob systems.** New mesh code in `mesh/assets.ts` still fetches peer
    assets through the legacy `_blob_*` transfer. [verified]
28. **Install, uploads and config paths are resolved from three starting points**:
    `process.cwd()`, `getInstallDir()` and `__dirname`. [verified]
    - `UPLOADS_DIR` is defined 3 times.
    - `learned_tracker/runtime.ts:150` parses `config.json` itself.
29. **Half-migrated tracking.** VMC and iFacialMocap now use the `tracking_status` node.
    `mediapipe_tracker/manager.ts:71-80` and `lipsync/manager.ts:210` still do the
    tracking in the manager. [verified]
30. **Node state is stored two ways.** Behaviour node state is now document content
    (bug #2 fix). Logic node state is still an out-of-document `node_state` column
    written by SQL. [verified]

## Stale docs found

- `modules/clipboard.md:71`: Ctrl+C/V and the menus (see 3 and 12).
- `modules/spawn.md`: the `/ws` messages (see 2).
- `modules/sync.md:69-72`: `sync/resources.ts` binding `scene_node`; nothing is bound.
- The repo `CLAUDE.md` says `useWsSync` writes poses into the Zustand store. They go to
  `vmcPoseStore.ts`.
- The comment at `SceneGraph.tsx:690` (see 12).

## Suggested order (not decided)

1. Bugs 1–6, each with a test.
2. 22 (one event delivery), which also fixes surfaces-audit #20.
3. The UI conventions: 8–11.
4. 13 after the user's decision on asset references.
5. The rest, with the duplication audit.
