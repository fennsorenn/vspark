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

## Fix list, by priority (proposal, not decided)

This list covers this audit and the two later ones. Item references:

- **S#n** — this file.
- **P#n** — [2026-12-22-sidestepped-systems.md](2026-12-22-sidestepped-systems.md).
- **D#n** — [2026-12-22-duplication.md](2026-12-22-duplication.md).

Within a tier, the first items come first. Every fix gets a test.

**Decided** (user, 2026-12-22): the old built-in chat and alert presets go (D#11).
The composites replace them.

### Tier 1 — done

Merged into `dev` in `f53de553` (`bugfix/audit-tier1`), except the items below that wait
for a decision. Hand checks: [2026-12-22-tier1-manual-review.md](2026-12-22-tier1-manual-review.md).

Decisions from the tier-1 run (user, 2026-12-22):
- **S#11, saved lights:** **Decided:** A. A one-time migration rotates each saved
  directional or spot light that has no rotation so it aims where it used to (at the
  world origin from its world position). Preset and archive imports get the same
  rewrite. Not built yet.
- **S#2, hidden cameras:** **Decided:** B. A camera's `hidden` affects the editor only;
  outputs ignore it. To blank an output, hide its layer. Not built yet.
- **P#1, collab scene delete:** **Decided:** option 3. Multi-document writes (removeTree,
  paste, duplicate, multi-select edits) travel as one `tx` message. The server hands each
  collection's hooks the whole set before applying or relaying anything; the scene-node
  hook unmounts a collab scene first, so the removes never reach the author. A `tx` is
  checked and applied all or nothing. Peers that don't support it get the single ops,
  which is today's behaviour. **Decided** too: when the author deletes the scene, the
  mounted side drops its link records.
- **P#2, spawned copies:** **Decided:** a variant of B. One runtime `spawn` document per
  spawn: `{ source: X, clip: C, overrides: { hidden: false, transform: <world pose> },
  startedAt, endsAt }`, placed in X's scene.
  - The copy follows edits to X. Deleting X ends it.
  - Renderers expand spawns into virtual nodes and layers through one hook; the tree and
    inspector don't see them.
  - The clip runs against the copy.
  - Children aren't copied, as today.
- **S#18, "queue" loop:** **Decided:** B. `scheduled_animation` gets a cycle start and a
  cycle length, and each tab computes its position as `(now - start) mod length`. No
  timers. Needs a migration.
- **P#6, feed capture cost:** **Decided:** (c), plus pausing redraws while a page is off
  air. One redraw per feed is shared by every canvas on the page, so a feed shown in
  several views is drawn once. The user plans to replace the 3D feed with a compose-scene
  display, so the shared capture is to be built for that use too.

### Tier 1 — broken today, and users see it (the original list)

1. **P#1** — deleting a mounted collab scene skips the collab unmount. It may delete the
   author's scene.
2. **P#2** — spawned copies never reach a tab.
3. **D#12** — six behaviour managers pass `_nodeState` to their nodes after a config edit.
4. **S#11** — directional and spot lights ignore their rotation.
5. **S#1** — shared objects placed in a scene are empty on every output.
6. **S#2** — output cameras ignore clips, graphs and parents. Fix this together with
   D#5, so that `ViewerPage` mounts `CameraCanvas`.
7. **S#3** — editor placeholders render on stream.
8. **P#3** — the two clipboard formats.
9. **D#1** — 3D text is not registered: no gizmo, no attachment, no picking. Fix this
   with the shared node shell, so the next kind can't miss it.
10. **P#4** — registries that hold one entry per node break with several canvases.
    Closing a camera view empties the avatar's bone, expression and material lists.
11. **C1** — a compose scene's colour choice is never applied.
12. **S#22** — a hand-added clip lane starts at 0.
13. **P#5** — compose clicking, outlining and send-to-3D ignore clip and graph moves.
14. **P#6** — 3D feed countdowns and progress bars freeze.
15. Small and clear:
    - **S#12** blend mode does nothing;
    - **S#18** "queue" loop mode behaves like "last";
    - **S#26** persist doesn't check the value range;
    - **D#13** spawned layers get `projectId: ''`;
    - **D#16** the assistant is warned about valid transform fields.

### Tier 2 — root causes behind several items

16. **P#22** — one way to deliver outside events into logic graphs. This also fixes S#20.
17. **D#5** — one reader each for transform, light and camera components. This also
    covers the open environment-intensity, background-image and hidden-camera gaps.
18. **D#11** — remove the old presets (decided above).
19. **P#23** — mount collab scenes through the mesh.
20. **S#4–S#10** — the remaining output-parity gaps.
21. **P#29** — finish moving tracking into nodes. **P#30** — logic node state is stored
    differently from behaviour node state.
21a. **P#13 — one asset reference for 2D and 3D** (decided). Plan:
     `plans/asset-references.md` on `feature/asset-references`. Order:
     1. the inventory and the shared reference shape (plan steps 1–2);
     2. the asset service, the picker and the migration (steps 3, 4, 6). This is useful
        on its own: presets keep their media, and deleting a used asset warns;
     3. the mesh "grant follows reference" access rule (step 5), as its own stage and
        tested in `packages/mesh` first;
     4. presets, archives, sharing and MCP (step 7), then the delete warning (step 8).

### Tier 3 — UI conventions

22. **P#8** — native alerts and confirms, some untranslated.
23. **P#9** — the Live2D panel follows none of the UI conventions.
24. **P#10** — inputs that commit on every keystroke or tick. **P#11** — behaviour panels
    should use `useMeshField`.
