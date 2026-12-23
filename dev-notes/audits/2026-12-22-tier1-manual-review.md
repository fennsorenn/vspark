# Manual review after the audit fix runs (2026-12-22)

> **Status:** open. These are checks for the user to make by hand in the running app.
> They cover what the tier-1 fixes changed, as merged into `dev` in `f53de553`
> (branch `bugfix/audit-tier1`).
>
> Automated checks are done:
> - lint;
> - every unit suite;
> - e2e: 170/171 pass. The one failure is the `cov-video-offair-frames` frame-rate test,
>   which fails on dev too.
>
> This list covers what tests can't judge: how things look, how they feel, and real
> devices. Items refer to the fix list in
> [2026-12-22-surfaces-dead-options-drift.md](2026-12-22-surfaces-dead-options-drift.md).

## Priority 1: changes you will notice, or that touch real data

1. **Light direction in your existing projects** (S#11).
   - Directional and spot lights now shine along their rotation. Lights saved with no
     rotation used to aim at the middle of the scene; until the migration lands
     (decided 4A, not built yet) they now shine sideways along -Z.
   - Check: open an existing project with directional or spot lights, and a new project
     (its seeded lights were adjusted to aim as before).
2. **Output cameras and the viewer page** (S#2). The viewer page now uses the same camera
   view as compose camera layers, and cameras follow clips, graphs and parent groups.
   - Check: an OBS source or output window per camera, a compose camera layer, a camera
     parented to a moving group, and a camera moved by a clip.
   - Compare framing, background image, environment brightness, effects and shadows with
     before.
   - Known for now: a hidden camera blanks its compose layers. Decided 5B changes this,
     but it isn't built yet.
3. **Copy and paste everywhere** (P#3). Try each copy with each paste:
   - copy from a tree menu, paste with Ctrl+V, and the reverse;
   - Ctrl+C/V of scene nodes and of compose layers;
   - the preset library's Copy and Paste;
   - copying in one tab and pasting in another;
   - Ctrl+C/V inside the graph canvas, which keeps its own behaviour.
4. **Every flat-mounted 3D kind still renders and behaves** (D#1, shared node setup).
   - Kinds: particles, billboards, video, 3D text (both kinds), feeds, Live2D.
   - For each, check that it shows, can be selected, gets a gizmo, moves, faces the
     camera when set to, fades with opacity, and attaches to a bone. 3D text is new on
     the gizmo and the bone.
5. **Shared objects on outputs** (S#1). Place an object shared by a collab partner, then
   open an output page or OBS source. It should show the object's content.
   - Also check that the editor's direct connection to the partner keeps working while
     the output is open; a review found and fixed a double-feed problem here.

## Priority 2: behaviour changes in specific features

6. **Compose scenes with a colour choice** (C1). The colour choice is now actually
   applied, so a scene whose layers used to ignore it may look different.
7. **Compose with moving layers** (P#5). Play a clip that moves a layer, or let a graph
   move it. Clicking it, its selection outline and "send to 3D" should follow where it
   is shown.
8. **New clip lanes** (S#22). Add a scale or opacity lane by hand and play it before
   adding keyframes: the object should stay as it is.
   - Existing hand-made lanes with no keyframes still start at 0 (not migrated).
9. **3D feed widgets** (P#6). A countdown or progress bar on a 3D feed should update
   live. Watch the frame rate with one feed, and with the editor and a compose camera
   view showing the same feed. See decision 6.
10. **VMC and iFacialMocap "Blend: Additive"** (S#12). Tracking should now add on top of
    an idle animation.
    - A behaviour whose graph you edited by hand shows a "Template update" badge and
      keeps the old behaviour until reset.
11. **Several canvases** (P#4).
    - Open and close compose camera views while an avatar is selected. Its bone,
      expression and material lists in the properties panel should stay.
    - Expression-driven features keep working.
    - God rays in a camera view still find their sun.

## Priority 3: low risk, mostly invisible

12. **Placeholders** (S#3): an empty feed template or a missing camera shows a grey box
    in the editor, and nothing on an output.
13. **Persist ranges** (S#26): a graph persisting a negative light brightness, or an
    opacity above 1, saves the clamped value.
14. **The assistant** (D#16) no longer warns about opacity or shadow fields when it edits
    a transform.
15. **Spawned copies** (D#13) carry their project id. Spawned copies still don't render
    at all; decision 2 is open.
16. **Behaviour settings** (D#12): nothing visible should change. Calibration and
    captures should survive a settings edit.

## Found by the reviewers, not fixed (moved to the fix list)

- The forearm-twist registry has the same several-canvases bug as P#4
  (`twistBones.ts`).
- Material edits from the properties panel apply to the first canvas copy only
  (`MaterialSection` `getVrm`).
- `POST/PUT /api/track-clips/:id/lanes` don't validate `targetKind`.
- Existing hand-made lanes with no keyframes start at 0.
- `SceneIncludeLayer` rebuilds its colour choice on every render.
- A node parented under a kind that renders no children (light, audio, camera,
  godray caster) or under a flat-mounted kind isn't rendered.

---

# Round 2 (`bugfix/audit-r2`, merged into dev as 7bbe8fbe)

These lanes are in the round-2 branch: light migration, hidden cameras, queue loop,
shared feed capture, spawn documents. The `tx` lane is on its own branch,
`bugfix/r2-mesh-tx`, waiting for a decision.

## Priority 1

R1. **Saved lights look as before** (S#11, migration 070).
   - Open an older project with unrotated directional or spot lights. They should light
     the scene as they did before tier 1, and they now show a rotation in the inspector.
   - Look for the backend start-up log line `[db] 070_light_aim:`. It reports the lights
     it kept unrotated:
     - on a bone or under a bone-attached parent;
     - in a mounted collaborator's scene;
     - lights moved by a clip ("animated"). Those used to re-aim at the origin every frame
       and now keep a fixed direction.
   - **Spot lights** are aimed from where they sit, one unit lower than the old light, so
     their spot is smaller and brighter. See the open decision on this.
   - Old preset files and archives imported now get the same rewrite. Presets saved from
     now on carry `lightsFollowRotation: true`.
R2. **Spawn Clip works again** (P#2). It had been broken since 2026-10-04.
   - A copy should show in the editor, in camera views, on outputs and inside scene
     instances, and its clip should animate it.
   - Editing the original changes the copy. Deleting the original, its scene or the clip
     ends the copy.
   - Copies aren't in the tree and can't be selected.
   - In collab, the copy shows for partners who mounted the scene.
   - Known: a looping clip's copy never ends unless something is deleted (open
     decision). Tabs that stay open across a server restart keep old copies (open
     decision).
R3. **Hidden cameras** (S#2, decision B). Hiding a camera with its eye no longer blanks its
   outputs. Hiding its compose layer does, and so does hiding a group or include layer
   around it. That also applies to every other layer kind inside: they used to stay
   visible.
   - If a project hid a camera to blank an output, that output now shows the camera.

## Priority 2

R4. **Repeating animation queue** (S#18). Queue two or three clips of different lengths
   with `loopMode: 'queue'` (REST/MCP) and watch two passes in two tabs. The switch at the
   wrap should be clean and in sync. 'last' and 'none' are unchanged.
R5. **3D feeds** (P#6).
   - A feed shown in several camera views is drawn once per change.
   - Countdowns tick in every view, and a resize or template edit shows everywhere.
   - On an off-air output the feed stops redrawing even at a reduced off-air frame rate,
     and catches up within about one capture once the output is back on air.
   - The editor viewport, which shows demo data, still draws its own copy.

## Priority 3

R6. Layers inside a hidden group are invisible but can still be clicked and selected in
   the editor (not fixed: hit testing only checks a layer's own flag).
R7. Video and audio layers inside a hidden group keep playing, with audio, as before.

## To observe over time

O1. Dropping runtime documents on resubscribe (P#2 decision 4A). Watch for runtime state
    that disappears after a reconnect when it should have stayed: graph overrides, live
    values, spawns, and anything plugins keep on runtime channels.

---

# Round 3 (`bugfix/audit-r3`, not merged into dev yet)

Contains the `tx` message (round 2's held lane) and: local collab delete, spawn stop and
timeout, resubscribe drop, hidden-layer hit testing, stale docs.

## Priority 1

R8. **Removing a mounted collab scene** (needs two linked servers).
   - On the collaborator's side, deleting a mounted scene asks "Remove the shared scene …
     from this project?". The author keeps it.
   - The scene disappears in every open tab of the collaborator's server. Check that the
     author's scene is untouched.
   - It is still listed under "Shared with you", and **Mount** brings it back with the
     author's current state.
   - Undo (Ctrl+Z) mounts it again while the author is connected. With the author offline
     you get a toast naming them.
   - When the author deletes their own scene, it still disappears on your side.
   - Multi-document edits (subtree delete, paste, multi-select) are now all or nothing: if
     the server refuses one part, the whole edit rolls back.
   - The collab grant on the scene root no longer includes delete. Migration 072 narrows
     stored shares; the offer still shows as editable.
   - Known: a tab that is disconnected during the removal still shows the scene after it
     reconnects (open decision).
R9. **Tabs left open across a backend restart** (observation item O1 starts here).
   - Spawned copies from before the restart disappear, including looping ones.
   - Graph overrides, data fields and runtime variables go back to their saved or empty
     state until the graphs fire again. Before, they kept their old values.
   - Possibly brief double audio right after a restart, until the new server publishes its
     audio route.

## Priority 2

R10. **Stopping spawns.**
   - Spawn Clip has a new timeout input, in seconds. The copy ends at the clip's end or the
     timeout, whichever comes first.
   - Stopping the clip (timeline, REST, MCP) removes all its copies. Switching the project
     off removes them.
   - Pausing, or the original's own run ending, doesn't.
   - Logic help has a new "Spawning copies" section. There is no warning on looping clips
     yet (open decision).
R11. **Hidden layers in compose.**
   - Clicking where a layer inside a hidden group or included scene sits selects what's
     shown underneath. The same applies to Alt cycling, "Send to 3D" and file drops.
   - Selecting such a layer in the tree still works, but its outline and handles don't show.
   - Known: dragging on the canvas still moves a selected hidden layer (open decision).

## Priority 3

R12. Docs: CLAUDE.md's frontend load path, the data channels row in ARCHITECTURE.md, and
    the ImageColors anchor were corrected.

## Design review (user, 2026-12-23)

D1. **Mesh structure, in depth.** The user fears the mesh is losing the point of being
    easy to use ("used like a store"). Material for that review, from the audit rounds:
    - the `tx` message and `beforeTx` hooks, including hooks that evict;
    - descendants-only grants and the collab grant split;
    - eviction (`evict`) and the resubscribe drop (`dropped`), being merged into "a
      snapshot from your own server is complete" (decision A, provisional);
    - `ValidateContext.tx` for checks that look up other documents;
    - all-or-nothing per deciding peer, not overall;
    - hooks whose side effects aren't undone when a write is refused afterwards.

---

# Round 4 (`bugfix/audit-r4`, on top of round 3; neither merged into dev yet)

Full e2e: 170/171, the only failure the known off-air frame-rate flake (4.67 fps, limit 3).

## Priority 1

R13. **Tabs after a reconnect** (snapshot completeness, provisional; design review D1).
   - A tab that was offline while a collaborator removed a mounted scene drops that scene
     when it reconnects. Before, it kept it.
   - After a collab author restarts, the collaborator's tabs drop the author's old runtime
     state too, not just the collaborator's server.
   - Watch for documents vanishing from an open tab after a reconnect when they should
     have stayed (extends observation O1 to saved documents).

## Priority 2

R14. **Hidden layers in compose.**
   - A hidden layer selected in the layer list shows its outline and handles again.
   - Dragging inside its outline moves it, and the handles resize and rotate it.
   - Clicking or dragging elsewhere in the preview skips it, as before.
R15. **Spawn Clip warning.**
   - A Spawn Clip node whose clip loops, with no timeout, shows a yellow warning on its
     card with a `?` button to the help.
   - It disappears once a timeout is set, a timeout is wired in, or the clip stops looping.
   - With the clip wired in, the warning appears only once the node has received it.
