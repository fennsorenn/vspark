# Animation

Covers FBX/BVH retargeting to VRM, VMC live pose application, blendshape mapping, animation clip playback, and the signal graph nodes that sit in the pipeline.

## Overview

Two animation sources can drive a VRM avatar simultaneously, blended per-bone:

1. **Clip animation** — FBX or BVH file retargeted to VRM, played via Three.js `AnimationMixer`
2. **Live mocap** — VMC (RhyLive) or MediaPipe pose, processed server-side through the signal graph and broadcast as `NormalizedPose` over WebSocket

Both produce per-bone world-space quaternions. The blend weight ramps smoothly between them.

## Core types — `packages/shared/src/signal/` (`quaternion.ts`, `pose.ts`, `bones.ts`)

**Convention: quaternions are always xyzw.** Every serialization path (JSON tuples, WS messages, DB state) uses `[x, y, z, w]`. Mixing this up with wxyz breaks all rotations silently.

**`Quaternion`**: Immutable unit quaternion. Methods: `multiply`, `invert`, `normalize`. Invalid (near-zero) quaternions normalize to `IDENTITY`. Euler bridges: `Quaternion.fromEuler(pitch, yaw, roll)` and `q.toEuler()` use the **intrinsic ZYX** convention (matching `euler_to_quaternion`); round-trip verified to ~1e-14, and `toEuler` collapses the coupled rotation onto roll at the yaw=±90° gimbal singularity. Used by `pose_manual_calibration` to apply per-axis multiply/offset.

**`BoneRotations`**: `Map<string, Quaternion>` — raw mocap data keyed by source app bone names (Unity HumanBodyBones, RhyLive format, etc.). Pre-mapping.

**`NormalizedPose`**: `Map<VRMBoneName, Quaternion>` — after mapping and coordinate correction. All downstream consumers use this.

**`VRM_BONE_NAMES`**: 55-element string array. The canonical key set for `NormalizedPose`. Covers full humanoid skeleton from hips through all finger distal bones.

## FBX/BVH retargeting — `Viewport.tsx`

Retargeting runs once when a clip is loaded (not per-frame). It bakes the remapped animation into VRM-compatible `QuaternionKeyframeTrack` objects. Playback is then handled by a standard Three.js `AnimationMixer`.

### Supported rig formats

**Mixamo**: bone names like `mixamorigHips`, `mixamorigSpine`, `mixamorigLeftArm`  
**UE4 Mannequin**: bone names like `pelvis`, `spine_01`, `upperarm_l`, `clavicle_r`, `thigh_l`, `ball_l`, finger names like `thumb_01_l`

Bone name → VRM name mapping tables (`MIXAMO_TO_VRM`, `UE4_TO_VRM`) are defined in Viewport.tsx.

### Retargeting algorithm (5 phases)

**Phase 1 — FBX bind world quaternions**

- If skinned FBX (has `SkinnedMesh`): extract bind world Qs from `boneInverses` (inverse bind matrices). This is exact.
- If animation-only FBX: chain local Qs root → leaf. Three.js places bones at rest on load, so local Qs represent the bind pose.

**Coordinate system detection (applied to all fbxBindWQ):**  
Infer Z-up vs Y-up by examining the spine direction (hips → chest). Compute `fbxCoordFix = rotation from detected up-axis to Y`. Apply to all fbxBindWQ. UE4 rigs typically need a 90°X correction; Mixamo gets identity (already Y-up).

**Root reframe (`rootParentWQ`) — version-independent facing.** Clips are authored facing world +Z (e.g. Mixamo), but a VRM's rest pose may face either way (VRM 0.x +Z vs VRM 1.0 −Z, and real models don't always honour their spec convention). Left unhandled, the hips basis alignment bakes the gross rest-vs-clip facing difference (~180° yaw) into the animation, so the avatar snaps around when a clip starts — VRM0 ended up facing the opposite way from VRM1 *during playback* even after the rest pose was corrected. The fix reuses the same yaw `faceCameraYaw` computes to bring the rest front onto +Z (`frontYawRef`): a `rootParentWQ = R_y(frontYaw)` seeds the **root** of both the bind chain (Phase 2) and the per-frame world chain (Phase 4), and its inverse re-expresses the hips position track. This reframes the whole retarget into the clip-aligned frame, so `fullRot` collapses to just the A-pose lean and the net rendered animation is `worldDelta × (camera-facing rest pose)` — identical across VRM versions. Identity (no-op) when the rest already faces +Z.

**Phase 2 — VRM bind world quaternions**

Chain `bone.quaternion` root → leaf through the VRM skeleton to get world-space T-pose rotations per bone. Bones are sorted depth-first (parent before child) so parent WQ is always available when processing a child.

**Phase 3 — A-pose correction**

VRM uses T-pose (arms parallel to shoulder line). Most FBX animations use A-pose (arms at sides, possibly bent). The algorithm computes per-bone `vrmAposeWQ` — the world rotation the VRM bone would have if it were in the FBX rig's A-pose:

- **Hips**: full 3-axis basis alignment using spine direction, left thigh direction, right thigh direction
- **Other bones**: single-axis swing to align child bone directions between FBX and VRM skeletons
- **Hands**: basis correction including chirality — palm normal (cross product of finger directions) is canonicalized (`if fU.y > 0: fU.negate()`) to ensure anatomically correct orientation regardless of whether the source is left or right handed

**Phase 4 — Per-frame retargeting**

Uses the FBX **bind pose** as the reference: `worldDelta = fbxWorldQ × fbxBindWQ⁻¹`.

> Previously documented here as "frame 0 is the reference pose, not the bind pose". That is **not** what the code does — the bake multiplies by `fbxBindWQInv`. A frame-0 reference (`fbxRefWQ` / `fbxRefWQInv`) *is* still computed in `Viewport.tsx` but is never read by the bake; it is dead code. Corrected after the stale description sent several debugging passes down the wrong path.

Per bone per frame:
```
fbxWorldQ = parentFBXWorldQ × trackQ_at_frame
worldDelta = fbxWorldQ × fbxBindWQ⁻¹        (bind-pose reference)
targetWQ   = worldDelta × vrmAposeWQ
vrmLocalQ  = vrmParentWorldQ⁻¹ × targetWQ
```

Result stored as `Float32Array` (xyzw × nFrames) per VRM bone.

**Phase 5 — Track creation**

Creates `THREE.QuaternionKeyframeTrack` per bone, attached to the VRM's skeleton nodes. Hips position track is also created: delta from FBX rest position, mapped through coordinate fix, scaled by 0.01 (FBX centimetre → metre).

**Loop clamping**: If the first and last keyframes match in quaternion distance (< 1e-3), the clip duration is trimmed to the second-to-last keyframe. This eliminates the single-frame hold at the loop boundary.

### Clip slots — one buffer per rotation source

An avatar composes from three rotation sources: the **idle** loop, the **base** loop (what tracking stacks onto), and **tracking** itself. Each animation source owns a `ClipSlot` — its own loaded clip, its own `ShadowSkeleton` buffer, its own mixer and playhead. Sources therefore coexist rather than taking turns in one slot, which is the prerequisite for cross-fading: blending two poses requires both to be readable in the same frame.

`loadClipIntoSlot(url, slot)` loads and bakes into one named slot; replacing a slot stops only that slot's mixer, so the other sources keep playing across the swap. One effect per slot (`idle`, `base`, `scheduled`) drives it, so changing one never reloads the others. **Every loaded slot is ticked each frame** (`Step 1`), not just the visible one: each writes only its own shadow, and a dormant slot that lagged would jump on the frame a fade began.