25. **P#12** — the scene tree's own context menus. **P#14** — a move deletes nodes two
    ways.
26. **D#2** — merge the receiver panels. This also fixes VMC's missing `vs-` handles.
27. **D#3** list keys, **D#6** window dragging, **D#7** graph rows, **D#8** modal frame.

### Tier 4 — each needs the user's decision (make it work, or remove the control)

28. **S#13** VMC host, **S#14** MediaPipe face/pose/hands checkboxes, **S#15** DOF AF
    delay/overshoot, **S#16** particle size-Y/emissive, **S#17** Live2D blink/breath,
    **S#19** effect order and duplicates, **S#21** plugin icons and tags.
29. (P#13 moved to tier 2, item 21a.)

### Tier 5 — consolidation with no live bug

30. **P#15–P#21**, **P#24–P#28**.
31. **D#4**, **D#9** (a styling pass of its own), **D#10**, **D#14**, **D#15**,
    **D#17–D#20**.
32. **S#23–S#25** — billboard/facing, font-size units, rotation units.

### Docs

Out-of-date docs, listed in P "Stale docs found": `clipboard.md`, `spawn.md`,
`sync.md`, the `SceneGraph.tsx:690` comment, and the repo `CLAUDE.md` line about
`useWsSync`.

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

### Round 2 decisions (user, 2026-12-22)

Round 2 merged into dev as 7bbe8fbe (`bugfix/audit-r2`). The `tx` lane
(`bugfix/r2-mesh-tx`) is not merged; the collab delete is built on it next.

- **P#1, deleting a mounted collab scene:** **Decided:** deleting a mounted scene on the
  collaborator's side only removes it from the local project. The author's grant stays,
  and the collaborator can add the scene again for as long as the author doesn't
  withdraw the grant. Agreed design (user, 2026-12-22):
  - The collab grant keeps full rights inside the scene and gives only read and update
    on the scene root.
  - A delete of a mounted root, seen whole as one `tx`, becomes a local removal: stop the
    subscription, drop the local copy without delete records, drop the link records. The
    offer stays under "Shared with you".
  - Undo of that removal adds the scene back from the author while the author is online.
  - The author's own delete stays a real delete and reaches the mounted side.
- **S#11, spot lights:** **Decided:** A. Migrated spot lights keep their position. The
  user expects no tester project to use spot lights.
- **P#2, stopping a spawn:** **Decided:**
  - stopping the source clip ends its copies, and switching a project off ends its
    copies;
  - a spawn gets an optional timeout;
  - a warning shows when the wired clip loops and no timeout is set, because looping
    clips aren't what spawn is meant for.
- **P#2, stale copies after a server restart:** **Decided:** A, in the mesh core. When a
  tab resubscribes, it drops runtime documents that the snapshot no longer has. **Marked
  for observation:** the user expects it may have side effects on other projects.

### Round 3 decisions (user, 2026-12-23)

Round 3 is on `bugfix/audit-r3` (dev + the `tx` lane + five lanes + the tx-check fix
bbda4ff4); full e2e 171/171. Not merged into dev yet.

- **Spawn Clip looping warning:** **Decided:** A. A frontend warning list
  (`nodeWarnings`) shown on the node card, with a help button.
- **Hidden layers in the compose editor:** **Decided:** a layer selected from the layer
  list keeps its selection chrome (outline and handles) even when it isn't shown, and can
  be dragged by it. Clicking or dragging in the viewport skips layers that aren't shown.
  (This reverses round 3's hiding of the overlay. Reading inferred: dragging the canvas
  away from the chrome doesn't move a hidden layer.)
- **Tabs that miss a removal:** **Decided for now:** A, flagged for review. A snapshot
  from a tab's own server is complete for its scope: what the tab holds there that the
  snapshot lists neither as a document nor as a tombstone is dropped locally (no
  tombstone, own unsent writes kept). After a server evicts or drops documents itself, it
  re-sends its tabs a snapshot. `evicted` and `dropped` become one mechanism.
  - **Flagged by the user:** they plan an in-depth review of the mesh structure, because
    they fear the mesh is losing the point of being easy to use.

### Rounds 3 and 4 merged (2026-12-23)

`bugfix/audit-r4` (round 3 plus round 4) merged into dev as e90848d6. Round 4 built the
three round-3 decisions:
- the Spawn Clip warning (7c819aec);
- the hidden-layer chrome (fba59266);
- snapshot completeness (fc7f1c01).

The user chose to keep snapshot completeness although the mesh review session suggested
holding it; the review may replace it.

## Feature ideas for the next run (user, 2026-12-25)

Ideas; the user asked on 2026-12-26 to build F1–F4 now, one by one (F5 is built on
`feature/raid-shoutout-action`):
- F1. Snapping: dragged elements snap to line up with other elements.
- F2. Even spacing: a context-menu action that spaces the selected elements evenly.
- F3. Remember collapse states: every collapsible thing in the editor (user, 2026-12-26).
- F4. Go through the theme again and replace the old frames baked into its
  elements with the new frame system (frame looks): the Kiraya theme (user, 2026-12-26).
- F5. Shout out an incoming raider automatically. Raid event and shoutout action
  both exist; the raid node doesn't hand out the raider's user id yet, which the
  shoutout needs.

Found while fixing stale docs (2026-12-25), not yet on the list: the graph editor polls
`GET /api/signal/graphs/:id/node-states` about every 500 ms for live port values
(`SignalGraphCanvas.tsx`), outside the mesh.
