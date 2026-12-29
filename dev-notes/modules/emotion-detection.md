# Emotion Detection

> **Status:** implemented (2026-12-08, branch `feature/emotion-detection`, stacked on
> `feature/arkit-shapes-tap`), released in vspark v0.18.0 (2026-12-09). The release bundle
> needed a `@vspark/shared/emotionDetection` alias in `packages/backend/bundle.mjs` (commit
> `6d7e8de8`). **Not yet run in the live app**: no
> live test, no real calibration. Plan and owner decisions:
> [`../plans/emotion-detection.md`](../plans/emotion-detection.md).

The `emotion_detection` behavior ("Emotion Detection", avatar only) maps the tracker's **raw
ARKit face vector** (52 shapes, before any mapping to the avatar) to the strength of
user-configured emotions, with a small model fitted per user from calibration captures, and
**replaces** those emotions' expressions in the avatar's merged blendshape frame. The fixed
emotion rows of `arkit_vrm_mapper` stay where they are; they are overridden while the behavior
is on and apply again when it is off.

Nothing is trained offline: the model is fitted in closed form whenever the profile or the
emotion list changes.

## Where the code is

| Part | Path |
|---|---|
| Maths (pure) | `packages/shared/src/emotionDetection.ts`, subpath `@vspark/shared/emotionDetection` |
| Nodes | `packages/backend/src/signal/nodes/emotion_{profile,detect,capture,apply}.ts` |
| Behavior | `packages/backend/src/behaviors/emotion_detection/{graph,manager,source}.ts` |
| Profile document | migration `051_emotion_profiles.sql`, `shared/src/models/emotion.ts`, `backend/src/behaviors/emotion_detection/stored.ts` (`@stored`, `guardEmotionProfile`), `backend/src/sync/resources.ts` |
| Status | `backend/src/mesh/status.ts` (kind `emotion`) |
| Editor | `packages/frontend/src/components/editor/EmotionDetectionProps.tsx`, hosted by `EmotionDetectionHost` in `PropertiesPanel.tsx` |
| Help | `#emotion-detection` in `help/content/{en,de}/behaviors.md`; locale keys `emotionDetection.*`, `help.emotionDetection` |
| Tests | `shared/test/emotionDetection.test.ts`, `backend/test/{nodes.emotionDetection,mesh.emotionProfiles,nodes.arkitShapes}.test.ts`, `frontend/test/components.emotionDetection.test.tsx` |

## Data flow