The idle slot stays resident even while the base drives the avatar — that residency is the point, since it's what the avatar fades back to.

Cost: an avatar loads and bakes one clip per populated slot — up to three (idle + base + an active one-shot) instead of one.

Scheduled one-shots resolve through `resolveScheduledAnimation` (scheduled-only, no idle/base fallback) into their own `scheduled` slot, so a one-shot fades against whatever loop plays underneath instead of displacing it. **Each slot advances on its own layer**: the loops are epoch-anchored (shared phase across clients) while a one-shot is anchored to its entry's `startEpoch` — a single shared layer would have driven the one-shot at the loop's phase.

Blending between sources is `crossfadeAnimPose` / `crossfadeHipsPosition` (`poseComposition.ts`, unit-tested): it runs **before** tracking is stacked, so its result is what `stackBoneRotation` receives as `animQ`. A `null` side means "this source contributes nothing" and resolves to rest, so fading in from nothing or out to nothing needs no special case.

### Animation buffer — the clip mixer drives a shadow skeleton

The clip `AnimationMixer` is bound to a **`ShadowSkeleton`** (`Viewport.tsx`): a bone-only hierarchy, name-matched to the VRM's raw humanoid bones with their rest transforms copied, and *not* part of the rendered scene. Baked tracks bind to it because `AnimationMixer` resolves targets by name path (`${bone.name}.quaternion`). The composition step reads its animation baseline from those shadow bones; the real skeleton is written only by the composition, once per frame.

This exists because a bone rotation has exactly one home — `bone.quaternion` — and the composition previously used it as *both* its animation input and its output. Each frame's composed pose became the next frame's "animation" baseline. That was harmless only while the mixer overwrote the bones first, and `THREE.PropertyMixer` is **change-driven**: it caches the value it last wrote and skips the write when the newly interpolated value is identical, comparing against its own cache rather than against the bone — so it cannot see that something else clobbered it.

A clip whose playhead never advances therefore stops writing after its first frame. A **static single-keyframe pose** hits this immediately (see below), and from frame 2 the animation channel read back the composed pose, i.e. tracking. Symptom: with **Anim 1 / Track 0** a pose clip rendered the *tracked* pose, and Track 1 compounded tracking onto itself every frame. Multi-keyframe clips masked it entirely because their playhead moves.

Binding the mixer to its own hierarchy dissolves the class of bug rather than timing around it: a skipped write is now *correct* (the shadow bone retains the right pose), so static and animated clips take one identical path with no special-casing. `Object3D.quaternion` is read-only, so a parallel hierarchy is the way to hand the mixer a private buffer. Regression cover: `test/animBuffer.test.ts`.

### Static poses (single-keyframe clips)

Some exports are a *pose*, not an animation. Mixamo's "… Pose" files (e.g. `Male Sitting Pose.fbx`) contain:

- **52 quaternion tracks with exactly 1 keyframe each** — the pose itself
- **1 hips position track with 2 identical keyframes** (t=0 and t=0.0333) — the sole source of the clip's 0.0333 s duration
- a second, completely empty clip named `Take 001` (0 tracks, 0 duration) — a Mixamo export artifact present in most exports, animations included

So `refTrack.times.length === 1` and `allTimes = [0]`: the loop-clamping test never fires (`lastIdx === 0`), and `vrmDuration` computes to `min(0.0333, 0) = 0`. Both are harmless — a 1-key track holds its value and a zero-duration clip still samples correctly. What broke static poses was the shared-buffer aliasing above, which their pinned playhead exposed. They need no special handling.

> Note: the code takes `fbx.animations[0]` unconditionally. Today index 0 is the real clip, but `FBXLoader`'s ordering isn't contractual — if the empty `Take 001` ever came first, the avatar would load a clip with zero tracks and render rest.

### Why world-space delta, not local-space

Local-space retargeting (copying bone local rotations directly) fails when the source and target rigs have different rest poses per bone. The world-space delta approach is invariant to rest pose differences — it encodes only the motion relative to rest, then re-expresses that motion in the target rig's coordinate frame. See memory `feedback_fbx_retargeting.md`.

## VMC live pose — signal graph pipeline

### Signal nodes (all in `packages/backend/src/signal/nodes/`)

**`rhylive_bone_mapper`**

Input: `BoneRotations` (VMC/RhyLive bone names)  
Output: `NormalizedPose` (VRM bone names)

Applies two transforms:
1. Name mapping via `VMC_TO_VRM` table
2. Coordinate flip: `q_out = (q.x, -q.y, -q.z, q.w)` — negates the Y and Z components of the quaternion vector part. RhyLive outputs in a different chirality/handedness than Three.js/VRM. This must happen before VRM application, not after.

Optional mirror mode: swaps left/right bones via `MIRROR_VMC` table.

**`body_calibration`**

Input: `NormalizedPose`  
Triggers: `capture`, `reset`  
State: `bodyOffsets` — per-bone quaternion captured at neutral position

Correction: `q_out = offset⁻¹ × q_in`

This subtracts the actor's neutral standing pose so that "rest" in the mocap space maps to T-pose on the VRM. Optional `boneFilter` whitelist for per-region calibration (e.g., calibrate only upper body).

**`arm_ik_calibration`**

Input: `NormalizedPose` + VRM skeleton data  
Triggers: `capture_left`, `capture_right`, `reset`  
State: `ArmCalib { scale: number, offset: [x,y,z] }` per side

Calibration: Actor touches index finger to eye corner. The system solves for a linear scale+offset that maps the actor's arm reach to the VRM's arm length.

Runtime: Corrected wrist position = shoulder + (wristRelative × scale) + offset. Then two-bone IK recomputes upper/lower arm local rotations to reach the corrected wrist.

Arm axis convention: Left arm +X, right arm -X (VRM T-pose convention).

**`pose_landmarks_to_bones`** (MediaPipe BlazePose)

Input: 33 world landmarks  
Output: `NormalizedPose` (spine, chest, upper/lower arms — 6 bones)

Per limb: rotate reference direction `[0,0,-1]` onto observed direction using `setFromUnitVectors`. Combines parent swing with local swing hierarchically.

**`hand_landmarks_to_bones`** (MediaPipe Hand)

Input: 21 hand landmarks  
Output: `NormalizedPose` (15 finger joints)

Per segment: quaternion from direction between consecutive landmarks. Left or right hand is configurable.

**`pose_apply_bone`**

Overrides a single named bone in a `NormalizedPose`. Modes: `multiply` (compose as delta) or `set` (replace). Used by the breathing component to inject sine-driven rotations into the pose chain.

**`euler_to_quaternion`**

Convention: ZYX intrinsic (Rz(roll) × Ry(yaw) × Rx(pitch)). Used by the breathing component to drive sine wave output into bone rotations. The shared `Quaternion.fromEuler` / `Quaternion.toEuler` helpers (`signal/quaternion.ts`) follow the same ZYX convention and are used by `pose_manual_calibration`.

### Pose interceptor chain

The `pose_broadcast` node doesn't fire directly to WebSocket. It first passes the pose through a chain of registered interceptors (e.g., the breathing component, the manual_calibration behavior). Each interceptor receives the pose via `on_pose_broadcast`, modifies it, and re-emits it via `pose_interceptor_broadcast`. The chain is ordered by registration priority; the final output is what gets sent over WebSocket. The `manual_calibration` behavior (`pose_manual_calibration` node at priority 5) is an interceptor that applies a per-bone, per-axis euler multiply/offset — see [component-managers.md](component-managers.md).

