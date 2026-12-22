# Behavior Managers

> This module drives **Behaviors** (formerly "node components"). The persisted table is now `behaviors`, the runtime instance id is `behaviorId`, the manager methods (`syncBehaviors`, `removeBehavior`, `_mapBehaviorRow`) follow the new spelling, and the source directory is now `packages/backend/src/behaviors/`. (Only the historical migration filenames `002_node_components.sql` / `011_project_graphs.sql` keep the old spelling — applied migrations are immutable.)

Managers live in `packages/backend/src/behaviors/`. Each manager owns the full lifecycle of a specific behavior kind: it instantiates signal graphs from descriptors, wires them to their data source (UDP socket, WebSocket message, timer), and persists graph node state back to the DB.

**Status: stored, editable graphs implemented** (Actions plan Phase 4, see
[plans/actions.md](../plans/actions.md)): each behavior's graph is a stored
`logic` document the user can edit on the canvas, with Modified / template
update badges and Reset — see [Stored, editable graphs](#stored-editable-graphs).

## Pattern shared by all managers

```
DB behaviors row (+ its stored graph: logic row, owner_kind 'behavior')
  → syncBehaviors(rows) called from the mesh persistence tap after any write
    → diff running vs desired state
    → start/stop graph instances as needed; rebuild one whose stored graph
      changed structurally (behaviorDescriptorToRun + programChanged)
  → graph runs; nodes call setState(nodeId, state)
    → engine routes DURABLE nodes to the manager's persist callback
      → manager calls persistBehaviorNodeState (behaviors/nodeState.ts):
        config._nodeState.<nodeId> written through the mesh (undo: false)
    → engine keeps every other node's state in the graph's scratch map
  → on restart: syncBehaviors() restores durable state via getState callbacks
```

State lives in `config._nodeState[nodeId]` so it survives restarts without a separate DB column.

**Node state goes through the mesh** (commit `9f03c0bf`, branch `bugfix/core-audit-bugs`). One helper, `persistBehaviorNodeState(behaviorId, nodeId, state)` in `behaviors/nodeState.ts`, writes `config._nodeState.<nodeId>` on the `behavior` mesh collection with `undo: false` (the graph's record, not a user edit). A node id containing a dot cannot be addressed as one path segment, so the whole `_nodeState` map is written then. Without a mesh store (bare test contexts) it falls back to an SQL update of the row. It replaced nine per-manager `UPDATE behaviors SET config` writes that bypassed the mesh, so the replica kept the older config and the next settings edit from a tab saved it over the row — a calibration capture was lost. The managers leave `_nodeState` out of their rebuild check, so this write does not restart the graph. **Decided (user, 2026-12-22):** option B of the audit's bug #2 — node state stays in the behavior config and goes through the mesh, so presets keep carrying calibration. (Logic graphs still persist into their own `logic.node_state` column, see [project-graphs.md](project-graphs.md).)

**Boundary nodes and context.** Managers build their graph with `SignalGraph.fromDescriptor` and no host argument (the `GraphHost` added in `aece7b85` was removed in `88a48987`). Clocks, pose / blendshape interceptor entries and the ARKit tap hook themselves in and leave on dispose — managers do not wire them by kind (commit `aece7b85`). The interceptor entries and the tap learn their scene node from a `node` input wired from This Entity, and the UDP mocap sources listen on the port wired into them. **Decided (user, 2026-12-22):** boundary nodes register themselves rather than managers wiring them by kind; nodes have no access to the behavior or graph they run in except through This Entity / This Behavior / Settings; behaviors are wrappers of real logic-graph workflows. See [signal-graph.md](signal-graph.md) → *Boundary nodes hook themselves in*, *No node knows its graph or behavior*.

**Config edits wake the graph** (commit `ba9f2762`). Each manager calls `noticeConfig(graph, config)` (`behaviors/configChange.ts`) for every running behavior in `syncBehaviors`; it calls `graph.configChanged()` only when the config (minus `_nodeState`) differs from the last one that graph saw, so nodes holding something from an input (a socket on a port, a chain on a node) re-check it via `onInputsChanged`. The first call per graph only records a baseline. See [signal-graph.md](signal-graph.md) → *Change propagation*.

Teardown and rebuild call `SignalGraph.dispose()` (each node's `unbind`), so nodes that hold resources — the combo nodes' timers, `set_data` entries — release them. Before Phase 4 no behavior manager disposed its graphs.

Only nodes declaring `static readonly persistState = true` (today: `body_calibration`, `arm_ik_calibration`) reach a manager's persist callback — see [signal-graph.md](signal-graph.md) → *Scratch vs durable state*. Per-frame node state never hits the DB, so a manager's `getState`/`onSetState` callbacks are called at user-action rate, not frame rate. Existing rows may still carry `_nodeState` entries for scratch nodes; they are inert and never read back.

---

## Stored, editable graphs

Decided (user, plan [actions.md](../plans/actions.md)): Behaviors get the same
treatment as Actions — the graph is **stored** (not generated on load),
**always editable**, shows a **Modified** badge when it differs from its
template, and has a **Reset** with confirmation; the fingerprint excludes node
positions. Everything below that is not one of those decisions is the
implementation's choice (Phase 4 worker, 2026-11-06) and can be changed.

### Storage (migration 047)

- The graph is a **`logic` row with `owner_kind = 'behavior'`**,
  `owner_id = behaviors.id`, created under the behavior's **runtime graph id**
  (`vmc-pipeline:<id>`, `vmc-pipeline-2d:<id>`, `ifacialmocap-pipeline:<id>`,
  `breathing:<id>`, `manual_calibration:<id>`, `pose_stylizer:<id>`,
  `blendshape_limiter:<id>`, `lipsync:<id>`, `mediapipe_tracker:<id>`,
  `api_controller:<id>`, `emotion_detection:<id>`).
  Logic rather than a column on `behaviors`, so the canvas, mesh sync
  (`descriptor.nodes.<id>` paths), undo and validation are the ones Logic
  already has; the derived id keeps `routes/signal.ts` (node states, fire —
  routed by id prefix) and the calibration buttons working, and lets two
  writers that both create the graph converge on one document.
- `behaviors.template_fingerprint` (mesh field `templateFingerprint`): the
  fingerprint of the template output the graph was generated from —
  `graphFingerprint` from `@vspark/shared/actions`, the same one Actions use
  (node ids, kinds, `defaultConfig`, edges; not positions).
- The shared `logic` model parents a behavior's graph to the behavior
  (`removeTree` of a behavior — or its node — removes the graph in the same
  undo step). The binding persists it only while the `behaviors` row exists.
- Migration 047 backfills every graph-backed behavior from its **current**
  template (imported, not frozen — an older copy would only be regenerated by
  the boot sync), so all start unmodified. Every registered kind has a template now;
  `api_controller` got one in 2026-11, so a database migrated before that gets
  its graph from the boot sync (047 now also backfills it on a fresh migration).

### Templates and settings classes — `behaviors/templates.ts`

One registry entry per kind: graph id prefix, `shapeFields`, `build(shape)`.
Like Actions, `build` only receives the **shape projection** of the config.
**Every behavior setting is a value setting today** (inferred from the code):
no template reads the config at build time. The eye range stage
(`withEyeRangeStage`) is inserted unconditionally and switched by the
`eyeRange.enabled` settings node; the MediaPipe switches (`useIk`,
`enableFace/Pose/Hands`, `armSolve.*`), the receivers' `nodeConfig.*` mapper
toggles and all other knobs are settings nodes. VMC 3D vs 2D differ by
behavior *kind*, which never changes. So `shapeFields` is empty everywhere;
the shape path below is exercised by a test-registered kind only.

Import discipline: migration 047 imports the templates from the database
layer, so templates must not import node classes, the DB or the mesh (that
closed an import cycle through the node registry — hence
`signal/eyeRangeDefaults.ts`).

### What runs — `behaviors/storedGraph.ts`

- `behaviorDescriptorToRun(kind, id, config)`: the stored graph (read from
  SQLite, like the behavior rows), with the runtime id forced; the **template
  as fallback** when none is stored or the stored one fails
  `validateBehaviorGraph` (logged).
- `programChanged(running, next)`: structural compare via the fingerprint, so
  moving nodes on the canvas does not rebuild (and reset) a running graph.
- `behaviorContextConfig(kind, ctx)`: context injected **by node kind** —
  `scene_entity` → the behavior's node, `behavior_id` → the behavior,
  `settings` → `_settings` (live config). Template-specific config stays by
  node id (`head_calib` bone filters, `arm_ik_calib` skeleton, `finger_calib`).
- `validateBehaviorGraph`: refuses unknown node kinds and edges to missing
  nodes. Unlike Logic, `settings` / `behavior_id` / `scene_entity` are allowed.
  Nodes that only receive events inside Logic (chat, hotkey, OBS, trigger
  sources, routed by `logicManager.iterateNodes()`) are **not** refused —
  they build but never fire in a behavior graph (open choice).

**Rebuild and the live data feeds.** Each manager's `syncBehaviors` checks
`programChanged` for running behaviors and swaps the graph:

| Manager | On a stored-graph change |
|---|---|
| Breathing, Lipsync, ManualCalibration, PoseStylizer, BlendshapeLimiter | `stop` + `start` (the new graph's clocks / interceptor entries hook themselves in on bind; bus slot dropped and re-created on the next frame) |
| ApiController | graph disposed and rebuilt, bus slot released (`broadcastBus.removeBehavior`), current blendshapes re-fired through the new graph; the REST state (queue, weights) is kept |
| Tracking (MediaPipe) | `rebuild`: graph swapped, tracking state kept (an edit is not a tracking loss) |
| VMC, iFacialMocap | `rebuildGraph`: graph swapped (its boundary nodes re-register on bind), the UDP subscription, connection and tracking state kept — the packet handler fires into `this.graphs.get(id)` at packet time, not a captured graph |

Live data still enters by **node id** (`vmc`, `ifm`, `mp_source`,
`lipsync_src`, `api_src`): deleting or renaming a source node in the editor silences
that input. Interceptor and tap entry nodes register themselves, so they work under any
node id.

### Lifecycle — `behaviors/graphLifecycle.ts`

Driven from the mesh taps (REST, tabs, undo and collab peers alike):

| Committed change | Effect |
|---|---|
| behavior written, no graph | template graph + fingerprint written **on the next tick** (`ensureGraph`). Deferred because undoing a behavior delete restores the behavior and then its (maybe hand-edited) graph; a template written in between could out-stamp the restore. The manager runs the template meanwhile. REST create calls `ensureGraph` synchronously. |
| behavior written, fingerprint missing | set only if the graph equals the template |
| value setting | nothing — settings nodes read the config live |
| shape setting, graph **unmodified** | graph rebuilt, fingerprint follows |
| shape setting, graph **modified** | graph kept → "template update available" (the server never discards edits on its own) |
| behavior graph written / removed | `refreshAllBehaviorManagers()` → the manager rebuilds if the structure changed |
| behavior removed | `removeTree` removes the graph |

`bootSync()` (in `index.ts`, before the managers' first sync): missing graphs
are created; an unmodified graph whose template output changed is
regenerated; a graph equal to the current template only gets its fingerprint
aligned; a modified graph is left alone. `LogicManager` never runs
`owner_kind = 'behavior'` rows.

Status (REST read model and editor alike):
`modified = graphFingerprint(graph) ≠ templateFingerprint`,
`templateUpdateAvailable = currentTemplateFingerprint ≠ templateFingerprint`,
`missingGraph` when no graph is stored.

### REST

| Method + path | Purpose |
|---|---|
| `GET /api/behaviors/:id/graph` | `{ graphId, missingGraph, modified, templateUpdateAvailable, templateFingerprint }` |
| `GET /api/behaviors/:id/template` | Template for the current config: `{ graphId, label, descriptor (doc form), fingerprint, shapeFields }` |
| `POST /api/behaviors/:id/reset-graph` | Regenerate (or create) the graph from the template |
| `GET /api/behavior-kinds` | now carries `hasGraph` per kind (true for every kind since `api_controller` got a graph) |

Editing goes through the generic Logic routes / mesh (`PUT /api/logic/:id`).

### Editor

- `BehaviorGraphBar` (`components/editor/BehaviorGraphBar.tsx`), rendered in
  both behavior paths of `PropertiesPanel` for kinds with `hasGraph`: badges
  (Modified / Template update / No graph), **Open graph** (`setActiveLogic`),
  **Reset graph** (confirmed via `useConfirm`), `HelpButton` →
  `behaviors#graph`.
- `mesh/behaviorGraphs.ts`: `useBehaviorGraph`, `useBehaviorTemplate` (fetches
  the template; refetches only when a `shapeFields` value changes),
  `behaviorGraphStatus`, `commitBehaviorGraphReset` — graph + fingerprint in
  one `meshBatch`, so one undo restores the edited graph.
- The editor holds no behavior template code (unlike Actions, whose templates
  are shared): a kind with shape fields would need its shape edits confirmed
  on a modified graph in the form — not built, since no setting is a shape.
- The canvas edits a behavior graph like any Logic document (writable),
  inferring it as scene-node scoped.
- `vs-` handles: `vs-behavior-open-graph`, `vs-behavior-reset-graph`; markers
  `vs-behavior-graph`, `vs-behavior-badge-{modified,template,missing}`. e2e:
  `e2e/tests/cov-behavior-graph.spec.ts`.

### Known gaps (observed)

- Presets and project export carry behaviors but not their graph edits; an
  instantiated behavior starts from the template.
- `DELETE /api/projects/:id` (raw SQL) leaves behavior-owned `logic` rows
  behind, like project Logic and Action graphs.
- Stored graphs round-trip through the document form, whose edges are sorted
  by key, so an event output fanning out to several nodes fires them in key
  order rather than template order. Checked for the shipped templates: only
  lipsync (`lipsync_src.visemes` now reaches `passthrough` before `unpack`, so
  the broadcast no longer reads the previous frame) and MediaPipe
  (`unpack_pose.trigger` → `ik_out` before `pose_out`) change.

---

## VmcManager — `vmc_receiver/manager.ts`

Manages VMC/RhyLive motion capture receivers. Each behavior owns a `SignalGraph`; since `eb1b7b2a` (branch `feature/graph-input-changes`) the manager only runs it — `start(id)` builds the graph, `stop(id)` disposes it (and removes the behavior from the broadcast bus) — while the graph's `vmc_packet_source` listens on its port, parses packets and tracks connection / tracking, and its Tracking Status node publishes them (see [signal-graph.md](signal-graph.md) → *UDP mocap sources listen themselves*). Runs three kinds (`VMC_MANAGER_KINDS`): `vmc_receiver`, `vmc_receiver_2d` (Live2D) and `learned_tracker` — a 3D VMC receiver whose sender is a child process the manager starts itself (`LearnedRuntime`, motiontracker's `mtservice`); see [learned-tracker.md](learned-tracker.md). It also loads the VRM skeleton for arm IK.

**Input**: UDP OSC packets on a configurable port  
**Output**: `vmc_pose` and `vmc_blendshapes` WebSocket broadcasts

**Shared UDP socket pool** (implemented): transport lives in `vmc/udp_socket_pool.ts` — a process-wide singleton (`udpSocketPool`) exporting `subscribe(port, listener, onBound?) -> unsubscribe` plus `send(localPort, payload, host, remotePort)` (for the iFacialMocap handshake; unused by VMC). Refcounted per port: the first subscriber binds, the last unsubscribe closes. Listener dispatch snapshots the subscriber set, so a listener can unsubscribe mid-dispatch safely. The pool binds `0.0.0.0` (there is no bind-host setting any more: the VMC source's `host` input was removed in `eb1b7b2a`). Its subscribers are now the source nodes, through `UdpSource` (`signal/udp_source.ts`); several sources on the same port each receive every packet independently, with their own tracking detection, calibration and bus slot. **Decided (user, 2026-12-22):** the receiver port goes through the graph; socket de-duplication per port stays in the pool.

**Packet formats handled** (no external OSC library; `VmcPacketReader` in `vmc/vmc_packet.ts`, used by `vmc_packet_source`):
- `/VMC/Ext/Bone/Pos` — Unity HumanBodyBones rotation array
- `/Body` — RhyLive 220+ float array
- `/Face` — ARKit 52-shape weight array
- `/VMC/Ext/Blend/Val` + `/VMC/Ext/Blend/Apply` — standard VMC blendshapes. Values whose name is an ARKit shape are collected in the reader's `pendingBlend` and emitted on `Apply` into the same ARKit chain as `/Face`; other names (VRM clips) are ignored. Learned Tracking sends its face this way (see [learned-tracker.md](learned-tracker.md#face))
- `/MT/Present` — motiontracker's presence flag (0/1), sent by the Learned Tracking runtime; drives tracking on/off for any VMC kind (see Tracking detection)

**Graph template** (`VMC_PIPELINE_TEMPLATE`; what a new behavior's stored graph is generated from) wires:
```
vmc_packet_source → rhylive_bone_mapper → body_calibration → arm_ik_calibration → eye_range_map → pose_broadcast
                  → arkit_vrm_mapper (×3) → blendshapes_sum → blendshapes_broadcast
                  → arkit_shapes_broadcast (`arkit_tap`: raw ARKit shapes, side branch)
cfg_port (settings `port`) → vmc_packet_source.port ;  scene_entity.nodeId → vmc_packet_source.node
vmc_packet_source.status / connected / tracking / remoteAddress + comp_id.id → vmc_status (tracking_status)
```
`arkit_tap` publishes the unmapped ARKit shapes under the behavior id for `on_arkit_shapes` listeners; it does not affect the mapping path (see [signal-graph.md](signal-graph.md#raw-arkit-shapes-tap)). It is in `VMC_BASE_TEMPLATE`, so the 2D variant has it too, and in the iFacialMocap and MediaPipe templates. Being a template change, unmodified stored graphs are regenerated by the boot sync and modified ones show "template update available".
`eye_range_map` is inserted after `arm_ik_calib` by `withEyeRangeStage` (`behaviors/eyeRange.ts`), default **off** for VMC (`eyeRange.enabled` / `eyeRange.inputMaxDeg` behavior config; "Gaze" section in `VmcReceiverProps`). The Live2D `VMC_2D_PIPELINE_TEMPLATE` derives from `VMC_BASE_TEMPLATE` and has no eye range stage (the Gaze section is hidden for `vmc_receiver_2d`). See [ifacialmocap.md](ifacialmocap.md#gaze--eye-range).

**Tracking detection** (two loss paths, one grace period; in the source node since `eb1b7b2a`): `VmcPacketReader` reports a motion signal per packet — the `/Body` frame-to-frame delta over the RhyLive float array against `BODY_MOTION_THRESHOLD` (0.001), or motiontracker's `/MT/Present` (`1` moving, `0` still). `UdpSource` (`signal/udp_source.ts`) turns it into tracking: motion clears `quietSince` and latches tracking at once, going still only *stamps* `quietSince`; packets going away is the second path, off `lastSeen`. The 250 ms sweep resolves both from `Math.min(quietSince ?? now, lastSeen)` against the grace period of the avatar on the source's `node` input, so whichever dropout started first drives the window. Plain `/VMC/Ext/Bone/Pos` carries no tracking signal, so a sender with neither `/Body` nor `/MT/Present` never turns tracking on (observed gap, predates Learned Tracking, unchanged; tracking stays unknown rather than lost). Connection status (the grey dot) keeps its own fixed 3 s window — reachability is a separate question from tracking. See [animation.md](animation.md) (Tracking-loss grace period).

**Publishing** goes through the graph's `tracking_status` node (`vmc_status` in the template): on the source's `status` event it publishes what changed in the behavior's `server_status` document (`publishTracking`, see [mesh.md](mesh.md#runtime-state-the-runtime-channel)), and on tracking loss calls `broadcastBus.removeBehavior(behaviorId)` — which (if it leaves the nodeMap empty) emits a final fallback frame so the frontend ramps back to pure animation. Resume is automatic: the next `publishBones` re-creates the per-behavior slot. When the graph is disposed (behavior disabled / removed, or graph rebuilt) the node reports a live connection and tracking as gone. A rebuild therefore shows connection / tracking briefly lost, then found again with the next packets (observed, not a decision). The manager's former `setTracking` / `Receiver` / `checkTimeouts` are gone.

**Grace period** is read per-sweep via `trackingGraceMs(sceneNodeId, fallbackMs)` from [`behaviors/tracking_grace.ts`](../../packages/backend/src/behaviors/tracking_grace.ts) — the avatar node's `properties.trackingGracePeriod`, shared with `mediapipe_tracker` and the extension point for any future tracking source. For the UDP sources the scene node id comes from their `node` input (default grace when unwired). The old per-behavior `poseTimeout` config field is gone (migration 035).

**Interceptors**: the manager does not wire interceptors. An `on_pose_broadcast` / `on_blendshapes_broadcast` node in any graph joins the chain of the scene node wired into its `node` input once the graph starts (until `aece7b85` each manager looped over its descriptor and registered them by kind; until `88a48987` the node came from the graph host).

**VRM skeleton loading**: On start, parses the node's `.vrm`/`.glb` file to extract the humanoid bone hierarchy (used by `arm_ik_calibration` for forward kinematics). See `vrm/skeleton.ts`.

**Manual triggers**: `fireGraphEvent(behaviorId, nodeId, port)` — used by calibration buttons in the UI via `POST /api/signal/graphs/:id/fire` (substrate monitoring route, unchanged).

**Re-sync covers every kind**: `refreshVmc()` (the mesh tap's re-sync; boot runs the same path through `refreshAllBehaviorManagers()`, see *Adding a new manager*) selects `vmc_receiver`, `vmc_receiver_2d` **and** `learned_tracker` rows — it used to select only the 3D kind, so any behavior write stopped every 2D receiver until restart. `routes/signal.ts` also strips the `vmc-pipeline-2d:` and `learned-tracker:` prefixes (2D node states and calibration fires used the wrong behavior id before the 2D prefix was added). A new kind run by this manager needs adding to both lists (`refresh.ts` and `routes/signal.ts`; boot had a third, hand-written query in `index.ts` until `1a72d867`).

**Learned Tracking** (`learned_tracker`): same `VMC_PIPELINE_TEMPLATE` under graph prefix `learned-tracker:`. Its port comes from the behavior config `port` (default `LEARNED_TRACKER_PORT` = 39541): the graph's `cfg_port` feeds it to `vmc_packet_source`, and `syncBehaviors` passes the same value to `_applyRuntime`, which keeps one `LearnedRuntime` per behavior and hands it camera, port, runtime dir and the avatar's model file path; `stop(id)` stops it. `refreshLearnedRuntimes()` (registered via `onRuntimeInstalled`) re-applies every runtime after the runtime download finishes, so they restart on the downloaded copy. Runtime state is published by the manager as `runtime` on the behavior's tracking status. Details: [learned-tracker.md](learned-tracker.md).

---

## IFacialMocapManager — `ifacialmocap_receiver/manager.ts`

ARKit face tracking from the iFacialMocap iOS app. Built deliberately parallel to `VmcManager` — same graph lifecycle, same `_nodeState` persistence (`persistBehaviorNodeState`), same `server_status` tracking documents (`connected` / `tracking`, via the graph's `tracking_status` node), same broadcast-bus slot semantics, same shared UDP socket pool. Since `eb1b7b2a` the manager only starts / stops the graph; `ifacialmocap_packet_source` listens, handshakes and tracks (see [signal-graph.md](signal-graph.md) → *UDP mocap sources listen themselves*).

**Input**: plain-text UDP datagrams on a configurable port (default 49983)
**Output**: `vmc_pose` and `vmc_blendshapes` WebSocket broadcasts

**Graph template** (`IFACIALMOCAP_PIPELINE_TEMPLATE`) wires:
```
ifacialmocap_packet_source → rhylive_bone_mapper → body_calibration → eye_range_map → pose_broadcast
                           → arkit_vrm_mapper (×3) → blendshapes_sum → blendshapes_broadcast
                           → arkit_shapes_broadcast (`arkit_tap`)
cfg_port / cfg_device_host / cfg_invert_* → source ;  scene_entity.nodeId → source.node
source.status / connected / tracking / remoteAddress + comp_id.id → <src>_status (tracking_status)
```
Everything except the source node is shared verbatim with the VMC pipeline. The eye range stage defaults **on** here.

**Differences from `VmcManager`** (full detail in [ifacialmocap.md](ifacialmocap.md)):

- **Outbound handshake.** iFacialMocap only streams after the receiver sends it a magic string, so the config carries a `deviceHost` (the phone's address, wired into the source node's `deviceHost` input) and `UdpSocketPool` grew a `send(localPort, payload, host, remotePort)` that reuses the shared bound socket. The source node sends it when the socket is bound, then every 1 s while disconnected / 5 s while connected, so an app restart re-attaches by itself; a changed `deviceHost` restarts the source so the handshake goes to the new device at once. `deviceHost` is optional — the app can be pointed at this machine from the phone side instead.
- **Face-only.** No `arm_ik_calibration` stage, no arm capture triggers, and no VRM skeleton load (that only fed arm IK). `HEAD_CALIB_BONES` is `head` / `leftEye` / `rightEye` only.
- **Axis flips.** Three `invertPitch` / `invertYaw` / `invertRoll` config toggles, because the published spec doesn't pin down the euler convention; wired into the source node through `settings` nodes and read per packet, so they hot-apply.
- **Tracking detection vector.** Same two-loss-path / one-grace-period contract as the VMC source (`UdpSource`: `quietSince` + `lastSeen` resolved on a 250 ms sweep against the grace period of the avatar on the `node` input), but the source node diffs a frame signature of head + eye euler degrees and the 52 ARKit weights rather than the RhyLive float array. The debounce carries more weight here: the app keeps streaming the last values when it loses the face, so a held expression would otherwise read as a loss. See [ifacialmocap.md](ifacialmocap.md#tracking-detection).

**Packet parsing** lives in an exported, unit-tested `protocol.ts`, used by the source node. (The VMC OSC parser is now exported too, from `vmc/vmc_packet.ts`.)

---

## BreathingManager — `breathing/manager.ts`

Procedural sine-wave breathing published as an additive pose source through the broadcast bus.

**Input**: Internal `time` / `sine_wave` ticks (no external event source)  
**Output**: `vmc_pose` (additive blend mode) via `pose_broadcast` through `broadcastBus`

**6-bone topology**:
- `chest` (+pitch) and `upperChest` (−pitch) — additive breathing tilt; head intentionally stays put.
- `leftShoulder` / `rightShoulder` lift on inhale.
- `leftUpperArm` / `rightUpperArm` counter-rotate by the negated shoulder amplitude so the arm visually stays in place while the shoulder lifts.

**Configurable amplitudes** (`settings` nodes): `chestAmplitude`, `shoulderAmplitude`. Both flow through a single `multiply(-1)` node to produce the counter-rotated value used by the upperChest and upper-arm branches.

**Graph descriptor** (`breathing/graph.ts`): the older "fake `behavior_config` (now `settings`) literal helpers" for bone names / mode / priority / blend mode have been dropped — those now live as per-port `defaultConfig` on the consuming nodes (see the engine auto-fallback note below). Only the two amplitude `settings` nodes remain, because they need to track live user edits.

**Live config plumbing**: the manager injects `_settings` into the graph runtime so the `settings` nodes can resolve their dotted field paths against the current row.

**Clock**: the graph's `clock` ticks by itself from bind to dispose and re-reads its `hz` before each tick; the manager used to attach it (`Clock.attach`, removed in `aece7b85`).

---

## LipsyncManager — `lipsync/manager.ts`

Drives VRM blendshapes from viseme weights. The behavior's `inputMode` config picks the source:

- `browser` (default) — vowel classification runs client-side; the manager only fans the weights it receives through the signal graph.
- `pipewire` — the manager runs a `PipeWireLipsyncCapture` (`lipsync/pipewireCapture.ts`) on `config.pipewireSource`, which classifies server-side and fires the same entry point. `lipsync_input` from a browser is ignored for that behavior. Captures are reconciled on every `syncBehaviors` (a settings change does not rebuild the graph) and restart only when the source or valid `vowelTemplates` change.
- The capture's state (`starting` / `capturing` / `idle` / `error`) is published as the behavior's `tracking` server status — `publishTracking({ behaviorId, connected: state === 'capturing', capture })` — and cleared (`clearStatus('tracking', behaviorId)`) when the capture stops. See [lipsync.md](lipsync.md#capture-status).
- Constructor: `LipsyncManager(spawnFn?, sourceExists?)`. Both are test seams; the default source check (`pactlSourceExists`) is used only when `spawnFn` is not injected, so a test that injects `spawnFn` skips the source check unless it also injects `sourceExists`.

**Input**: `lipsync_input` WebSocket message (kind + behaviorId + visemes map, already `Fcl_MTH_*` keyed), or the PipeWire capture
**Output**: `vmc_blendshapes` WebSocket broadcast

**Entry point**: `fireVisemes(behaviorId, visemes)` — stores weights in `lipsync_source` node state, then fires the trigger event into the graph.

**Graph template** (`LIPSYNC_PIPELINE_TEMPLATE`) wires:
```
lipsync_source → unpack_event → viseme_passthrough → blendshapes_broadcast
settings (field: sensitivity) ──→ viseme_passthrough.sensitivity
```

See [lipsync.md](lipsync.md) for the MFCC classification pipeline, the PipeWire input mode, per-behavior calibration, and config schema.

**Sensitivity** (fixed in Phase 4): the slider used to be a no-op — the `cfg_sensitivity` settings node was not wired and the manager never injected `_settings`. `viseme_passthrough` now has a `sensitivity` value input (falls back to `config.sensitivity`), the template wires `cfg_sensitivity` into it, and the manager injects `_settings` like the others.

---

## TrackingManager — `mediapipe_tracker/manager.ts`

Processes MediaPipe landmark data streamed from the browser (face, hands, body pose).
See [mediapipe-tracker.md](mediapipe-tracker.md) for full pipeline detail; this section
covers only the manager-level lifecycle pattern.

**Input**: `tracking_input` WebSocket message with `{face?, leftHand?, rightHand?, pose?}` Landmark arrays
**Output**: `vmc_pose`, `vmc_blendshapes`, and `ik_targets` WebSocket broadcasts

**Entry point**: `fireLandmarks(behaviorId, frame)` — fires separate events per landmark stream
into `mediapipe_source`. The frame's `faceBlendshapes` (ARKit-named shapes computed browser-side
— by default the landmark-derived `arkitHeuristic.ts` estimate, or the trained `FaceLandmarker`
when "HQ face" is on) are fired as a dedicated `arkit` (`ArkitBlendshapes`) event via
`Blendshapes.fromRecord`; the graph then routes them through the **same** `arkit_vrm_mapper` ×3 →
`blendshapes_sum` → `blendshapes_broadcast` shape as the VMC pipeline (including the `arkit_tap` side branch). The manager is agnostic to
the source — it only sees `frame.faceBlendshapes`. Face landmarks still feed `pose_torso_head`
for head tilt/turn only. See [mediapipe-tracker.md](mediapipe-tracker.md).

**Graph template**: `MEDIAPIPE_PIPELINE_TEMPLATE` in
`behaviors/mediapipe_tracker/graph.ts`. See module doc for the full node/edge layout.

**Manual triggers**: `fireGraphEvent(behaviorId, nodeId, port)` — used by the head/finger/IK
capture+reset buttons in `PropertiesPanel.tsx`, dispatched by `POST /api/signal/graphs/:id/fire`.
`routes/signal.ts` routes by graph-id prefix (VMC vs tracking).

**Config**: `useIk` (arm mode toggle), `enableFace`, `enablePose`, `enableHands`, plus head and
IK calibration knobs (see PropertiesPanel `MediapipeTrackerProps`). All knobs are surfaced
through `settings` nodes wired into converter value ports — no `nodeConfig[nodeId]`
side-channel.

**Tracking loss**: only the silence path exists here (the camera pipeline simply stops sending;
there is no frame-diff equivalent of VMC's "signal went still"). The 250ms `checkTimeouts()` sweep
compares `lastInput` against `trackingGraceMs(nodeId, TRACKING_TIMEOUT_MS)` — the avatar node's
`properties.trackingGracePeriod`, shared with `vmc_receiver`, with the camera-specific 1s constant
as the fallback when the node sets nothing. Being per-node, this needs no MediaPipe-side UI
control. See [animation.md](animation.md) (Tracking-loss grace period).

---

## ApiControllerManager — `api_controller/manager.ts`

REST-driven driver for VRM avatars: external clients PUT an animation queue or blendshape weights. Blendshapes go through the behavior's stored, editable signal graph (it used to have no graph and publish to the bus from the manager). See [api-controller.md](api-controller.md) for the full REST surface.

**Decided** (user, 2026-11-15): behaviors publish to the broadcast bus only through graph broadcast nodes; manager-side publishing is a design error.

**Input**: REST mutations via `routes/api-controller.ts`; `avatar_expressions_report` WS messages from the frontend recording which expressions the loaded VRM exposes.
**Output**: blendshapes are fired into the graph's `api_src` (`api_controller_source`) node and reach the bus through its `blendshapes_broadcast` node under the behavior id → `vmc_blendshapes` like every other source. The animation queue is written to the avatar's `scheduled_animation` timeline (not part of the graph; see [animation.md](animation.md)).

**Graph**: template `API_CONTROLLER_TEMPLATE` (`api_controller/graph.ts`): `api_src` → `unpack_event` → `blendshapes_broadcast`, with `behavior_id` + `scene_entity` feeding its `behaviorId` / `nodeId`. Registered in `behaviors/templates.ts` with graph id prefix `api_controller:`. The manager runs the stored graph or the template via `behaviorDescriptorToRun`; a user-edited graph without an `api_src` node simply receives nothing. On a structural graph change (`programChanged`) `syncBehaviors` disposes and rebuilds the graph, releases the bus slot, and re-fires the current weights. `routes/signal.ts` lists its descriptors and node states and strips the `api_controller:` prefix; the `fire` route has no special case for it.

**State per behavior** (in-memory only, not persisted): `{ sceneNodeId, queue, loopMode, startedAt, blendshapes }` (type still `BehaviorState`), plus per-behavior graph, descriptor, config and node-state maps. Node state is in-memory only — unlike the other managers it is not persisted to `config._nodeState`.

**Public API used by routes**:
- `findByNode(nodeId)` → `{ behaviorId, state } | null`
- `getState(behaviorId)` → live state snapshot or null
- `setAnimationQueue(behaviorId, queueInput, loopMode)` — resolves each `{ animation: idOrName }` against `animation_clips` (id first, then name, both scoped to the avatar's `source_node_id`); throws if not found; sets `startedAt = Date.now()` and projects the queue onto `scheduled_animation`
- `setBlendshapes(behaviorId, weights)` / `clearBlendshapes(behaviorId)` — fire the graph's `api_src` node
- `getStates(behaviorId)` / `getGraphDescriptor(behaviorId)` / `getAllGraphDescriptors()` — used by `routes/signal.ts`
- `setExpressionsForNode(nodeId, expressions)` / `getExpressionsForNode(nodeId)` — cache populated by `avatar_expressions_report` WS messages on VRM load
- `snapshotAll()` — diagnostic snapshot of all active behaviors

**Frontend playback sync**: clients play the avatar's `scheduled_animation` timeline against the synced clock (see [api-controller.md](api-controller.md#projecting-the-queue-onto-the-timeline)). Animation clip durations are auto-registered on VRM load by Viewport — see [animation.md](animation.md) for the clip table.

**Frontend UI**: `ApiControllerProps` in `PropertiesPanel.tsx` shows the per-behavior REST base URL with a copy button.

**Limitations**: REST state and graph node state are in-memory only and do not survive a backend restart (no `_nodeState` persistence); the queue/blendshapes have to be re-PUT by the client.

---

## ManualCalibrationManager — `manual_calibration/manager.ts`

Pose interceptor for manually fine-tuning an avatar's pose with a per-bone, per-axis euler **multiplier + offset**. It has no source of its own: its graph's `on_pose_broadcast` node joins the avatar's pose interceptor chain (the node registers itself on bind), so it only acts when *some other* producer (VMC, tracking, etc.) broadcasts a pose for that avatar's scene node.

**Input**: an upstream pose via the interceptor chain (no external source of its own)
**Output**: the modified pose re-broadcast through the chain (`pose_interceptor_broadcast`)

**Lifecycle**: mirrors `BreathingManager` — per-behavior `SignalGraph`, persisted node state (`config._nodeState[nodeId]`), hot-applied config. The difference is the entry: an `on_pose_broadcast` node instead of a clock.

**Graph descriptor** (`manual_calibration/graph.ts`): a minimal interceptor pipeline, with the per-bone map exposed as a wired input rather than read from config behind the node's back:
```
on_pose_broadcast (priority 5) → pose_manual_calibration → pose_interceptor_broadcast
settings (field: calibrations) ──┘ (→ calibrations input)
```

**Calibration map plumbing**: the per-bone map is exposed as a `settings` (Settings) node (`field: 'calibrations'`) wired into the `pose_manual_calibration` node's `calibrations` value-input — visible on the graph, not a hidden config read. The manager injects `_settings` via `_getNodeConfig` so the node resolves the field against the live behavior config. Because node `config` now resolves live per access (engine `_makeBindContext` exposes it as a getter — see [signal-graph.md](signal-graph.md)), UI edits hot-apply without a graph rebuild. Config shape: `{ calibrations: Record<boneName, { multiplier?: [x,y,z]; offset?: [x,y,z] }> }`.

**Per-bone math** (`pose_manual_calibration` node): for each configured bone, decompose the quaternion to ZYX euler and apply per axis `angle' = angle * multiplier + offset` (offset stored in **degrees**, converted to radians in the node; multiplier unitless). Bones with no config entry, or at identity (mult `[1,1,1]` / offset `[0,0,0]`), pass through untouched. See the node entry in [signal-graph.md](signal-graph.md) and the euler conventions in [animation.md](animation.md).

**Caveat**: per-axis multiply/offset is an euler-space operation, so it's ZYX-order-dependent and degrades near the yaw=±90° gimbal singularity — expected for a manual fine-tuning knob.

**BehaviorKind**: `@BehaviorKind({ kind: 'manual_calibration', label: 'Manual Calibration', icon: '🎚️', applicableTo: ['avatar'] })`. Frontend UI is `ManualCalibrationProps` in `PropertiesPanel.tsx` (see [frontend.md](frontend.md)).

---

## PoseStylizerManager — `pose_stylizer/manager.ts`

Pose interceptor that converts accurate tracking into stylized, whole-body
"pretty" motion. A pose interceptor like `ManualCalibrationManager` — it has no
source of its own and only runs while some producer is broadcasting a pose for the
avatar.

**Input**: an upstream pose via the interceptor chain
**Output**: the reshaped pose re-broadcast through the chain (`pose_interceptor_broadcast`)

**Lifecycle**: mirrors `ManualCalibrationManager` — per-behavior `SignalGraph`,
hot-applied config via `_settings`, a self-registering `on_pose_broadcast`
entry instead of a clock/socket.

**Priority 8**, deliberately above manual calibration's 5: the pose is stylized
first, so a user's manual per-bone trim applies to the pose they can actually see.

**Graph descriptor** (`pose_stylizer/graph.ts`):
```
on_pose_broadcast (priority 8) ─┬─→ pose_style_drivers ─→ pose_stylize ─→ pose_interceptor_broadcast
                                └───────────────────────────↗ (pose, as blend base)
settings × 5 (response / amount / lag / rig / restUnmapped) ──┘
```

**The idea in one line**: instead of copying the tracked skeleton, read a handful
of normalized *drivers* off the performance (head-vs-torso orientation, torso
lean, arm height, motion energy) and synthesize the body back from them through a
per-bone response rig. That gives whole-body follow-through *and* makes glitches
structurally impossible on the bones the rig owns, because the drivers are
clamped, deadzoned and rate-limited before anything is rebuilt.

**Per-frame state never reaches persistence** — and this is now an engine
guarantee rather than a per-manager one. `on_pose_broadcast` carries the *entire
current pose* in its state, injected fresh before every fire; persisting that
would be a read-modify-write of the behavior row at the pose rate (~60Hz) for a
value that is meaningless after a restart. Since the scratch-vs-durable split
(`static persistState`), only node classes that opt in reach a manager's
`_persistNodeState` callback at all, so no manager needs to filter by kind. Both
this manager and `ManualCalibrationManager` are covered; a local
`EPHEMERAL_STATE_KINDS` guard that predated the engine fix has been removed as
unreachable. See [signal-graph.md](signal-graph.md) (scratch vs durable state).

Config: `{ amount, strength, lag, restUnmapped, preset, response, rig, rigMode, simpleRig }` — `preset` names a base
for the whole behavior (rig + optionally response and follow-through) — `follow`,
`counter`, `headOnly`, `headOnlyCounter` or `expressive` — that the other fields override. Note that
`lag` and `response` are deliberately absent from the kind's `defaultConfig`,
because the add-behavior flow copies that object into the row and would otherwise
pin them. See
[stylized-tracking.md](stylized-tracking.md) for the full data model, the default
rig and its tuning invariants, replace-vs-add modes, and the extension recipes.

**BehaviorKind**: `@BehaviorKind({ kind: 'pose_stylizer', label: 'Stylized Tracking', icon: '🎭', applicableTo: ['avatar'] })`.
Frontend UI is `StylizedTrackingProps` in `PropertiesPanel.tsx`.
## BlendshapeLimiterManager — `blendshape_limiter/manager.ts`

Blendshape interceptor that stops expressions from stacking into exaggerated or
broken faces. It is to the blendshape half of the frame what
`ManualCalibrationManager` is to the pose half: no source of its own, its
graph's `on_blendshapes_broadcast` node joins the **blendshape interceptor
chain** (registering itself on bind) and only acts when some other producer (VMC, tracking,
lipsync, api_controller …) publishes expression weights for that avatar.

**Input**: the merged blendshape frame via the interceptor chain
**Output**: the corrected frame re-broadcast through the chain (`blendshapes_interceptor_broadcast`)

**Lifecycle**: identical to `ManualCalibrationManager` — per-behavior
`SignalGraph`, persisted node state (`config._nodeState[nodeId]`), hot-applied
config; the entry node registers itself on bind and leaves on dispose.

**Graph descriptor** (`blendshape_limiter/graph.ts`):
```
on_blendshapes_broadcast (priority 5) → blendshape_limits → blendshapes_interceptor_broadcast
settings (field: limits) ──────┤ (→ limits input)
scene_entity → model_shape_overlap ┘ (→ overlap input)
```

`scene_entity` + `model_shape_overlap` were added with the emotion overlap rule
(2026-12-13). Unmodified stored graphs are regenerated at boot by the existing
template mechanism; hand-edited ones show "template update available".

**Rule model** — the whole rule set is one JSON document under behavior config
`limits`. The engine is the pure `applyBlendshapeLimits` in
[`packages/shared/src/blendshapeLimits.ts`](../../packages/shared/src/blendshapeLimits.ts)
(dependency-free, directly unit-tested, and importable from the frontend via the
`@vspark/shared/blendshapeLimits` subpath):

- **Exclusive groups** — a group holds *members*, and a member is one *concept*
  carrying several name patterns, because the same expression is spelled
  `happy` (VRM 1.0), `Joy` (VRM 0.x) or `Fcl_ALL_Joy` (VRoid morph target). A
  member's weight is the strongest of its matched names, so two spellings of one
  concept never suppress each other. In `suppress` mode the strongest member
  wins and each loser is scaled by `1 − strength × winnerWeight` — proportional,
  so competing emotions cross-fade rather than pop. In `normalize` mode nobody
  wins, but a group summing above 1 is scaled back until it fits (interpolated
  by `strength`).
- **Clamp rules** — while a *driver* (`when`, strongest match; empty ⇒
  unconditional) is above `threshold`, the `targets` are clamped into
  `[min, max]`. With `ramp` (default) the effective bounds lerp from the
  untouched `[0, 1]` toward the configured range as the driver grows. The
  floor only applies when a rule sets `min > 0`, so a clamp does not raise
  values the overlap rule shifted below 0 (e.g. the shipped "joy limits mouth
  open" clamp).

- **Emotion overlap** (`config.limits.overlap: { enabled?, strength?, emotions?, shift? }`)
  — an emotion expression often already shows part of other shapes in its own
  pose (VRoid "happy" holds ~99% of a full `aa`), so the tracked shape that
  produced the emotion stacks on top of it. The emotions themselves are
  untouched; every other shape S present in the frame is handled one of two ways:
  - **Shifted** (S matches `shift`, default `DEFAULT_SHIFT_PATTERNS`: `aa ih ou
    ee oh`, `Fcl_MTH_A/I/U/E/O`, `jawOpen`, `mouthFunnel`, `mouthPucker`): for
    each emotion E the emotion's movement is fitted out of the shift shapes in
    the frame by non-negative least squares (`nnls`, Lawson–Hanson, over the
    model's Gram matrix of shape dot products), giving coefficients `c(E,S)`;
    S is lowered by `strength · Σ_E c(E,S) · weight(E)`. Values go **negative**:
    a closed tracked mouth cancels the emotion's open mouth (the smile remains),
    a fully open one gives it back. Fits are cached per (emotion, shape set);
    the rule costs ~10 µs per frame.
  - **Capped** (everything else, e.g. the eyes): `max(0, 1 − strength ·
    Σ_E overlap(E,S) · weight(E))`, as before.

  `emotions` is a list of `OverlapEmotion { id, label?, patterns, strength? }`
  rows, defaulting to `DEFAULT_OVERLAP_EMOTIONS` (joy / angry / sad / relaxed /
  surprised, each with its spellings); `DEFAULT_EMOTION_PATTERNS` is still
  exported as the flattened pattern list. `weight(E)` above is the expression's
  frame weight times its row's `strength` (0..1, default 1), so a row's strength
  scales both its shift and its cap, on top of the rule's overall `strength`. A
  name matched by two rows belongs to the first. A row at strength 0 holds back
  nothing, but its expressions still count as emotions, so they are never
  shifted or capped themselves. `normalizeBlendshapeLimits` converts an old
  saved `emotions: string[]` into one row per name (`{ id: 'emotion-<i>',
  patterns: [name] }`). Needs the avatar's `ShapeModel` (see below); without one
  the rule is a no-op.

  **Decided** (user, 2026-12-13, chosen from two layouts): the per-emotion
  strength is one value per emotion row, not one per spelling. Motivation: renders
  showed surprised losing its open mouth entirely under the shift (on VRoid its
  mouth is almost all vowel shapes), and the user asked for "a slider per
  expression to reduce the limiting effect".

  **Negative values reach the viewer as morphs.** three-vrm clamps expression
  weights to 0..1 (`setValue` → saturate), so a lowered expression (e.g. `aa`)
  is rewritten to the morphs it binds, by name (`Fcl_MTH_A`), using
  `ShapeFit.binds`; the viewer writes morph-target names directly. Each such
  morph gets every frame expression's share of it, because the viewer's direct
  morph write overwrites what the expressions wrote. Nothing after the
  interceptor chain clamps blendshape values (the bus clamps when composing
  slots, before the interceptors) — verified on 2026-12-13; a future clamp
  downstream would silently undo the shift.

  **Decided** (user, 2026-12-13, after comparing renders of several options):
  shift the tracked mouth instead of capping it ("shift the scale of aa ... 0..1
  range mapped to -1..0"); the cap froze the mouth while an emotion was on. A
  naive per-shape shift (each shape lowered by its own overlap) was rejected
  because it subtracts the emotion several times (renders showed collapsed
  mouths) — hence the joint fit. Non-shift shapes keep the cap so the emotion's
  eyes stay. The default shift list deliberately leaves out the emotions' own
  mouth parts (e.g. `Fcl_MTH_Joy`), which would take the smile away. **Decided** (user, 2026-12-13): on by default —
  `normalizeBlendshapeLimits` always yields `overlap` with `enabled: true` unless
  it is explicitly `false`, so configs saved before the rule existed get it too.

Ordering matters and is deliberate: **all groups run first, then the emotion
overlap rule, then all clamps**, so the overlap rule and a clamp's driver read
the weight an emotion *ends up with* after winning or losing its group. Group order is declaration order, so overlapping groups
compose predictably.

**Name matching**: case-insensitive, fully anchored, `*` as a wildcard
(`Fcl_MTH_*` catches every VRoid mouth morph). Matching only ever considers
shapes **present in the frame**, so a rule naming a shape the model doesn't drive
is a silent no-op, and the input record is never mutated.

**Shipped defaults** (`DEFAULT_BLENDSHAPE_LIMITS`, also the `@BehaviorKind`
`defaultConfig`, so a freshly added behavior works immediately): one exclusive
group over the five emotion presets (joy / angry / sad / relaxed / surprised,
each member carrying its VRM 1.0 + 0.x + VRoid spellings), plus two clamp rules
both driven by joy — eye-close/blink capped at 0.5 and mouth-open/lip-sync
vowels at 0.6, each from a 0.3 threshold with ramping.

> **TODO — hand-tune the shipped defaults.** They were authored from the VRM
> spec rather than from watching real avatars, and the numbers above (0.5
> eye-close cap, 0.6 mouth cap, 0.3 thresholds, `strength: 1` on the emotion
> group) are first-pass estimates. Merged as-is deliberately: the rule *engine*
> is what needed reviewing, and the values are a taste call better made against
> live tracking. Two things to know before adjusting them:
>
> - Because `DEFAULT_BLENDSHAPE_LIMITS` is also the `@BehaviorKind`
>   `defaultConfig`, the add-behavior flow **copies it into the row**. Retuning
>   these constants therefore only affects *newly added* behaviors — existing
>   ones keep the values they were seeded with until the user hits **Reset to
>   defaults**. (Same `defaultConfig`-pins-config pattern noted in
>   [stylized-tracking.md](stylized-tracking.md).)
> - The joy→mouth clamp targets the lipsync vowels (`aa`/`ih`/`ou`), so smiling
>   while speaking is the case it governs. Tune it against actual speech, not a
>   static expression slider.

**Shape model** — `packages/backend/src/vrm/shapeOverlap.ts` (types
`ShapeModel` / `ShapeFit` / `ShapeOverlapTable` in `@vspark/shared/blendshapeLimits`):

- `measureShapeOverlap(file)` reads the GLB's morph data (plain and sparse float
  `VEC3` position accessors; Draco / meshopt / quantized data → `null`) and
  returns a `ShapeModel { overlap, fit }`. `fit: ShapeFit { names, gram, binds }`
  holds every shape's dot products (`gram`, scaled so the largest diagonal entry
  is 1) and each expression's bound morphs (`binds`: expression →
  `[morphName, weight][]`), used by the shift fit and the morph rewrite above.
  `overlap` is the `ShapeOverlapTable` (`table[expression][shape]` in (0, 1]; entries below
  0.01 dropped). Rows are the model's expressions; columns are every other frame
  name. Names resolve like the viewer (`Viewport.tsx`): a morph-target name drives
  that morph directly and wins over an expression of the same name; otherwise it
  is an expression; VRM 0.x presets appear under three-vrm's VRM 1.0 names, with
  weights /100.
- Overlap(E,S) = Σ_v |dS_v|² · clamp(dE_v·dS_v / |dS_v|², 0, 1) / Σ_v |dS_v|² — a
  per-vertex projection, clamped per vertex. (Implementer's note: a plain global
  projection was tried first and saturated at 1 for VRoid's whole-face emotions.)
- `shapeOverlapOf` caches per file in memory, keyed by path + size + mtime;
  `shapeOverlapSoon` returns the cached table or schedules the measurement on
  `setImmediate`, so it stays off the frame path (~350 ms on the Final
  Streaming Model since the fit data was added; was ~150 ms).
  Not persisted: re-measured after a backend restart.
- Example (Final Streaming Model): happy ≈ 0.77·`Fcl_MTH_A` + 1.015·`Fcl_MTH_E`
  + 0.29·`Fcl_MTH_O`; the rest is smile that no vowel covers.
- Signal node `model_shape_overlap` (input `nodeId`, output `overlap`): looks up
  the `scene_node` mesh doc's `filePath` and returns the `ShapeModel` (port names
  unchanged from the table-only version, so the graph template did not change) — nothing until it
  is measured, nothing for a node without a model file.

**Tolerant parsing**: the node runs its config through
`normalizeBlendshapeLimits` before applying it, so a hand-edited or
partially-typed JSON document degrades to "fewer rules" instead of a crashed
graph. The frontend uses the same function to render the panel.

**BehaviorKind**: `@BehaviorKind({ kind: 'blendshape_limiter', label: 'Expression Limits', icon: '🚦', applicableTo: ['avatar'] })`.
Frontend UI is `BlendshapeLimiterProps` in `PropertiesPanel.tsx` (see [frontend.md](frontend.md)); its "Emotion overlap" section uses handles `vs-bslimits-overlap-enabled` / `vs-bslimits-overlap-strength`, one row per emotion (name input `vs-bslimits-overlap-emotion-label`, a `NameListEditor` for its spellings, strength slider `vs-bslimits-overlap-emotion-strength`, remove `vs-bslimits-overlap-emotion-remove`), an "+ Add emotion" button `vs-bslimits-overlap-add-emotion`, and the shared `NameListEditor` for the "Shifted shapes" list (`overlap.shift`).

Tests: `packages/shared/test/blendshapeLimits.test.ts` (emotion overlap block),
`packages/backend/test/vrm.shapeOverlap.test.ts` (synthetic GLB incl. sparse
accessor, VRM 0.x, compressed → null, async cache, node, template),
`e2e/tests/cov-expression-limits.spec.ts` (overlap switch + strength, emotion rows: label, strength, add, remove).

## EmotionDetectionManager — `emotion_detection/manager.ts`

The **Emotion Detection** behavior: measures user-configured emotions in the
tracker's raw ARKit shapes with a model fitted from the user's calibration
captures, and replaces those emotions' expressions in the avatar's merged
blendshape frame. Everything about the model, the capture flow, the profile
document, the status and the thresholds is in
[emotion-detection.md](emotion-detection.md). Released in v0.18.0 (branch
`feature/emotion-detection`); not live-tested.

**Input**: the raw ARKit shapes of the avatar via the tap (`on_arkit_shapes`)
**Output**: the merged blendshape frame with the emotion keys replaced, through the blendshape interceptor chain

**Lifecycle**: as `BlendshapeLimiterManager` (per-behavior `SignalGraph`,
persisted node state, hot-applied config), with **two** entry nodes that hook
into the behavior's scene node themselves on bind and leave on dispose:
`on_arkit_shapes` (the tap) and `on_blendshapes_broadcast` (priority from the
node's config, default 10: above Expression Limits' 5, so the limiter has the
last word).

**Graph descriptor** (`emotion_detection/graph.ts`, id prefix `emotion_detection:`):
```
on_arkit_shapes → emotion_detect ← emotion_profile ← settings (profileId)
               └→ emotion_capture ← settings (captureRequest)
on_blendshapes_broadcast (priority 10) → emotion_apply → blendshapes_interceptor_broadcast
        emotion_detect.measurement, settings (emotions), settings (hold) ──┘
```

**Status**: unlike the other managers it publishes its own `server_status`
document (kind `emotion`, key = behavior id, `of` the behavior) from the nodes'
state: `publishStatuses()` on a 200 ms timer that runs only while a behavior
runs, publishing only when the content changed; `clearStatus` on stop.

**No REST surface**: a capture is a write to `config.captureRequest` over the
mesh, carried out by the `emotion_capture` node.

**BehaviorKind**: `@BehaviorKind({ kind: 'emotion_detection', label: 'Emotion Detection', icon: '🎭', applicableTo: ['avatar'] })`.
Frontend UI is `EmotionDetectionProps` (hosted by `EmotionDetectionHost` in `PropertiesPanel.tsx`).

---

## BroadcastBus — `broadcast/bus.ts`

Shared sink that merges per-behavior pose/blendshape outputs into the single `vmc_pose` / `vmc_blendshapes` WS streams. Each sceneNode owns a `nodeMap` of `behaviorId → latest contribution`; the bus combines entries and rebroadcasts.

**Fallback frame on last-producer removal** (`removeBehavior`):
- Removes the behavior's entry from its sceneNode's `nodeMap`.
- If the `nodeMap` is now empty, emits one final fallback frame before dropping the empty entry:
  - `vmc_pose` with empty `bones` and `animationBlendMode: 'additive'`
  - `vmc_blendshapes` with empty `{}` record
- The frontend Viewport sees the empty-bones frame, trips off pose application, and ramps back to pure animation. While *any* producer is still active (e.g. breathing) the fallback does not fire and other producers continue uninterrupted.

**Tracking Mix weighting** (the mixer's source columns come from each behavior's graph broadcast nodes — see [animation.md](animation.md) (Tracking Mix)): each slot carries its `behaviorId`, and the composers weight slots by the avatar node's `properties.trackingMix` (see [animation.md](animation.md) (Tracking Mix)). `_composeBones` orders slots with `orderSources(mix, …)` (`mix.order` first, the rest by ascending priority as before) and multiplies `scaleRotation(q, w)` per bone; offsets (which sum across slots) are scaled by `w`; a bone with weight 0 in every slot is omitted, leaving it to the frontend's animation. `_composeBlendshapes` sums `w × value` and clamps to `0..1`. Weights are not normalised. The mix comes from an injected reader, `broadcastBus.setTrackingMixReader(fn)`, installed in `index.ts` to read `getMeshCollection('scene_node').get(id).properties.trackingMix` — the mesh view is overlay-aware, so preview-channel slider drags reweight live tracking before commit. A throwing reader falls back to weight 1; with no mix the output is identical to the old priority-ordered stacking.

**Two interceptor chains**: after composing a scene node's slots the bus offers
the merged frame to a registry before emitting — `poseInterceptorRegistry` for
bones, `blendshapeInterceptorRegistry` for expression weights. Both follow the
same contract: `start()` returns true when a chain exists, in which case the bus
does **not** emit and the chain's terminal node finalizes via `emitMergedPose` /
`emitMergedBlendshapes`. With no interceptors registered the bus emits directly,
exactly as before. The registries are independent, so an avatar can carry a pose
interceptor, a blendshape interceptor, or both.

**Producer requirement**: any source publishing into the bus (via `pose_broadcast` / `blendshapes_broadcast`) must supply a `behaviorId` so its contribution can be slotted and later cleared — wired through the broadcast nodes' `behaviorId` input port. The mediapipe tracker graph was previously missing this wiring (silent no-op); fixed by adding a `comp_id` node (the `behavior_id` node kind) feeding both broadcast nodes in `mediapipe_tracker/graph.ts`.

## Adding a new manager

1. Create `packages/backend/src/behaviors/<kind>/manager.ts`
2. Implement `syncBehaviors(rows)` — diff and start/stop behavior instances
3. Write the graph template in `behaviors/<kind>/graph.ts` and register it in
   `behaviors/templates.ts` (graph id prefix, `shapeFields` — mark any config
   field the structure depends on — and `build`). Keep the template free of
   node-class / DB / mesh imports (migration 047 imports it). Use stable node
   ids: they are part of the fingerprint, and live data is fired in by id.
4. In the manager, build from `behaviorDescriptorToRun(kind, id, config)`,
   inject context with `behaviorContextConfig`, rebuild on
   `programChanged(...)` in `syncBehaviors`, and call `graph.dispose()` on
   teardown / rebuild (see `storedGraph.ts`). Clocks, interceptor / tap
   entries and UDP sources hook themselves in, so do not wire them by kind;
   anything a node needs to know about where it runs is wired in the template
   from This Entity / This Behavior / Settings nodes, never handed over by the
   manager (**Decided**, user 2026-12-22). Call `noticeConfig(graph, config)`
   (`behaviors/configChange.ts`) for each running behavior in `syncBehaviors`
   so nodes re-check inputs after a config edit. Persist durable node state
   with `persistBehaviorNodeState` (`behaviors/nodeState.ts`) and leave
   `_nodeState` out of the rebuild check.
5. Instantiate and register the manager in `packages/backend/src/index.ts`, add
   `set<Kind>Manager()` + `refresh<Kind>()` in `behaviors/refresh.ts` (the mesh
   tap calls `refreshAllBehaviorManagers()`; the queries there filter by
   `ACTIVE_PROJECT_NODES`, so behaviors of inactive projects do not run — see
   [projects.md](projects.md)), and add the graph id prefix to
   `routes/signal.ts`. Boot starts behaviors through the same
   `refreshAllBehaviorManagers()` (since `1a72d867`; it used to repeat each
   kind's query by hand without the active-project filter), so there is no
   separate startup query to add.
6. Add a `@BehaviorKind` entry (decorator renamed from `@ComponentKind`; surfaced via `getAllBehaviorKindMeta`) in the shared metadata so the UI knows about it

Changing a template is safe: unmodified stored graphs are regenerated at the
next boot; modified ones show "Template update".
