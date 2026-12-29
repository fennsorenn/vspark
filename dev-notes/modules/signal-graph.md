# Signal Graph

The reactive execution engine at the core of vspark. Defined in `packages/backend/src/signal/`.

The shared signal types (data types, `SignalTypeMap`, `@SignalNode` / `NodeDisplay`, `GraphDescriptor`, node-kind metadata, stored-graph upgrades) are imported from `@vspark/shared/signal`; `packages/shared/src/signal.ts` is a re-export barrel over the per-domain files in `packages/shared/src/signal/` (see [shared-types.md](shared-types.md#layout-signalts-and-typests-are-barrels)). The type inference files (`signal_types.ts`, `inference.ts`, `infer_nodes.ts`) and the `Node` base / decorators (`node.ts`, `node_decorators.ts`) are separate files next to it.

> **Implemented — `media_control` node.** A single node (`action`/`targetKind`/`targetId`
> config + `SceneEntity` `target` input + optional `t`/`volume` inputs + a `spawnRef`
> retarget) applies play/pause/stop/restart/seek/setVolume/mute/unmute to the target's
> shared `media_playback` document. See [media.md](media.md) and the Output table below.

## Node model — class-instance / decorator (Phase 2)

Signal nodes are **live class instances** that extend the abstract `Node` base class (`packages/shared/src/node.ts`). A node's **decorated members ARE its ports**. There is no `static execute` and no `static inputPorts/outputPorts` — that model is gone.

Decorators live in `packages/shared/src/node_decorators.ts`:

| Decorator | Target | Engine binds | Node uses it as |
|-----------|--------|--------------|-----------------|
| `@eventIn(name, typeTag)` | **method** | subscribes the method to the upstream emitter | the method body is the reaction (push input) |
| `@valueIn(name, typeTag)` | **field** | assigns a pull-thunk `() => T` | calls `this.field()` to pull current upstream value |
| `@listIn(name, typeTag)` | **field** | assigns a fan-in pull-thunk `() => T[]` | calls `this.field()` to gather all connected sources |
| `@eventOut(name, typeTag)` | **field** | assigns an instrumented `Emitter<T>` | calls `this.field.emit(payload)` with the RAW payload (engine wraps in `Event<T>`) |
| `@valueOut(name, typeTag)` | **field** | (node owns it) | node defines a thunk `() => T`, pulled on demand downstream |

`typeTag` is the leaf data-type (a `SignalTypeName`); transport is implied by the decorator. Use `'Any'` (→ `unknown`) for ports whose real type is supplied by `inferPorts`.

**Port metadata harvest**: `@SignalNode` reads ports from the Stage-3 `ctx.metadata` buffer that the port decorators populate at class-definition time, so the palette / `NodeKindMeta` can introspect ports **without instantiating** the node. Field-decorator factories return a generic identity initializer (required by `tsc --strict`, TS1270); the engine overwrites the field with the real emitter/thunk in `Node.bind()`.

**State**: `this.getState<T>()` / `this.setState(v)` on the base (injected by the engine). Most nodes are stateless; `body_calibration` / `arm_ik_calibration` / `queue_events` / `unpack_event` / `viseme_passthrough` / `on_pose_broadcast` keep state there. `reconcile()` stays rebuild-from-scratch, so anything that must survive a reconcile lives in state, not instance fields.

**Scratch vs durable state** — a node class opts in to durable state with `static readonly persistState = true`:

| | where it lives | survives a restart |
|---|---|---|
| default (no `persistState`) | scratch map inside the `SignalGraph` | no |
| `static persistState = true` | owner's store (`config._nodeState[nodeId]` / `logic.node_state`), i.e. SQLite | yes |

Only `body_calibration` and `arm_ik_calibration` are durable today — user-produced calibration, stored as plain numbers/arrays so the JSON round-trip is lossless. **Everything else must stay scratch.** Per-frame state (`unpack_event` payloads, scaled visemes, interceptor frames) persisted at frame rate cost a DB write per frame, and the round-trip strips class identity: a `Blendshapes` / `NormalizedPose` comes back from SQLite as a plain object and throws in the first consumer that calls a method on it. Stale `_nodeState` written before the split is simply ignored — scratch nodes never read the owner's store.

**Lifecycle hooks** (`shared/src/node.ts`; typed for plugins in `plugin-sdk/index.d.ts`):

| Hook | When | Use it for |
|---|---|---|
| constructor | before ports are wired | nothing port-related |
| `protected onBind()` | after the node's own ports are bound, **before** edges are wired | dynamic-port setup (`setDynamicOutputs`, …). A wired value input pulled here only shows its inline / config fallback. |
| `protected onGraphStart()` | once, after every edge of the graph is wired (end of `fromDescriptor`) | setup that reads wired inputs — acquiring something from an input (a socket on a port, a chain on a scene node) |
| `protected onInputsChanged()` | when an input *may* have a new value (see *Change propagation*) | re-read the inputs and act only if a value really differs; the call is a hint, not a guarantee |
| `protected onUnbind()` | graph disposed (stop / rebuild) | release external resources and pending timers (`set_data`, `set_expression`, the combo nodes, the boundary nodes below) |

The engine calls the public `graphStarted()` / `inputsChanged()` wrappers (not named `start` / `onStart`: those are common event-input names, `deadline` has one); one node's throw is logged and does not stop the rest. A plugin that bundled an older `Node` copy without these methods is skipped.

**Change propagation (no polling)** (commit `ba9f2762`, branch `feature/graph-input-changes`). Values are pulled, so nothing tells a node that an input it read earlier now reads differently. Pure nodes don't care — they are pulled again. A node that *acquired* something from an input implements `onInputsChanged`. Two things wake nodes:
- `SignalGraph.announceChange(sourceId)` — a source whose outputs changed outside a pull calls `this.announceChange()` (protected, on `Node`; via `NodeBindContext.announceChange`). The engine walks the reversed value and list edges downstream from it (breadth-first, built lazily) and calls `onInputsChanged` once on every node reached, not on the source itself. Event edges are not followed. Today the `variable` node (Get Variable) announces when its variable is set.
- `SignalGraph.configChanged()` — the owner's config changed, so any inline input value or `settings` field may differ: every node is woken. Behavior managers call it through `noticeConfig(graph, config)` (`behaviors/configChange.ts`), which JSON-compares the config without `_nodeState` against the last one that graph saw (first call is only a baseline) — managers re-sync every behavior on any change, so this filters to real edits. `LogicManager.setActionSettings` calls it for an action's graph.

Both are no-ops before the graph has started. This is not a graph event: no port, no payload, nothing on the canvas. **Decided (user, 2026-12-22):** avoid polling for input changes; of the options offered, sources announce and the engine walks value edges. Users today: the interceptor / tap entries (rejoin when `node` or `priority` changes) and the mocap source nodes (move port, new iFacialMocap device). Tests: `test/engine.inputChanges.test.ts`.

**No node knows its graph or behavior.** **Decided (user, 2026-12-22):** nodes have no access to the behavior or graph they run in, except through the explicit context nodes — This Entity (`scene_entity`), This Behavior (`behavior_id`) and Settings (`settings`). A node that needs its scene node takes a `node` (`SceneNode`) input wired from This Entity. The `GraphHost` bind context (`{ sceneNodeId? }`, added in `aece7b85` and given to scene-node Logic graphs in `d4640eee`, both on `bugfix/core-audit-bugs`) was removed in `88a48987` for this reason; `fromDescriptor` no longer takes a host and `buildGraph` in `test/helpers/nodeHarness.ts` no longer takes one either.

**Dynamic ports** (no new decorator machinery — decorations are the static skeleton, `inferPorts` declares the actual current ports, which may have no decorated member):
- `this.input(name)` — pull a dynamic value-in by name.
- `this.emitOn(name, v)` — push a dynamic event-out by name.
- `setDynamicOutputs(resolve)` — register a resolver for dynamic value-out pulls (`(portName) => value`).

Toolchain: repo runs TC39 Stage-3 decorators (TS 5.9, **no** `experimentalDecorators`), verified under tsc / tsx / Vite.

## Runtime — `signal/engine.ts`

`SignalGraph` (the reactive substrate; name kept) is instantiated per Behavior (one per VMC receiver, one per breathing behavior, etc.). A signal graph can also back a **Logic** (project / scene-node / compose-layer scoped) rather than a Behavior — see [project-graphs.md](project-graphs.md) for user-authored logic owned by a `logic` row (table renamed from `graphs` via migrations 022 → 025). Which owners a kind fits is declared on the kind itself: `NodeDisplay.owners` (`@SignalNode({ …, owners: [...] })`, a list of `LogicOwnerKind`s), every owner when left out (**Decided**, user 2026-12-29). `logicKindAllowed(display, ownerKind)` in `shared/src/signal/nodeClass.ts` reads it for the frontend palette, and `checkNodeOwners(d, ownerKind, graphName, prev)` in `backend/src/signal/registry.ts` for the backend (`feature/logic-kind-owners`, 2026-12-29; replaced the hard-coded `logicKindRefusal`). The annotated built-in kinds: `behavior_id`, `component_trigger` (Behavior Trigger), `mediapipe_source`, `lipsync_source` and `api_controller_source` list only `behavior` (a behavior's stored graph, validated by `validateBehaviorGraph` and run by its manager, see [component-managers.md](component-managers.md#stored-editable-graphs)); `settings` (formerly `behavior_config`) lists `action` and `behavior` (see [actions.md](actions.md)); `scene_entity` lists `scene_node`, `compose_layer` and `behavior`. Writes adding such a node elsewhere are refused (see [project-graphs.md](project-graphs.md)); the logic's owner kind is threaded into inference via `fromDescriptor(..., ownerKind)` so `scene_entity`'s output type follows the scope (`SceneNode` / `ComposeLayer`).

After the Phase 2 re-architecture the engine is **wiring + lifecycle** over Node instances, not a central dispatcher:

- **Unknown kinds** (plugin-system phase 1): a node whose kind the registry does not know — typically a plugin node whose plugin is not installed — is instantiated as an inert `MissingNode` placeholder with no ports, instead of aborting the load. Edges touching it are skipped silently (not reported as dropped), one warning names the missing kinds, and `graph.missingKinds` lists them. The descriptor is not modified, so the node works again once its kind is registered.
- `fromDescriptor` **instantiates + binds** each node, then replays the descriptor's edges through an embedded `InferGraph.tryAddEdge` (see below). Edges the inference rejects are **skipped with a console warning** rather than aborting the load. Accepted edges are routed by their **derived transport** (event → push subscription, value/list → pull thunk).
- Instrumented `Emitter`/thunk wrappers preserve the existing `_edgeStates` flash/monitoring, the per-node `enabled` gate (skip when config disables a node), and per-node `try/catch` error isolation.
- Public surface is preserved: `fire` / `deliverExternal` / `getStates` / `getNodeState` / `setNodeState` / `peekInput`.

**Execution model**: hybrid push/pull, with transport now **derived from the resolved type** (`transportOf`: `event` → push, `list` → pull fan-in, everything else → pull).
- Event edges: push. An `@eventOut` `.emit(payload)` runs every subscribed downstream `@eventIn` method.
- Value edges: pull. The downstream `@valueIn` thunk synchronously calls the upstream `@valueOut` thunk.
- List edges: pull fan-in. The downstream `@listIn` thunk gathers from every connected source.

A graph executes when `fire(nodeId, portName, value)` is called from outside (by a manager). The event propagates forward through event subscriptions; each reached node pulls its value inputs on demand.

**Source nodes** (`mediapipe_source` / `lipsync_source` / `api_controller_source`) declare `@eventOut` ports that their behavior managers fire with `graph.fire(nodeId, port, value)`. (`deliverExternal` delivers to a node's event *input* from outside the topology; `LogicManager` uses it for external event sources.) The UDP mocap sources no longer work this way — see *UDP mocap sources listen themselves* below.

**Boundary nodes hook themselves in** (commit `aece7b85`, branch `bugfix/core-audit-bugs`; reworked in `88a48987`, branch `feature/graph-input-changes`). `clock`, `on_pose_broadcast`, `on_blendshapes_broadcast` and `on_arkit_shapes` subscribe themselves and unsubscribe in `onUnbind`, as `variable` / `deadline` already did. The static `Clock.attach` / `OnPoseBroadcast.register` / `OnBlendshapesBroadcast.register` / `OnArkitShapes.register` are removed, and so are the managers' per-kind loops that called them. A `clock` subscribes in `onBind` and ticks in any graph. The interceptor entries and the ARKit tap take their scene node as an explicit **`node` input** (`SceneNode`), normally wired from This Entity (`scene_entity.nodeId`); they join that node's chain / tap in `onGraphStart` (interceptor priority from `config.priority`), rejoin in `onInputsChanged` when the node or priority differs, and join nothing while `node` is unset. So they work in any graph that wires a scene node in — a behavior graph, a scene node's Logic graph, or another scope wiring some node explicitly. **Decided (user, 2026-12-22):** boundary nodes register themselves rather than managers wiring them by kind; and they learn their node through an input, not from the graph (see *No node knows its graph or behavior*).

Upgrading stored graphs: `wireSceneTapTargets(d)` (`shared/src/signal/graphUpgrades.ts`) wires This Entity (adding a `scene_entity` node left of the first tap when the graph has none) into every tap / interceptor entry's unwired `node` input; returns `d` itself when nothing changes. Migration 068 (`068_wire_scene_taps.ts`) applies it to stored `behavior` and `scene_node` logic rows; `instantiatePreset` (`presets/deserialize.ts`) applies it to the behavior / scene-node graphs a preset brings. The four templates with taps (blendshape limiter, emotion detection, manual calibration, pose stylizer) wire This Entity in. Tests: `shared/test/signal.sceneTaps.test.ts`, `backend/test/db.migration068.test.ts`.

**UDP mocap sources listen themselves** (commit `eb1b7b2a`, branch `feature/graph-input-changes`). `vmc_packet_source` and `ifacialmocap_packet_source` own their receiving; their managers only start / stop the graph.
- Inputs: `port` (from the `cfg_port` Settings node in the templates) and `node` (`SceneNode`, from This Entity — the avatar whose tracking grace period applies). iFacialMocap also has `deviceHost` and `invertPitch` / `invertYaw` / `invertRoll`, all live. The VMC source's unused `host` input is gone.
- They listen in `onGraphStart` and re-check in `onInputsChanged`: a different port starts over (the old connection is reported gone); for iFacialMocap a different `deviceHost` also starts over so the handshake goes to the new device at once.
- Outputs: `bones` / `arkit` events per packet, a `status` (Trigger) event when connection or tracking changes, and value outputs `connected` (Bool), `tracking` (Bool; undefined until the sender's own motion signal says) and `remoteAddress` (String).
- The shared receive half is `UdpSource` (`signal/udp_source.ts`): subscribes through `udpSocketPool` (sources on one port share a socket, each sees every datagram), connected = a readable datagram within the last 3 s, tracking = the protocol's motion signal (`'moving'` / `'still'`) with loss after the avatar's grace period (`trackingGraceMs(node)`) of stillness or silence, a 250 ms sweep, close reports a live connection / tracking as lost unless `quiet` (graph teardown). VMC/OSC reading lives in `vmc/vmc_packet.ts` (`VmcPacketReader`: `/Body` frame-diff, `/MT/Present`, `/VMC/Ext/Blend/Val`+`Apply`); iFacialMocap parsing stays in `behaviors/ifacialmocap_receiver/protocol.ts`, the frame-signature diff and handshake are in the node.
- `tracking_status` (label "Tracking Status", `signal/nodes/tracking_status.ts`): value inputs `behaviorId`, `connected`, `tracking`, `remoteAddress`, event input `update`. On `update` it publishes what changed via `publishTracking` for that behavior id; on tracking loss it also calls `broadcastBus.removeBehavior`. When the behavior id it reports for changes, or the graph is disposed (`onUnbind`), it reports a live connection / tracking of the last behavior as gone. Unknown tracking stays unknown (nothing to lose for a source that never tracked).
- Templates (`vmc_receiver/graph.ts`, `ifacialmocap_receiver/graph.ts`) wire `scene_entity.nodeId → <src>.node` and a `<src>_status` Tracking Status node fed by the source's `status` / `connected` / `tracking` / `remoteAddress` and This Behavior's `id`.
- Upgrading stored graphs: `wireMocapSources(d, ownerKind)` (`shared/src/signal/graphUpgrades.ts`, kinds listed in `MOCAP_SOURCE_NODE_KINDS`) wires This Entity into an unwired `node`, drops edges into the VMC `host` input (and a node left edgeless by that, i.e. the old `cfg_host`), and — only when `ownerKind` is `'behavior'` and the source's `status` is unwired — adds a `<src>_status` Tracking Status node fed by the source and a `behavior_id` node. Migration 069 applies it to stored `behavior` / `scene_node` logic rows; preset placement applies it too. Tests: `backend/test/nodes.mocapSources.test.ts`, `shared/test/signal.mocapSources.test.ts`, `backend/test/db.migration069.test.ts`.
- Observed behavior (descriptive, not decided): a graph rebuild (stored graph edited) disposes and recreates the source, so connection and tracking are briefly reported lost and then found again with the next packets.

**Decided (user, 2026-12-22):** behaviors are wrappers of real logic-graph workflows; the receiver port goes through the graph, while socket de-duplication per port stays in the pool. (This resolved the former open item "unused source ports", audit bug #4 remainder: `port` / `deviceHost` / `invert*` are now live and `host` is removed.)

**Value-input auto-fallback to `config.<port>`**: when a value-input port is unconnected, the engine resolves its pull-thunk to `defaultConfig.<portName>` from the descriptor. Nodes just read `this.port()` and get the config fallback for free. This is the preferred pattern; reserve `settings` nodes for values that must track live user edits at runtime. The breathing graph is the reference example (bone names / mode / priority / blend mode in per-port `defaultConfig`; only the two live-editable amplitudes remain `settings` nodes).

**Node config resolves live**: `_makeBindContext` exposes `config` as a **getter** (not a value snapshotted at graph-build time), so `this.config` — and therefore a `settings` node reading `_settings` — re-reads the owner's current settings (a Behavior's config or an Action's settings) on every access. This is what makes `settings`-fed values (breathing amplitudes, manual-calibration map) hot-apply without a graph rebuild; before, they only took effect on behavior restart.

**Hydration**: `SignalGraph.fromDescriptor(descriptor, registry, getConfig, getState, onSetState, ownerKind?, host = {})` — builds a graph from a `GraphDescriptor` template. Config is injected from outside (DB-backed). State only reaches `getState`/`onSetState` for nodes declaring `static persistState`; every other node's state stays in the graph's scratch map (see **Scratch vs durable state** above).

**Inspection**: `getStates()` returns a snapshot of node last-inputs / last-outputs / last-executed timestamps and edge fire history — used by `/api/signal/graphs/:id/node-states`.

## Edge-time type inference — `inference.ts` + `signal_types.ts` + `infer_nodes.ts`

Transport is folded **into** the type. The old `PortKind` / `PortDecl.kind` / `portsCompatible` machinery is **deleted**.

- `packages/shared/src/signal_types.ts` — the `ResolvedType` AST: `primitive | record | event | list | unknown`. Transport is derived from a type via `transportOf`. `isAssignable` is structural width subtyping on records, an `unknown` wildcard in **both** directions, and one documented special case: a `List<E>` target accepts a source of `E` or `List<E>`. Both the `Any` and `BehaviorConfig` type tags map to `unknown` (`BehaviorConfig` is the wildcard escape-hatch output of the `settings` node).
- `packages/shared/src/inference.ts` — `InferGraph`: `tryAddEdge` (forward propagation + transactional rollback if a downstream port is invalidated), `removeEdge`, `setConfig`, `portsOf`. `_propagate` recurses into a downstream node only when its re-inferred output ports actually changed, so propagation reaches a fixpoint and terminates on graphs with loops (e.g. the subathon widget, where the `deadline`'s `total` feeds the add that ends in the same `deadline`); before this, such a graph overflowed the stack.
- `packages/shared/src/infer_nodes.ts` — the `INFER_BY_KIND` table mapping kind → `inferPorts`. Imported by **both** the backend engine and the frontend canvas so the two never drift. Dynamic nodes (`pack_event`, `queue_events`, `unpack_event`, `cycle`, `regex`, `text_format` / `format_number` / `format_record`, and the pass-through gates `if_else` / `cooldown`) live here.
- `NodeKindMeta` now carries `{ name, resolved, typeTag, transport }` per port plus a `dynamic` flag.

## Node Registry — `signal/registry.ts`

`NODE_REGISTRY` maps kind string → node class. All 147 built-in node kinds are registered here. `getAllNodeKindMeta()` returns per-port `{name, resolved, typeTag, transport}` + `dynamic` flag and display metadata for each kind — this drives the UI node palette.

To register a node: import the class and add it to the registry (and, if it has dynamic or non-trivial ports, add its `inferPorts` entry to `INFER_BY_KIND` in `infer_nodes.ts`).

**Plugin kinds** (plugin-system phase 1, [plans/plugin-system.md](../plans/plugin-system.md)): `registerNodeKinds(pluginId, classes)` adds kinds to the same map (consumers hold the map, so they see later additions). Kinds must start with `<pluginId>_`, must not exist yet, and the class must carry the host's `@SignalNode` display metadata (a plugin that bundled its own copy of the decorators would produce classes whose ports the engine cannot see) — all-or-nothing. `unregisterNodeKinds(pluginId)` removes them; `pluginOfNodeKind(kind)` answers which plugin owns a kind, and `getAllNodeKindMeta()` sets `plugin` on those kinds' metadata. Behavior-graph writes keep an existing node of an unknown kind (same id and kind as in the previous document) and refuse only adding one (`validateBehaviorGraph(d, prev)`). The canvas renders an unknown kind as "Missing: <kind>" with the ports its stored edges use (`missingKindPorts`).

## Node Kinds — `signal/nodes/`

Organized by role:

### Input sources
| Kind | Description |
|------|-------------|
| `vmc_packet_source` | Listens on its `port` itself (since `eb1b7b2a`); entry for VMC/RhyLive/motiontracker UDP data. Inputs `port`, `node` (avatar, for the grace period). Event outputs `bones` (BoneRotations), `arkit`, `status`; value outputs `connected` / `tracking` / `remoteAddress`. See *UDP mocap sources listen themselves* |
| `ifacialmocap_packet_source` | Same for iFacialMocap: listens on `port`, handshakes `deviceHost`; per-axis invert inputs, `node`; same outputs |
| `tracking_status` (label "Tracking Status") | Publishes a source's `connected` / `tracking` / `remoteAddress` for the `behaviorId` wired into it, on `update`; drops the behavior's bus slot on tracking loss and reports live state as gone on dispose |
| `mediapipe_source` | Entry for MediaPipe landmarks; outputs `face`, `leftHand`, `rightHand`, `pose`, and `arkit` (ARKit blendshape weights) events. The `arkit` weights are computed browser-side — by default a landmark-derived heuristic (`media/arkitHeuristic.ts`), or a trained `FaceLandmarker` when "HQ face" is enabled — both feeding the same `arkit_vrm_mapper` trio |
| `lipsync_source` | Entry for viseme weights from mic analysis; outputs `visemes` event |
| `api_controller_source` (internal) | Entry for blendshape weights set through the API Controller's REST / MCP surface; outputs `blendshapes` event (Blendshapes). Fired by `ApiControllerManager` on each set / clear. See [api-controller.md](api-controller.md). |
| `manual_trigger` (kind string `component_trigger`, label "Behavior Trigger") | UI-facing trigger button; fires an event on demand. `owners: ['behavior']`: offered and allowed only in behaviour graphs |
| `clock` | Fires `tick` at `hz` per second, from bind until dispose, with no help from the host (self-scheduling `setTimeout`, `unref`'d). `hz` is a value input (wired, or `config.hz`) read again before every tick, so a change applies from the next tick; 30 Hz when unset or ≤ 0. Until `aece7b85` managers attached it and its `hz` port was never read. |
| `time` | Outputs current time in seconds (pull) |
| `sine_wave` | Time → sine wave (configurable freq/amplitude/phase) |
| `track_clip_trigger` | Event input `fire`, value input `clipId` (scene-scoped). Calls `TrackClipPlaybackManager.trigger(clipId)` on the backend so any graph (VMC events, API controller, etc.) can drive a track clip. Retained for back-compat; new graphs should use `start_clip` (same shape). See [track-clips.md](track-clips.md). |
| `start_clip` | Canonical generalisation of `track_clip_trigger`. Same surface: `fire` event + `clipId` value, calls `playbackManager.trigger(clipId)`. |
| `spawn_clip` | Inputs `fire` + `clipId`; output `spawned: Event<SpawnRef>`. Clones the clip's owner + duplicates the clip with lanes remapped, plays it once ephemerally, despawns on completion. See [spawn.md](spawn.md). |
| `random` | Inputs `fire`, `min`, `max`, `mode: 'float'\|'int'`. Outputs `fire` event + `value` (Float, pull-cached). Recomputes on fire. |
| `system_hotkey` (label "System Hotkey") | Fires when a system-wide keyboard shortcut is pressed on the machine running the server (even when vspark is unfocused). Combo config `key` (String) + `ctrl`/`shift`/`alt`/`meta` (Bool); outputs `event` (Trigger) + `key` (String). Driven externally by `HotkeyManager` — a global OS keyboard hook that walks running graphs and fires matching nodes (overlive-event pattern). Optional dep `node-global-key-listener`, lazily loaded + graceful-degrade. See [hotkeys.md](hotkeys.md). |

### Bone/blendshape mappers
| Kind | Description |
|------|-------------|
| `rhylive_bone_mapper` | BoneRotations (VMC/RhyLive format) → NormalizedPose (VRM bone names); applies coordinate flipping |
| `arkit_vrm_mapper` | ARKit 52-shape weights → VRM expressions; supports `fcl`, `expressions`, and `passthrough` modes |
| `face_landmarks_to_blendshapes` | 478 MediaPipe face points → mixed `Fcl`/ARKit shapes (vowels A/E/I/O/U, eye blink, brow raise). **Unwired in the default MediaPipe graph** — superseded by the frontend ARKit heuristic (`media/arkitHeuristic.ts`) feeding the `arkit_vrm_mapper` trio (still registered; kept as a manual option / for saved-graph back-compat). |
| `hand_landmarks_to_bones` | 21 MediaPipe hand points → finger joint quaternions (residual rest-pose offsets are an open issue — see mediapipe-tracker.md) |
| `pose_torso_head_to_bones` | 33 MediaPipe body points → torso + head + eye bone quaternions |
| `pose_arms_to_bones` | 33 MediaPipe body points → shoulder/upper-arm/lower-arm quaternions (quat-arm mode) |
| `pose_ik_targets` | 33 MediaPipe body points → chest-relative IK end-effector targets for arms (IK-arm mode) |

### Calibration
| Kind | Description |
|------|-------------|
| `body_calibration` | Captures neutral pose; subtracts offset via quaternion inversion. Supports optional `mirrorPairs` config + `mirrorSource` input port for one-hand symmetric calibration (used by finger_calib in MediaPipe tracker), and `preserveChildren` (`{ bone, parents }[]`) to keep a child's orientation through its parents' correction (used by head_calib for the upper arms). |
| `arm_ik_calibration` | Two-bone arm IK; captures arm reach (finger-to-eye-corner); applies corrected IK at runtime |
| `eye_range_map` (label "Eye Range Map") | `pose` + `nodeId` (SceneNode) + `enabled` (Bool) + `inputMaxDeg` (Float) in → `pose` out. Scales `leftEye`/`rightEye` pitch/yaw so `inputMaxDeg` of tracked rotation reaches the model's VRM look-at range (read via `vrm/lookAt.ts`), clamped beyond; roll dropped, other bones and expression-type look-at models pass through. Inserted into receiver pipelines by `behaviors/eyeRange.ts`. See [ifacialmocap.md](ifacialmocap.md#gaze--eye-range). |
| `pose_manual_calibration` (label "Manual Calibration") | Static `pose` in → `pose` out. For each configured bone, decomposes the quaternion to ZYX euler and applies per axis `angle' = angle * multiplier + offset` (offset in DEGREES, converted to radians; multiplier unitless). Bones with no entry, or at identity (mult `[1,1,1]` / offset `[0,0,0]`), pass through. The per-bone map arrives via a wired `calibrations` value-input (fed by a `settings` node, `field: 'calibrations'`), not a hidden config read; shape `Record<boneName, { multiplier?: [x,y,z]; offset?: [x,y,z] }>`. Ordinary static node (NOT in `INFER_BY_KIND`; ports via decorators / `defaultInfer`, like `body_calibration` / `pose_apply_bone`). Drives the `manual_calibration` behavior interceptor — see [component-managers.md](component-managers.md). Euler-space, so ZYX-order-dependent + degrades at the yaw=±90° gimbal singularity. |
| `pose_style_drivers` (label "Style Drivers") | `pose` + `response` + `preset` in → `drivers` (`StyleDrivers`) out. (`preset` is needed here too because a preset may carry a response baseline — `expressive` tightens the ranges.) Collapses a full pose into nine normalized scalars: head orientation relative to the torso (`neck·head` composed), torso orientation (`hips·spine·chest·upperChest` composed), per-arm elevation, and a motion-`energy` summary. Each is conditioned `÷ range → clamp ±1 → deadzone → rate limit → EMA smooth`; the rate limit is the glitch gate that turns an impossible tracker jump into a human slew, and the frame-rate-compensated EMA keeps the feel constant across tracker rates. Previous-driver state lives on the node INSTANCE (not `setState`) because persisting it would put a SQLite write in the 60Hz pose path; the output memoizes on the input pose object so it integrates exactly once per frame. Ordinary static node (not in `INFER_BY_KIND`). Drives the `pose_stylizer` behavior — see [stylized-tracking.md](stylized-tracking.md). |
| `pose_stylize` (label "Stylize Pose") | `pose` + `drivers` + `amount` + `lag` + `preset` + `rig` + `restUnmapped` in → `pose` out. Rebuilds the pose from the drivers through a `StyleRig` (`bone → {mode, lag, drivers: driverName → [pitch,yaw,roll] degrees at driver 1}`), merged over the rig named by `preset` (`follow` / `counter` / `headOnly` / `headOnlyCounter` / `expressive`; unknown/absent → `follow`). `preset` also supplies the base `lag` when the `lag` input is null. `rigMode` + `simpleRig` add the simplified 6×6 section-total surface on top (identity when empty, so the two editors are interchangeable); `strength` multiplies every rig contribution before the lag integrator. `replace` bones are synthesized outright (bounded by construction → glitch-proof; emitted even if the tracker never sent them, so a face-only source drives a whole body); `add` bones premultiply the offset onto the tracked rotation and are skipped when untracked. A per-bone first-order lag (base `lag` × the rig's per-bone multiplier) staggers the chain for follow-through; `amount` slerps the result against the untouched pose. Per-bone lag state on the instance + memoized on the input pose, same reasoning as above. Ordinary static node. See [stylized-tracking.md](stylized-tracking.md). |
| `blendshape_limits` (label "Expression Limits") | Static `blendshapes` in → `blendshapes` out. Applies the expression-limit rule set: exclusive groups (only the strongest member of a set of competing expressions survives, losers scaled by `1 − strength × winnerWeight`) then clamp rules (targets capped into `[min, max]` while a driver expression is active, ramped by the driver's weight); with an avatar `ShapeModel` on the optional `overlap` input, the emotion overlap rule runs between the two (shifts the tracked mouth shapes by an NNLS fit of each active emotion, can output negative values as morph names; caps the other shapes). The rule set arrives via a wired `limits` value-input (fed by a `settings` node, `field: 'limits'`), not a hidden config read. The engine itself is the pure `applyBlendshapeLimits` in [`packages/shared/src/blendshapeLimits.ts`](../../packages/shared/src/blendshapeLimits.ts); the node is only the graph wrapper and runs the config through `normalizeBlendshapeLimits` so a malformed hand-edited document degrades to fewer rules instead of a crashed graph. Ordinary static node (NOT in `INFER_BY_KIND`). Drives the `blendshape_limiter` behavior interceptor — see [component-managers.md](component-managers.md). |
| `model_shape_overlap` (label "Model Shape Overlap") | `nodeId` (SceneNode) in → `overlap` (Any, `ShapeModel`: overlap table + fit data) out. Looks up the scene node's model `filePath` and returns how much of each face shape each of the model's expressions already shows, plus the shape dot products and expression→morph bindings the shift fit needs, measured from the file's morph data by `vrm/shapeOverlap.ts` (in the background, cached in memory per file). Outputs nothing until measured or without a readable model file. Feeds `blendshape_limits.overlap` — see [component-managers.md](component-managers.md#blendshapelimitermanager--blendshape_limitermanagerts). |

### Processing / utility
| Kind | Description |
|------|-------------|
| `blendshapes_sum` (label "Combine Blendshapes") | List port → clamped sum across multiple Blendshapes inputs |
| `euler_to_quaternion` | Euler angles → quaternion |
| `pack_event` | DYNAMIC user-named input fields (`config.fields` is names-only, types inferred from connections, trailing empty slot to add more). On `fire`, packs the wired field values into a single record and emits `event: Event<{...}>`. Named-field inputs have no decorated member — read via `this.input(name)`. An unwired field falls back to its config value at fire time (the engine's config fallback), and `inferPackEvent` types such a field from that config literal (String / Float / Bool), so a downstream `unpack_event` exposes it too (e.g. a config-only `label`). |
| `queue_events` | FIFO buffer. `enqueue` appends a payload, `pop` shifts + emits the oldest on `popped` (whose type mirrors the resolved `enqueue` payload), `size` is a value-out. FIFO array lives behind `getState/setState` so it survives `reconcile()`. |
| `unpack_event` | Splits an event into a `trigger` event port plus DYNAMIC per-field PULL value outputs read from the stored payload. Record payload → one pull output per field; non-record / unconnected → a single `value` output carrying the whole payload. Preserves the push→pull bridge the VMC/lipsync/mediapipe pipelines rely on (broadcast fires on `trigger`, then pulls the field chain). |
| `pose_apply_bone` | Overrides a single bone in a NormalizedPose |
| `pose_merge` | Merges multiple NormalizedPose inputs into a single pose (later inputs win per bone) |
| `not_bool` | Inverts a boolean value (used to gate arm vs IK branches from `useIk`) |
| `hand_height_compare` | Compares left/right hand Y positions; outputs which hand is higher (mirror calibration helper) |
| `multiply` | Scalar `a × b`. Used by breathing to derive the counter-rotated amplitude (`amp × -1`). |
| `math` ("Math") | `a`, `b`, `op` → `value`. `op` is `add` / `subtract` / `multiply` / `divide` / `min` / `max` (anything else adds). An unset operand counts as 0; divide by 0 gives 0 (so a downstream variable never stores a non-JSON value). Numeric strings count as numbers. |
| `clamp` | `value`, `min`, `max` → `value`. An empty bound leaves that side open. |
| `smooth` ("Smooth", tag math, `nodes/smooth.ts`) | `value` (Any), `time` (Float, seconds to reach 95 %) → `value`. Numbers ease exponentially; colours ease in OKLab (shared `parseColor` / `convertColor` / `toHex`); other values pass through. Time-based on `performance.now()` per pull, so it moves only when pulled — pull it from a writer fired by a Clock. Used to fade light colour / brightness ([looks.md](looks.md#colour-sets-on-the-backend-wip)). |
| `colour_set_colour` ("Colour Set Colour", tag input, `nodes/colour_set.ts`) | `name` (String) → `colour` (String `#rrggbb`, alpha dropped); event out `changed`, fired when the colour changes and once at start. A colour of the project's **default** colour set (`defaultSetColours` in `backend/src/pictures/setColours.ts`); reads the injected `_projectId`, so it works in Logic and behaviour graphs. See [looks.md](looks.md#colour-sets-on-the-backend-wip). |
| `step_lookup` ("Step Lookup") | `x`, `steps` (Any: `[{ at, value }, …]` or its JSON text, any order), `below` (default 1) → `value`: the value of the highest step whose `at` `x` has reached, else `below`. |
| `date_time` ("Date / Time") | `text` → `seconds` (epoch; 0 if invalid), `fromNow` (seconds until then, negative once past), `valid`. A time of day (`20:00`, `20:00:30`) means its next occurrence; anything `Date.parse` accepts means that moment. Parsing is `parseDateTime` in `@vspark/shared/variables` (shared with the editor's countdown Start button). |
| `log` | Debug node: on the `trigger` event path, prints the event payload plus every value wired into its `inputs` **list** port (Any) to the backend console, in connection order. Optional `label` value port / `config.label` prefixes log lines. **Breaking change:** its value-input port was renamed from `input` (single Any) to `inputs` (Any list) — saved graphs wired into the old `input` port need re-wiring. |
| `cycle` | Routes one incoming `Event<T>` to one of N outgoing `Event<T>` ports, advancing the active output each fire (round-robin). `N = 2` is a toggle. Output COUNT from `config.count` (>= 2); active index in `getState/setState` (survives reconcile). Outputs are DYNAMIC (`out0..outN-1`, no decorated members, emitted via `this.emitOn`) and mirror the resolved `in` payload type (see `inferCycle` in `infer_nodes.ts`). First node to use dynamic event-outs. |

### Output/broadcast
| Kind | Description |
|------|-------------|
| `pose_broadcast` (label "Send Pose") | NormalizedPose → WebSocket `vmc_pose` broadcast; respects interceptor chain. Its `behaviorId` value-in port supplies the producing behavior's instance id. |
| `blendshapes_broadcast` (label "Send Blendshapes") | Blendshapes → WebSocket `vmc_blendshapes` broadcast. Same `behaviorId`-port note as `pose_broadcast`. |
| `set_expression` (label "Set Expression") | Sets a single VRM expression weight (0..1) on an avatar at runtime. Inputs `fire` (Trigger), `nodeId` (SceneNode target), `expression` (String), `weight` (Float, default 1). On fire, publishes a one-entry `Blendshapes` to the broadcast bus (same path as `blendshapes_broadcast` / `api_controller`) — a **sticky** producer slot that holds until re-fired or the graph stops. Producer id derived from the node's own `selfId` so it works in standalone Logic (no behavior) and is cleaned up in `onUnbind`. Pairs with `cycle` for toggle/clear (weight 0). |
| `ik_broadcast` (label "Send IK Targets") | IkTargetFrame → WebSocket `ik_targets` broadcast (consumed by frontend `ikTargetStore` + Viewport Step 2.5 solver) |
| `set_scene_node_param` (label "Set Object Property") | Writes a scalar/coerced paramPath into the runtime override bus for a scene node. Optional `spawnRef` event input retargets the fire to a tmp id. See [runtime-overrides.md](runtime-overrides.md). |
| `set_compose_layer_param` (label "Set Layer Property") | Same shape, compose-layer target. |
| `set_text` | Convenience over the set-param nodes for the `text.content` paramPath; `spawnRef.kind` overrides `targetKind` when triggered via that port. |
| `set_data` | Generic sibling of `set_text`: on `fire`, publishes the wired `data` (Any) payload to the named `channel` (String) on the data-channel bus → frontend `feed` layer. See [data-channels.md](data-channels.md). |
| `media_control` | Media command (play/pause/stop/restart/seek/setVolume/mute/unmute) applied to the target's shared `media_playback` document. Config `action`/`targetKind`/`targetId`; inputs `target` (SceneEntity, picker-or-wired), `t` (Float, for seek), `volume` (Float, for setVolume), `action` (String, falls back to config), `assetId` (String, falls back to config; forwarded only on play/restart — plays that collection video on the target temporarily); a `spawnRef` event retargets to a spawned instance for that fire. tags `['media','output']`. See [media.md](media.md). |
| `set_behavior_enabled` (label "Set Behavior Enabled") | Switches a behavior on or off by writing its saved `enabled` flag (the behavior mesh document field, `getMeshCollection('behavior').set(id, 'enabled', next, { undo: false })` — the same flag as the editor checkbox / `PUT /api/behaviors/:id`; managers react as for the checkbox). Value inputs `behaviorId` (String, so the internal `behavior_id` "This Behavior" node's String output fits) and `mode` (String: `toggle` default / `on` / `off`; unknown → toggle); event input `fire`. Unknown behavior or unchanged value → no write. tags scene. Sink of the Actions step Turn behavior on/off — see [actions.md](actions.md#built-in-steps). Branch `feature/toggle-behavior-step` (2026-12-09, not yet in `dev`). |
| `play_sound` | Plays a collection sound once in every audible tab of the project, without an audio entity (`MediaControlManager.playSound` → `sound_cue` mesh model). Event in `fire`; value inputs `assetId` (String), `volume` (Float 0..1); both fall back to config. Uses the injected `_projectId`. tags `['output']`. See [media.md](media.md#media-one-shots). |

### Interceptor chains
Interceptor chains let behaviors modify a frame in-flight, after the broadcast bus
has composed every producer's contribution but before it goes out over the
WebSocket. There are two independent chains — one for bones, one for expression
weights — with identical shapes and separate registries
(`signal/pose_interceptor_registry.ts`, `signal/blendshape_interceptor_registry.ts`).
Both are entered from `BroadcastBus._composeAndEmit`: if `start()` reports that a
chain exists, the bus does NOT emit and the chain's terminal node does, via
`emitMergedPose` / `emitMergedBlendshapes`. Priority orders the chain (higher runs
first); ties break by registration order. Interceptors of equal priority all run (until the setup-session fixes, 2026-12, the registries skipped an interceptor whose priority equalled the previous one's). The entry nodes join the chain of the scene node wired into their `node` input themselves once the graph starts, and leave on dispose (see *Boundary nodes hook themselves in* above). Interceptors receive the frame after Tracking Mix weighting has been applied by the bus (see [component-managers.md](component-managers.md#broadcastbus--broadcastbusts)).

| Kind | Description |
|------|-------------|
| `on_pose_broadcast` (label "Intercept Pose") | Entry for a pose interceptor graph; joins the chain of the scene node on its `node` input (wire This Entity); receives an `InterceptorFrame` from the registry |
| `pose_interceptor_broadcast` (label "Send Intercepted Pose") | Exit for a pose interceptor graph; advances the chain or performs the final broadcast |
| `on_blendshapes_broadcast` (label "Intercept Blendshapes") | Entry for a blendshape interceptor graph; joins the chain of the scene node on its `node` input; receives a `BlendshapeInterceptorFrame`. The frame type is deliberately distinct from `InterceptorFrame` so a pose frame can't be wired into a blendshape terminal. |
| `blendshapes_interceptor_broadcast` (label "Send Intercepted Blendshapes") | Exit for a blendshape interceptor graph; advances the chain or performs the final broadcast |

### Raw ARKit shapes tap
`signal/arkit_shapes_registry.ts` (`arkitShapesRegistry`): `subscribe(sceneNodeId, listener)` → unsubscribe,
`publish(sceneNodeId, behaviorId, arkit)`. A **tap, not an interceptor chain**: listeners cannot change what
the mappers see, and publishing with no listener does nothing. Each frame carries the producing tracker
behavior's id — several trackers can drive one avatar and their shapes are not interchangeable.
Branch `feature/arkit-shapes-tap`, released in v0.18.0. Tests: `test/nodes.arkitShapes.test.ts`.

| Kind | Description |
|------|-------------|
| `arkit_shapes_broadcast` (label "Publish ARKit Shapes") | Publishes the raw, unmapped ARKit shapes of an avatar to the tap. Value inputs `arkit` (ArkitBlendshapes), `nodeId` (SceneNode), `behaviorId` (String); event input `trigger`. Sits in the tracker templates as node `arkit_tap`, a side branch next to the `arkit_vrm_mapper` trio (MediaPipe tracker, VMC receiver + its 2D variant, iFacialMocap receiver; Learned Tracking's face goes through the VMC receiver): `unpack_arkit.trigger → trigger`, `unpack_arkit.value → arkit`, `scene_entity.nodeId → nodeId`, `comp_id.id → behaviorId`. |
| `on_arkit_shapes` (label "On ARKit Shapes") | Entry that receives an avatar's raw ARKit shapes from the tap. Event output `trigger`, value outputs `arkit` (ArkitBlendshapes) and `behaviorId` (String). Value input `node` (SceneNode, wire This Entity). Subscribes itself to that scene node's tap once the graph starts and leaves on dispose, like the interceptor entries (see *Boundary nodes hook themselves in* above). Used by the Emotion Detection behavior (see below and [emotion-detection.md](emotion-detection.md)). |

### Emotion detection
The four nodes of the Emotion Detection behavior's graph (tag `calibration`); the maths is
`@vspark/shared/emotionDetection`, the nodes are thin wrappers. Full description:
[emotion-detection.md](emotion-detection.md). Branch `feature/emotion-detection`, released in v0.18.0.
Tests: `test/nodes.emotionDetection.test.ts`.

| Kind | Description |
|------|-------------|
| `emotion_profile` (label "Emotion Profile") | Value input `profileId` → value output `profile`: the project's `emotion_profile` document by id (`getMeshCollection('emotion_profile')`), read live on each pull, so a new capture reaches the detection without a graph rebuild. |
| `emotion_detect` (label "Emotion Detect") | Event input `trigger`, value inputs `arkit` (ArkitBlendshapes), `source` (String, the tracker's behavior id), `emotions`, `profile` → value output `measurement` (`{emotions, strengths, unfamiliarity, at}`). Fits the model when the profile or the list of enabled emotions changes, not per frame; measures on every trigger and keeps the result in node state (with the fit `report`). Ignores frames of a tracker of another kind than `profile.source`. No model (no profile, no still neutral capture) → no measurement. |
| `emotion_capture` (label "Emotion Capture") | Event input `trigger`, value inputs `arkit`, `source`, `request`, `profileId`; no outputs. `persistState`. Carries out a capture request (`{id, at, emotion, talking, seconds}`, from the behavior's `captureRequest` setting) once: records the frames of one tracker for `seconds` (default 3, at most 15) and writes the capture into the profile document. A request with an older `at` than the last one handled is ignored (undo safety). Errors in state `last.error`: `no-profile`, `no-frames`, `other-tracker`. |
| `emotion_apply` (label "Emotion Apply") | Value inputs `blendshapes`, `measurement`, `emotions`, `hold` → value output `blendshapes`. Runs on the merged frame (between `on_blendshapes_broadcast` and `blendshapes_interceptor_broadcast`): holds and smooths the strengths (`emotionHoldStep`), then replaces only the target keys of enabled emotions the model covers; everything else passes through. Without a measurement the frame passes through untouched. Keeps `emotions` / `strengths` / `holding` in node state for the status document. |

### Logic helpers — conditions, text, variables, triggers, combos

General-purpose nodes added for the Actions plan (phase 1,
[plans/actions.md](../plans/actions.md)); each is usable in any Logic graph. Plan
decisions they implement — **Decided** (user, 2026-11-06): regex is a pure node and
gating is a separate `if_else`; variables and triggers are project-wide; variables
take an optional `scope`; a cooldown takes an optional shared `group`; combos are two
separate kinds, threshold and timeout.

Pull outputs are recomputed on demand; event outputs that "pass through" mirror the
resolved type of their `in` input (`inferIfElse` / `inferCooldown`, like `cycle`).

| Kind (label) | Inputs → Outputs | Behaviour |
|---|---|---|
| `regex` ("Regex Match") | `text`, `pattern`, `flags` → `matched` (Bool), one String per capture group, `groups` (record) | Pure; memoised on its inputs. Group outputs are dynamic (`inferRegex`) and exist only while `pattern` (and `flags`) are inline literals: a named group is exposed under its name, an unnamed one as `group<n>` where *n* is the capture index (`$n` numbering, so `(?<a>x)(y)` gives `a`, `group2`). A group never shadows `matched`/`groups` (it falls back to `group<n>`). `groups` holds the **named** groups only. First match only — `g`/`y` are stripped. Empty pattern → no match. Invalid pattern → `matched` false, groups '', warned once per node+pattern. The group scan lives in `regexGroups` (`shared/infer_nodes.ts`), cross-checked against the engine's group count. |
| `if_else` ("If / Else") | `in` (event), `condition` (Bool) → `then`, `else` | Only boolean `true` takes `then`. |
| `equals` | `a`, `b` → `equal` (Bool) | Strict for primitives (`1` ≠ `'1'`, case-sensitive), structural for arrays/plain objects; two unset inputs are equal. |
| `chat_rank` ("Chat Rank") | `isSub`, `isVip`, `isMod`, `isBroadcaster`, `minRank` → `allowed` (Bool) | Ranks `everyone` < `sub` < `vip` < `mod` < `broadcaster`; empty `minRank` = everyone, an unknown rank never allows. The chat triggers output `isVip` from the chat badges (added 2026-12, setup-session fixes C). |
| `text_format` ("Format Text") | `template`, labeled field ports (`config.fields`, like `overlive_send_chat`), `values` (record) → `text` | Pure. `${name}` resolves to the declared field port when it yields a value, else to `values[name]`, else ''; dot paths (`${payload.song}`) read into a record (`pathLookup`). Renderer shared with `overlive_send_chat`: `backend/src/signal/textTemplate.ts` (`renderTemplate`). The canvas card's field-name editor covers it (`FIELDS_EDITOR_KINDS` in `SignalNodeCard`). |
| `format_number` ("Format Number") | same inputs as `text_format` → `value` (Float) | Renders the template like `text_format`, then evaluates it as arithmetic (`evalArithmetic`: numbers, `+ - * / %`, unary minus, parentheses; no names or calls). Not a number / not finite → no value (null). A numeric `template` passes through. Used for number step inputs of Actions. |
| `format_record` ("Format Record") | `templates` (rows `{ key, value }`), `base` (record), `forward` (Bool), labeled field ports, `values` → `record` | Each row's value rendered like `text_format`; empty keys skipped. With `forward` true the rows are merged over `base`; a non-record `base` is passed through when there are no rows. Used for *Send named trigger*'s payload. |
| `logic_id` ("This Logic") | → `id` (String) | The running graph's id, from `config._logicId` (injected by `LogicManager`); '' elsewhere. Use as a variable `scope` for graph-local variables. |
| `variable` ("Get Variable") | `name`, `scope` → `value`, `changed` (event) | `value` is a pure read (unset → nothing). `changed` fires whenever the variable changes — written by any graph or by a tab — and once after the graph starts (via `onVariableChange`). See [variables.md](variables.md). |
| `set_variable` | `fire`, `name`, `scope`, `value`, `persistent` (Bool) → `done`, `value` | Stores `value`, then fires `done`; the `value` output reads the variable (so it is the stored value on `done`). |
| `increment_variable` | `fire`, `name`, `scope`, `by` (Float, default 1), `persistent` → `done`, `value` (Float) | Unset/non-numeric counts as 0. A non-numeric `by` is refused (warned). |
| `deadline` ("Deadline") | `start` / `pause` / `resume` / `reset` / `add` (events), `name`, `scope`, `persistent`, `duration` (s, for `start`), `by` (s, for `add`; negative takes time off) → `changed`, `finished` (events), `endsAt` (epoch s, 0 when not running), `remaining`, `total`, `running`, `state` (the whole state + publisher's `now`) | Timer **state only**, kept in one project variable (state + transitions are `deadlineOps` in `@vspark/shared/variables`). Nothing ticks: it holds one timeout for the end (re-armed whenever the end time moves; chunked past the `setTimeout` limit) and fires `finished` itself. Fires `changed` after every change, after another writer (e.g. the editor's timer buttons) changes the variable, and once on graph start. On start it resumes a stored running timer; one that expired while the backend was down is marked finished **without** firing `finished`. `total` = start duration + everything added (what subathon stages are measured against). Caps / rates are computed upstream (`math` / `clamp` / `step_lookup`). |
| `tally` ("Tally") | `add` / `reset` (events), `name`, `scope`, `persistent`, `user`, `amount` (default 1), `label`, `keep` (recent entries, default 10), `topCount` (default 5) → `changed`, `recent`, `top`, `last` | Per-viewer totals (keyed by lower-cased name) + the newest `keep` entries, kept in one project variable (`tallyAdd` / `tallyTop` in `@vspark/shared/variables`). Empty `user` is not counted. Outputs read the variable, so two tallies of the same name show the same lists. `changed` fires after its own changes, another writer's, and once on graph start. |
| `cooldown` | `in` (event), `seconds`, `group` → `out`, `blocked` | Passes at most once per `seconds` (blocked events don't restart it); `seconds` ≤ 0/unset passes everything. Empty `group` → private scratch state; a group name → the "last passed" time is the short-lived variable `__cooldown/<group>` of the project, shared by every cooldown with that group (across graphs). Wall-clock compare, no timers; a clock that moved backwards counts as elapsed. |
| `combo_threshold` ("Combo Threshold") | `in` (event), `threshold`, `window` (s), `key` → `reached`, `count` (Float) | Each counted event restarts the window; `reached` fires once per combo when `count` hits `ceil(threshold)` (min 1); the combo resets to 0 when the window runs out. A non-empty `key` already counted in this combo neither counts nor extends it (feed a username for unique chatters); empty/unwired counts every event. No positive `window` → inert. |
| `combo_timeout` ("Combo Timeout") | `in` (event), `timeout` (s), `key` → `ended`, `count` (Float) | Each counted event restarts the timeout; `ended` fires on every expiry (also a combo of 1 — gate with `if_else`). `count` is the running count, and after `ended` the final count, held until the next counted event starts a new combo. Same `key` rule. |
| `show_sequencer` ("Show Sequencer") | `kick`, `item` (the popped queue item), `claim` / `ready` / `done` (events from extensions), `pending`, `clipId`, `holdAt`, `gap`, `readyTimeout`, `overrun` → `next`, `prepare`, `show`, `started`, `stop`, `finished` | Releases queued items one at a time, waiting for claiming extensions to be ready and applying an overrun policy (`outlive` / `extend` / `cut`) after the clip. Drives the alert composite's queue; protocol in the node's doc comment and [composites.md](composites.md#alert-show-sequencer). |
| `send_trigger` ("Send Trigger") | `fire`, `name`, `payload` (Any) | Sends a named trigger to every running Logic graph of the same project (`_projectId`); empty name / no project → nothing. |
| `on_trigger` ("On Trigger") | `name` → `event`, `payload` | Fires when a trigger with exactly this name (trimmed) is sent in its project; empty name never fires. Receives externally on an `event` input, like the overlive / hotkey sources. |

Consumer: the alert composite's **Named trigger** option puts an `on_trigger` at the head of its queue graph, with `${payload}` available to its caption template — see [composites.md](composites.md).

**Trigger routing** — `backend/src/triggers/router.ts` walks
`logicManager.iterateNodes()` (the hotkey/overlive pattern), filters to `on_trigger`
nodes of the sending project and fires each; the node checks the name against its own
(possibly wired) `name` input. Delivery is synchronous, inside the sender's `fire`.
Re-entrancy guard (phase-1 implementation choice, not a user decision): a send whose
(project, name) is already being delivered further up the stack is dropped as a loop,
and so is any send nested deeper than `MAX_TRIGGER_DEPTH` (16); each is warned once
per (project, name, reason). So a trigger cannot synchronously re-send itself, even
through other triggers. Behavior graphs are not in `iterateNodes()` and receive no
triggers.

**Timers and teardown** — the combo nodes keep their pending `setTimeout` on the
instance and clear it in `onUnbind`, which `SignalGraph.dispose()` calls when
`LogicManager` or a behavior manager stops or rebuilds a graph, so a stopped graph never fires late (behavior managers dispose their graphs since Actions Phase 4, see [component-managers.md](component-managers.md)).

**Variable-backed state nodes** (`deadline`, `tally`, and Get Variable's `changed`) subscribe with `onVariableChange` from `variables/store.ts` in `onBind` and unsubscribe in `onUnbind`. `deadline` and `tally` set a `writing` flag around their own writes so the (synchronous) watcher skips them. Their initial `changed` is deferred with `setTimeout(0)` so it fires after the graph is wired. Consumers: the stream-widget composites ([composites.md](composites.md)).

**Context injected by `LogicManager`** — besides `_projectId`, every node's config
carries `_logicId` (the graph's id); `logic_id` reads it.

**Context in behaviour graphs** — since commit `e96d31b5` (`feature/backend-picture-colours`),
`behaviorContextConfig` in `behaviors/storedGraph.ts` also gives every node `_projectId`,
looked up from the `scene_node` replica (undefined when there is no mesh, e.g. in tests),
so project-scoped nodes such as `colour_set_colour` work in behaviour graphs too.

### Config/context
| Kind | Description |
|------|-------------|
| `settings` (label "Settings"; kind id was `behavior_config` until the Actions work) | Dot-notation extractor on the graph owner's settings JSON (e.g., `field: "myNode.param"`), injected as `_settings` by whoever runs the graph — a behavior manager (the behavior's config) or `LogicManager` for Action-owned logic (the action's settings). |
| `behavior_id` (label "This Behavior") | Injects the owning behavior's instance id as a string value. |
| `scene_entity` (label "This Entity") | Outputs the id of the entity the logic/behavior is scoped to; output type follows scope (`SceneNode` / `ComposeLayer`) |
| `viseme_passthrough` (label "Visemes → Blendshapes") | Scales viseme weights by its `sensitivity` value input (falls back to `config.sensitivity`; the Lipsync template feeds it from the behavior's `sensitivity` setting), clamped to [0, 1] |

## Graph Descriptor

A `GraphDescriptor` (defined in `packages/shared/src/signal/descriptor.ts`) is a static template:
```ts
{
  label: string
  readonly?: boolean
  nodes: Array<{ id, kind, position, defaultConfig }>
  edges: Array<{ fromNodeId, fromPort, toNodeId, toPort }>
}
```

**Two shapes, one meaning.** The above is the RUNTIME shape — what the engine instantiates from and what the canvas renders, both of which want lists. A *persisted* graph (the `logic` table, see [project-graphs.md](project-graphs.md)) is stored and synced as a `GraphDescriptorDoc`, with `nodes` and `edges` keyed by id: a list is one mesh path, so two people editing one graph would overwrite each other's whole program. `toGraphDescriptor` / `toDescriptorDoc` convert at the boundary, and `toGraphDescriptor` also accepts the list form, so a descriptor written before the keying still loads. An edge's key is DERIVED from its endpoints (`edgeKey`), because edges carry no id — which also means two peers drawing the same connection converge instead of duplicating it. Behavior graphs are stored the same way since Actions Phase 4 (a `logic` row with `owner_kind = 'behavior'`, see [component-managers.md](component-managers.md#stored-editable-graphs)).

Edges no longer carry a `kind` — transport is derived from the resolved port types at load time (the old `PortKind` is deleted). Each manager creates its own descriptor factory (e.g., `makeVmcGraphDescriptor(behaviorId)`). The descriptor is passed to `SignalGraph.fromDescriptor()` along with live config/state callbacks; `fromDescriptor` replays the edges through `InferGraph.tryAddEdge` and silently skips any the inference rejects.

## In-Flight & Planned Work

### Implemented — Phase 1

Phase 1 of the signal-graph expansion (stream-overlay flows: chat billboards, etc.) is shipped on `dev`. Phase 2 (see below) is the architecture change that unlocked generic typed nodes (`pack_event`, `queue_events`, generic `unpack_event`); it is now implemented on `feature/signal-graph-nodes-v2`.

**New node kinds shipped** (`signal/nodes/`, registered in `registry.ts`):

| Kind | Purpose |
|------|---------|
| `set_scene_node_param` | Inputs: `fire` (Trigger), `targetId` (SceneNode), `paramPath` (String), `value` (Any — coerced via the paramPath registry), `persist` (Bool), optional `spawnRef` (Event<SpawnRef>) that overrides `targetId` for the fire (detected via `ctx.triggeredPort === 'spawnRef'`). On fire: looks up the registry entry, coerces `value` via `coerceParamValue`, calls `runtimeOverrideManager.set(...)`. `persist: true` saves the value into the node's own field (the path's `docPath`) instead of setting an override, and drops any override on that path; for a spawned copy (nothing saved) it stays an override — see [runtime-overrides.md](runtime-overrides.md). |
| `set_compose_layer_param` | Same shape, compose-layer target. |
| `set_text` | Convenience over `set_*_param` for the `text.content` paramPath. Accepts `spawnRef`, and when triggered through that port the ref's `kind` overrides `targetKind`. Mismatched ref kinds are refused with a `console.warn`. |
| `start_clip` | Canonical generalisation of `track_clip_trigger`. Calls `playbackManager.trigger(clipId)`. The original `track_clip_trigger` kind is retained for back-compat. |
| `spawn_clip` | Inputs: `fire`, `clipId`. Resolves the clip's owner, calls `spawnManager.spawn(clipId)`. Output: `spawned: Event<SpawnRef>`. See [spawn.md](spawn.md). |
| `random` | Inputs: `fire`, `min`, `max`, `mode: 'float'\|'int'`. Outputs: `fire` event, `value` (Float). Recomputes on fire; cached for pulls. |

**New named type** in `SignalTypeMap`: `SpawnRef = { tmpNodeId: string; tmpClipId: string; kind: 'scene_node' | 'compose_layer' }`, plus a colour entry in `SIGNAL_TYPE_COLORS`. Phase 1 ships this as a concrete primitive so `spawn_clip → set_*_param` works without generic propagation; Phase 2 leaves the type alone but adds pack/unpack for arbitrary payloads.

**Value-port typing note (Phase 1):** `set_*_param`'s `value` input is `Any` and the runtime coerces per the paramPath registry's declared type for the chosen path. Phase 2's inference will replace this with a properly typed port driven from the registry.

**Demo graph (Phase 1):** Flow A — chat → flying billboard: `overlive_chat_message → random (x) → spawn_clip (chat-billboard clip on a hidden text_canvas template) → set_scene_node_param (uses spawned tmpNodeId + random x) → clip animates → auto-despawn`. Shipped as a sample JSON descriptor at [`dev-notes/samples/chat-billboard-demo.json`](../samples/chat-billboard-demo.json) with step-by-step setup instructions inside the file. The plan considered a boot-time auto-seed behind `VSPARK_SEED_DEMO_GRAPH=1`; this was deliberately not implemented because the demo needs ids (overlive account, clip, template node) that only exist after the user has set them up, and a half-bound auto-seed would silently no-op. Flow B (sub/redemption → queued alert) is deferred to Phase 2 because proper queueing needs `queue_events`.

### Implemented — Phase 2: node re-architecture + edge-time type inference

Phase 2 (branch `feature/signal-graph-nodes-v2`) landed both architecture changes big-bang: the class-instance/decorator node model and edge-time structural inference. The mechanics are documented above under [Node model](#node-model--class-instance--decorator-phase-2), [Runtime](#runtime--signalenginets), and [Edge-time type inference](#edge-time-type-inference--inferencets--signal_typests--infer_nodests). Verification: the whole monorepo type-checks clean; the engine canary loads all four pipeline graphs (VMC / breathing / mediapipe / lipsync) with **0 dropped edges**.

**Frontend** (`SignalGraphCanvas`): builds an `InferGraph` **mirror** from the descriptor using the same shared inference, so it renders RESOLVED/dynamic ports (`pack_event` grows named-field slots, `unpack_event` grows per-field outputs live), validates drags via `mirror.tryAddEdge` (rejections surface in a transient banner), and derives edge transport from the resolved types. `NodePortMeta` consumers moved from `type`/`portKind` to `typeTag`/`transport`. `pack_event` has an on-card named-field editor (add/remove). `SignalNodeCard` / `NodePalette` updated.

**Wire selection and removal** (branch `feature/graph-wire-panel`, 2026-12-22): `FlashEdge` (`components/editor/signal/FlashEdge.tsx`) draws a selected wire thicker (3.5 px), solid, with a white glow; before this a selected wire looked the same as an unselected one, so removing it was not discoverable (user report, 2026-12-22). `SignalGraphCanvas` publishes the selected wire to the editor store as `selectedGraphWire` (`{graphId, edge, fromLabel, toLabel, writable}`), cleared on graph switch and on unmount. On the Logic tab, `PropertiesPanel` shows `GraphWireProperties` (`components/editor/signal/GraphWireProperties.tsx`) for it: both ends, plus a "Remove wire" button (`vs-graph-wire-remove`, calls `commitGraphEdgeDelete`) when the graph is writable. Delete/Backspace on the canvas still removes a selected wire too. Strings: `signalGraph` namespace `wire.*`; help: `logic.md` `{#nodes}`. Tests: `packages/frontend/test/graphWires.test.tsx`, `e2e/tests/cov-graph-wires.spec.ts`.

**Canvas layout (UX bundle B16, branch `feature/ux-b16-logic-canvas`, 2026-12-28; plan [ux-layout-b-bundles.md](../plans/ux-layout-b-bundles.md)).** All in `packages/frontend/src/components/editor/signal/`:
- `LogicGraphHeader.tsx` — a bar above the React Flow area (the canvas wrapper is a flex column). `logicHeaderModel.ts` maps the open graph to its owner: a stored graph by `ownerKind`/`ownerId`, the read-only fallback (no record) by its `kind:behaviorId` id. Own graphs (project / node / layer) rename in place under `renameKey.logicHeader(id)` — a key separate from the list row's `renameKey.logic(id)`, so the two never edit at once — and toggle `enabled`. Action graphs show the action's name and a switch that mirrors the list row (on = action on AND graph on). Behavior graphs reuse `useBehaviorGraphControls` + `BehaviorGraphBadges` from `BehaviorGraphBar.tsx` (handles `vs-logic-header-badge-*`, `vs-logic-header-reset`). A node / layer owner's name comes from the replica, else from the existing `getProjectScopedLogic` join.
- `SignalNodeCard.tsx` — port rows show a humanized label (`portLabel.ts` `humanizeId`; the raw id is the tooltip) with no type tag; an unwired typed input shows its field on the row, a wired value input shows `← <source port>` (`buildNodes` passes `inputSources`). Fields sit in a disabled `<fieldset>` on read-only graphs. The header shows only the title and last-run age (translated); category tags and the kind id are in the node inspector (B18, below). Settings that are not input ports show up to 3, then "+N more…". Wire labels (`fromPort → toPort`) are gone.
- Click-to-place: a palette card click / Enter calls the editor-store action `requestPlaceSignalNode(kind)`; the canvas places the node at the visible centre (small offset per click) and clears the request. `StartPrompt.tsx` shows on an empty writable graph with three starters (`overlive_chat_message`, `overlive_raid`, `system_hotkey` — **Decided**, user 2026-12-28, plan decision 43); its backdrop is `pointer-events: none` so palette drops pass through.
- `GraphLegend.tsx` — a React Flow `Panel` bottom-left beside the zoom controls; folds, remembered via `useFold('logic.legend')`.
- `NodePalette.tsx` — fixed 150×58 cards with port shape + plain name, description in the tooltip, normal-case tabs. Takes an `ownerKind` prop (`Editor.tsx` passes `useLogicOwnerKind(activeLogicId)`, a narrow hook in `mesh/logicReads.ts` that returns only the owner kind string) and hides the kinds whose `owners` leave that owner out (`logicKindAllowed`); with no owner kind known it hides none of them. It also leaves out every kind with `display.internal` (a behavior manager's fixed source node, placed by the system). Tests: `shared/test/logicKindAllowed.test.ts`, `frontend/test/nodePaletteContext.test.tsx` (`bugfix/ux-b-layout-fixes` and `feature/logic-kind-owners`, 2026-12-29).

Strings: `signalGraph` `header.*`, `start.*`, `legend.*`, `nodeCard.age*`; help `logic.md` `{#graph-header}`, `{#node-cards}`. Tests: `packages/frontend/test/logicCanvas.b16.test.tsx`, `e2e/tests/cov-logic-canvas.spec.ts`.

**Node inspector and Compact view (UX bundle B18, branch `feature/ux-b18-node-inspector`, 2026-12-28).** In `packages/frontend/src/components/editor/signal/`:
- `nodeInputs.tsx` — the field editors (`StaticInput` with the account, scene-entity, chat-rank, property-path and hotkey editors; `PackFieldsEditor`; the `Inert` read-only fieldset), plus `nameCtxOf` and `settingEntriesOf`. Shared by `SignalNodeCard` and `SignalNodeProperties`; `wide` gives the inspector's full-size variant.
- `graphModel.ts` — `buildMirror`, `buildNodes`, `resolvedToPortMeta`, `missingKindPorts`, moved out of `SignalGraphCanvas` so the inspector builds the same card data from the document. `buildNodes` now also passes `connectedOutputPorts`.
- `SignalNodeProperties.tsx` — shown by `PropertiesPanel` on the Logic tab when exactly one node is selected (`selectedSignalNodeId`, which the canvas now derives from React Flow's selection: none or several → null, and Properties keeps its hint). Reads the graph with `useLogicRecord`; for a behavior's graph it lays the behavior's `config.nodeConfig.<node>` over the node's `defaultConfig`, as the managers do. Shows name, `?` (`nodeHelp.ts`: per-kind anchor, else `logic#nodes` — decision 46), description, `kind · categories`, a field per unwired typed input, the other settings read-only (as on the card), and a "Connected:" line. Disabled when `activeLogicWritable` is false. Handles `vs-signal-inspector*`.
- One write: `commitNodeSetting(logicId, nodeId, port, value)` in `mesh/logicWrites.ts`, used by card and inspector. A behavior's graph (stored graph owned by a behavior, or the `kind:behaviorId` id of one with no stored copy) writes only `config.nodeConfig.<node>.<port>` on the behavior; before B18 the card rewrote the behavior's whole `config`. Other graphs write `descriptor.nodes.<node>.defaultConfig.<port>`. The `vspark:project-graph-literal` window event is gone.
- Compact (LOGIC-8): `logicViewStore.logicCompact`, persisted in `localStorage` `vspark.logicView`. **Decided** (user, 2026-12-28, plan decision 4a): a local per-browser view preference, not a document field. The header's `ViewSwitch` (`vs-logic-view-detailed` / `vs-logic-view-compact`). A card that is not selected keeps its wired ports, a "+N inputs / outputs" line and a one-line value summary (`vs-signal-compact-summary`, card class `vs-signal-node-compact`); selected cards — all of them with a box selection — show everything. Claude's choice, not asked: every card also opens up while a wire is being drawn (`useConnection`), so a hidden input can still take a new wire.
- `catalogStore.signalKindMeta` holds the node catalog (loaded by `Editor.tsx`), so Properties can reach it.
Strings: `signalGraph` `header.view|detailed|compact*`, `compact.*`, `inspector.*`; help `logic.md` `{#node-inspector}`, `{#compact}`. Tests: `packages/frontend/test/nodeInspector.b18.test.tsx` (including the nodeConfig-only write), `e2e/tests/cov-node-inspector.spec.ts`.

**Plain port and setting names (UX bundle B17, branch `feature/ux-b17-logic-labels`, 2026-12-28).** `portLabel.ts` gives every port and setting a plain, translated name, used by node cards (port rows, `← source`, settings and the "+N more…" tooltip), palette cards and the wire panel; the raw id stays the tooltip. **Decided** (user, 2026-12-28, plan decision 41 option c): built-in kinds are translated in the editor; plugin kinds name their own ports. Resolution:
- plugin kinds (`NodeKindMeta.plugin` set): `display.portLabels` / `display.settingLabels` (optional `NodeDisplay` fields, plugin SDK 0.2.7; shown as given, English), else the humanized id;
- built-in and unknown kinds: `signalNodes` namespace (see [i18n-help.md](i18n-help.md)) — `kindOutputs.<kind>.<id>` (outputs), `kinds.<kind>.<id>`, `outputs.<id>` (outputs), `names.<id>`, else `humanizeId`;
- names the user typed stay as typed: extra inputs of the field-editor kinds (`USER_NAMED_INPUT_KINDS`, the names in `config.fields`) and extra outputs of `regex` (its named groups) — "extra" meaning not among the kind's declared ports.
- ports a built-in kind adds at run time from a fixed pattern come first, from `PORT_PATTERNS`: `cycle`'s `out<i>` → `patterns.cycleOut` ("Output {{n}}", shown 1-based) and `regex`'s unnamed `group<n>` → `patterns.regexGroup` ("Group {{n}}"). `signal.portLabels.test.ts` checks the `patterns.*` keys in en and de;
- `unpack_event`'s record-field outputs (anything but `trigger` / `value`) stay as typed — they are field names typed upstream (e.g. on Pack Event), so they skip the shared `names.*` table. This holds without the catalog entry, so the `← source` of an input wired from one is as typed too.
`buildNodes` passes the kind's catalog entry as `labelKind` (and the source's as `inputSources[*].kind`); `selectedGraphWire` carries `fromKind` / `toKind`. Claude's choice, not asked of the user: a shared per-id table with per-kind overrides rather than one entry per kind and port, so one id reads the same everywhere and a new node mostly reuses existing names. Settings (config keys that are not ports) are not declared anywhere; `packages/backend/test/signal.portLabels.test.ts` lists them by scanning the node sources (config reads and `…Config` interface members) and the ports from the registry, and checks each resolves in EN and DE. Tests: that file, `packages/frontend/test/portLabels.b17.test.tsx`.

**Property path combo box** (same branch; user request 2026-12-22): the `paramPath` static input on Set Object Property / Set Layer Property cards is an input + datalist combo box (`vs-graph-param-path`, commits on blur / Enter; free text is still accepted). It suggests the param-path registry's paths for the node's target kind; when a target entity is picked on the card (`targetId` static, not wired), only the paths for that entity's kind, via `paramPathsFor` — see [paramPaths.md](paramPaths.md).

**New / rewritten nodes** (see the node-kind tables above): `pack_event`, `queue_events`, and the `unpack_event` rewrite.

**Flow B** (sub/redemption → queued alert) is now unblocked end-to-end: `overlive_subscription/redemption → pack_event → queue_events ← pop:clock → unpack_event → consume`. Verified FIFO-in-order through the real engine and shipped as a sample at [`dev-notes/samples/queued-alerts-demo.json`](../samples/queued-alerts-demo.json). (Flow A — chat → flying billboard — is unchanged; see the Phase 1 sample above.)

#### Deferred / out of scope

- **Typed `settings`** — `inferPorts`-based typing is deferred: there is no config-schema registry, so writable Logic graphs other than Action and Behavior graphs simply **reject** the node and its `BehaviorConfig` wildcard (→ `unknown`) output stays. Stays planned for a later phase.
- Typed `set_*_param` value input (would replace the `Any` + runtime-coerce approach with a port typed from the paramPath registry).
- Incremental `reconcile` (stays rebuild-from-scratch).

## Adding a new node kind

1. Create `packages/backend/src/signal/nodes/my_node.ts` exporting a class that `extends Node` (`@vspark/shared/node`), with a `static readonly kind = 'my_node'`.
2. Decorate the class with `@SignalNode({ label, description, tags, color })`.
3. Declare ports as **decorated members** (import from `@vspark/shared/node_decorators`):
   - `@eventIn('name', TypeTag)` on a **method** — the method body is the reaction; do side effects / emits here.
   - `@valueIn('name', TypeTag)` / `@listIn('name', TypeTag)` on a **field** typed as a thunk (`() => T` / `() => T[]`); the engine assigns the puller. Read upstream with `this.field()`.
   - `@eventOut('name', TypeTag)` on a **field** typed `Emitter<T>`; emit the RAW payload with `this.field.emit(payload)` (the engine wraps it in `Event<T>`).
   - `@valueOut('name', TypeTag)` on a **field** you define as a thunk `() => T` (it may read other `@valueIn` thunks).
4. For state that must survive `reconcile()`, use `this.getState<T>()` / `this.setState(v)` — do not keep it in plain instance fields. That state is scratch (graph-lifetime) by default. Add `static readonly persistState = true` only if the user would expect it back after a restart, and only if it is plain JSON — never a `Blendshapes` / `NormalizedPose` / `Quaternion` / `Map`, which do not survive the round-trip.
5. Register the class in `packages/backend/src/signal/registry.ts`.
6. If the node has dynamic ports or non-trivial type relationships, add an `inferPorts` entry to `INFER_BY_KIND` in `packages/shared/src/infer_nodes.ts` (shared by engine + frontend). Dynamic-port nodes read/write by name via `this.input(name)`, `this.emitOn(name, v)`, and `setDynamicOutputs(resolve)` — set these up in the `protected onBind()` hook (the constructor runs before ports are wired).
7. Add the node to the appropriate manager's graph descriptor if it belongs to a built-in pipeline.
8. A **boundary node** — one that receives from outside the graph (an interceptor entry, a tap listener, a timer, a socket) — hooks itself in: what it needs to know (which scene node, which port) comes in as **inputs**, never from the graph or behavior it runs in (**Decided**, user 2026-12-22; context comes from This Entity / This Behavior / Settings nodes). Acquire in `onGraphStart` (wired inputs are readable there, not in `onBind`), re-check in `onInputsChanged` and re-acquire only if a value differs, keep the release handle on the instance, and release in `onUnbind`. Do nothing while a needed input is unset. Do not add a static `register` / `attach` for managers to call, and do not poll inputs. References: `on_pose_broadcast.ts`, `on_arkit_shapes.ts`, `vmc_packet_source.ts` (+ `udp_source.ts`), `clock.ts` (no inputs to wait for: subscribes in `onBind`). If you add one, a migration / preset upgrade may be needed to wire its inputs in stored graphs (see `wireSceneTapTargets`, `wireMocapSources`).
9. A node whose outputs change outside a pull (it learned a new value from outside) calls `this.announceChange()` so downstream holders re-check (`variable.ts`).

Reference examples in `packages/backend/src/signal/nodes/`: `multiply.ts` (pure `@valueIn`/`@valueOut`), `queue_events.ts` (`@eventIn` reactions + `getState/setState` + `@valueOut`), `pack_event.ts` (dynamic value-in via `this.input`), `unpack_event.ts` (`onBind` + `setDynamicOutputs` for dynamic value-outs).
