# Audit: places that route around the core systems (2026-12-22)

> **Status:** findings, as of `dev` after v0.23.0. This is a read-only code review, not a plan.
> Requested by the user after the live-values discussion ("situations … where some
> systems were hacked around the core systems and principles").
>
> **Method:** five parallel reviews covered frontend mesh use, backend mesh use, the signal
> graph, duplicated registries, and plugins/themes. Each checked the code against the
> recorded principles: mesh as the sole channel, store-like use, sync inputs and derive
> outputs, the signal-graph node principles, and publishing via graph nodes. The main
> claims were then re-checked by hand.
>
> **Labels:** **[verified]** means the code was read. **[inferred]** means a likely
> consequence that was not reproduced. File:line references are as of this date.

## Likely bugs

> **Fixed in v0.24.0** (branch `bugfix/core-audit-bugs`): #1 `cb009c51`, #2 `9f03c0bf`,
> #3 `8e852d37`, #4 in part `aece7b85` (see below), #5 `1c8a50db`, #6 `384830a6`, #7 `7920ff08`,
> #8 `1a72d867`. Further findings: [2026-12-22-surfaces-dead-options-drift.md](2026-12-22-surfaces-dead-options-drift.md).

1. **The assistant is given the wrong rotation unit.** [verified]
   - `backend/src/mcp/tools.ts:97` tells the model "rotation rx/ry/rz (deg)".
   - Stored rotations are radians: `PropertiesPanel.tsx:214` converts with
     `RAD = PI/180`, and `Viewport.tsx` passes `rx` straight to three.js.
   - The same file's catalogs have drifted as well:
     - Light defaults (`shadowBias 0`, `shadowCameraSize 5`) differ from the renderer
       (`-0.0005`, `10`).
     - `kindOf(mime)` never returns `animation`, because FBX is stored as
       `application/octet-stream` and BVH as `text/plain`.
     - The kind lists leave out `live2d`, `godray_caster` and other kinds.
2. **Node state is written by direct SQL.**
   - [verified] Nine behaviour managers (`behaviors/*/manager.ts`,
     `_persistNodeState`) run `UPDATE behaviors SET config` with `_nodeState`. Nothing
     goes through the mesh, so the replica is not updated.
   - [inferred] The next tab edit of that behaviour saves the replica's whole document
     and overwrites newer node state, such as calibration captures.
   - Logic graphs use a separate `node_state` column (`logic/manager.ts:437`), so the
     two approaches are inconsistent.
3. **The selector cache ignores captured arguments.**
   - [verified] `mesh-react` `useMeshSelector` keys its cache on `rtype|selector`
     only. `useBehaviorGraph(behaviorId)` (`mesh/behaviorGraphs.ts:46`) captures
     `behaviorId` under `'**'`.
   - [inferred] The graph bar shows the previously selected behaviour's graph.
4. **Some boundary nodes work only in some hosts.** [verified]
   - `clock` is attached only by the breathing and logic managers. The pose and face
     interceptors (`on_pose_broadcast`, `on_blendshapes_broadcast`,
     `on_arkit_shapes`) are wired only by the managers that know them.
   - Clock's `hz` input port is never read: the managers poll a node state that
     nothing writes.
   - The `vmc_packet_source` and `ifacialmocap_packet_source` `host`/`port`/`invert*`
     ports are unused: the managers read the behaviour config. (Correction, later
     review: the iFacialMocap `invert*` ports are used.)
5. **Widgets placed by the assistant skip theme defaults.** [verified]
   - `withThemeDefaults`, `uniqueVariable` and `uniqueTriggerBase` run only in the
     frontend placement path (`composites/compositeModel.ts:170-202`).
   - MCP `instantiate_preset` (`mcp/tools.ts:383`) posts the raw preset, so the widget
     gets no theme look or frame, and two widgets share a variable.
6. **Some visibility checks ignore graph overrides and hidden parents.** [inferred]
   - Particles get the raw `node.hidden` (`Viewport.tsx:5702`).
   - `composeCutout.ts:205` and `composeHitTest.ts:161` read `layer.visible` only.
7. **Small drift.** [verified]
   - Five behaviour kinds have no German label (`kinds:behavior`).
   - `NODE_KIND_ICON` has no `text_troika` / `text_canvas` entry.
   - The camera gizmo uses `far ?? 100`; everywhere else uses 1000.
   - `BEHAVIOR_ICON` has a stale `lipsync` entry and no `vmc_receiver_2d`.
8. **Behaviours start differently at boot and on refresh.**
   - [verified] The boot query in `index.ts:599-651` lacks the active-project filter
     that `behaviors/refresh.ts` uses.
   - [inferred] Behaviours of inactive projects start at boot.

## Missing core features, and what routes around them

**A. Layered values in the mesh.** A collection allows only one retained channel, so:
- runtime overrides use synthetic keys and are parented to their target so that grants
  reach them;
- variables are split into two collections, with an invariant kept by hand;
- `server_status` uses an `of` field;
- `data_field` uses synthetic `${scope}:${field}` keys;
- drags are mirrored into `liveNodes` / `liveLayers`;
- clip overrides live in the editor store, plus a `suppressedOverrides` mute set.

See `plans/runtime-value-layers.md`.

**B. Per-field and parameterised reads in mesh-react.** Workarounds:
- bug #3;
- about 20 hooks read `c.all()` and filter in `useMemo`;
- `useSceneNode(id)` re-renders on any node change;
- `skip` predicates that parse synthetic ids;
- `TrackingMix` JSON-stringifies values to keep its snapshot stable.

**C. Containment stops below the project.** `action`, project `logic`, `variable`,
`emotion_profile`, `plugin_account`, `plugin_app`, `audio_settings`, `video_settings`
and scene and compose roots have no project parent. `asset_file` and `theme` do. As a
result:
- tabs filter by project by hand;
- the backend checks ownership in SQL (`ownProject`, `assertClientRoot`);
- a project delete can't use `removeTree`;
- `sound_cue` is hung off a scene and then rewritten into another project
  (`mesh/runtime.ts:222`);
- `project:` data-field scopes are unparented.

**D. No document schemas.**
- `StageObject` is defined three times (shared, `api/client.ts`, `editorStore.ts`) and
  the copies disagree.
- Node properties are defined three times, each copy missing fields.
- `NodeKind` and the zod enum still list dead kinds (`trigger`, `sfx`, `fx`) and miss
  `remote_object`.
- The zod schemas feed only OpenAPI; they are enforced neither by REST nor by mesh
  `validate`.
- Component bags are untyped.
- Kind metadata is spread across `createKinds.ts`, `icons.tsx`, `kinds.json`, backend
  populate code, presets and the MCP catalogs.
- Asset kind is derived four ways.
- Compose-layer and track-clip types exist twice, and the client mappers accept both
  snake_case and camelCase.

**E. Graph runtime and server-only state outside the mesh.**
- Graph node states are polled over REST every 500 ms (`SignalGraphCanvas.tsx`), using
  synthetic graph ids resolved through a `startsWith` chain (`routes/signal.ts`).
- Graph events are fired over REST.
- The behaviour template and the running-graph list are fetched over REST.
- Node state goes to SQL (bug #2).
- The emotion capture request is written as committed config (a command, not an edit).
- `avatar_expressions_report` goes over `/ws`, although `asset_file.metadata` has the
  list.
- HLC stamps are rebuilt from `updated_at` at boot, not persisted.

**F. Graph host context.**
- Boundary nodes are wired by each manager (bug #4).
- Host data is injected through `_projectId` / `_logicId` / `_settings` config keys,
  and the behaviour and logic injectors behave differently.
- Managers address nodes by template node id (`api_src`, `lipsync_src`, `head_calib`
  and the frontend capture buttons).
- Behaviour-kind dispatch uses hand lists in `index.ts` and `refresh.ts` (bug #8).
- About ten managers copy the same graph lifecycle code.
- Tracking detection and axis flips run in managers, not nodes.
- `viseme_passthrough` is pure computation driven by events.
- In the frontend, behaviour kinds are hard-coded for pose and blendshape driving
  (`Viewport.tsx:2170`), and there is a legacy client-side arm calibration path.

**G. Built-ins privileged over plugins.**
- A built-in composite is declared in 3–4 places, a plugin composite once. Plugins get
  no icon, help anchor or unique-name rules.
- Overlive accounts form a parallel account system beside `plugin_account`.
- `SharedOutput` is declared three times (SDK, backend loader, frontend loader), and
  the preset id format twice.
- The picture → colour glue is written in both backend and frontend; the resolver
  itself is shared.
- An older browser-only algorithm, `paletteOf`, sits beside the shared
  `pictureColors`.
- Plugin ownership is read from kind-name prefixes.
- The plugin SDK typings are a hand copy with no compile check.

**H. Server-side writes over REST, outside mesh undo.**
- Duplicate and paste go through the preset round-trip, so Ctrl+Z doesn't undo them.
- The Viewport auto-registers animation clips over REST.
- Scene settings are saved through REST `updateScene`.
- The top bar opens a second `/ws` socket just for its "connected" dot.
- `api_controller` keeps an in-memory copy of the timeline for REST `/state`.

## Outdated docs found
- `modules/signal-graph.md:268` says managers don't call `dispose()`; all of them do.
- `modules/signal-graph.md:301` says behaviour graphs are never stored; they are stored
  and editable.
- `shared/src/models.ts:112` and `backend/src/mesh/index.ts:463` say "there is no
  `project` rtype"; there is one.
- The `variables/store.ts`, `mesh/index.ts` and `spawn/manager.ts` headers are out of
  date.
- `TransformComponent` in `shared/src/types.ts` doesn't match the stored shape and is
  unused.
- `plans/README.md` lists `themes.md` as design-only and `colour-sources.md` as in
  progress; both shipped in v0.23.0.

## Suggested order (not decided)
1. The bugs above, each with a test. Reproduce #2, #3 and #6 first.
2. A + B as one mesh plan (layers, per-field binding).
3. D (schemas), which absorbs the field registry from `runtime-value-layers.md`.
4. C, then E/F, then G and H.
