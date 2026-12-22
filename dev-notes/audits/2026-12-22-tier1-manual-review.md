# Manual review after the tier-1 fix run (2026-12-22)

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
