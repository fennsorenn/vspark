# Plan: setup-session fixes (big pass)

> **Status:** in progress (see per-workstream status below)

> Branches: one per workstream, `feature/<name>` / `bugfix/<name>` off `dev` (named
> below). This plan seeds the work; each workstream can be picked up on its own and
> may be refined with the user.

## Goal

Fix the problems the user hit while setting up a stream with vspark on 2026-12-10, and
add the small features that setup showed were missing. The list came from the user;
the root causes below come from reading the code. Each one says whether it was
**verified** (checked against the code or reproduced) or is a **hypothesis** that
needs a runtime check first.

Already done the same day, not part of this plan: duplicating compose scenes (v0.20),
renaming compose scenes (on `dev`), the stopped-clip write flood (v0.19.3) and alert
text never being set (v0.19.4).

Dropped by the user: "Le" (an unfinished note) and an expression-source mixer (the
Tracking Mix's Face tab already covers it; the user hadn't seen it).

## Constraints

- **[decided]** (user, 2026-12-10) Global hotkeys on Windows move to an in-process
  native hook (`uiohook-napi`), instead of the separate `WinKeyServer.exe` that Windows
  Defender quarantines. The user also gets a clear in-app error and a Retry.
- **[decided]** (user) Video **and** audio, 2D layers **and** 3D nodes, play from one
  shared clock: play, pause, restart, seek and loops line up on every client, including
  OBS sources that load later. The editor preview follows the same clock.
- **[decided]** (user) The mouse wheel changes a number field only while that field
  has focus; otherwise the panel scrolls. There is no setting.
- **[decided]** (user) Gift subs: add filters, and set defaults so that gifted subs
  don't fire Sub alerts, and gift bombs and single gifts stay apart (see open point
  O1).
- **[decided]** (user) Resubs are a filter on the Sub alert ("New / Resub / Any",
  optional minimum months), not a separate trigger.
- **[decided]** (user) Alerts scale with their parent by building their parts in
  percent of the alert's box, with font sizes relative to it. Groups in general do not
  get a scale transform.
- **[decided]** (user) Frames are a new compose layer kind that shows only a frame:
  CSS or a 9-slice image, from a few built-in styles or custom code.
- **[decided]** (user) The name at the top of a layer's settings becomes the name
  field itself.
- **[decided]** (user) Wherever vspark draws a placeholder for an empty 3D group, it
  is hidden.
- **[decided]** (user) VRM 0.x avatars keep being supported; today all head axes are
  reversed on them.
- **[decided]** (user) Twist-bone repair is low priority.
- **[observed]** Compose order keys (`packages/shared/src/fracIndex.ts`) are base-62
  with mixed case and are generated in byte order. The frontend sorts them with
  `String.localeCompare`, which mostly ignores case, so `V` and `k` swap places.
  Verified: `['F','V','k','s']` sorts to `F,k,s,V` with `localeCompare`.
- **[observed]** Every user-facing text is i18n'd (en + de). Help pages and `vs-`
  handles come with each UI change (CLAUDE.md).

## Workstreams

The order follows impact. A–C are bugs in things the user uses every day.

### A. Compose layer order, reordering and drag and drop — `bugfix/compose-order-and-dnd`

1. **Layer order wrong, especially when nested** *(verified)*. Cause: the
   `localeCompare` sort above, at `ComposeLayerStack.tsx:684` (paint order),
   `ComposeTree.tsx:253, 530, 693, 753`, `composeHitTest.ts:193`,
   `mesh/layerWrites.ts:46` and `ComposeLayerProperties.tsx:174`, plus
   `presets/serialize.ts` (`_srcKey`). New layers in a group get duplicate keys
   (`'k','k',…`), and preset/composite children (`keysBetween` → `F,V,k,s`) paint in
   the wrong order.
   Fix:
   - one shared byte-order comparator in `@vspark/shared` (order key, then id), used
     everywhere;
   - a migration that re-keys sibling groups that have duplicate keys;
   - click picking (`layersAtClientPoint`) ranks by the full key path from the root,
     not one flat sort.