## Blendshape mapping — `arkit_vrm_mapper`

**Input**: ARKit 52-shape weights (from RhyLive `/Face` messages or MediaPipe face landmarks)  
**Output**: `Blendshapes` (VRM expression names or VRoid morph target names)

Three modes:
- `expressions` — maps to VRM standard expression names (happy, sad, angry, surprised, relaxed)
- `fcl` — maps to VRoid `Fcl_*` morph target names (Fcl_EYE_Close_L, Fcl_MTH_A, etc.)
- `passthrough` — passes ARKit shape names through unchanged

**Accumulation**: multiple ARKit shapes can map to the same target with weights. They sum, then clamp to [0, 1].

**Default-expression baseline (frontend)**: `Viewport.tsx` applies the avatar node's `properties.defaultExpressions` as a per-frame baseline (`expressionManager.setValue`) *before* overlaying the broadcast blendshapes, so live producers override defaults per-key and defaults re-assert when the bus emits an empty record. See [frontend.md](frontend.md).

**Live mapper-config edits (frontend release)**: editing this behavior's `nodeConfig.arkit_*_cfg.mapping` / `enabled` hot-applies on the backend and can change the *set* of output target keys mid-stream. `Viewport.tsx` tracks the expression/morph keys it drove last frame and resets dropped ones to 0, so a removed target releases instead of freezing at its last value (three-vrm persists unset weights). See [frontend.md](frontend.md) (Stale-key release).

**Key mappings (expressions mode)**:
- `eyeWideLeft/Right` → surprised (0.2 each)
- `mouthSmileLeft/Right` → happy (0.3 each)
- `mouthFrownLeft/Right` → sad (0.5 each)
- `browInnerUp` → surprised (0.6)
- `browDownLeft/Right` → angry (0.5 each)

## Avatar facing — `faceCameraYaw` (`Viewport.tsx`)

On load, each avatar is yawed to face the camera (world +Z). VRM 0.x rigs face +Z and VRM 1.0 rigs face −Z by spec, so the old blanket `vrmScene.rotation.y = Math.PI` only ever suited one convention (the other faced away). `faceCameraYaw(vrm, vrmScene)` instead derives the avatar's **actual** front from its rest-pose skeleton — `(leftUpperArm − rightUpperArm) × (hips → head)`, read in `vrmScene`-local space — flattens it to the XZ plane, and returns the yaw that rotates that front onto +Z. This is deliberately geometry-based rather than branching on `vrm.meta.metaVersion` / `VRMUtils.rotateVRM0`, because real-world models frequently don't honour their version's spec convention. Yaw-only (matching the prior behaviour); falls back to `Math.PI` if the needed bones are missing. The computed yaw is stashed on `frontYawRef` and reused by the FBX retarget's root reframe (see `rootParentWQ` under FBX/BVH retargeting) so clip playback faces the same way as the rest pose.

## VMC pose application — `Viewport.tsx` (useFrame)

The frontend maintains `VmcRetarget` state per avatar:
```ts
{
  bonesInOrder:   VRMHumanBoneName[]          // depth-sorted, parent before child
  vrmBoneObj:     Map<name, THREE.Object3D>
  vrmBoneParent:  Map<name, parent name>
  vrmBindWQ:      Map<name, Quaternion>       // T-pose world rotations
  vrmBindWQInv:   Map<name, Quaternion>       // precomputed inverses
  curUnityWQ:     running accumulator         // world Qs being built this frame
  curVRMWQ:       running accumulator
}
```

Per frame:
1. Run each incoming bone rotation through the per-avatar **motion filter** (`PoseFilterBank`, configured by `node.properties.poseFilter`, default Minimal = interpolation only). See "Motion filter" below.
2. Apply arm reach calibration if active (correct wrist position, run IK)
3. Blend with animation: slerp each bone toward the animation pose by `(1 - blendWeight)`. Ramp speed is `1 / blendTime` seconds.
4. Write final rotations to `vrm.humanoid.setNormalizedPose()`

**Blend ramping**: `blendWeight` moves toward 0 (animation) or 1 (VMC) each frame at `1/blendTime` rate. Prevents pops when mocap drops in/out. Default `blendTime`: 0.3s.

**Pose timeout**: If no VMC frame has been received for `poseTimeout` seconds (default 2s), blend weight ramps back to 0. The motion filter bank resets to prevent stale filtered values carrying over when mocap reconnects.

### Tracking ↔ animation stacking

**Status:** implemented. Frontend composition, per-avatar-node. Stacking is the **universal tracked-avatar path**. The per-layer weights it uses come from the avatar's Tracking Mix (below); with no mix every weight is 1.

(Section formerly titled "Tracking ↔ animation stacking + partial tracking"; the per-section Partial Tracking levers were replaced by the Tracking Mix in migration 044.)

**Stacking model.** In `override` blend mode the tracked avatar no longer full-overrides the animation (`setNormalizedPose`) and no longer runs separate per-section branches — both were unified into one per-bone **stacking** loop. Per bone: start from the rest pose, blend toward the (base) animation by the bone's **animation weight**, then stack the tracking **delta** (tracking taken relative to rest) scaled by the tracking weight on top. Each layer is scaled independently. Corners (in terms of the two `stackBoneRotation` weights):

- Anim 1 / Track 0 → animation only
- Anim 0 / Track 1 → tracking only
- Anim 0 / Track 0 → rest
- Anim 1 / Track 1 → base animation with full tracking stacked (the default)

The per-bone math is a pure, unit-tested helper — **`packages/frontend/src/components/editor/poseComposition.ts` (`stackBoneRotation`)**, tested in `packages/frontend/test/poseComposition.test.ts`. Change or verify the blend math there, not inline in `Viewport.tsx`.

