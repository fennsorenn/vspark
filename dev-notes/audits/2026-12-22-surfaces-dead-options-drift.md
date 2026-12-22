# Audit: output parity, dead options, drifting conventions (2026-12-22)

> **Status:** findings for the next fix run, as of `feature/work-light-and-live-marker`
> (dev after v0.24.0 plus that branch). A read-only code review, not a plan.
> Follows [2026-12-22-core-workarounds.md](2026-12-22-core-workarounds.md), whose five
> lenses missed two problems found in use the same day: the editor lit scenes
> differently from the outputs, and a set-param node's `persist` did nothing.
>
> **Method:** three parallel reviews:
> - surfaces that render the same content by different rules;
> - options a user can set that nothing reads;
> - values read by different conventions.
>
> The main claims were then re-checked by hand.
>
> **Labels:**
> - **[checked]**: re-read by hand after the review.
> - **[verified]**: the reviewer read both sides of the code.
> - **[inferred]**: a likely consequence, not reproduced.
>
> File:line references are as of this date.

## Already fixed on `feature/work-light-and-live-marker`

- The default lights are now added only when a scene has no shown lights, and this
  applies on every surface. Before, the editor always added them and camera views
  never did.
- A work-light toggle was added to the editor.
- A Live marker was added under the fields that graphs can override.
- `persist` on Set Object / Set Layer Property now saves the value into the entity.

## Proposed for the fix run (suggestion, not decided)

The clear bugs: 1, 2, 3, 11, 12, 18, 22, 26 and C1.

Items 13–17 and 19–21 each need a decision from the user: make the option work, or
remove the control.

## Outputs show something different from the editor

1. **Placed shared objects are empty on every output.** [checked]
   - `pages/Editor.tsx:56-63` runs `useSharedSubscriptions()` and
     `startMeshProjection()`. `ViewerPage` runs neither, and nothing else does either.
2. **Output cameras ignore clips, graph overrides and parent transforms.** [checked]
   - `CameraCanvas.tsx` `getT` (:20-38, :81) and `ViewerPage.tsx` `getT` (:38, :216) use
     the raw local transform.
   - The editor gizmo uses `useTransformWithOverride` (`Viewport.tsx:954`) inside its
     parent group.
   - `composeSendTo3D.ts:51` deliberately copies the camera canvases' convention.
3. **Editor placeholders render on outputs.** [checked]
   - `Placeholder` (`ComposeLayerStack.tsx:936`) hides itself only when it is passed
     `mode`, and these callers don't pass it:
     - :254 no scene chosen
     - :256 recursive include
     - :385 no audio
     - :904 empty feed template
     - :906 template syntax error
   - The "No camera" box (:198-216) has no mode check at all.
   - The comment at :931-935 says the viewer should render nothing.
4. **Collab scenes mounted into a project may be empty on a fresh output.** [verified]
   - The editor loads `collabScenes` on start (`SceneGraph.tsx:2441`).
   - The viewer only refetches on mesh events (`useWsSync.ts:163,192,225`).
5. **Media in camera views ignores the editor's audio preview.** [verified, duplication
   inferred]
   - `CameraCanvas` always passes `viewerMode`, which uses `outputAudio.media`, and that
     defaults to true in the editor too.
   - Each camera view creates its own media element, so two views of one scene play the
     media twice.
6. **Scene instances drop flat-mounted kinds.** [verified]
   - `SceneInstanceContent` (`Viewport.tsx:5924`) reuses the per-node renderer. That
     renderer returns null for video, text, billboard, particle, feed and Live2D nodes.
   - Cameras inside instances draw their frustum gizmo on outputs.
7. **A 3D feed's raster host may show through on transparent outputs.** [inferred]
   - The host is a fixed `z-index:-1` div at the top left (`Viewport.tsx:5375`).
8. **Hidden cameras and graph-shown layers.** [verified]
   - `CameraCanvas` renders a hidden camera.
   - A camera layer's render loop follows the saved `layer.visible`
     (`ComposeLayerStack.tsx:225`), while its CSS follows the override (:146-157).
9. **Feed demo data differs between the two editor views.** [verified]
   - 3D feeds skip demo data in `viewerMode` (`Viewport.tsx:~5352`), and camera views are
     always in `viewerMode`.
