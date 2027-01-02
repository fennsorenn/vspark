# Shared Types

`packages/shared/src/` — consumed by both backend and frontend.

## Adding a subpath

A new `@vspark/shared/<name>` subpath needs five entries. `pnpm lint` (tsc) only
checks one of them, so a missing one shows up only in the build, the tests or the
packaged app:

1. `packages/shared/package.json` `exports`
2. `packages/frontend/tsconfig.json` `paths`
3. `packages/frontend/vite.config.ts` alias
4. `packages/frontend/vitest.config.ts` alias
5. `packages/backend/bundle.mjs` alias (the desktop bundle)

`packages/backend/tsconfig.json` `paths` lists some subpaths too, but needs no
entry: the newer ones (`models`, `legacyMesh`) resolve through the
package exports.

`@vspark/shared/placement` (branch `bugfix/core-audit-bugs`) is an example; see [composites.md](composites.md#placement-defaults).

## Layout: `signal.ts` and `types.ts` are barrels

`signal.ts` (the `@vspark/shared/signal` entry point) and `types.ts` (the
`@vspark/shared` entry point) hold no declarations of their own: each is a list
of `export * from` lines over per-domain files. Hub-split step 2 (branch
`feature/split-shared-types`, commit `c605a066`, pending merge into `dev`) moved
the declarations there verbatim; importers and resolver configs did not change
and no subpath was added. See [ARCHITECTURE.md](../ARCHITECTURE.md) (Hub file split).

`packages/shared/src/signal/`:

| File | Holds |
|------|-------|
| `bones.ts` | `VRM_BONE_NAMES`, `VRMBoneName` |
| `quaternion.ts` | `Quaternion` |
| `pose.ts` | `BoneRotations`, `BoneOffset`, `NormalizedPose`, `Blendshapes`, `InterceptorFrame`, `BlendshapeInterceptorFrame`, `PoseFrame` |
| `ports.ts` | `Event` / `mkEvent`, `BoneConfidence`, `SignalTypeMap`, `SignalTypeName` |
| `nodeClass.ts` | `SignalNodeClass`, `NodeDisplay`, `SIGNAL_TYPE_COLORS`, `@SignalNode`, `getNodeDisplay`, `logicKindAllowed` |
| `descriptor.ts` | `GraphNodeDescriptor`, `GraphEdgeDescriptor`, `GraphDescriptor`, `GraphDescriptorDoc`, `edgeKey`, `toGraphDescriptor`, `toDescriptorDoc` |
| `nodeKindMeta.ts` | `NodeKindMeta`, `NodePortMeta`, node / edge / graph state snapshots |
| `graphUpgrades.ts` | `wireSceneTapTargets` / `SCENE_TAP_NODE_KINDS`, `wireMocapSources` / `MOCAP_SOURCE_NODE_KINDS` |

`packages/shared/src/types/`:

| File | Holds |
|------|-------|
| `scene.ts` | `NodeKind`, the ECS `Component` union and its members, `SceneNodeProperties`, `TrackingMix`, `PoseFilter`, `StageObject`, `SceneRuntimeSettings`, `Scene`, `Project` |
| `media.ts` | `MediaTargetKind`, `MediaAction`, `MediaCommand`, `SoundCue` / `soundCueId`, `MediaControlMessage` |
| `blob.ts` | `BlobRefValue` |
| `compose.ts` | `ComposeLayerKind`, `ComposeAnchorH` / `ComposeAnchorV`, `ComposeLayer`, `obsOutputWindowTitle` |
| `logic.ts` | `LogicOwnerKind`, `Logic` |
| `trackClips.ts` | `TrackClip` and its mode / target / easing / keyframe / lane / event types |
| `records.ts` | `Player`, `Session`, `PresenceState`, `Trigger`, `Preference`, `AuditLog` |
| `assets.ts` | `Avatar`, `VrmAssetMetadata`, `AssetFile`, `AnimationClip` |
| `wsMessages.ts` | `WSMessageKind`, `WSMessage`, `IkTarget` / `IkTargetFrame`, `Landmark`, the lipsync / tracking / API-animation / expressions-report / client-hello messages |
| `appConfig.ts` | `UpdateChannel`, `UpdateStatus`, `AppConfig`, `PluginsConfig`, `AssistantConfig` / `AssistantConfigPublic`, `AssistantAttachment` |
| `obs.ts` | `ObsOutputKind`, `ObsOutputState`, `ObsEvent`, `ObsConnectionStatus`, `ObsCommand` / `ObsCommandError` / `ObsCommandReply` |
| `projectArchive.ts` | `ProjectArchiveCommand` / `Error` / `Reply` |
| `presets.ts` | `PresetRootKind`, `Preset` |
| `api.ts` | `APIError`, `APIResponse` |
| `plugins.ts` | plugin documents, commands and replies (`PluginDoc`, `PluginCommand`, `PluginStatusDoc`, …) |
| `library.ts` | `LibraryCommand` / `LibraryReply`, `ThemeFileCommand` / `ThemeFileReply` |

**Adding a shared type** (convention set with the split; recorded from the
caller's brief): put it in the domain file it belongs to, or a new file in the
same folder plus one `export *` line in the barrel. It is then exported from
the existing entry point, so importers keep importing from `@vspark/shared` /
`@vspark/shared/signal`. The folders have no `index.ts`: the barrel files
`signal.ts` / `types.ts` sit next to folders of the same name, and the imports
have to keep resolving to the file. A new *entry point* is a different thing:
see Adding a subpath above.

## `types.ts` — Domain types

Declarations live in `types/<domain>.ts` (table above); the list below is by topic.

**Node kinds**: `'scene' | 'scene_instance' | 'avatar' | 'model' | 'light' | 'camera' | 'trigger' | 'particle' | 'sfx' | 'fx' | 'prop' | 'godray_caster' | 'billboard' | 'video' | 'audio' | 'group' | 'text_troika' | 'text_canvas' | 'feed'`. `'scene'` occurs only in rows and REST records: a scene document is of type `scene` and has no kind (see [mesh.md](mesh.md#homes-and-the-tree)).

**Key interfaces** (fields that name a parent, like `parentId`, `nodeId` or `ownerId`, are the form of a REST row; mesh documents have none, see [mesh.md](mesh.md#homes-and-the-tree)):
- `SceneNode` — id, parentId, boneAttachment, name, kind, filePath, hidden, components (legacy JSON)
- `Scene` — id, projectId, name, createdAt, updatedAt, runtimeSettings, nodes
- `Project` — id, name, description, createdAt, updatedAt, scenes
- `AnimationClip` — id, name, sourceNodeId, sourceFilePath, clipIndex, label, startTime, endTime, duration, fps
- `AssetFile` — id, projectId, originalName, storedPath, mimeType, size, hash, isDeduplicated, and optional `metadata: VrmAssetMetadata | null` (the frontend DTO parses the `metadata` JSON column in `api/client.ts`).
- `VrmAssetMetadata` — `{ bones, materials, morphTargets, expressions }`, all string lists, extracted server-side from a VRM/GLB's embedded glTF JSON at upload time (VRM 0.x + 1.0; `null` for non-GLB) — see `vrm/metadata.ts` `extractVrmMetadata`, [backend-api.md](backend-api.md). Read-only UI-population data keyed by asset; not used by live rendering/pose/material-apply.
- `Behavior` (the behavioral-driver record, formerly `NodeComponent`) — id, nodeId, kind, enabled, config (any). Its place among the node's behaviors is kept by the mesh ([mesh.md](mesh.md#sibling-order)). The frontend record type is `Behavior` / `BehaviorRecord` (in `store/editorTypes.ts` / `api/client.ts`); persisted in the `behaviors` table.
- `Logic` — `{ id, ownerKind: LogicOwnerKind, ownerId, name, enabled, descriptor, ... }` — the user-built standalone-signal-graph record (formerly `Graph`); `LogicOwnerKind = 'project' | 'scene_node' | 'compose_layer'`.
- `TrackingMix` / `TrackingMixSource` — `SceneNodeProperties.trackingMix = { order?: string[]; sources?: Record<behaviorId | 'animation', { bones?, blendshapes? }> }`, the per-avatar-node per-source influence weights (Zod-validated; absent weight = 1, clamped 0..2). Replaced `PoseSource` / `PoseSection` / `PoseSectionInfluence` and `SceneNodeProperties.poseSource` ("partial tracking", removed; data migrated by migration 044). Helpers live in the `@vspark/shared/trackingMix` subpath (`trackingMix.ts`). See [animation.md](animation.md) (Tracking Mix).
- `SceneNodeProperties.trackingGracePeriod` — seconds (Zod `min(0.1).max(60)`, optional). How long a tracking dropout is tolerated before a source reports a loss and the avatar returns to idle — the *when* to `blendTransitionTime`'s *how fast*. Per-node rather than per-behavior so every tracking source on the avatar shares one window; read backend-side via `behaviors/tracking_grace.ts` `trackingGraceMs()` and frontend-side by the `Viewport.tsx` server→client pose watchdog. Mirrored in both frontend `NodeProperties` interfaces. See [animation.md](animation.md) (Tracking-loss grace period).
- `Landmark` — `{ x, y, z, visibility? }` (MediaPipe format)
- `LipsyncInputMessage` — `{ kind: 'lipsync_input', behaviorId, visemes }`
- `TrackingInputMessage` — `{ kind: 'tracking_input', behaviorId, face?, leftHand?, rightHand?, pose? }`
- `ApiAnimationLoopMode` — `'none' | 'last' | 'queue'`
- `ApiAnimationQueueEntry` — `{ animationId, sourceUrl, duration }` (server-resolved playback entry)
- `ApiAnimationMessage` — `{ nodeId, behaviorId, queue, loopMode, startedAt }` — WS `api_animation` payload broadcast by `ApiControllerManager`
- `AvatarExpressionsReportMessage` — `{ kind: 'avatar_expressions_report', nodeId, expressions }` — frontend → backend on VRM load

**Update / config types**:
- `UpdateChannel` — `'stable' | 'recent' | 'experimental'`
- `UpdateStatus` — `{ updateAvailable, downloadReady, downloadedBytes, totalBytes, currentVersion, latestVersion, releaseNotes, channel }`
- `AppConfig` — shape of `config.json` on disk; includes `channel: UpdateChannel` and optional `assistant?: AssistantConfig`
- `server_update` in `WSMessageKind` — payload carries update availability info; `reloadOnReconnect: true` triggers a page reload after server restart

**AI Assistant types** (see [mcp-assistant.md](mcp-assistant.md)):
- `AssistantConfig` — `{ enabled, baseUrl, apiKey, model }`; the OpenAI-compatible LLM endpoint the in-app agent uses
- `AssistantConfigPublic` — the API-exposed view; `apiKey` replaced by `hasApiKey: boolean` (the raw key never leaves the server)
- `assistant_user_message` / `assistant_reset` / `assistant_text` / `assistant_tool_call` / `assistant_tool_result` / `assistant_error` / `assistant_done` in `WSMessageKind` — the assistant request/stream protocol

**UI-control channel** (see [mcp-assistant.md](mcp-assistant.md)):
- `session_hello` / `ui_register` / `ui_action` in `WSMessageKind` — the channel that lets the in-app assistant and external MCP clients drive one editor tab. Outbound `session_hello` hands a client its `sessionId` on connect; inbound `ui_register` tags the session with its open `projectId`; outbound `ui_action` carries one UI-control action (`select_entity` / `open_panel` / `open_help` / `open_window` / `highlight_control`) to a single socket.

## `emotionDetection.ts` — Emotion detection maths

Pure, dependency-free maths of the Emotion Detection behavior, exported via the
`@vspark/shared/emotionDetection` subpath (registered like `blendshapeLimits`:
`package.json` exports, backend + frontend `tsconfig` paths, frontend `vite` +
`vitest` aliases, backend `bundle.mjs` alias — the last added in commit `6d7e8de8`). Types `EmotionDef`, `EmotionCapture`, `EmotionProfile`,
`EmotionProfileDoc`, `EmotionModel`, `EmotionFitReport`, `EmotionMeasurement`,
`EmotionHoldOptions` / `EmotionHoldState`; functions `fitEmotionModel`,
`emotionStrengths`, `unfamiliarityOf`, `emotionHoldStep`, `emotionOverrides`,
`normalizeEmotions`, `normalizeEmotionProfileDoc`, `defaultEmotions`,
`toFaceVector`. The `emotion_profile` document type is declared in `models/emotion.ts`. See [emotion-detection.md](emotion-detection.md). Released in
v0.18.0.

## `cameraEffects.ts` — Camera effect catalog

`CAMERA_EFFECT_KINDS: CameraEffectKind[]` — the single source of truth for the
post-processing effect catalog, exported via the `@vspark/shared/cameraEffects`
subpath (added to `package.json` exports, frontend `tsconfig` paths, and the
`vite.config` alias). Each `CameraEffectKind` is `{ kind, label, icon,
description, defaultConfig }`; `defaultConfig` is the canonical config shape
(the camera-effects route stores `config` as an opaque blob, so this catalog is
how a caller discovers valid keys). 19 `fx_`-prefixed kinds. Moved here from the
frontend store (then `editorStore`, since split into domain stores); the frontend
imports `CAMERA_EFFECT_KINDS` from `@vspark/shared/cameraEffects` directly. Consumed by the
frontend effect picker / PropertiesPanel and the backend MCP
`list_camera_effect_kinds` tool. See [camera-effects.md](camera-effects.md) and
[mcp-assistant.md](mcp-assistant.md).

## `schema.ts` — Zod validation schemas

Request body validation for all REST routes. All schemas are strict (no extra keys). Used in route handlers via `schema.parse(req.body)` (or `safeParse` + `z.prettifyError()` in newer handlers).

**Zod is on v4** (upgraded from 3.25). Validation error formatting uses `z.prettifyError(parsed.error)` instead of the raw `error.message`.

**Schemas double as OpenAPI components**. Every schema is tagged with `.openapi('Name')` via `@asteasolutions/zod-to-openapi`; the backend's `routes/openapi.ts` registers them in an `OpenAPIRegistry` and generates the `components.schemas` block at startup. Adding a new request schema means: (a) define + `.openapi('Name')` here, (b) register it in `routes/openapi.ts`'s `named` array. See [backend-api.md](backend-api.md#openapi-docs--routesopenapits).

**Registered OpenAPI schemas**:
`Error`, `EmptyOk`, `SceneNodeKind`, `CreateProject`, `UpdateProject`, `CreateScene`, `UpdateScene`, `CreateSceneNode`, `UpdateSceneNode`, `CreateAnimationClip`, `CreateAsset`, `CreateBehavior`, `UpdateBehavior` (renamed from `CreateNodeComponent`/`UpdateNodeComponent`), `LogicOwnerKind`, `CreateCameraEffect`, `UpdateCameraEffect`, `FireGraphEvent` (substrate fire schema; name kept), `ApiControllerAnimation`, `ApiControllerAnimationQueue`, `ApiControllerBlendshapes`.

## `signal.ts` — Signal graph type system

Declarations live in `signal/<domain>.ts` (table above).

### Core data types

**`Quaternion`**: Immutable unit quaternion with algebra methods: `multiply`, `invert`, `normalize`. All bone rotation values flow as Quaternions. Euler bridges `Quaternion.fromEuler(pitch, yaw, roll)` / `q.toEuler()` use the intrinsic ZYX convention (matching the `euler_to_quaternion` node; round-trip ~1e-14, collapses onto roll at the yaw=±90° gimbal singularity). See [animation.md](animation.md).

**`BoneRotations`**: `Map<string, Quaternion>` — bone name → rotation in source application's convention (Unity HumanBodyBones for VMC, etc.).

**`NormalizedPose`**: `Map<VRMBoneName, Quaternion>` — VRM-standard bone names. This is the canonical format after mapping. Mappers produce it; calibration and broadcast nodes consume it.

**`Blendshapes`**: `Map<string, number>` — expression name → weight [0, 1]. Both ARKit shapes and VRM expression names appear here depending on pipeline stage.

**`Event<T>`**: `{ payload: T, timestamp: number }` — push signal wrapper for event edges.

**`NodeDisplay.owners`** (optional `readonly LogicOwnerKind[]`) — which logic owners a graph holding this kind may have; absent = every owner (**Decided**, user 2026-12-29). **`logicKindAllowed(display, ownerKind)`** → `boolean` — whether a graph of that owner kind may hold a node with that display metadata (no metadata, e.g. an uninstalled plugin kind, fits every owner; no owner is exempt, behaviour graphs included). Used by the backend `checkNodeOwners` (logic and behaviour graph writes) and the frontend node palette; see [project-graphs.md](project-graphs.md). Replaced `logicKindRefusal` (`feature/logic-kind-owners`, 2026-12-29). `NodeDisplay.internal` hides a kind from the palette.

### VRM bone names

`VRM_BONE_NAMES`: array of 55 strings covering the full VRM humanoid skeleton — hips through all finger distal bones. These are the canonical keys for `NormalizedPose`.

A node's `boneAttachment` is one of these names, or `raw:<name>` for a non-humanoid bone of a non-VRM rig by its own name. The mapping of non-VRM rigs onto these names is a frontend heuristic (`packages/frontend/src/rig/humanoidRigMap.ts`), not shared code; see [scene-graph.md § Bone attachment](scene-graph.md#bone-attachment).

### Port system (Phase 2 — transport folded into the type)

The old `PortKind` / `PortDecl.kind` / `portsCompatible` machinery is **deleted**. Transport (event / value / list) is no longer a separate field — it is **derived from the resolved type**.

`SignalTypeMap` still maps leaf type names (`SignalTypeName`, e.g. `BoneRotations`, `NormalizedPose`, `Blendshapes`, `Float`, `Bool`, `String`, `InterceptorFrame`, `BlendshapeInterceptorFrame`, `Account`, `SpawnRef`, `Any`, `BehaviorConfig`) to runtime types. The `Any` and `BehaviorConfig` tags both map to the `unknown` wildcard.

The structural type AST and inference live in dedicated shared files:

- `signal_types.ts` — `ResolvedType` discriminated union (`primitive | record | event | list | unknown`). `transportOf(type)` derives transport (`event` → push, `list` → pull fan-in, else → pull). `isAssignable(source, target)` is structural width subtyping on records + `unknown` wildcard both directions + the `List<E>` accepts `E`-or-`List<E>` special case.
- `inference.ts` — `InferGraph`: `tryAddEdge` (forward propagation + transactional rollback), `removeEdge`, `setConfig`, `portsOf`.

Ports are now declared as **decorated members** on a `Node` subclass (`node.ts` + `node_decorators.ts`), not as static `PortDecl[]` arrays. See [signal-graph.md](signal-graph.md) for the decorator model and `inferPorts`. `getAllNodeKindMeta()` returns per-port `{ name, resolved, typeTag, transport }` plus a `dynamic` flag; the `@SignalNode({ label, description, tags, color })` decorator still attaches display metadata.

### GraphDescriptor

Static template for building a `SignalGraph`:

```ts
interface GraphDescriptor {
  label: string
  readonly?: boolean
  nodes: Array<{ id: string, kind: string, position: {x,y}, defaultConfig: any }>
  edges: Array<{ fromNodeId: string, fromPort: string, toNodeId: string, toPort: string }>
}
```

Edges no longer carry a `kind` — transport is inferred from the resolved port types at load time. Managers create these via factory functions and pass them to `SignalGraph.fromDescriptor()`, which replays the edges through `InferGraph.tryAddEdge`.