2. **Reordering doesn't always work** *(verified)*. `keyBetween` throws when the
   neighbours, taken in locale order, are byte-disordered or equal. The throw is
   uncaught inside `onDrop`, so nothing happens. This is fixed by A1. Then check at
   runtime that a `dragleave` that fires last can't clear `dropPos` before the drop.
3. **Drag and drop from the bottom drawer** *(verified, missing)*. Asset cards set
   `DND_ASSET`, but no compose drop target reads it. Fix: the tree rows, the scene's
   root drop zone and the compose preview accept drawer assets (image → image layer,
   video → video, audio → audio), and the create palette's tiles also work on the
   preview.
4. **Drag and drop adds instead of replacing** *(verified)*. Fix: dropping an asset on
   a layer of the matching kind, either on its tree row or on it in the preview,
   replaces that layer's asset. Holding a modifier key adds a new layer instead. New
   layers go into the group under the cursor.
5. **Rename at the top** *(decided)*. The heading of a layer's settings
   (`ComposeLayerProperties.tsx:342`) becomes the `vs-layer-name` input. The separate
   Name field further down goes away. Compose scenes get the same treatment (their
   name field from today moves into the heading).

Tests: a unit test for the comparator and for key generation in an empty group;
a frontend test for paint order with mixed-case keys; a migration test; e2e for
reordering inside a group, dropping a drawer asset, and replace versus add.

### B. Avatar — `bugfix/avatar-setup-fixes`

1. **VRM 0.x: all head axes reversed** *(hypothesis, strong)*. Nothing in the
   frontend or backend checks `vrm.meta.metaVersion`, and normalized rotations come in
   the VRM 1 convention (`rhylive_bone_mapper.ts:135`). Fix:
   - convert the pose for VRM 0 models right before `setNormalizedPose`
     (`Viewport.tsx:3324`), including the hip offset in `applyHipShift`;
   - check every source (VMC, iFacialMocap, MediaPipe, animations) on one VRM 0 and
     one VRM 1 model;
   - correct the comment at `Viewport.tsx:2338`, which states the axes the wrong way
     round.

   The user reports yaw is reversed too, so the right conversion must be confirmed at
   runtime, not assumed.
2. **The invert toggles didn't work together with post-processing behaviors**
   *(needs runtime)*. The iFacialMocap flips are in `protocol.ts:167`. Find out why
   they had no effect while post-processing behaviors (calibration, limits) were on
   the same avatar.
3. **Manual calibration has no effect on the arms** *(partly verified)*.
   `Viewport.tsx:3230-3271` overwrites the upper-arm rotation after the backend chain
   whenever the VMC arm calibration isn't at its defaults. That discards manual
   calibration on the upper arm. Reproduce with the user's setup, then fix:
   - make the two calibrations compose instead of one overwriting the other;
   - apply the Euler-angle multipliers in a bone-aligned swing/twist frame relative
     to the rest pose (`pose_manual_calibration.ts:55-84`; the current ZYX Euler
     angles break for a bent elbow and for arms reaching forward);
   - mirror the right side.
4. **Props on bones don't hide or delete** *(verified)*. `BoneAttacher`
   (`Viewport.tsx:410-440`) moves the inner group under the bone, so the wrapper's
   `visible` no longer reaches it. Its cleanup calls `scene.add(group)`, which brings
   a deleted prop back at the scene root. Fix:
   - set `visible` on the moved group;
   - on cleanup, remove the group from the bone (or return it to its original
     parent), never to the scene root;
   - use `useLayoutEffect` with dependencies.
5. **Hide the placeholder of empty 3D groups** *(verified)*. `ModelNode` draws a blue
   cube for any node without a model unless it is a container (`Viewport.tsx:5707`,
   cube at 5737). Groups count as containers too. Also check that no placeholder shows
   in camera views or the stream.
6. **Twist bones, low priority** *(needs runtime)*. Forcing twist bones distorts the
   mesh heavily, and it stays distorted after the option is turned off. Suspects:
   - teardown doesn't restore the bind/rest state;
   - the twist split uses the raw quaternion including rest rotation
     (`twistBones.ts:184-211`; it should split `rest⁻¹·q`).

   Also the docs `twist-bones.md` and `frontend.md` describe model-provided twist
   bones being driven, and `ARM_ROLL_UPPER_SHARE`, neither of which matches the code.