Graph `emotion_detection:<behaviorId>` (template `EMOTION_DETECTION_TEMPLATE`, stored and
editable like every behavior graph, see
[component-managers.md](component-managers.md#stored-editable-graphs)). Two chains that meet in
node state:

```
Chain 1: raw ARKit shapes, at the tracker's rate (before the mappers)

  tracker graph: arkit_shapes_broadcast (arkit_tap)
        │  arkitShapesRegistry (tap, per avatar node; frame carries the tracker's behavior id)
        ▼
  on_arkit_shapes ──trigger / arkit / behaviorId──▶ emotion_detect ──▶ state: measurement, report
        │                                              ▲        ▲
        │                 settings(emotions) ──────────┘        │
        │                 settings(profileId) ─▶ emotion_profile┘ (emotion_profile doc, read live)
        │                          │
        └─trigger / arkit / behaviorId──▶ emotion_capture ──▶ writes captures into the profile doc
                          settings(captureRequest) ──┘

Chain 2: the avatar's merged blendshape frame (interceptor chain)

  on_blendshapes_broadcast (priority 10) ──blendshapes──▶ emotion_apply ──▶ blendshapes_interceptor_broadcast
        └──────────── trigger / frame ────────────────────────────────────────────▲
                          emotion_detect.measurement ──▶ emotion_apply ◀── settings(emotions), settings(hold)
```

- Chain 1 only measures and keeps the latest result; chain 2 pulls it when a merged frame comes
  by. `emotion_apply` therefore also runs when the tracker has stopped sending, which is how a
  lost face is noticed (the measurement goes stale).
- Priority 10 on the blendshape interceptor chain, above Expression Limits' 5, so the limiter
  has the last word on what the detected emotions add (see
  [component-managers.md](component-managers.md#blendshapelimitermanager--blendshape_limitermanagerts)).
- The tap and the interceptor chain are described in
  [signal-graph.md](signal-graph.md#raw-arkit-shapes-tap); the node kinds in
  [signal-graph.md](signal-graph.md#emotion-detection).

## The model (`emotionDetection.ts`)

- **Strengths** (`fitEmotionModel`, `emotionStrengths`): one ridge regressor per emotion over
  the ARKit channels, target 1 on that emotion's captures, 0 on neutral and on the other
  emotions. A talking capture carries the same target as its still twin, so a channel that only
  moves with speech cannot explain the target and gets no weight. Every capture counts the same
  however many frames it has. Each regressor is rescaled so the calibrated neutral reads 0 and
  the calibrated still emotion reads 1; a deadzone is then cut off the bottom.
- **What a fit needs:** a still neutral capture and a still capture of at least one enabled
  emotion, otherwise there is no model (`null`). Emotions without a still capture, or with a
  `margin` under the minimum, are left out; their target expressions are then not touched.
- **Fit report** (`EmotionFitReport`, per emotion in the model): `margin` (how far the face
  moves along the read direction from strength 0 to 1; small = read from noise), `crosstalk`
  (highest mean strength on any other state's capture), `talking` (mean strength on its own
  talking capture, 1 = unaffected by speech; only if recorded).
- **Unfamiliarity** (`unfamiliarityOf`): the calibration frames span a PCA subspace around
  neutral (99% of the variance). The length of a frame's offset from neutral *outside* that
  subspace is its unfamiliarity. Half an emotion lies inside the subspace and reads as familiar.
- **Hold and smoothing** (`emotionHoldStep`, a pure reducer over `EmotionHoldState`): the output
  is held while the frame is unfamiliar (enter / leave at different thresholds) or lost (the
  last measurement is older than `staleMs`); after `holdMs` it fades to 0. Rising and falling
  strengths have separate time constants.
- **Writing** (`emotionOverrides`): every target key of an enabled emotion that is in the model
  gets `strength × weight` (highest wins when emotions share a key). Other keys pass through.

## Calibration and capture

A capture is a few seconds of raw ARKit frames for one state: neutral or an emotion, still or
talking. Neutral still is required for a fit; the talking captures are what keeps speech out of
the detection.

1. The editor row's **Record** / **Record talking** button starts a 2 s get-ready countdown
   (client side), then writes `config.captureRequest = {id, at, emotion, talking, seconds: 3}`
   on the behavior, off the undo stack (a command, not an edit). `emotion: null` is neutral.
2. `emotion_capture` takes a request up on the next tracker frame, once: its persisted state
   keeps the last handled `id` and `at`; a request with an older `at` is ignored (an undo that
   brings an old request back records nothing). `seconds` defaults to 3, at most 15. A running
   recording does not survive a restart.
3. It collects the frames of **one** tracker (the first one seen during the capture) and, when
   the time is up, writes the capture into the profile document (server write, off the undo
   stack). A new capture of a state replaces the old one. The first capture sets the profile's
   `source`.
4. Errors (in `capture.last.error`): `no-frames` (fewer than 5 frames), `no-profile` (no
   profile selected or it is gone), `other-tracker` (the frames came from a tracker of another
   kind than `profile.source`). If no face frames arrive at all the request is never taken up;
   the editor shows "waiting" after 1.5 s.
5. `emotion_profile` reads the document live, so `emotion_detect` refits on the next frame
   without a graph rebuild.

## Profile document (`emotion_profile`)

Project-level mesh document (owner decision 2026-12-08: profiles are stored per project, usable
by every avatar of it), table `emotion_profiles` (migration 051). Hangs off its `project` document (`inProject()`), like `variable`.

```
{ id, projectId, name, source, captures: [{ emotion: string | null, talking, frames: number[][] }] }
```

- `source`: the **kind** of the tracker behavior the captures came from (e.g.
  `mediapipe_tracker`). `emotion_detect` ignores frames of a tracker of another kind: the same
  face reads differently through another tracker. Kind lookup: `behaviorKindOf` (`source.ts`).
- Stored form (`normalizeEmotionProfileDoc`, applied to every write by `guardEmotionProfile`):
  one capture per (emotion, talking), at most 40 frames each (thinned), values rounded to 3
  decimals, at most 64 captures, well-formed frames only.
- Tabs have `TAB_AUTHORED` rights (create, rename, delete, clear a capture); the captures
  themselves are written by the server.
- The behavior refers to a profile by `config.profileId`.

## Settings (`behaviors.config`)

| Field | Meaning |
|---|---|
| `emotions` | `EmotionDef[]`: `{id, label?, enabled?, targets: [{key, weight?}]}`. Free list; `defaultEmotions()` pre-fills the five VRM presets (`happy`, `angry`, `sad`, `relaxed`, `surprised`), each targeting the expression of the same name. Read through `normalizeEmotions`. |
| `profileId` | Id of the `emotion_profile` document, `''` for none. |
| `hold` | `EmotionHoldOptions` (`enter`, `leave`, `staleMs`, `holdMs`, `attackMs`, `releaseMs`); `{}` = defaults. The panel edits `enter` and `holdMs`. |
| `captureRequest` | The capture command (above), `null` when none was ever asked. |

All four reach the graph through `settings` nodes and hot-apply.

## Status (`server_status`, kind `emotion`)

Key = behavior id, `of` the behavior. Published by the manager every 200 ms when it changed,
cleared when the behavior stops (see [mesh.md](mesh.md) for the status collection).

| Field | Content |
|---|---|
| `capture` | `{handled, recording: {id, emotion, talking, startedAt, endsAt} \| null, last: {id, ok, frames, error?} \| null}` |
| `report` | `EmotionFitReport[]` of the current model (empty without a model) |
| `emotions`, `strengths` | ids being written and their smoothed strengths (2 decimals), same order |
| `holding` | the last strengths are being held: face unfamiliar or lost |

The editor reads it with `useServerStatus('emotion', behaviorId)`.

## Editor

`EmotionDetectionProps`: profile select / new / rename / delete; a neutral row and one row per
emotion with its targets (avatar expression and morph names from `EmotionDetectionHost`), a
live strength bar, **Record** / **Record talking**, clear capture; fit warnings (margin under
0.12 = weak, crosstalk over 0.3); hold settings. `EmotionOverrideNote` sits above the face
mappers of the tracker panels and lists the expressions an enabled Emotion Detection behavior
on the same avatar takes over. `e2e/controls-manifest.json` is re-blessed; no e2e test
exercises the controls.

## Thresholds

All are **untuned first values**.

| Value | Default | Where |
|---|---|---|
| Ridge strength (relative to the mean channel variance) | 0.05 | `EmotionFitOptions.ridge` |
| Variance kept by the familiar subspace | 0.99 | `EmotionFitOptions.variance` |
| Minimum `margin` for an emotion to enter the model | 0.05 | `EmotionFitOptions.minMargin` |
| Deadzone on a strength | 0.1 | `emotionStrengths` |
| Hold: enter / leave (relative unfamiliarity) | 3 / 0.7 × enter | `EmotionHoldOptions` |
| Face lost: measurement older than | 400 ms | `staleMs` |
| Hold before fading | 1000 ms | `holdMs` |
| Attack / release time constant | 80 ms / 250 ms | `attackMs` / `releaseMs` |
| Capture: get ready / length / minimum frames | 2 s / 3 s / 5 | panel, `emotion_capture` |
| Panel warnings: weak margin / high crosstalk | 0.12 / 0.3 | `EmotionDetectionProps` |

## Limits and open points

- Not run in the live app yet; the owner's live test is pending.
- **No built-in default profile yet.** Without a profile (or without a neutral capture) there is
  no model and the frame passes through untouched, so the mapper's own emotion rows apply. The
  default is to come from the owner's calibrations with all three trackers (MediaPipe, Learned
  Tracking via VMC, iFacialMocap), after checking whether one pooled fit works for all.
- **"Face lost" is detected only as frames no longer arriving** (`staleMs`); no tracker-specific
  signal is used.
- One profile belongs to one tracker kind; with two trackers on an avatar the other kind's
  frames are ignored.
- The hold compares `relativeUnfamiliarity`: the frame's unfamiliarity divided by the model's
  `calibrationUnfamiliarity` (99th percentile over the calibration frames, at least 0.05). So
  `enter` is in multiples of what the calibration itself shows (default 3), which is how the
  threshold comes from the calibration data.
- Ambiguity and jump detection for the hold are left out (plan decision).

## Extending

- **Another emotion:** add it to the `emotions` list in the panel and record it; no code.
- **A fit or hold parameter:** `EmotionFitOptions` / `EmotionHoldOptions` in the shared module;
  hold options are already read from `config.hold`, fit options are not exposed in the config.
- **Another input to the detection** (e.g. a tracker's own "face present" signal): a new input
  on `emotion_detect` or `emotion_apply`, wired in `graph.ts`. Changing the template is safe:
  unmodified stored graphs are regenerated at boot, modified ones show "Template update".
- **Default profile:** not designed yet; see the plan.
- Keep the maths in `shared` pure and dependency-free (the nodes are thin wrappers), and test
  it there with synthetic vectors.
