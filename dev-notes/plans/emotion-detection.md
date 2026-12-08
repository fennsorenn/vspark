# Plan: Calibrated emotion detection behavior

> **Status:** in progress
> **Follows:** the raw ARKit shapes tap (`arkit_shapes_broadcast` / `on_arkit_shapes`,
> [`../modules/signal-graph.md`](../modules/signal-graph.md), branch `feature/arkit-shapes-tap`).

> Branch: `feature/emotion-detection` (off `feature/arkit-shapes-tap` until that is in `dev`)

## Goal

Map the raw ARKit face vector to the strength of user-configured emotions, calibrated on
the user's own face, and drive the avatar's emotion expressions from that. It replaces the
mapper's fixed emotion rows (smile → happy 0.3, …) while it is active: those rows cannot
cover custom emotions, do not adapt to a face, and fire on speech.

## Constraints

Decided by the owner in the 2026-12-07/08 discussion unless marked otherwise.

- **[decided]** No trained network. A small per-user model fitted in closed form at
  calibration time: **one linear regressor per emotion** over the ARKit channels (target 1
  on that emotion's captures, 0 on neutral and on the other emotions).
- **[decided]** Lives in vspark as a **behavior**, not in the VRM settings and not in the
  motiontracker runtime. It works for every ARKit source.
- **[decided]** The mapper's heuristic emotion rows stay where they are (the
  `arkit_vrm_mapper` table). The behavior **overrides** them while active; disabling the
  behavior brings them back. Nothing is switched off by hand. The mapping panel should show
  the overridden rows as such, with a link to the behavior.
- **[decided]** Input comes through the visible tap node in the tracker graphs
  (`on_arkit_shapes`); output goes through an ordinary blendshape interceptor
  (`on_blendshapes_broadcast` → … → `blendshapes_interceptor_broadcast`).
- **[decided]** Calibration includes talking: **neutral** and **neutral + talking** are
  required; **emotion + talking** is optional per emotion. The talking captures exist so
  that the speech component is not used for detection.
- **[decided]** Calibration data is a **reusable profile keyed by tracker source**, usable
  by any avatar: it describes the user's face as that tracker sees it, not the avatar.
- **[decided]** Emotions are a **free list**: any number of named emotions, each mapped to
  one or more expressions or morph targets of the avatar. The five VRM presets are
  pre-filled.
- **[decided]** Calibration UI: a record button per row, about 3 seconds per capture. No
  wizard for now.
- **[decided]** **Built-in default** for the uncalibrated case (owner chose this over
  "do nothing until calibrated"): default regressors for the preset emotions, taken from
  the owner's own calibration for now.
- **[decided]** Low-confidence **hold**: triggered by "unfamiliar face shape" (distance from
  the calibration data, threshold from the calibration data itself) and "face lost" only.
  Hold the last strengths for about a second, then fade to neutral. Enter and leave at
  different thresholds. Ambiguity and jump detection are left out until there is a reason.
- **[decided]** The behavior replaces **only the emotion keys it is configured for**.
  Stacking with other mapped shapes is left to Expression Limits.
- **[decided 2026-12-08]** Default and tracker sources: calibrate all three (MediaPipe
  tracker, Learned Tracking via VMC, iFacialMocap) and check whether one pooled fit is good
  enough for all; only if not, per-source defaults.
- **[decided 2026-12-08]** The default assumes the owner's neutral is close enough to the
  user's. No automatic neutral estimate; a user for whom it is not good enough calibrates.
- **[decided 2026-12-08]** Publishing the weights derived from the owner's calibration in
  this (public) repository is fine.
- **[decided 2026-12-08]** Profiles are stored **per project**: a project-level document
  type `emotion_profile`, usable by every avatar of the project.
