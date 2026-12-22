# Spawn Manager

**Status: Implemented.** Spawned copies are runtime `spawn` documents (branch `bugfix/r2-spawn-docs`, 2026-12-22). They replaced the `/ws` broadcasts, which no tab had handled since `719e720b` (2026-10-04).

Lets a signal graph show a *copy* of a node or layer with one of its clips playing on it. The copy disappears when the clip ends. Nothing is written to SQLite. Designed for stream-overlay flows: a chat message spawns a flying billboard, plays a position-animation clip, and the copy goes away when the clip completes.

**Decided** (user, 2026-12-22, audit item P#2): one runtime `spawn` document per spawn, placed in the source's scene. The copy follows edits to its source; deleting the source ends the spawn. Renderers expand spawns into virtual nodes and layers through one hook; the tree and inspector don't see them. The clip runs against the copy. Children aren't copied.

## The document

`spawn` (declared in `packages/shared/src/models.ts`, shape and helpers in `packages/shared/src/spawn.ts`, `@vspark/shared/spawn`):

```ts
{
  id: '__spawn:<uuid>',            // also the copy's id
  kind: 'scene_node' | 'compose_layer',
  source: '<entity id>',           // the clip's owner
  clip: '<track clip id>',         // the source's clip that runs on the copy
  sceneId: '<scene id>',           // scene root node, or compose scene layer
  overrides: { ... },              // laid over the source document
  startedAt: <ms>,                 // clock field
  endsAt: <ms> | null,             // clock field; null for a looping clip
}
```

- **Channel:** `runtime`: retained, stamped, never acked (so never on an undo stack), never persisted. A server restart clears every spawn the server holds. It does not clear them in a tab (or a collab mounting peer) that stays open across the restart: a resubscribe snapshot adds and tombstones documents but never drops one that is simply missing from it, so such a tab keeps drawing the spawns it held. Non-looping ones disappear at `endsAt` (the frontend skips ended spawns); a looping one stays until the tab reloads. The same applies to every runtime-channel document (e.g. `runtime_override`). Not yet addressed.
- **Containment:** `parent` is `{ rtype: kind, id: sceneId }`, so a collab grant on the scene carries the spawn to the mounting peer. The containment index keys by id across rtypes, so a runtime override aimed at the copy (`targetId = spawn id`) hangs off the spawn document and, through it, the scene.
- **Overrides:** plain objects merge key by key, anything else replaces (`overlay` in `spawn.ts`). The copy is `{ ...overlay(source, overrides), id: spawn.id }`, so it follows every edit to the source while it lives.
  - Scene node: `hidden: false`, `parentId: null`, `boneAttachment: null`, and `components.transform` with the spatial fields (`x y z rx ry rz sx sy sz`) of the source's **world** pose (`spawn/worldTransform.ts`). The copy is detached so it stays visible when its template's parent is hidden. The world pose is baked in because scene-node transforms are local. Opacity and shadow flags on the transform follow the source.
  - Compose layer: `visible: true`. The copy keeps the source's parent and place in the stack (`orderKey`).
- **Transport:** the spawn itself. `spawnPlayback(spawn)` turns it into a `ClipPlaybackDoc` (playing from `startedAt`, speed 1, looping when `endsAt` is null) for the shared clip arithmetic (`playheadAt`). No `clip_playback` document is written for a spawn.
- **Children** of the source are not copied.

## Backend

`packages/backend/src/spawn/manager.ts` (`SpawnManager`, singleton `spawnManager`). `packages/backend/src/mesh/spawns.ts` opens the collection and grants this server's tabs read-only access.

`spawn(clipId)`:

1. Reads the clip from the `track_clip` collection; its `ownerNodeId` / `ownerLayerId` is the source.
2. Reads the source from its collection and works out its scene and overrides (above).
3. Registers the spawn id with `runtimeOverrideManager.registerTarget(id, sceneId)`, so `set_*_param` writes against the copy during the same event chain find a scene without a database row.
4. Writes the `spawn` document. `endsAt` is `startedAt + duration × 1000`, or null when the clip loops.

The `spawn_clip` node emits `spawned: Event<SpawnRef>` with `{ tmpNodeId, tmpClipId, kind }`. Both ids are the spawn's id: the clip that runs on the copy is its source's clip, and the spawn document is that run. Downstream `set_*_param`, `set_text` and `media_control` nodes can wire this event into their optional `spawnRef` input to address the copy for that fire (overriding `targetId`, and for `set_text` overriding `targetKind`). See [media.md](media.md).

### Ending a spawn

A spawn ends when its document is removed. The manager removes the spawns **it wrote** (a collab peer's spawns arrive in the same collection, and ending them is their author's job):

- at `endsAt`: the manager's `sweep(now)` is registered with the clip lifecycle (`onSweep` in `track_clips/lifecycle.ts`), which runs it on every 250 ms sweep, after the finished clips have stopped;
- on `stop(spawnId)`. Nothing in the app calls it yet, so a looping clip's spawn ends only through the other conditions here. Switching a project off (`reconcileProjectClips`) does not end its spawns;
- when its source, the source's scene, or its clip is removed: the manager taps `onCommitted` on the `scene_node`, `compose_layer` and `track_clip` collections. A spawn whose clip is gone could never finish, and tabs would draw it unanimated. `peer.removeTree` skips runtime documents, so it would not remove them on its own.

Ending a spawn also clears the runtime overrides on the copy (`runtimeOverrideManager.clearAllForTarget`).

### Clip event markers

`track_clips/mediaEvents.ts` runs a spawn's clip event lane like any playing clip's, with the spawn as its transport. A marker aimed at the source fires at the copy (`retargetToSpawn`); markers aimed at other entities fire there. A spawn's media playback therefore lands in a `media_playback` document keyed by the spawn id. Media playback documents are not persisted for spawns, because no row exists for them.

## Frontend

`packages/frontend/src/mesh/spawns.ts`:

- `useWithSpawns(kind, docs)` returns `docs` plus the copies of the spawns of `kind` whose source is in `docs`, skipping spawns past `endsAt`. While there is nothing to add it returns `docs` itself.
- `withSpawnsNow(kind, docs)` is the imperative form, for frame loops.

Users:

- `SceneNodes` (`components/editor/Viewport.tsx`): the editor viewport, every `CameraCanvas` (compose `camera_view` layers) and the single-camera viewer. `SceneInstanceContent` too, so a `scene_instance` shows the copies spawned in its source scene.
- `SceneDefaultLights` (`components/defaultLights.tsx`): a spawned copy of a light counts as the scene's light, so a scene whose only light is a hidden template doesn't get the default lights on top of the copy.
- `ComposeLayerStack`: the editor's compose view, the compose viewer, and included scenes. A copy is added only to the stack that holds its source.
- `AudioPage`, so a copy's media plays on the audio page.
- `useTrackClipEvaluator`: each spawn whose clip exists runs that clip with `spawnPlayback(spawn)`. Lanes aimed at the source drive the copy, and the relative-mode base is read from the copy. A spawn's run is never written back as a stopped clip; the server ends it.

The scene tree, the inspector and every write path read the plain lists (`useSceneNodes`, `useComposeLayers`, `sceneNodesNow`, …) and never see copies. Compose picking hit-tests the plain layer list. 3D picking (`pickNodes` / `pickBoneUnderRay` in `ComposeSceneInteractions.tsx`) skips registered groups with a spawn id (`isSpawnId`).

## Collab

A spawn hangs off its source's scene, so the author's collab grant on the scene delivers the spawn document to the mounting peer, and from there to that peer's tabs. The mounting peer already holds the source and the clip, so it draws the same copy. The `/ws` relay that used to carry spawns (`COLLAB_RELAY_KINDS`, `relayCollabRuntime`, `applyCollabRuntime`, `WSSync.setCollabRelay`, and the `runtime_control` collection in `mesh/streams.ts`) is gone. The `runtime_control` type stays declared in `models.ts` so an older peer's relays are accepted and ignored, following the precedent of `media_control`.

## Cross-references

- [track-clips.md](track-clips.md) — the lifecycle sweep (`onSweep`), the derived-playhead arithmetic a spawn's run uses.
- [runtime-overrides.md](runtime-overrides.md) — `set_*_param` writes against a copy; `registerTarget`.
- [signal-graph.md](signal-graph.md) — `spawn_clip` is the producer node; `SpawnRef` is the named type carrying the spawn id out to downstream consumers.
- [scene-graph.md](scene-graph.md) / [compose.md](compose.md) — copies are drawn by the same renderers as documents.
- [mesh.md](mesh.md) — the `runtime` channel, containment.

## Files

- `packages/shared/src/spawn.ts` — `SpawnDoc`, `isSpawnId`, `overlay`, `spawnedCopy`, `spawnPlayback`, `retargetToSpawn`, `withSpawnedCopies`
- `packages/shared/src/models.ts` — the `spawn` declaration
- `packages/backend/src/spawn/manager.ts`, `packages/backend/src/spawn/worldTransform.ts`
- `packages/backend/src/mesh/spawns.ts` — the collection and the tab grant
- `packages/backend/src/signal/nodes/spawn_clip.ts`
- `packages/backend/src/track_clips/lifecycle.ts` — `onSweep`
- `packages/backend/src/track_clips/mediaEvents.ts` — spawned clips' event lanes
- `packages/frontend/src/mesh/spawns.ts` — `useWithSpawns`, `withSpawnsNow`
- `packages/shared/src/signal.ts` — `SpawnRef` in `SignalTypeMap`, colour entry in `SIGNAL_TYPE_COLORS`

## Out of scope

- Persisting copies beyond their lifetime.
- Spawning arbitrary entities from scratch: only copy-from-clip-owner is supported.
- Cross-graph events / pub-sub: each graph remains isolated.