`final = slerp(rest, animQ, animInf) · slerp(identity, rest⁻¹·trackedQ, trackWeight)`. `trackWeight` is pre-clamped and already folds in the global transition ramp (`Track × blend`); an untracked bone (`trackedQ` null) drops the tracking term and follows the scaled base animation alone. `animQ` is the base-animation pose while a clip is driving, else `rest` (so `Track 0` doesn't freeze the last tracked pose). The explicit `poseMode === 'additive'` branch is unchanged.

**Tracking Mix (per-source weights).** **Status:** implemented. Replaced the per-section Partial Tracking levers (`properties.poseSource`, per-region `anim`/`track` sliders, frontend-only). Design history in [plans/tracking-mix.md](../plans/tracking-mix.md).

- **Data:** per-avatar-node `properties.trackingMix = { order?: string[]; sources?: Record<behaviorId | 'animation', { bones?: Record<bone, w>; blendshapes?: Record<shape, w> }> }` (shared `SceneNodeProperties.trackingMix`, Zod-validated in `schema.ts`). An absent weight means 1; weights clamp to `0..2`. No mix is identical to the old priority-ordered stacking.
- **Shared helpers** — subpath `@vspark/shared/trackingMix` (`packages/shared/src/trackingMix.ts`): `MIX_REGIONS` + `MIX_REGION_BONES` (head/gaze/body/arms/hands/legs; moved from Viewport's old `POSE_SECTION_BONES` — fingers fall under `hands`, `hips` under `legs`), `boneRegion`, `faceGroupOf` (mouth/eyes/brows/emotions/other over `Fcl_*`, VRM presets and ARKit names), `boneWeight` / `blendshapeWeight`, `orderSources` (`mix.order` first, the rest by legacy bus priority, stable), `scaleRotation` (`q^w` along the shortest arc), `uniformValue` / `resetValueFor`, `pruneMix`, `pruneStaleSources`, `setBoneWeights` / `setBlendshapeWeights`, and the source helpers `graphMixOutputs(nodeKinds)` → `{ bones, blendshapes }` over `BONE_OUTPUT_NODE_KINDS` (`pose_broadcast`) and `BLENDSHAPE_OUTPUT_NODE_KINDS` (`blendshapes_broadcast`). The subpath is wired in all resolver configs (package exports, backend tsconfig + `bundle.mjs`, frontend tsconfig + vite + vitest config).
- **Which behaviors are sources.** A behavior is a mix source because of what its signal graph publishes, not because of its kind: its stored graph having a `pose_broadcast` node gives it a Body column, a `blendshapes_broadcast` node a Face column. (This replaced the hardcoded `BONE_SOURCE_KINDS` / `BLENDSHAPE_SOURCE_KINDS` lists, which had drifted — `learned_tracker` was never added.) **Decided** (user, 2026-11-15): behaviors publish to the bus only through graph broadcast nodes — which is what makes the graph a complete answer to "what does this behavior publish". In `TrackingMix.tsx`, `useBehaviorMixOutputs` selects `graphMixOutputs` per behavior from the mesh `logic` collection (`ownerKind === 'behavior'`, keyed by `ownerId`), serialised to a JSON string so graph edits that don't change the result (moving a node, editing a setting) don't re-render the mixer. `buildMixSources(behaviors, outputs, kindLabel, animationLabel, mix)` keeps the behaviors with any output. Consequences of the current code:
  - `learned_tracker` and `vmc_receiver_2d` now appear, as does any future kind whose graph broadcasts.
  - A hand-edited graph without a broadcast node drops out of the mixer, but its stored weights in `properties.trackingMix` are kept — pruning (`pruneStaleSources`) is by behavior existence, not by graph content.
  - A behavior whose graph document is missing shows no columns until the server writes it (`ensureGraph` / boot sync).
  - Migration 044 keeps its own frozen kind list (historical; it runs against old data).
  - The source **order** fallback (`legacyPriority` in `TrackingMix.tsx`: `breathing` → 10, else 0) is still keyed by behavior kind. Noted, not decided: inferred from the code, nobody has ruled on whether it should also come from the graph.
- **Tracking weights — backend.** The broadcast bus applies tracking-source weights before emitting (see [component-managers.md](component-managers.md#broadcastbus--broadcastbusts)): `_composeBones` orders slots via `orderSources` and multiplies `scaleRotation(q, w)` per bone; offsets scale by `w`; `_composeBlendshapes` sums `w × value` then clamps to `0..1`. A bone/shape whose weight is 0 in every source is omitted, so the frontend leaves it to the animation / default expression.
- **Animation weights — frontend.** `Viewport.tsx` `animWeightForBone(name, mix)` = `boneWeight(mix, 'animation', bone)` is the `animInf` passed to the stacking; the tracking weight is 1 whenever a tracked bone is present, since the bus already weighted it. Hips root motion uses the hips bone's animation weight.
- **UI** — `components/editor/TrackingMix.tsx`: `TrackingMixSection` in the avatar sidebar (one master slider per source writing all its bones and all known shapes, a "Custom" state + reset when cells differ, "Open mixer…") and `TrackingMixModal` (Body / Face tabs; matrix rows are regions expandable to bones, or face groups expandable to shapes; columns are sources; order chips with ‹ › for bone sources). Writes go through `previewNodePath` / `commitNodePath` on `properties.trackingMix`, pruned. Face rows are `vrmExpressionsByNode ∪ vrmMorphTargetsByNode ∪` shapes already in the mix. `vs-` handles: `vs-mix-master`, `vs-mix-master-reset`, `vs-mix-open`, `vs-mix-close`, `vs-mix-backdrop`, `vs-mix-tab-body` / `vs-mix-tab-face`, `vs-mix-order-up` / `vs-mix-order-down`, `vs-mix-expand`, `vs-mix-group-cell`, `vs-mix-group-reset`, `vs-mix-member-cell`. i18n under `properties.json` `trackingMix.*` + `help.trackingMix` / `help.trackingMixOrder` (EN/DE); help sections `{#tracking-mix}` and `{#tracking-mix-order}` in `avatar.md`.
- **Migration 044** (`044_pose_source_to_tracking_mix.ts`): `poseSource.<sec>.anim` → `sources.animation` bones of that section; `poseSource.<sec>.track` → that weight on the section's bones for every bone-source behavior on the node (dropped if the node has no bone source); values of 1 are dropped; `poseSource` is deleted; an existing `trackingMix` is kept. The section→bone map is frozen inside the migration so later changes to `MIX_REGION_BONES` don't alter it.

**Decided** (by the user, during Tracking Mix design):
- Weighted multiplication, not normalised blending; weight sums above 1 are allowed (e.g. Breathing stacks on top of tracking). Per-cell range is `0..2`.
- Source order is user-adjustable. Animation is the fixed base layer and is not part of the order.
- Tracking weighting happens in the backend bus; animation weighting in the frontend.
- Face (blendshapes) is in scope; face mappings stay inside the receivers. `manual_calibration` is not merged into the mix.
- No Animation column in the Face tab. (Observed rationale: animation clips don't drive blendshapes in vspark — FBX is bone-only and there is no VRMA loader.)
- Reset value for a row/group (`resetValueFor`): the most frequent value, the higher one on ties, 1 if nothing repeats (2026-10-05).

**Known limitations (observed):** only behaviors attached to the avatar node itself are listed as sources; `vmc_receiver_2d` (Live2D) is not listed; custom logic-graph publishers have no UI entry, so their weights default to 1 and their order to the legacy bus priority.

### Unified composition — one path, `modeWeight` selects tracked vs untracked

There is a single composition path. `modeWeight` (0 = animation straight, 1 = Tracking Mix animation weights applied + tracking stacked) ramps over `blendTransitionTime` and selects between the two continuously via `composeBonePose` / `composeHipsPositionBlended`: it scales the bone's animation weight from `1` toward its configured value and scales the tracking term with it. At `modeWeight = 0` the result is **identical by construction** to playing the animation straight, so the two modes cannot drift apart.

This replaced two separate branches — a tracked one that applied `inf.anim`, and an untracked one that passed `1`. They switched instantly on `trackingLive` while only the tracking weight ramped, so at the switchover the sole remaining difference was the lever: **every section with Anim < 1 jumped by exactly `1 - anim`**. Sections at Anim 1 didn't move at all (so only *part* of the pose snapped), and the two directions left `blend` at different points (so the snap looked different each way) — the reported symptom. Note the source cross-fade (`SourceFade`, below) could not fix this: it blends between *clips*, while this discontinuity was between *composition modes* applied to the same clip.

The unified path runs while the mode is engaged **or still ramping down**, which is what keeps a fade-out rendering after `trackingLive` has already gone false.

**Why the exit needed more than the ramp.** `modeWeight` scales the tracking *weight*; it cannot rescue tracking *data* that is already gone. Four separate mechanisms removed data or state in a single frame on the tracked→untracked exit, which is why entry looked smooth (data arrives before the ramp starts) while exit snapped:

1. **The bus's empty-bones fallback frame.** When every producer drops out the bus emits one final frame with `bones: {}` (`bus.ts` `_emitFallback`). The pose object is non-null but empty, so composition ran and found no bones — every bone's tracking term went null and its weight 0 at once. Fixed by `TrackedPoseLatch`: the last *populated* (and filtered) pose is held and replayed while `modeWeight > 0`, so the ramp fades from a real pose. The latch ignores empty updates and is released on the settle edge. Replayed frames still run through the motion filter, with `newSample = false` (the latch is a held constant), so the fade starts from where the avatar actually is (changed 2026-11-23; previously replays skipped the One Euro filter).
2. **The transition reset fired at the start of the exit.** It keyed off `trackedActive` going false — the *first* exit frame, with `modeWeight` still ~1 and the tracked path still rendering. The filter bank's `reset()` (then the One Euro `BoneFilterBank`, now `PoseFilterBank`) clears each filter's state, so the next `filter()` returns the **raw** sample instead of the smoothed one, and `resetNormalizedPose()` wiped the pose the ramp was reading. Now fires on the `modeWeight >0 → 0` edge, i.e. once the fade has finished.
3. **Tracking faded quadratically.** `tw = inf.track * blend` was then scaled again by `modeWeight` inside `composeBonePose`, and `blend === modeWeight` (identical ramps), giving `inf.track * modeWeight²` — a collapse in the final third that read as a late snap. `blend` is gone; `composeBonePose` owns the mode scaling, and the duplicate `blendWeightRef` ramp was removed.
4. **The base slot was torn down before the fade could capture it.** `setTrackingActive(false)` → `baseSlotUrl` null → the slot effect called `teardownSlot('base')` in its **body**, which React commits before the next frame. `fade.from` then pointed at a missing slot, the freeze fell through to `clear()`, and `crossfadeAnimPose` with a null `from` returns `slerp(rest, to, k)` — rest at `k=0`, not the outgoing pose — so the base→idle animation cross-fade was silently skipped and the baseline cut. Slots are now **retired** (`retireSlot`) rather than torn down: excluded from source selection but kept loaded and ticked, and dropped by the frame loop once no fade reads them. A small `else` branch remains for `pose == null` (no producer has ever published, so there is no pose object to read); it is `modeWeight = 0` by construction.

Only the tracked side composes anything new — at `modeWeight = 0` the result *is* the animation pose — so there is no second result buffer to build and blend against.

**No-feed branch — idle plays straight.** With **no live tracking feed** (signal lost, or no enabled tracking source at all) the idle animation plays at **full strength**: the branch composes with `animInf = 1`, `trackedQ = null`, `trackWeight = 0`, and root motion at `legsAnim = 1`. The Tracking Mix animation weights describe how the *base* animation blends against tracking while a source is live; with nothing tracking there is nothing to weigh the idle against, so they do not apply here. Nothing else is applied either — ambient producers (Breathing) merge into the **tracked** pose only, never into a straight idle.

**Branch selection keys off `trackingLive`, not bus-pose presence.** Step 2's gate is `trackingLive && blend > 0 && pose`. The `trackingLive` term is essential: ambient producers publish additively and forever (Breathing's `pose_broadcast` runs at priority 10 with `animationBlendMode: 'additive'`, independent of tracking), so `pose` stays non-null and `poseActive` stays true for the lifetime of the behavior. Gating on those alone ran the weighted tracked path permanently and made the untracked idle branch unreachable whenever a Breathing behavior was attached — the originally-reported "idle still goes through the weights". For the same reason `targetWeight` (the blend ramp) and the filter-reset transition both key off `trackedComposeActive = trackingLive && poseActive` rather than `poseActive`, which an ambient producer would otherwise pin true forever.

**Source cross-fade.** Changing animation source no longer cuts. `SourceFade` (`poseComposition.ts`) tracks the transition: when the desired source changes, the previous one becomes the fade's `from`, the new one its `to`, and progress walks 0→1 over the avatar's `blendTransitionTime`. While in flight both sides are read per bone and blended through `crossfadeAnimPose` before tracking is stacked, so the fade happens in the animation channel rather than fighting the tracking weights.

Source precedence: a scheduled one-shot outranks the loops; otherwise base (tracking live and a base set) else idle. Every source stays resident in its own slot, which is what makes reading two at once possible.

Interrupting a fade mid-flight makes the *incoming* source the new outgoing one — an approximation, since the on-screen pose is really a blend of two and can't be named by one source id. It keeps the dominant side and is close for late interruptions; `SourceFade.retarget()` documents the tradeoff.

A retiring one-shot is a special case: its clip is unloaded as soon as its entry stops resolving, so the pose is frozen (`FrozenPose`) at the instant the fade begins and the fade runs against that. Idle and base keep live mixers through a fade instead, since they still have something to play.

This branch was originally a **slider-preview** path — gated on `poseSourceIsActive` (true only when some lever was off-default) and scaling the idle by each section's Anim influence, so moving a lever visibly drooped a section toward rest with nothing connected. That made it load-bearing for ordinary idle playback while carrying a gate unrelated to it: with every lever at default the branch was skipped entirely and the idle fell through to whatever the Step 1 mixer had left on the bones — no `resetNormalizedPose`, no normalization — so whether the idle was properly composed depended on whether a lever had been touched. The gate and the scaling are both gone; the branch now runs on every untracked frame (`else if (vrm)`) and `poseSourceIsActive` was deleted.

> Driving the **legs** from tracking needs a full-body VMC source — webcam MediaPipe tracking doesn't send legs.

**Base animation slot.** `properties.animation.base = { url?, clipId?, speed? }` is a second clip slot distinct from `properties.animation.idle`. While a live tracking source is connected the **base** animation drives the anim layer (the loop tracking stacks onto); when tracking is lost/absent the avatar falls back to the **idle**. If `base` is unset, `idle` doubles as the base. The base⇄idle swap is driven by a reactive `trackingActive` flag set from the per-frame pose loop (`Viewport.tsx`, `AvatarNode`); `base` is resolved by `url` (or `clipId` if present) and passed as the idle arg to `_resolveAvatarAnimation`. Scheduled clips still win over both. Persisted via `schema.ts` (`animationSlotSchema = {clipId?, url?, speed?}` on `sceneNodePropertiesSchema.animation.{idle,base}`, `.passthrough()` to keep legacy sub-fields — a prior strict-object path was stripping the unknown `animation` key).

UI: a **Base Animation** picker in the Animation section (`vs-base-anim-url` / `vs-base-anim-clear` / `vs-base-anim-speed`), EN/DE i18n under `properties.avatar.baseAnimation` + `properties.help.baseAnimation`, help section `{#base-animation}` in `avatar.md`. (The former "Partial Tracking" section, `vs-posesrc-*`, `avatar.poseSource*` keys and `{#partial-tracking}` anchor were removed with the Tracking Mix.)

### Tracking-loss grace period — when the return to idle starts

**Status:** implemented (2026-08-04, commit 86d6b06). Per-avatar-node, honoured by every backend tracking source.

`blendTransitionTime` says **how fast** the tracked→untracked transition runs; `properties.trackingGracePeriod` (seconds) says **when it starts**. A dropout has to persist for the grace period before any source reports a loss, so a momentary signal gap no longer snaps the avatar into idle.

Before this landed, the vmc_receiver carried a `poseTimeout` config field (UI label "Idle after") that was written to the DB and **read by nobody** — every dropout was declared instantly.

**The two loss mechanisms.** They are genuinely different signals, and both now resolve on one clock:

1. **The signal goes still** — VMC only. The `/Body` handler (originally in `behaviors/vmc_receiver/manager.ts`; since `eb1b7b2a` in `VmcPacketReader`, `vmc/vmc_packet.ts`) sums the absolute frame-to-frame delta over the 220-float RhyLive array and compares it against `TRACKING_THRESHOLD = 0.001`. Packets keep arriving; they just stop changing (mocap app paused, person left frame). A single repeated packet used to flip tracking off outright. Now motion above the threshold clears `quietSince` and re-latches tracking immediately, while going still only *starts* the window by stamping `quietSince`.
2. **The packets stop arriving** — VMC and MediaPipe. Resolved in the periodic `checkTimeouts()` sweep off `lastSeen`. Previously the VMC path fired `vmc_status {connected:false}` (the grey dot) but never `vmc_tracking_state`, so `trackingActive` stayed stuck `true` server-side and clients only reached idle via their own hardcoded watchdog.

`checkTimeouts()` resolves both from `Math.min(quietSince ?? now, lastSeen)` — **whichever dropout began first drives the window**, so a source that freezes and *then* disconnects doesn't restart its grace period on the disconnect. It skips receivers whose `trackingActive !== true` (already lost, or never latched — `null`), matching the connect-time snapshot which skips `null` for the same reason.

`setTracking(behaviorId, tracking)` is the single transition point: it collapses no-op repeats, publishes the receiver's `tracking` status (a `server_status` document, see [mesh.md](mesh.md#runtime-state-the-runtime-channel)), and keeps the `broadcastBus.removeBehavior` teardown paired with the loss that caused it. All three call sites (movement resume, both loss paths) funnel through it.

**Where this lives now** (commit `eb1b7b2a`, branch `feature/graph-input-changes`): for the UDP receivers (VMC, iFacialMocap) the sweep, `quietSince` / `lastSeen` and the connection window moved from the managers into `UdpSource` (`signal/udp_source.ts`), used by the source nodes; the grace period comes from the avatar wired into the source's `node` input, and publishing plus the `removeBehavior` on loss moved to the graph's `tracking_status` node. The `checkTimeouts()` / `setTracking` names above are historical for those receivers; the contract (two loss paths, one window, separate 3 s connection window) is unchanged. See [signal-graph.md](signal-graph.md) → *UDP mocap sources listen themselves*.

**Sweep period is 250ms** in both managers (VMC dropped from 2000ms). The smallest configurable window is 0.1s, so a 2s tick would silently round every short setting up to its own period.

**Connection status keeps its own fixed 3s window.** "Is the source reachable" is a different question from "is it tracking" — the status dot must not start lying because someone set a long grace period. Don't fold the two together.

**Why the setting is per-node, not per-behavior.** It describes the *avatar's* transition, not the receiver's, and belongs beside `blendTransitionTime`. Consequences that matter:

- `mediapipe_tracker` inherits it with no second UI control.
- Two tracking sources on one avatar can no longer hold conflicting windows — which is exactly what previously forced the frontend watchdog to take a `Math.max` across behaviors.

**Extension point — `packages/backend/src/behaviors/tracking_grace.ts`.** Any new tracking source should call `trackingGraceMs(sceneNodeId, fallbackMs)` from its timeout sweep rather than inventing its own constant. It reads `scene_nodes.properties.trackingGracePeriod` through the DB and returns milliseconds, falling back to the caller's default when the node is gone, the property is unset, or the value is non-positive (`DEFAULT_TRACKING_GRACE_MS = 2000`). Deliberately **uncached**: sources call it a few times a second and a stale cache would silently ignore edits made while a source is live. `mediapipe_tracker` passes its own camera-specific `TRACKING_TIMEOUT_MS = 1000` as the fallback (at ~30fps a shorter default is fine, and it only has loss path 2); `vmc_receiver` takes the shared default.

**Frontend watchdog still exists, and now reads the same value.** `Viewport.tsx`'s `POSE_TIMEOUT_MS` is `Math.max(0.1, node.properties?.trackingGracePeriod ?? 2) * 1000`. It covers the **server→client leg** only — pose updates that stop arriving without a matching transition message (e.g. a WS reconnect mid-deactivation). At its old hardcoded 2s it overruled any longer server-side window before that window had elapsed, dropping the avatar to idle early.

**Persistence.** `SceneNodeProperties.trackingGracePeriod` (`packages/shared/src/types/scene.ts`), Zod `z.number().min(0.1).max(60).optional()` (`schema.ts`), mirrored in both frontend `NodeProperties` interfaces (`store/editorTypes.ts`, `api/client.ts`). Migration `035_tracking_grace_period_to_node.ts` lifts existing `poseTimeout` values onto the owning node (largest wins where several behaviors on one node disagree), strips the dead key, skips nodes that already carry `trackingGracePeriod`, ignores non-numeric values, and is idempotent.

**UI.** A `vs-avatar-tracking-grace` `NumInput` in the PropertiesPanel avatar section next to Blend transition (moved out of `VmcReceiverProps`), i18n `avatar.trackingGracePeriod` + `help.trackingGracePeriod` in EN/DE `properties.json` (the old `vmc.idleAfter` key is gone), `HelpButton` → topic `avatar`, anchor `animation`.

**Tests.** 12 grace-period tests across both managers in `packages/backend/test/managers.test.ts`; 8 migration tests in `packages/backend/test/db.migrations.test.ts`.

### Motion filter (`poseFilter`)

**Status:** implemented (2026-11-23, commit 842944e6 on `feature/pose-filter`). Frontend-only, one filter per avatar node.

Replaced two stacked filters: the hardcoded One Euro `BoneFilterBank` (`oneEuroFilter.ts`, min cutoff 1 Hz, beta 0.3) and the optional Motion Snappiness second-order dynamics (`secondOrderDynamics.ts`, `properties.poseDynamics`). Both files and `test/secondOrderDynamics.test.ts` are deleted; stored `poseDynamics` values are dropped (zod strips unknown keys). Reason: the stack added a lot of easing with Learned Tracking. Measured end to end (virtual camera → motiontracker runtime v0.3.0 → vspark → headless Chrome at 60 fps, Fenn_2, 45 arm steps): rendered arm halfway point after the camera change 189 ms with the old filters (One Euro + that avatar's snappiness 2.65 Hz / ζ 1.5 / r 1.9) → 107 ms with Minimal. Most of the old easing came from the snappiness settings; the One Euro alone was ~33 ms to halfway in simulation. With Minimal the filter reaches 90% of a received pose ~66 ms after it arrives (10 Hz input).

**Decided** (owner, 2026-11-23): one filter per avatar, not per tracking source; Minimal is the default for every avatar; casual users get a preset dropdown, the parameter fields sit behind a collapsed "Advanced" toggle.

**Module:** `packages/frontend/src/poseFilter.ts` — `PoseFilterQuat` (one bone), `PoseFilterBank` (one lazily created filter per bone name, `.reset()`), `PoseFilterPreset`, `PoseFilterParams`, `PoseFilterConfig`, `POSE_FILTER_PRESETS`, `DEFAULT_POSE_FILTER`, `POSE_FILTER_RANGES`, `resolvePoseFilter()`.

**Math.** Adaptive second-order (spring–damper) filter on SO(3): t3ssel8r semi-implicit Euler formulation with rotation vectors and the quaternion exponential map (same base as the old snappiness filter).
- Follow frequency `f = min(glideHz, rest + adaptation · |smoothed input velocity|)`, with `rest = glideHz · (0.5 / glideHz)^smoothing`.
- `glideHz = 4.74 / (2π · interval)`, clamped 2–30 Hz; `interval` is an EMA of sample intervals. Gaps > 0.25 s are ignored, so a held pose or a tracking pause doesn't slow the glide. The fastest setting is therefore an automatic glide matched to the incoming pose rate.
- Target velocity is estimated per new **sample** (not per frame), smoothed (tau 0.15 s), and used both for the adaptation and for the response term (raw velocity would amplify jitter).

**Parameters / ranges:** `smoothing` 0–1, `adaptation` 0–6, `damping` 0.1–3, `response` −2–4.

**Presets** (`{smoothing, adaptation, damping, response}`):
- `minimal` `{0, 0, 1, 0}` — interpolation between tracking samples only. Default.
- `smooth` `{0.9, 3, 1, 0}` — tuned offline against the old filters: no more jitter than the old One Euro at rest and less lag (10 Hz step halfway 17 ms vs 33; 1 Hz swing lag 50 vs 67 ms).
- `springy` `{0.9, 1, 0.7, 1}` — about 6° overshoot on a 50° step.
- `custom` — uses the stored parameters.

`resolvePoseFilter(config)`: a non-custom preset brings its own values (stored parameters are ignored); `custom` uses the stored ones.

**Wiring** (`Viewport.tsx`, `AvatarNode` `useFrame`, Step 2 broadcast pose composition): `boneFiltersRef = useRef(new PoseFilterBank())`; per bone `filters.filter(bone, q, delta, resolvePoseFilter(node.properties?.poseFilter), newSample)`. `newSample` is true only when the bone's raw broadcast rotation changed (the bus re-emits identical values every tick). The filter also runs during the `TrackedPoseLatch` replay with `newSample = false`. The bank is reset on the `modeWeight > 0 → 0` edge (see "Why the exit needed more than the ramp").

**Config:** `properties.poseFilter` = `{ preset, smoothing?, adaptation?, damping?, response? }` — `PoseFilter` in shared `packages/shared/src/types/scene.ts`, Zod in `schema.ts`, mirrored as `Partial<PoseFilterConfig>` in both frontend `NodeProperties` (`store/editorTypes.ts`, `api/client.ts`). Missing = Minimal.

**UI:** `PoseFilterSection` in the PropertiesPanel avatar block (see [frontend.md](frontend.md)). i18n `avatar.poseFilter.*` + `help.poseFilter` (en/de); help section "Motion filter" `{#motion-filter}` in `help/content/{en,de}/avatar.md` (replaced `{#snappiness}`); the pose stylizer follow-through text in `behaviors.md` links to it.

**Tests:** `packages/frontend/test/poseFilter.test.ts` (12); e2e `cov-properties.spec.ts` test 9 (preset + Advanced → Custom, REST read-back).

**Extending:** a new preset touches `POSE_FILTER_PRESETS` + the `PoseFilterPreset` union, the shared `PoseFilter` type and the `z.enum` in `schema.ts`, the `PoseFilterSection` dropdown and en/de i18n labels. A new parameter touches `PoseFilterParams`, `POSE_FILTER_RANGES`, every preset, the shared type + Zod object, and the Advanced field list in `PoseFilterSection` (handle `vs-pose-filter-<name>`, i18n `avatar.poseFilter.<name>` + `avatar.poseFilter.tips.<name>`; re-bless the controls manifest). Choosing a preset in the dropdown commits that preset's resolved values; choosing Custom keeps the values in effect.

## Shared, scheduled, content-addressed playback

**Status:** implemented (2026-06-13). See [plans/avatar-animation.md](../plans/avatar-animation.md) for the design + deferred items.

An avatar's clip animation is **collab-shared and clock-anchored** rather than free-running per client. Two layers, both content-addressed by `animation_clip` id (clip ids are universal across peers; the source FBX/BVH transfers by hash via the mesh asset follow-up, and the clip row carries `duration`):

- **Idle (base loop)** — avatar node state: `properties.animation.idle = { clipId, speed }`. Anchored to epoch 0 so every client shares the same loop phase.
- **Schedule (priority timeline)** — a synced doc collection `scheduled_animation` (a per-avatar timeline of clip entries; same pattern as `track_clip`/`animation_clip` — parents to the avatar node, rides its subtree subscription, never appears in the scene tree).

### `scheduled_animation` rtype

Migration `033_scheduled_animations`: `id, avatar_node_id (FK→scene_nodes ON DELETE CASCADE), clip_id, start_epoch, speed, loop, created_at`; migration `071_scheduled_animation_cycle` adds the nullable `cycle_start, cycle_ms` (a repeating queue, below). Resource descriptor (load/save/remove) in `packages/backend/src/sync/resources.ts`; mesh binding in `packages/backend/src/mesh/index.ts` (`parent → scene_node:avatarNodeId`, `persists` when the avatar row exists). Frontend: a `scheduledAnimations` store slice fed by the mesh feeder (`sync/meshStoreFeeder.ts`), plus a `PARENTS`/`RTYPES` entry. See [mesh.md](mesh.md) for the collection mechanics.

**Repeating queue (cycle).** **Decided** (user, 2026-12-22, audit S#18 option B): the api_controller's `loopMode: 'queue'` repeats the whole list through a cycle on the entries, with each tab computing its position as `(now − start) mod length` and no timers. As built: every entry of such a queue carries `cycleStart` (the first pass's start, ms) and `cycleMs` (one pass's length), and `loop: false`. An entry's offset into a pass is `startEpoch − cycleStart`; `scheduledOccurrence` (`packages/frontend/src/scheduledAnimation.ts`) places its current pass from the phase `(now − cycleStart) mod cycleMs`. Entries without a cycle (`null`, or docs written before 070) start once at `startEpoch`.

**Clock localization.** `startEpoch` (and `cycleStart`) are anchored on the writer's clock. `scheduled_animation` declares both as clock fields, and `clip_playback` declares `startEpoch`, in `@vspark/shared/models`, and every peer (servers and browser tabs) translates it onto its own clock as it arrives, using the measured offset to the sending peer. See [mesh.md](mesh.md#clock-fields).

### Frontend clock-anchored driver — `Viewport.tsx` (AvatarNode)

The old free-running mixer advance (`mixer.update(delta)`) + one-shot seek is replaced by a two-layer resolver stepped with `update(0)` so the mixer never free-runs:

- `resolveAvatarAnimation` (in `packages/frontend/src/scheduledAnimation.ts`, with `resolveScheduledAnimation`) picks the active layer: the latest-started pass of a `scheduled_animation` entry still inside its window (pass start `≤ syncedNow`, and for a non-loop finite entry `start + duration/speed > syncedNow`), else the idle base loop. Without a cycle the pass start is `startEpoch`; with one it is the current pass's start (see Repeating queue above), and the layer is anchored to it.
- `_anchoredTime` computes each action's playhead from the active layer against the synced clock (`Date.now()`): `action.time = (syncedNow − activeStartEpoch) · speed`, mod duration (loop) or clamped (non-loop hold). The idle loop anchors to epoch 0 for a shared phase.

A clipId is resolved to a localized source URL + duration through the `animationClips` + `scheduledAnimations` store slices fed by the mesh feeder; `animRegistry` gained `vrmDuration` for the lookup.

### Idle migration (content-addressed)

Idle moved from the legacy `components.animation.idleUrl` to `properties.animation.idle = { clipId, speed }` (typed on `NodeProperties` in `api/client.ts` + `store/editorTypes.ts`). A frontend **lazy migration** in Viewport upgrades existing avatars once the matching `animation_clip` is registered (the resolver falls back to the legacy URL until then). The PropertiesPanel idle picker reads either shape; **editing always writes the legacy shape + clears the migrated idle**, so the migration re-derives a fresh clip id (single edit path). The offset field and the local pause/seek/stop transport controls were removed — playback is now driven by the synced timeline, so the panel transport is reduced to speed.

The `api_controller` behavior PROJECTS its animation queue onto this timeline; the old `api_animation` WS path is retired. See [api-controller.md](api-controller.md).

### Deferred

A global timeline transport (pause/seek over the whole schedule); preload of upcoming clips before their start; two-backend collab clock-sync verification (the clock is a synchronized stub today). Tracked in [plans/avatar-animation.md](../plans/avatar-animation.md).

(Crossfade/blend between clips is **done** — see Clip slots and the source cross-fade above.)

### Known non-critical issues

Deliberately deferred; none affect correctness of normal playback.

- **Every loaded slot ticks each frame.** `Step 1` advances all slots, including ones no fade is reading. Each write goes to its own shadow skeleton so nothing is corrupted, and keeping dormant slots current is what stops them jumping when a fade starts — but a slot that is neither showing nor fading could be skipped. Cheap, behaviour-preserving optimisation now that the fades are verified.
- **Mid-fade interruption is approximate.** Interrupting a fade makes the *incoming* source the new outgoing one (`SourceFade.retarget`). Strictly the on-screen pose is a blend of two sources and cannot be named by one source id, so the new fade starts from the dominant side rather than the exact rendered pose. Close for late interruptions; the exact fix is to freeze the blended pose and fade from that (the machinery exists — `FrozenPose`).
- **`fbx.animations[0]` is taken unconditionally.** Most Mixamo exports carry a second, empty clip (`Take 001`, 0 tracks, 0 duration) alongside the real one. Index 0 is the real clip today, but `FBXLoader`'s ordering is not contractual — if the empty clip ever came first the avatar would load zero tracks and render rest. Picking the clip with the most tracks (or a non-zero duration) would be robust.
- **Dead frame-0 reference chain.** `fbxRefWQ` / `fbxRefWQInv` are computed in `bakeRetargetedClip` and never read; the bake uses `fbxBindWQInv`. Marked `DEAD CODE` in situ. Kept only in case the frame-0 scheme is wanted again — it is otherwise safe to delete, and the stale claim that retargeting is frame-0-relative has already misled debugging more than once.

## Two clip systems

This module covers `animation_clips` — imported FBX/BVH clips retargeted to VRM and played via Three.js `AnimationMixer`. A second, unrelated clip system also exists: `track_clips` (see [track-clips.md](track-clips.md)), authored in the editor timeline to animate scalar params on scene nodes / compose layers via a frontend rAF evaluator. The two share no storage, no playback machinery, and no UI surface.

## Animation clip DB — `animation_clips` (migration 001)

```sql
CREATE TABLE animation_clips (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  source_node_id  TEXT NOT NULL REFERENCES scene_nodes,  -- avatar node
  source_file_path TEXT NOT NULL,
  clip_index      INTEGER NOT NULL,   -- which clip in file (multi-clip FBX)
  label           TEXT NOT NULL,
  start_time      REAL NOT NULL,      -- trim in point (seconds)
  end_time        REAL NOT NULL,      -- trim out point (seconds)
  duration        REAL NOT NULL,      -- trimmed duration
  fps             REAL NOT NULL,
  created_at      TEXT NOT NULL
);
```

Index on `source_node_id`. FK cascade delete when the avatar node is deleted.

FBX files can contain multiple named takes; `clip_index` selects which one. `start_time`/`end_time` allow trimming without re-exporting.

## VRM skeleton parsing — `vrm/skeleton.ts`

`loadVrmSkeleton(filePath)` parses a GLB/VRM file without an external renderer. Returns `VrmSkeletonData`:

```ts
Record<vrmBoneName, {
  localTranslation: [x, y, z]    // rest position relative to parent
  localRotation:    [x, y, z, w] // rest rotation in parent space
  parent:           string | null
}>
```

Supports VRM 1.0 (`VRMC_vrm.humanoid.humanBones` as `Record<name, {node}>`) and VRM 0.x (`VRM.humanoid.humanBones` as `Array<{bone, node}>`). Used server-side by `arm_ik_calibration` for FK computation and IK solving.

## PropertiesPanel — animation clip UI

The Animation section in `PropertiesPanel.tsx` shows:
- List of `animation_clips` for the selected node
- Per-clip: label, trim in/out points, fps display
- Add clip: triggers FBX/BVH file selection → `POST /scene-nodes/:nodeId/clips`

The avatar idle picker writes `properties.animation.idle = { clipId, speed }` (speed only — the offset field and the local pause/seek/stop transport were removed under the synced-timeline model). See the shared/scheduled playback section above.

## Hard-won correctness notes

| Issue | Cause | Fix |
|-------|-------|-----|
| All rotations wrong | wxyz/xyzw mismatch | Everything uses xyzw; never swap |
| VMC arms/hands flipped | RhyLive left-handed convention | Y/Z negate in rhylive_bone_mapper |
| UE4 FBX character lies on side | Z-up source, Y-up target | Detect from spine direction; apply axis correction to fbxBindWQ |
| T-pose vs A-pose drift | VRM T-pose ≠ FBX A-pose | Compute vrmAposeWQ per-bone and use in delta calculation |
| Static "… Pose" clip renders the *tracked* pose (Anim 1 / Track 0), Track 1 compounds it | Composition read its animation baseline off `bone.quaternion` — the same field it writes its output to. A 1-keyframe clip pins the playhead, the change-driven `PropertyMixer` stops writing, and the baseline reads back last frame's composed pose | Bind the clip mixer to a `ShadowSkeleton` so the animation pose has a buffer nothing else writes |
| Hand fingers point wrong direction | Palm chirality mismatch | Canonicalize palm normal before basis alignment |
| Animation pops at loop point | First and last keyframe identical, single-frame hold | Trim duration to second-to-last keyframe |
| Blendshapes exceed 1.0 | Multiple ARKit shapes accumulate to same target | Clamp after accumulation, not per-mapping |
| Morph targets stomped by expressions | VRM expressionManager also writes morphs | Apply expressions first, then write direct morph target overrides |
| VRM0 avatar faces away from camera | VRM 0.x rigs face +Z, VRM 1.0 face −Z; loader used a blanket `rotation.y = Math.PI` that only suited one convention | `faceCameraYaw()` derives the actual front from the rest skeleton (shoulder line × spine) and yaws it onto +Z — version-agnostic, no metaVersion/`rotateVRM0` branch (real models often don't honour their spec convention) |
| Avatar animation faces 180° from VRM1 / snaps when a clip starts | Hips A-pose `fullRot` baked the gross rest-pose↔clip facing difference (a ~180° yaw for VRM0 vs a Mixamo clip) into the per-frame motion | Reframe the retarget root by `rootParentWQ = R_y(frontYaw)` (the `faceCameraYaw` yaw) through the bind + per-frame chains so the whole clip is retargeted in the clip-aligned frame → `worldDelta × camera-facing rest`, identical across versions (no-op when rest already faces +Z). A frame-0-only yaw strip is NOT enough — it breaks per-frame composition and the flip returns mid-clip |
