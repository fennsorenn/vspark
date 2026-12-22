# Audit: duplication worth consolidating (2026-12-22)

> **Status:** findings, as of `feature/work-light-and-live-marker`. This is a read-only
> code review, not a plan.
>
> **Asked by the user:** "duplications that could benefit from a consolidation".
>
> **Method:** two reviews, one for the frontend and one for the backend, shared code and
> cross-package code. Each ran a script that finds repeated blocks of 8 or more
> normalised lines, then read every candidate by hand. They skipped items already in
> [2026-12-22-core-workarounds.md](2026-12-22-core-workarounds.md) §D/§G and
> [2026-12-22-surfaces-dead-options-drift.md](2026-12-22-surfaces-dead-options-drift.md).
>
> **Ranking:** drift risk × size. The most useful signal is copies that have *already
> drifted*; each finding says whether they have.
>
> **Labels:** **[checked]** means re-read by hand after the review, **[verified]** means
> the reviewer read the code.
>
> Parallel *systems* are covered in
> [2026-12-22-sidestepped-systems.md](2026-12-22-sidestepped-systems.md).

## Frontend

1. **The per-kind 3D node shell is copied into every renderer in `Viewport.tsx`.**
   [checked]
   - Each renderer repeats `useTransformWithOverride`, `registerNodeGroup`, opacity, the
     billboard `useFrame` (4 copies) and the outer group.
   - `flatMount` repeats one wrapper 7 times, plus 7 hand-written filters.
   - **Drift:** `TextTroikaNode` and `TextCanvasNode` never call `registerNodeGroup`. The
     feed node got the same fix by hand in `37288b55`. As a result, 3D text has no
     gizmo, no bone attachment and no compose 3D picking.
   - **Proposal:** a `useNodeShell` hook plus a kind-list `<FlatMount>`. About 120 lines.
2. **The VMC and iFacialMocap receiver panels are about 85% the same.** [verified]
   - Locations: `PropertiesPanel.tsx:2092-2424` and `:3032-3431`. LearnedTracker repeats
     part of it.
   - **Drift:**
     - VMC has no `vs-` handles; iFacialMocap has them all.
     - The local-IP chips are clickable in one panel and plain text in the other.
     - The styles were extracted in only one of them.
   - **Proposal:** one `<ReceiverPanel>`. About 300 lines.
3. **The list keyboard handler (Esc / Ctrl+A / Delete) is copied 7 times.** [verified]
   - Copies: LooksLibrary, PresetLibrary, ActionsPanel, AssetManager, SceneGraph ×2,
     ComposeTree.
   - **Drift:**
     - Two copies don't guard against typing in an input.
     - The input selectors differ, and so do the "click empty space clears" selectors.
   - **Proposal:** `useListSelection().containerProps({ onDelete })`.
4. **Creating a node from an asset bypasses `createKinds.ts`.** [verified]
   - AssetManager rewrites `createNodeFromModelAsset` and `createBillboardFromImageAsset`
     inline (:505, :538). It also pastes the per-kind video and audio defaults (:590,
     :625).
   - `TRANSFORM_DEFAULT` exists 3 times (createKinds, AssetManager:577,
     composeSendTo3D:217).
   - No drift yet.
5. **Reading components and their defaults is spread across files.** [verified]
   - `getTransform` and `Transform` are defined in both Viewport and PropertiesPanel.
   - Light defaults are written twice. Camera defaults are written 4 times (Properties,
     Viewport, CameraCanvas, ViewerPage).
   - The `ViewerPage` single-camera branch is a near-copy of `CameraCanvas`. That copy is
     how the background-image and hidden-camera gaps arose.
   - **Proposal:** `nodeComponents.ts` with `readTransform` / `readLight` /
     `readCamera`, and `ViewerPage` mounting `CameraCanvas`.
6. **Five floating windows each have their own drag code.** [verified]
   - **Drift:** Connections, LearnedPreview and MediaInput use mouse events and can be
     dragged off-screen. Help and Assistant use pointer events and stay inside the
     window.
   - **Proposal:** `useDraggableWindow`.
7. **Graph rows are built 4 times** (SceneGraph ×3, LogicSection). [verified]
   - **Drift:** they use different icons, and action rows have no multi-select or context
     menu.
8. **The modal frame is copied in 4+ files.** [verified]
   - **Drift:** the AccountsPanel modal has no Escape handling, no `role="dialog"` and
     different colours.
9. **Form styling has no single source.** [verified]
   - Four style modules disagree on padding, fonts and colours.
   - One input style is repeated 76 times across 22 files.
   - `PropertiesPanel` redefines `sel` / `row()` 5 times and `inputStyle` 4 times, and
     the copies already differ.
   - This would be a separate, large but low-risk styling pass.