### C. Alerts and stream events — `feature/stream-event-filters`

1. **Gift subs** *(verified)*. A single gifted sub or a gift bomb fires the Gift alert
   and also one Sub alert per recipient. Fix:
   - `overlive_gift_bomb` gets a count filter (single / multiple / any, plus a minimum)
     and a tier filter, shown in the Gift alert's settings;
   - the Sub alert's default for gifted subs becomes "not gifted";
   - see O1 for defaults and for existing alerts.
2. **Resub** *(verified, missing)*. `overlive_subscription` gets a `resub` filter
   (new / resub / any) and a minimum-months filter, and it outputs `streak`. The Sub
   alert's settings show them. The help says that Twitch only reports a resub when the
   viewer shares the resub message.
3. **Alerts in percent** *(decided)*. Build the alert preset's parts (badge, message)
   in `%` of the alert's box, with font sizes relative to the box (container query
   units). Then resizing the alert, or placing it in a scaled group, scales everything
   inside. Existing alerts keep their pixel sizes unless converted (O2).
4. **Recent events / latest follower widget**:
   - **Style:** row background colour, corner radius, spacing, padding, text shadow,
     font weight. Each is a CSS variable in `widgetCss`/`listCss` and a `widgetLook`
     setting.
   - **Font picker:** choose from a list instead of typing (reuse one if it exists).
   - **More options for "latest only":** for example which event types, the label
     layout, showing the amount or months, and how long an entry stays.
   - **Load the latest events at start** *(needs investigation)*. Today the widget
     fills only from events since vspark started. Check whether overlive/Twitch can
     return the latest followers/subs (Helix) to seed the tally. Otherwise keep the
     tally across restarts.
5. **Chat commands**:
   - **Discoverability:** the counter (`${count}`) and minimum-rank options exist
     (`actionCore.ts:482-500`, `chat_rank`), but the user didn't find them and found
     them hard to configure. Look at the command's settings UI with the user and
     redesign so counter and rank are visible and clearly set up.
   - **Per-user counter:** count per chatter in addition to per command.
   - **VIP** as a rank, which needs `isVip` from the chat badges (overlive drops
     `badges` today, `chat_command.ts`).

### D. Shared media clock — `feature/media-sync` (part of I step 2, decided 2026-12-11)