- **[decided, Claude's default, owner did not object]** Output smoothing with a short
  attack and release per emotion; when two trackers drive one avatar, the one the profile
  was calibrated with is used and the other's frames are ignored.
- **[observed]** Interceptors on the blendshape bus see the merged, mapped frame only; the
  raw ARKit vector exists only inside each tracker graph, hence the tap.
- **[observed]** Tracker graphs are stored per behavior with a template fingerprint; the
  boot sync regenerates unmodified ones, modified ones show "template update available".
- **[observed]** `mesh-sole-channel.md` is the live plan: new client↔server traffic
  (capture commands, calibration status, live strengths for the UI) goes over the mesh.

## State

As of 2026-12-08, on `feature/emotion-detection`. Module description:
[`../modules/emotion-detection.md`](../modules/emotion-detection.md).

Done (Approach steps 1 to 5):

- Maths in `shared` (fit, strengths, unfamiliarity, hold and smoothing, overrides), tested
  on synthetic vectors.
- `emotion_profile` documents (migration 051, mesh binding, persistence).
- Nodes `emotion_profile`, `emotion_detect`, `emotion_capture`, `emotion_apply`; the
  behavior with its graph, manager and `emotion` status document.
- Editor: profile handling, emotion rows with targets and live strength, Record / Record
  talking, fit warnings, hold settings; the note above the tracker's face mappers; locale
  keys and help (en, de); controls manifest re-blessed.
- Unit tests in shared, backend and frontend.

Remaining:

- **Owner's live test.** Nothing has run in the live app yet; no real calibration exists.
- **Built-in default profile** (step 6): from the owner's calibrations with all three
  trackers, after checking whether one pooled fit works for all. Until then an uncalibrated
  behavior changes nothing (the mapper's emotion rows apply).
- **Thresholds are untuned first values**: hold sensitivity 3 (times the calibration's own unfamiliarity), minimum margin 0.05,
  deadzone 0.1, ridge 0.05.
- No e2e test exercises the controls.
- Merge: the branch is stacked on `feature/arkit-shapes-tap`; neither is in `dev`.

## Open

- **Default profile**: where it is stored and how it is selected for an uncalibrated
  behavior is not designed yet (pooled or per tracker depends on the check above).

Resolved:

- **Where a profile is stored**: per project (owner, 2026-12-08), implemented as the
  `emotion_profile` document type.
- **"Face lost"**: detected only as frames no longer arriving (the last measurement older
  than 400 ms). No tracker-specific signal is used.

## Files in scope

- `packages/shared/src/emotionDetection.ts` (new): types (emotion list, profile), the fit
  (ridge regression, closed form), per-frame evaluation, unfamiliarity, hold, profile
  normalisation. Pure functions. Subpath registered in the shared `package.json` exports,
  backend + frontend `tsconfig` paths, frontend `vite` + `vitest` aliases.
- Profile documents: `packages/backend/src/db/migrations/051_emotion_profiles.sql`,
  `packages/shared/src/models.ts`, `packages/backend/src/mesh/index.ts`,
  `packages/backend/src/sync/resources.ts`.
- `packages/backend/src/signal/nodes/emotion_profile.ts`, `emotion_detect.ts`,
  `emotion_capture.ts`, `emotion_apply.ts` (new) and `signal/registry.ts`.
- `packages/backend/src/behaviors/emotion_detection/` (new): `graph.ts`, `manager.ts`
  (registers `on_arkit_shapes` and the blendshape interceptor; publishes the status),
  `source.ts` (kind of the tracker a frame came from). Captures are run by the
  `emotion_capture` node, not by the manager.
- `packages/backend/src/behaviors/templates.ts`, `registry.ts`, `refresh.ts`,
  `packages/backend/src/index.ts`, `routes/index.ts`, `routes/signal.ts`,
  `mesh/status.ts` (status kind `emotion`).
- Frontend: `components/editor/EmotionDetectionProps.tsx` (settings panel and
  `EmotionOverrideNote`), `PropertiesPanel.tsx` (host, the note in the tracker panels),
  icon, locale keys (en, de), help section in `help/content/{en,de}/behaviors.md`.
- `e2e/controls-manifest.json` (re-bless), tests next to each of the above, `dev-notes/`.

## Out of scope

- Changing or removing the mapper's heuristic rows.
- A guided calibration wizard.
- Ambiguity and jump detection for the hold.
- Anything in the motiontracker runtime.

## Approach

Graph of the behavior:

```
On ARKit Shapes ──▶ Emotion Detect ◀── settings (emotions), Emotion Profile ◀── settings (profileId)
       │                  │ strengths + unfamiliarity (kept as node state)
       └──▶ Emotion Capture ◀── settings (captureRequest)   (writes the profile)
                          ▼
Intercept Blendshapes ──▶ Emotion Apply ──▶ Send Intercepted Blendshapes
```

1. **Maths in `shared`** with tests on synthetic vectors: fit, evaluate, the speech case
   (a channel that varies only in the talking captures gets no weight), unfamiliar-shape
   distance, hold with timeout and hysteresis, smoothing.
2. **Nodes and behavior** on the backend: detect at the tracker's rate, apply on the merged
   frame (replace the configured keys, leave the rest).
3. **Capture**: a node (`emotion_capture`) records the tapped vectors for a few seconds on
   command (the behavior's `captureRequest` setting) and stores them in the profile; the
   fit needs the frames, so raw frames are stored (thinned to 40 per capture, rounded).
4. **Profile storage**: `emotion_profile` documents, per project.
5. **Frontend**: rows, record buttons, status, meters; the overridden marker in the mapper.
6. **Default profile**: exported from the owner's calibration once 1–5 work.

## Acceptance / verification

- `pnpm lint`, `pnpm test`, coverage gates.
- With the behavior active and calibrated: holding a calibrated emotion drives its
  expression; talking with a neutral face does not; disabling the behavior restores the
  heuristic rows.
- Owner's live test.

## Output

Merge into `dev` when done (feature branches merge into `dev` directly).