10. **Smaller items.** [verified]
    - The material-opacity loop exists twice (`useApplyOpacity` and `useApplyMeshFlags`).
    - The 2D chroma `hexToRgb` accepts only `#rrggbb`, while 3D uses `THREE.Color`, so
      the two may key different colours.
    - The particle texture isn't disposed; the billboard texture is.
    - The "is this group in the wrapper" walk exists 3 times, and the debug copy skips a
      rule.
    - localStorage is used directly in 4 places beside the store's guarded wrapper.

## Backend, shared, cross-package

11. **The built-in presets duplicate the built-in composites.** [verified]
    - `presets/builtin_presets/chat.ts` (3 presets) and `alerts.ts` overlap with
      `composites.ts`, and both sets ship to users.
    - **Drift:** the old presets inline the chat template and CSS while the composites
      use looks, the scrolling-chat trees differ, and the names have diverged.
    - **Needs a decision from the user:** whether the old presets stay. About 480 lines.
12. **The behaviour manager lifecycle is copied** (already known, §F). New drift:
    [checked]
    - 6 of 10 managers store the raw config, including `_nodeState`, on a live config
      edit (e.g. `breathing/manager.ts:151`). The other four strip it. Nodes reading
      the settings or the whole config therefore see `_nodeState` after the first edit.
    - `refresh.ts:87` `_mapBehaviorRow` is a second row→DTO mapper. It lacks
      `sortOrder` and `templateFingerprint`.
    - **Proposal:** one `BehaviorGraphHost` helper.
13. **Row→document mappers are repeated.** [verified]
    - `scene_node`: 4 copies (`sync/resources.ts`, a byte-identical copy in
      `multiplayer/shares.ts`, `spawn/manager.ts`, `containmentIndex.ts`).
    - `compose_layer`: 2 copies.
    - Overlive `AccountRow`: 2 copies.
    - **Drift:** spawned compose layers get `projectId: ''`, and the spawn node mapper
      drops `projectId`.
14. **Behaviour graph templates repeat whole subgraphs.** [verified]
    - The ARKit face chain and the `head_calib` chain repeat across the VMC,
      iFacialMocap and MediaPipe templates (113 / 61 repeated blocks). Defaults match.
    - **Proposal:** `behaviors/templateParts.ts`. The output must stay byte-identical, or
      the template fingerprints change.
15. **Zip read/write and blob export are copied** (`themeFileCommands.ts` vs
    `projectArchive/archive.ts`, `projectArchiveCommands.ts`). [verified]
    - **Drift:** `isSafeRelPath` is applied to different path forms.
    - **Proposal:** `lib/zipFile.ts`.
16. **The component field catalogs disagree.** [verified]
    - They live in MCP `COMPONENT_SCHEMAS`, `paramPaths`, `createKinds DEFAULT_COMPONENTS`,
      the preset `identity` and AssetManager.
    - **Drift:** the MCP transform schema lacks `opacity`, `castShadow` and
      `receiveShadow`, so the assistant is warned that valid fields are unknown.
17. **Vector and quaternion math is copied** across 4–5 mocap nodes and
    `spawn/worldTransform.ts`, although the shared `Quaternion` class has the same
    operations. [verified]
    - The zero-vector fallbacks differ, possibly on purpose.
18. **Clip playback transitions are written twice:** backend
    `track_clips/playbackDoc.ts` and frontend `mesh/playbackWrites.ts`. [verified]
    - **Drift:** a `loop` default differs, but there is no live bug.
    - **Proposal:** pure transitions in `shared/clipPlayback.ts`.
19. **More mesh document types are redeclared** (extends §D). [verified]
    - `StatusDoc` exists twice, and the frontend copy lacks `of`.
    - `RuntimeOverrideValue` exists twice.
    - `SceneRuntimeSettings` exists 3 times.
    - Also duplicated: `SceneItem`, `ObsConnectionStatus`, `SharedByMe`, and
      `LearnedRuntimeStatus` / `RuntimeStatus`.
    - `OverrideDoc` was declared twice in the frontend. Fixed on
      `feature/work-light-and-live-marker` (`821cfc4f`).
20. **Twins with no drift yet** (lower value). [verified]
    - the pose and blendshape interceptor registries and their node pairs;
    - `set_scene_node_param` / `set_compose_layer_param` (87% the same);
    - the audio and video output managers;
    - the preset insert written twice (`routes/presets.ts:116`,
      `mesh/libraryCommands.ts:117`);
    - stored-graph lifecycle copied in `behaviors/graphLifecycle.ts` and
      `actions/lifecycle.ts`;
    - `ownProject` twice.

## Suggested order (not decided)

1. Items with live drift and visible effects: 1, 3, 2, 12, 13, 16.
2. Cheap items that stop the next drift: 4, 5, 18, 19.
3. Larger items: 14, 15, 6–8.
4. Item 11 after the user's decision. Item 9 as its own styling pass.