10. **The frustum gizmo is always 16:9** (`Viewport.tsx:4007`). [verified]
    - The real framing follows the layer box, or the window in the single-camera viewer.

Also open from the same review:
- the editor ignores the camera's `envIntensity`;
- the camera `backgroundImage` shows only on the single-camera viewer;
- editor shadows use the highest quality among the scene's cameras;
- camera effects show in the editor only for the preview-effects camera.

The last two look deliberate.

## Options nothing acts on

11. **Directional and spot lights ignore their rotation.** [checked]
    - No `target` is set (`Viewport.tsx:3903-3953`), so they aim at the world origin.
    - The gizmo rays rotate anyway.
12. **The VMC / iFacialMocap "Blend" setting does nothing.** [checked]
    - `PropertiesPanel.tsx:2272, :3286` write `config.blendMode`, which no backend code
      reads.
    - `pose_broadcast` falls back to `override`.
13. **The VMC "Host" field and the local-IP buttons do nothing.** [checked]
    - `udp_socket_pool.ts` always binds `0.0.0.0`.
14. **The MediaPipe `enableFace` / `enablePose` / `enableHands` checkboxes do nothing.**
    [checked]
    - `PropertiesPanel.tsx:3991-3999` write them.
    - The capture uses `MediaInputWindow.tsx:267-269` local state, which always starts
      true.
15. **The DOF `afDelay` / `afOvershoot` settings do nothing.** [checked]
    - They appear only in the panel and in `cameraEffects.ts`.
16. **The particle `sizeRandomY` / `emissiveIntensity` settings do nothing.** [checked]
    - They appear only in types, defaults and the panel.
17. **The Live2D `autoBlink` / `autoBreath` settings do nothing.** [checked]
    - Live2D is partly a stub.
18. **The animation queue's `loopMode: 'queue'` behaves like `'last'`.** [checked]
    - `api_controller/manager.ts:280`.
19. **Camera effect order and duplicates are ignored.** [verified]
    - `CameraEffects` uses a fixed order and `find()`.
    - The MCP `add_camera_effect` text (`tools.ts:1198`) says effects apply in order.
20. **Some event-node filter ports ignore connections.** [verified]
    - They read only `config`, so only inline values work. Affected ports:
      - Overlive `account` / `channel`;
      - the `subscription`, `gift_bomb`, `chat_command` and `redemption` filters;
      - `system_hotkey` keys;
      - `component_trigger` `button`.
21. **Plugin `icon`s (manifest, registry, account provider) and registry `tags` are
    never shown.** [verified]

Correction to the earlier audit: the iFacialMocap `invert*` ports are used
(`ifacialmocap_packet_source.ts:65-67`).

## One value, different conventions

22. **Track-clip lane `defaultValue`.** [checked]
    - Hand-added lanes get 0 (`TrackClipTimeline.tsx:847`, `routes/track-clips.ts:401`,
      MCP). Recorded lanes get the current value.
    - `evaluateLane` returns `defaultValue` for a lane with no keyframes, so a new
      absolute scale or opacity lane makes the object vanish.
    - In relative mode, keyframes act as deltas on hand-added lanes but as absolute
      values on recorded ones.
    - Suggested fix: seed from the base value or from `ParamPathSpec.defaultValue`.
23. **Text and feed `billboard` vs `facing`.** [verified]
    - The renderers read only `billboard` (missing means world-facing).
    - The panel merges in `billboard: true, facing: 'screen'` defaults, so it can show
      screen-facing for a node that renders world-facing.
24. **`components.text.fontSize`** is in world units for `text_troika` (default 0.2) and
    in px for `text_canvas` (48) and `feed` (28). [verified]
    - All three share one field and one composite exposure. This is latent rather than an
      active bug.
25. **Rotation** is in radians for scene nodes but CSS degrees for compose layers.
    [verified]
    - Both appear as a Float "rotation" in the lane picker and the MCP list, with no unit.
26. **`persist` writes values unchecked.** [verified]
    - `runtime_overrides/persist.ts` writes the coerced value with no range check, so a
      negative `light.intensity` is saved. The renderer clamps the live value to ≥0.

## Other

- **C1. A compose scene's colour choice is never applied.** [checked]
  - `ComposeLayerStack.tsx:1198` looks the scene row up in `useComposeLayers()`, which
    filters out `compose_scene` rows.
  - So `sceneRow` is always undefined, and `InheritColours` gets no choice.
