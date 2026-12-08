# Plan: Calibrated emotion detection behavior

> **Status:** design-only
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
- **[decided, Claude's default, owner did not object]** Output smoothing with a short
  attack and release per emotion; when two trackers drive one avatar, the one the profile
  was calibrated with is used and the other's frames are ignored.
- **[observed]** Interceptors on the blendshape bus see the merged, mapped frame only; the
  raw ARKit vector exists only inside each tracker graph, hence the tap.
- **[observed]** Tracker graphs are stored per behavior with a template fingerprint; the
  boot sync regenerates unmodified ones, modified ones show "template update available".
- **[observed]** `mesh-sole-channel.md` is the live plan: new client↔server traffic
  (capture commands, calibration status, live strengths for the UI) goes over the mesh.

## Open

- **Default profile and tracker source.** A default taken with one tracker (MediaPipe via
  Learned Tracking, say) will not fit another (iFacialMocap): one default per source kind,
  or a default only for the source it was captured with?
- **Default profile and neutral.** Regressors assume the calibrated neutral. For another
  face the default needs at least a neutral: estimated automatically, or one required tap?
- **Default profile is the owner's face data in a public repository.** Derived weights, not
  footage, but it is the owner's call (compare motiontracker, where the owner's proportions
  are never published).
- **Where a profile is stored** in vspark's data model (project, global user data, …) and
  how it syncs. Not investigated yet.
- **"Face lost"**: which signal each tracker gives for it.

## Files in scope

- `packages/shared/src/emotionDetection.ts` (new): types (emotion list, profile), the fit
  (ridge regression, closed form), per-frame evaluation, confidence, hold. Pure functions.
- `packages/backend/src/signal/nodes/emotion_detect.ts`, `emotion_apply.ts` (new) and
  `signal/registry.ts`.
- `packages/backend/src/behaviors/emotion_detection/` (new): `graph.ts`, `manager.ts`
  (registers `on_arkit_shapes` and the blendshape interceptor; runs captures).
- `packages/backend/src/behaviors/templates.ts`, `registry.ts`.
- Frontend: the behavior's properties (emotion rows, record buttons, status, live
  strength meters), the "overridden" marker in the mapping panel, locale keys (en, de),
  field help.
- `e2e/controls-manifest.json` (re-bless), tests next to each of the above, `dev-notes/`.

## Out of scope

- Changing or removing the mapper's heuristic rows.
- A guided calibration wizard.
- Ambiguity and jump detection for the hold.
- Anything in the motiontracker runtime.

## Approach

Graph of the behavior:

```
On ARKit Shapes ──▶ Emotion Detect ◀── settings (emotions, profile)
                          │ strengths + confidence (kept as node state)
                          ▼
Intercept Blendshapes ──▶ Emotion Apply ──▶ Send Intercepted Blendshapes
```

1. **Maths in `shared`** with tests on synthetic vectors: fit, evaluate, the speech case
   (a channel that varies only in the talking captures gets no weight), unfamiliar-shape
   distance, hold with timeout and hysteresis, smoothing.
2. **Nodes and behavior** on the backend: detect at the tracker's rate, apply on the merged
   frame (replace the configured keys, leave the rest).
3. **Capture**: the manager records the tapped vectors for a few seconds on command, stores
   per-capture statistics (not raw frames, unless the fit needs them), refits.
4. **Profile storage** once the open question is answered.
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