*(**done** — merged to `dev` as 21accb9f; see
[media.md § Shared media playback](../modules/media.md#shared-media-playback).
Shipped: D1, D2, D4, and D3's visibility anchor. D3's OBS program-scene anchor and
D5 shipped later with the audio output, I step 2 (**done**, merged from
`feature/audio-output`; see [audio-output.md](../modules/audio-output.md)).)*

**Decided by the user (2026-12-11):** media sync is done together with the audio
output (I step 2), because the audio output plays layer audio next to muted
viewers.

- **D1** Playback state is persisted in SQLite, like `clip_playback`.
- **D2** Only the backend writes playback state for clip event lanes (it dispatches
  the clips' media events); tabs only follow.
- **D3** Autoplay media anchors to the moment its layer became visible (written once
  by the backend; again after hide/show) — and, with an OBS connection, to the
  moment OBS switched to a scene showing it.
- **D4** The backend's clock is the reference. Start times are written in backend
  time; the mesh's per-link clock translation (`clockFields`) maps them to each
  peer. Mesh gap to close first: clock fields are localized with offset 0 until the
  link's first clock sample, and never re-localized when the estimate moves (see
  "Mesh clock" below).
- **D5** The audio output plays media of scenes on air: the OBS program scene with
  an OBS connection, otherwise the scenes picked in the audio settings.

**Mesh clock (proposed, awaiting the user's choice):** (1) hold clock-field data on
a link until its first clock sample; (2) re-localize and re-deliver docs when a
link's offset estimate jumps (> ~10 ms), keeping the sender's raw timestamps.

*Done: (1), as a connect-time clock handshake — a link subscribes only after its
first clock sample or a 1 s timeout (`clockHandshakeTimeoutMs`); see
[mesh.md § Clock fields](../modules/mesh.md#clock-fields). **Decided** (user): the
backend is the clock reference; (2) is a possible later follow-up, not built.*

Original design notes:

Today every client plays its own `<video>`/`<audio>`. `media_control` commands are
events with no time, and they are lost for clients that join later. The design is
done (constraint above); it reuses what animation clips already do:

- **State:** a mesh document per media entity `{state, startEpoch, pausedAtT, speed,
  loop}` (like `clip_playback`, `packages/shared/src/clipPlayback.ts`). The
  `media_control` node and the editor's play buttons write it instead of only sending
  an event.
- **Clock:** the mesh's peer clock offset (`packages/mesh/src/peer.ts` `clockOffset` /
  `toLocalTime`) puts `startEpoch` on each peer's clock.
- **Follower:** in each video/audio element (2D `ComposeLayerStack`, 3D `VideoNode`),
  compute the target time `playheadAt(...)` (wrapped by duration when looping). Above
  about 100 ms of drift, seek. For small drift, nudge `playbackRate`.
- **Autoplay** layers without any command anchor to a shared epoch as well, for
  example when the layer became visible.

Tests: playhead maths and drift correction as unit tests; e2e with two pages
(editor and viewer) checking that `currentTime` agrees within a tolerance.

### E. Editor UX — `bugfix/numeric-wheel-focus`

- **Mouse wheel** *(decided)*: `numericInputs.tsx:215-231` steps the value only when
  the field has focus. Otherwise it returns without `preventDefault`, so the panel
  scrolls.

### F. Hotkeys on Windows — `feature/hotkeys-uiohook`

- Replace `node-global-key-listener` with `uiohook-napi`. It runs in-process with no
  separate exe, and keys still reach other apps.
  - Stage its prebuilt binary next to the bundle the way `stageKeyHook.mjs` does
    today, for Windows and Linux in `release.yml`.
  - Map its key codes to the names the `system_hotkey` node and `keymap.ts` use.
- Hotkey status `{state, message}` on the mesh, like the output-window status. The
  node card or a banner shows a clear reason, with **Retry**, which resets `failed`.
  Also catch the helper dying after it has started (today that is silent).

### G. Frame layer — `feature/compose-frame-layer`

- A new compose layer kind, `frame`, that only draws a frame. Two modes:
  - **CSS:** border, radius, gradient and shadow from a few built-in styles, or custom
    CSS;
  - **9-slice image:** an asset plus slice insets, using `border-image`.
- It comes with a create-palette tile, settings, en/de translations, a help section
  and an e2e test.

### H. Expression limits — `bugfix/expression-limits` (done)

*Status: done — merged into `dev` as `2da170a2` (feature commit `f774b5ef`), 2026-12-13.
Follow-up "shift instead of cap" (below) merged as `d92664a5` (fix commit `7903e2c7`),
2026-12-13. Follow-up "per-emotion strength" (below) merged as `fe52d0e9` (feature commit
`dd5ef653`), 2026-12-13. Pending: the user's live check of the shift. The user's models
are VRoid models.*

> Correction (2026-12-13): earlier versions of this section said the user's model is a
> perfect-sync (ARKit) model. That was wrong — the user does not have a perfect-sync
> model; their models are VRoid.

Weaknesses found in `packages/shared/src/blendshapeLimits.ts`:
- no smoothing, so the winner of an exclusive group flips and the face pops;
- a hard ceiling instead of scaling, so lipsync flat-tops while smiling;
- no ARKit perfect-sync names in the default patterns;
- `defaultExpressions` bypass it.

**The user's problem (O3, answered 2026-12-13):** on the user's (VRoid) model, an
emotion expression (e.g. happy) already has the mouth open in its own pose, and the
face-tracking shapes that produced the emotion open it again on top. The sum distorts
the face (teeth through the chin). The existing Expression Limits clamps do not
address this.

**Decided** (user, 2026-12-13):
- **Overlap table per model file.** For each emotion expression and each other
  expression / morph target, measure how much of that shape the emotion already
  contains: the projection of the emotion's vertex deltas onto the shape's vertex
  deltas, over all meshes. Measured in the **backend** from the VRM file (glTF morph
  data) and stored per model file — not in the browser.
- **New rule "emotion overlap"** in the Expression Limits behavior, running in the
  backend, **on by default**: a tracked shape is capped at
  1 − Σ(overlap × emotion weight). *(Superseded for the mouth shapes by the shift,
  see the follow-up below; other shapes keep this cap.)*
- **Deferred:** the other weaknesses listed above (no smoothing, hard ceiling instead
  of scaling, no ARKit names in the defaults, the `defaultExpressions` bypass).
- **No shipped VRoid default table.** The user first asked for a built-in overlap
  table for VRoid models; accepting measurement in the backend from the model file
  made it unnecessary, so none ships.
- **On by default** also for existing behaviors: configs saved before the rule
  existed get it switched on (`normalizeBlendshapeLimits` treats a missing
  `overlap` as enabled).

**What shipped** (descriptive — see
[component-managers.md](../modules/component-managers.md#blendshapelimitermanager--blendshape_limitermanagerts)
for detail):
- `packages/backend/src/vrm/shapeOverlap.ts` measures a `ShapeOverlapTable`
  (`table[expression][shape]`) from the GLB's morph data; the new signal node
  `model_shape_overlap` feeds it into `blendshape_limits`' new `overlap` input.
  The `BLENDSHAPE_LIMITER_TEMPLATE` gained `scene_entity → model_shape_overlap`.
  The table is cached in memory per file (path + size + mtime) and measured off the
  frame path; it is not persisted, so it is re-measured after a backend restart
  (~90–160 ms per VRoid model).
- Rule (in `@vspark/shared/blendshapeLimits`): every non-emotion shape S is capped at
  `max(0, 1 − strength · Σ_E overlap(E,S) · weight(E))`; runs after the groups,
  before the clamps. Emotions themselves are untouched.
- Overlap is a per-vertex projection clamped per vertex. Implementer's note: a plain
  global projection was tried first and saturated at 1 for VRoid's whole-face
  emotions.
- Editor "Emotion overlap" section in the Expression Limits panel (switch, strength,
  emotion name list); help paragraph in `#expression-limits`.
- Measured on the user's VRoid model (Fenn.vrm): happy shows `aa` 0.93 and blink
  0.65; surprised `aa` 0.77, blink 0; relaxed / sad / angry little mouth. The old
  hand-tuned joy clamps (blink 0.5, mouth 0.6) are unchanged and still apply after
  the overlap rule.

**Follow-up: shift the tracked mouth instead of capping it** (fix commit `7903e2c7`,
merged into `dev` as `d92664a5`, 2026-12-13; pending the user's live check).

Problem with the cap: on VRoid, happy already holds ~99% of a full `aa`, so the cap
froze the tracked mouth while the emotion was on — talking did nothing.

**Decided** (user, 2026-12-13, after comparing renders of several options):
- The tracked **mouth** shapes are **shifted** instead of capped. User's framing:
  "shift the scale of aa ... 0..1 range mapped to -1..0". Values go negative: a
  closed tracked mouth cancels the emotion's open mouth (the smile remains), a fully
  open one gives it back.
- The emotion's movement is **fitted** out of the shifted shapes present in the frame
  (non-negative least squares) and each shape is lowered by its fitted share. A naive
  per-shape shift (each shape lowered by its own overlap) was rejected: it subtracts
  the emotion several times, and the renders showed collapsed mouths.
- Shapes **not** in the shift list keep the old cap, so the emotion's eyes stay.
- The default shift list holds the mouth-opening shapes and vowels, deliberately
  **not** the emotions' own mouth parts (e.g. `Fcl_MTH_Joy`), which would take the
  smile away.

What shipped (descriptive — detail in
[component-managers.md](../modules/component-managers.md#blendshapelimitermanager--blendshape_limitermanagerts)):
- Rule: each shift-list shape S is lowered by `strength · Σ_E c(E,S) · weight(E)`,
  where `c(E,·)` is the Lawson–Hanson `nnls` fit of E over the shift shapes in the
  frame (Gram matrix of shape dot products). Fits are cached per (emotion, shape
  set); the rule costs ~10 µs per frame. New `OverlapRule.shift?: string[]`, default
  `DEFAULT_SHIFT_PATTERNS`.
- Lowered expressions are rewritten to their bound morphs by name (e.g. `aa` →
  `Fcl_MTH_A`), because three-vrm clamps expression weights to 0..1; the viewer writes
  morphs directly. Each such morph gets every frame expression's share of it, since
  the direct morph write overwrites what expressions wrote. Verified: nothing after
  the interceptor chain clamps blendshape values (the bus clamps when composing
  slots, before the interceptors).
- Clamp rules: the floor only applies when a rule sets `min > 0`, so the shipped
  "joy limits mouth open" clamp no longer raises shifted values back to 0.
- Measurement: `measureShapeOverlap` returns a `ShapeModel` (overlap table + fit
  data); ~350 ms on the Final Streaming Model (was ~150 ms), still once per file in
  the background. Port names unchanged, so the graph template did not change.
- Measured on the Final Streaming Model: happy ≈ 0.77·`Fcl_MTH_A` + 1.015·`Fcl_MTH_E`
  + 0.29·`Fcl_MTH_O` (the rest is smile that no vowel covers).
- Panel: a second name list "Shifted shapes" in the Emotion overlap section; en/de
  strings (`overlapShift`) and the help text updated.

**Follow-up: per-emotion strength** (feature commit `dd5ef653`, merged into `dev` as
`fe52d0e9`, 2026-12-13).

Problem: renders showed surprised losing its open mouth entirely under the shift (on
VRoid its mouth is almost all vowel shapes). User's request: "add a slider per
expression to reduce the limiting effect".

**Decided** (user, 2026-12-13, chosen from two layouts): one row per emotion with one
strength slider, not one slider per spelling.

What shipped (descriptive — detail in
[component-managers.md](../modules/component-managers.md#blendshapelimitermanager--blendshape_limitermanagerts)):
- `OverlapRule.emotions` is now `OverlapEmotion[]` (`{ id, label?, patterns, strength? }`,
  was `string[]`), default `DEFAULT_OVERLAP_EMOTIONS` (joy, angry, sad, relaxed,
  surprised with their spellings); `DEFAULT_EMOTION_PATTERNS` remains as the flattened
  list. A row's strength (0..1, default 1) multiplies the emotion's weight, so it
  scales both the shift and the cap, on top of the rule's overall strength. A name
  matched by two rows belongs to the first. Strength 0 holds back nothing, but the
  expression still counts as an emotion (it is never shifted or capped itself).
- `normalizeBlendshapeLimits` converts an old saved `emotions: string[]` into one row
  per name.
- Panel: emotion rows (name, spellings, strength slider, remove ×) and "+ Add emotion";
  handles `vs-bslimits-overlap-emotion-label` / `-emotion-strength` /
  `-emotion-remove` / `-add-emotion`, blessed and covered in
  `e2e/tests/cov-expression-limits.spec.ts`. en/de strings (`addEmotion`,
  `newEmotion`, updated `overlapEmotions`); help `#expression-limits` explains the
  slider (e.g. keeping more of surprised's open mouth).

### I. Settings window and audio output — `feature/settings-window`, `feature/audio-output`

**Problem:** every viewer page plays the project-wide sounds (Play Sound node,
Action sounds, TTS — `mesh/soundCues.ts`, `ViewerPage.tsx`), whatever scene it
shows. Each open viewer (OBS browser source, output window, browser tab) plays to the
local device as well, so with several viewers every sound plays several times.

**Step 1 — Settings window** *(decided; **done** — merged to `dev` as bb0a4d83, 2026-12-11)*: one Settings window with tabs, opened by
the existing settings button in the top bar. Tabs: **Audio** (new, step 2),
**Accounts** (today's Overlive accounts modal), **Updates** (today's update
settings), **Plugins** (today's plugins window). Connections stays in the top bar,
as do undo/redo, media pickers, the assistant and audio preview. The existing
content moves in unchanged.
Shipped with tabs Accounts / Updates / Plugins (`SettingsWindow.tsx`; the Audio
tab arrives with step 2). See [frontend.md](../modules/frontend.md#settings-window--componentseditorsettingswindowtsx).

**Step 2 — Audio output** *(**done** — merged to `dev` from `feature/audio-output`,
together with D3's OBS anchor and D5; see
[audio-output.md](../modules/audio-output.md). Not verified yet (needs the user's
OBS): `obsSourceActiveChanged` at the default page permission level, and OBS
Application Audio Capture of the Electron app on Windows. Claude's choices, not
confirmed by the user: 3D audio plays non-positionally on the audio page; the
German terms listed in i18n-help.md's vocabulary.)* Groundwork done (merged to `dev` as 397e5f2d): mesh
**presence documents** (`ModelDecl.presence`), see
[mesh.md § Presence documents](../modules/mesh.md#presence-documents). Next: viewers
publish a `viewer_presence` document and the backend picks the audio output from
them. A project setting on the Audio tab:

- **Viewer: auto** — picks the outputs automatically: one Electron output window if
  any exist, otherwise browser sources. *Decided (for now):* not all browser sources (that
  repeats the bug when two vspark sources sit in the same OBS scene) but one, chosen
  via the OBS websocket connection from the program scene; without a connection,
  one fixed scene plus a hint to pick manually.
- **Viewer: manual** — the user picks the compose scene(s) that play the sound;
  picking several shows a warning. *Decided (for now):* a scene shown both as an Electron
  window and as a browser source/tab plays only in the window.
- **Dedicated audio – web source** — an audio-only page (`/audio/<project>`) added to
  OBS as its own browser source.
- **Dedicated audio – application source** — a fully transparent off-screen window
  in the output-window app plays the audio page; OBS captures it with Application
  Audio Capture (per process, so every window of the app is heard). An audio device
  selector (`setSinkId`) also allows a virtual cable as an "audio input".
  *Decided:* offer the device selector wherever an Electron window plays sound.

Notes:
- *Decided:* media sync (D) is part of this step; the audio output also plays the
  audio of video/audio layers (D5), viewers show them muted.
- *Decided:* on-air detection falls back from the OBS websocket to browser-source
  events (`obsSourceActiveChanged`) to "page loaded".
- The editor plays sound only as a local monitor (audio preview on) in every mode.
- The output-window process must also start when the audio window is needed (today
  only when a scene has OBS window capture on).
- To check on Windows: OBS Application Audio Capture records Chromium's audio helper
  process (process tree). Built-in OBS on Linux has no per-app capture as far as
  known; there the device selector is the route.

## Open points for the user

- **O1** Gift defaults: a new Gift alert defaults to "multiple (gift bombs)", and a
  second preset (or a setting) handles single gifts. Or should a new Gift alert
  default to "any"? And should existing Sub alerts be switched to "not gifted"
  automatically?
- **O2** Should existing alerts be converted to percent, or only new ones?
- **O3** Expression limits: which problem shows — popping between emotions, blinks
  blocked while smiling, or the mouth stuck while talking and smiling? Is the model a
  perfect-sync (ARKit) model?
  *Answered (user, 2026-12-13):* the mouth opens twice
  (emotion pose + tracked shapes) and distorts the face. The model is a VRoid model,
  not a perfect-sync (ARKit) one (corrected 2026-12-13). See
  [H](#h-expression-limits--bugfixexpression-limits-done).
- **O4** Release: a minor release per finished workstream, or one release at the end
  of the pass?

## Out of scope

- An expression-source mixer (dropped by the user).
- A scale transform for groups in general (the user chose percent alerts).
- Sub, gift, follow, raid or bits triggers for Actions (found missing; not on the
  list).
- Code-signing releases.

## Acceptance / verification

- `pnpm lint` and `pnpm test` pass. Every workstream adds the tests named in it, and
  each test fails without the fix where the item is a bug.
- E2E specs for UI changes run on free ports (`PW_FRONTEND_PORT` /
  `PW_BACKEND_PORT`), and `controls.mjs bless` is run for new handles.
- Runtime checks: VRM 0 versus VRM 1 with each tracking source (B1–B3), and two
  clients' video time in sync (D). Hotkeys are checked on a Windows machine with
  Defender on (F).
- en/de translations and help sections for every new setting.

## Output

Each workstream merges into `dev` when done. Releases follow O4.
