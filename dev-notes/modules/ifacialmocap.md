# iFacialMocap receiver

ARKit face tracking from the [iFacialMocap](https://www.ifacialmocap.com/) iOS
app, received over UDP and fed into a signal graph. It is the **face-only
sibling of the VMC receiver** and was built deliberately parallel to it — same
graph shape, same manager lifecycle, same WebSocket surface, same UI layout.
Since `eb1b7b2a` (branch `feature/graph-input-changes`) the receiving — listening,
handshake, tracking detection — lives in the `ifacialmocap_packet_source` node,
not the manager; the manager only starts / stops the graph (see
[signal-graph.md](signal-graph.md) → *UDP mocap sources listen themselves*).
This doc covers only what is *different*; everything else is described in
[component-managers.md](component-managers.md) and [signal-graph.md](signal-graph.md).

| | |
|---|---|
| Behavior kind | `ifacialmocap_receiver` (`applicableTo: ['avatar']`) |
| Source dir | `packages/backend/src/behaviors/ifacialmocap_receiver/` |
| Graph id prefix | `ifacialmocap-pipeline:` |
| New signal node | `ifacialmocap_packet_source` (the only receiver-specific node kind; `eye_range_map` was added later and is shared with VMC; `tracking_status` is shared with VMC) |
| Default port | 49983 |
| Frontend panel | `IFacialMocapReceiverProps` in `PropertiesPanel.tsx` |
| Help | `help/content/{en,de}/behaviors.md` → `{#ifacialmocap}` |

## Wire protocol

`protocol.ts` is a pure, fully unit-tested module (`test/ifacialmocap.protocol.test.ts`)
— the VMC OSC parser has been a separate module too since `eb1b7b2a`
(`vmc/vmc_packet.ts`).

Data is **plain ASCII**, one datagram per frame, `|`-separated:

```
v2:  browDown_L&12|browDown_R&8|…|=head#rx,ry,rz,px,py,pz|rightEye#rx,ry,rz|leftEye#rx,ry,rz|
v1:  browDown_L-12|browDown_R-8|…|=head#…|rightEye#…|leftEye#…|
```

- Blendshape names are ARKit names with `_L` / `_R` side suffixes; weights are
  `0..100`. `normalizeShapeName` expands the suffix (`browDown_L` →
  `browDownLeft`) and anything not in `ARKIT_SHAPES` is dropped.
- Euler angles are **degrees**. The head's trailing three values are a
  camera-relative position in cm — parsed past, but unused (the avatar's root is
  the scene's business, not the phone's).
- `parseIFacialMocapPacket` returns `null` when a datagram carries neither a
  known shape nor a transform, so foreign traffic on a shared port is ignored
  rather than mistaken for a frame.

### Handshake (the big structural difference)

VMC is passive: bind a port and packets show up. iFacialMocap has to be **asked**.
The receiver sends

```
iFacialMocap_sahuasouryya9218sauhuiayeta91555dy3719|sendDataVersion=v2
```

to the device, and the device then streams at ~60 fps. Two consequences:

1. The behavior config carries a **`deviceHost`** (the phone's address), which
   has no VMC counterpart; `cfg_device_host` wires it into the source node's
   `deviceHost` input. It is optional — the app can also be pointed at this
   machine from the phone side, in which case the receiver just listens.
2. The handshake has to leave from the port the reply arrives on, so
   `UdpSocketPool` grew a **`send(localPort, payload, host, remotePort)`** method
   that reuses the shared bound socket. This is the only change to existing
   VMC-side code.

The source node sends the handshake as soon as its socket is bound, then
re-sends it every 1 s while disconnected and every 5 s while connected, so an
app restart re-attaches on its own. A changed `deviceHost` (noticed through
`onInputsChanged`) restarts the source, so the handshake goes to the new device
at once.

> **The handshake is one-way, and that makes firewalls look like bugs.** The
> outbound poke leaves fine through a typical desktop firewall (outbound is
> usually allowed), and the app then reports itself as *connected* — it is
> describing its own send state, not a round trip. If inbound UDP 49983 is
> blocked, nothing arrives, `lastSeen` never advances, and vspark shows a dark
> connection dot and no motion while the phone insists it is streaming. This was
> hit during review of #69 and cost real debugging time; the symptom is
> indistinguishable from a broken receiver. Covered for users in the EN/DE help
> under `{#ifacialmocap}`. If this recurs often, the fix worth considering is
> surfacing "handshake sent, nothing received" as a distinct status rather than
> folding it into the generic disconnected state.

## Graph

`graph.ts` is the VMC pipeline with the body half removed:

```
scene_entity ──nodeId──▶ ifacialmocap_packet_source.node   (avatar: grace period)
cfg_port / cfg_device_host / cfg_invert_* ──▶ ifacialmocap_packet_source
ifacialmocap_packet_source
  ├── status + connected / tracking / remoteAddress ──▶ tracking_status ◀── behavior_id
  ├── bones → unpack_event → rhylive_bone_mapper → body_calibration (head_calib)
  │                        → eye_range_map (eye_range) → pose_broadcast
  └── arkit → unpack_event → arkit_vrm_mapper ×3 → blendshapes_sum → blendshapes_broadcast
                           → arkit_shapes_broadcast (arkit_tap: raw ARKit shapes, side branch;
                             see signal-graph.md "Raw ARKit shapes tap")
```

`IFACIALMOCAP_PIPELINE_TEMPLATE` is `withEyeRangeStage(IFACIALMOCAP_BASE_TEMPLATE,
{ fromNodeId: 'head_calib', defaultEnabled: true })` — see *Gaze / eye range* below.

Every node except the source is shared verbatim with the VMC pipeline. Reuse of
`rhylive_bone_mapper` is what pins the receiver's coordinate contract (`protocol.ts`): it hands
the mapper quaternions keyed by **Unity HumanBodyBones** names (`Head`,
`LeftEye`, `RightEye`), built with Unity's `Quaternion.Euler` composition
(`q = qY · qX · qZ`) in `unityEulerToQuaternion`, and the mapper applies the
same left-handed → VRM/three flip it already applies to RhyLive data.

Differences from `vmc_receiver/graph.ts`:

- **No `arm_ik_calibration`** stage and no arm capture/reset triggers — an ARKit
  face stream has nothing below the neck. Consequently the manager also skips
  the VRM skeleton load (`loadVrmSkeleton`), which only existed to feed arm IK.
- **`HEAD_CALIB_BONES` is narrower** — `head`, `leftEye`, `rightEye` only, rather
  than the full hips→eyes chain, so a neutral capture can't store meaningless
  offsets for bones that never carry data.
- **Three axis-flip config nodes** (`cfg_invert_pitch` / `_yaw` / `_roll`) wired
  into the source node. See below.
- `cfg_device_host` replaces `cfg_host`.
- The **eye range stage** defaults to ON here (OFF for VMC).

## The axis-flip escape hatch

The published spec says head and eye rotations are "Euler degrees relative to
the camera" but does not pin down the handedness or axis order. We assume Unity
convention because it is what the app targets and what lets us reuse
`rhylive_bone_mapper`. **This has not been verified against a physical device.**

Rather than hard-code a guess, the receiver exposes per-axis inversion
(`invertPitch` / `invertYaw` / `invertRoll`, all default `false`) as "Head Axes"
toggles in the properties panel. They reach the source node's invert inputs
through `settings` nodes and are read on every packet, so a flip hot-applies
without rebuilding the graph, and the
`IFacialMocapFrame.signature` deliberately keeps the *raw* device values so
toggling one doesn't read as a motion spike.

If the Unity-convention assumption turns out to be right on real hardware, the
toggles stay at their defaults and cost nothing; if it turns out to be wrong,
users can fix it without a code change.

## Gaze / eye range

iFacialMocap reports physical eye angles (up to ~30°), while VRM eye bones are
authored for far less (VRoid ~10°), so writing them straight onto the bones
rolled the iris under the lids. Observed during diagnosis: the device's eye
angles are head-relative (irises counter-rotate against head turns as
expected), so the problem was magnitude, not double-counted head rotation.

The fix is a shared `eye_range_map` stage between `head_calib` and `pose_out`,
inserted by `withEyeRangeStage` in
[`behaviors/eyeRange.ts`](../../packages/backend/src/behaviors/eyeRange.ts):

- Two `settings` nodes feed it: `cfg_eye_range_en` (`eyeRange.enabled`,
  default per receiver) and `cfg_eye_range_max` (`eyeRange.inputMaxDeg`,
  default 30); the avatar id comes from `scene_entity`.
- The node (`signal/nodes/eye_range_map.ts`, `mapEyeRotation`) splits each
  `leftEye` / `rightEye` rotation into pitch (X) and yaw (Y) via
  `Quaternion.toEuler`, drops roll, and maps each linearly: `inputMaxDeg` of
  tracked rotation → the model's full range in that direction, clamped beyond.
  Direction → range pairing mirrors three-vrm's `VRMLookAtBoneApplier`
  (+X ↔ `verticalUp`; left eye +Y ↔ `horizontalOuter`, right eye +Y ↔
  `horizontalInner`). Other bones pass through.
- Ranges come from the model file, read on the backend by
  [`vrm/lookAt.ts`](../../packages/backend/src/vrm/lookAt.ts):
  `extractEyeRanges(gltf)` reads VRM 1.0 `VRMC_vrm.lookAt.rangeMap*.outputScale`
  (+ `type`) or VRM 0.x `VRM.firstPerson.lookAt*.yRange` (+ `lookAtTypeName`);
  `eyeRangesForNode(sceneNodeId)` resolves `filePath` from the mesh
  `scene_node` doc (DB fallback), joins it with `process.cwd()` like the VMC
  skeleton load, and caches the parse per file by mtime. No declared ranges →
  `DEFAULT_EYE_RANGES` (10° each, three-vrm's default). Read on the backend
  because the mapping runs per tracking source before the bus merge and has to
  work with no editor tab open.
- Expression-type look-at models pass through unchanged (no bone range to map
  into); their gaze is not driven by tracking.

**Decided** (user, 2026-10-06): default physical eye range 30°; the setting
lives in the receiver config, not the Tracking Mix (UX); on by default only for
iFacialMocap — VMC and the other receivers keep their previous behaviour (off).

**Known limitation** (inferred): for VRM 0.x models three-vrm conjugates by the
face-front direction, which may swap which sign means up vs down; the node uses
the VRM 1.0 pairing. Up/down ranges are usually equal, so the effect is
normally nil. (For reference, the user's VRM 1.0 model declares outer 12°,
inner 8°, up/down 10°, `inputMaxValue` 90.)

Tests: `packages/backend/test/nodes.eyeRange.test.ts`,
`packages/frontend/test/components.eyeRange.test.tsx`.

## Tracking detection

Structurally identical to the VMC receiver's, over a different vector, and on
the **same grace period** — see [component-managers.md](component-managers.md)
for the shared contract.

Each frame produces a fixed-length `signature` (head + both eyes' euler degrees,
then the 52 ARKit weights in canonical order). A summed absolute frame-to-frame
delta above `TRACKING_THRESHOLD` (0.01) marks the frame `moving`, otherwise
`still` (computed in the source node). The shared `UdpSource`
(`signal/udp_source.ts`) does the rest: motion clears `quietSince` and
re-latches tracking; going still only *stamps* `quietSince`. Packets going away
is the second path, off `lastSeen`. The 250 ms sweep resolves both from
`Math.min(quietSince ?? now, lastSeen)` against `trackingGraceMs(node)` — the
`trackingGracePeriod` of the avatar wired into the source's `node` input — so
whichever dropout started first drives the window.

Why the debounce matters more here than for a body source: iFacialMocap keeps
streaming the *last* values when it loses the face, so "still" and "silent" are
genuinely different states, and a held expression is common and completely
normal. Without the window, sitting still for two frames would snap the avatar
to idle.

Reachability (the grey status dot) keeps its own fixed 3 s window, as for
VMC: whether the phone is reachable is a different question from
whether it is tracking, and the dot must not start lying because someone set a
long grace period.

## Shared surfaces (no new plumbing)

- **Status**: publishes the same `tracking` status document as the VMC receiver
  (`server_status`, keyed by `behaviorId`, via `publishTracking` in the graph's
  `tracking_status` node), so the SceneGraph connection/tracking dots needed
  only the kind added to their check.
- **Broadcast bus**: standard producer — `pose_broadcast` / `blendshapes_broadcast`
  fed a `behaviorId` from a `behavior_id` node; `removeBehavior` on tracking
  loss (by `tracking_status`) and on stop (by the manager).
- **Node state**: persisted into `config._nodeState[nodeId]` exactly like every
  other behavior manager (`persistBehaviorNodeState`, through the mesh; see
  [component-managers.md](component-managers.md)).
- **Routes**: `routes/signal.ts` dispatches on the `ifacialmocap-pipeline:` graph
  id prefix for descriptors, node-states and `/fire`; `routes/shared.ts` gains
  `refreshIFacialMocap()` in `refreshAllBehaviorManagers()`.

## Frontend

`IFacialMocapReceiverProps` mirrors `VmcReceiverProps` — same blend mode, mirror
and face-mapper controls (the three `arkit_vrm_mapper` sections are the same
component with the same `nodeConfig` keys). Like the VMC panel it carries no
"Idle after" field: the grace period is a property of the avatar, edited in the
Avatar section as `trackingGracePeriod` (migration 035). Differences:

- Device IP field instead of a bind Host field.
- "Head Axes" invert toggles.
- A "Gaze" section (`EyeRangeSettings.tsx`, shared with `VmcReceiverProps`):
  enable toggle (`vs-eye-range-enabled`) + physical eye range
  (`vs-eye-range-max`); i18n `properties.json` `eyeRange.*` / `help.eyeRange`,
  help section `behaviors.md` `{#eye-range}`.
- The local-IP list is informational (which address to type into the app) rather
  than click-to-set, since the host field here is the *phone*, not this machine.
- `CalibrationSection` is shared, and gained `graphPrefix` + `arms` props so the
  face-only receiver renders head capture without the two arm rows.

See [component-managers.md](component-managers.md) for the manager pattern,
[animation.md](animation.md) for the coordinate corrections `rhylive_bone_mapper`
applies, and [i18n-help.md](i18n-help.md) for the `ifm.*` namespace keys.
