# Spawn Manager

**Status: Implemented.** Spawned copies are runtime `spawn` documents (branch `bugfix/r2-spawn-docs`, 2026-12-22; merged into `dev` at `7bbe8fbe`). End conditions, the timeout and the Spawn Clip warning came in audit rounds 3 and 4 (merged into `dev` at `e90848d6`). They replaced the `/ws` broadcasts, which no tab had handled since `719e720b` (2026-10-04).

Lets a signal graph show a *copy* of a node or layer with one of its clips playing on it. The copy disappears when the clip ends, when its timeout runs out, when the clip is stopped, or when the project is switched off (see [Ending a spawn](#ending-a-spawn)). Nothing is written to SQLite. Designed for stream-overlay flows: a chat message spawns a flying billboard, plays a position-animation clip, and the copy goes away when the clip completes.

**Decided** (user, 2026-12-22, audit item P#2): one runtime `spawn` document per spawn, placed in the source's scene. The copy follows edits to its source; deleting the source ends the spawn. Renderers expand spawns into virtual nodes and layers through one hook; the tree and inspector don't see them. The clip runs against the copy. Children aren't copied.

**Decided** (user, 2026-12-22, audit round 2, P#2 stopping a spawn): stopping the source clip ends its copies, and switching a project off ends its copies; a spawn gets an optional timeout; a warning shows when the wired clip loops and no timeout is set, because looping clips aren't what spawn is meant for. **Decided** (user, 2026-12-23): the warning is a frontend check on the node card. It lives in `frontend/src/components/editor/signal/nodeWarnings.tsx`: a per-kind registry of warning hooks, rendered by `SignalNodeCard` only for kinds that register one. Spawn Clip warns when its clip (`clipId` as typed, or the last value received when wired) loops and no timeout is set; a wired timeout counts as set. The row has a `HelpButton` to `logic#spawn-clip`. A wired clip is known only after the node has received a value.

## The document

`spawn` (declared in `packages/shared/src/models/runtime.ts`, shape and helpers in `packages/shared/src/spawn.ts`, `@vspark/shared/spawn`):

```ts
{
  id: '__spawn:<uuid>',            // also the copy's id
  kind: 'scene_node' | 'compose_layer',
  source: '<entity id>',           // the clip's owner
  clip: '<track clip id>',         // the source's clip that runs on the copy
  sceneId: '<scene id>',           // scene root node, or compose scene layer
  overrides: { ... },              // laid over the source document
  startedAt: <ms>,                 // clock field
  endsAt: <ms> | null,             // clock field; min(clip end, timeout); null for a looping clip without a timeout
  loop?: boolean,                  // the clip loops on the copy; absent from older writers (then: endsAt == null)
  home?: '<peer id>',              // set when the source is another home's (a mounted scene's) content: the writing server
}
```

- **Channel:** `RUNTIME`: sent to late joiners, never acked (so never on an undo stack), never persisted. A server restart clears every spawn the server holds. A tab that stays open across the restart drops them too: spawns are the server's documents, so the server's snapshot after the reconnect is complete for them and the tab forgets what it lacks (the cache rule, see [mesh.md](mesh.md#caches-follow-their-subscriptions)). A collab mounting server does the same with the author's spawns when the author restarts (the author's snapshot is complete for the scene), and tells its own tabs (`DropMsg`), so they forget them too. Spawns the mounting server's own graphs made of mounted content are in its own home (below), so the author's restart doesn't touch them.
- **Containment:** a spawn of this server's own content is created under `{ rtype: kind, id: sceneId }`, so a collab grant on the scene carries the spawn to the mounting peer. A spawn of another home's content (a clip of a mounted scene) carries `home` = the writing server's peer id and hangs off that server's home instead (`models/parentFields.ts` looks at `home` first): a writer-tree patch, phase 6 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md), see [mesh.md](mesh.md#runtime-patches-in-the-writers-tree). `sceneId` and `source` still name the author's scene and node, so readers match the copy as before; the server's tabs get it through the `tabs:spawn` read grant rooted at its home. The containment index keys by id across rtypes, so a runtime override aimed at the copy (`targetId = spawn id`) hangs off the spawn document and, through it, the scene.
- **Overrides:** plain objects merge key by key, anything else replaces (`overlay` in `spawn.ts`). The copy is `{ ...overlay(source, overrides), id: spawn.id }`, so it follows every edit to the source while it lives.
  - Scene node: `hidden: false`, `parentId: null`, `boneAttachment: null`, and `components.transform` with the spatial fields (`x y z rx ry rz sx sy sz`) of the source's **world** pose (`spawn/worldTransform.ts`). The copy is detached so it stays visible when its template's parent is hidden. The world pose is baked in because scene-node transforms are local. Opacity and shadow flags on the transform follow the source.
  - Compose layer: `visible: true`. The copy keeps the source's parent and place in the stack (`orderKey`).
- **Transport:** the spawn itself. `spawnPlayback(spawn)` turns it into a `ClipPlaybackDoc` (playing from `startedAt`, speed 1, looping per `spawnLoops`: `loop`, or `endsAt == null` for a document without it) for the shared clip arithmetic (`playheadAt`). `loop` is separate from `endsAt` because a looping clip with a timeout has an end and still loops on the copy.
- **End:** `spawnEndsAt(startedAt, clip, timeout)` in `spawn.ts`: the earlier of the clip's end (none when it loops) and `startedAt + timeout`. Being a clock field, `endsAt` reaches late joiners on their own clock, so every tab drops the copy at the same moment. No `clip_playback` document is written for a spawn.
- **Children** of the source are not copied.

## Backend

`packages/backend/src/spawn/manager.ts` (`SpawnManager`, singleton `spawnManager`). `packages/backend/src/mesh/spawns.ts` opens the collection and grants this server's tabs read-only access.

`spawn(clipId, { timeout? })`:

1. Reads the clip from the `track_clip` collection; its `ownerNodeId` / `ownerLayerId` is the source.
2. Reads the source from its collection and works out its scene and overrides (above).
3. Registers the spawn id with `runtimeOverrideManager.registerTarget(id, sceneId)`, so `set_*_param` writes against the copy during the same event chain find a scene without a database row.
4. Writes the `spawn` document. `endsAt` is `spawnEndsAt(startedAt, clip, timeout)`; `loop` is the clip's.

The `spawn_clip` node has an optional `timeout` input (Float, seconds; editable inline on the card when unwired). Empty, 0, negative or non-numeric means no timeout, and the node then calls `spawn(clipId)` without one. It emits `spawned: Event<SpawnRef>` with `{ tmpNodeId, tmpClipId, kind }`. Both ids are the spawn's id: the clip that runs on the copy is its source's clip, and the spawn document is that run. Downstream `set_*_param`, `set_text` and `media_control` nodes can wire this event into their optional `spawnRef` input to address the copy for that fire (overriding `targetId`, and for `set_text` overriding `targetKind`). See [media.md](media.md).

### Ending a spawn

A spawn ends when its document is removed. The manager removes the spawns **it wrote** (a collab peer's spawns arrive in the same collection, and ending them is their author's job):

- at `endsAt` (the clip's end or the timeout): the manager's `sweep(now)` is registered with the clip lifecycle (`onSweep` in `track_clips/lifecycle.ts`), which runs it on every 250 ms sweep, after the finished clips have stopped;
- when its clip's transport is stopped, through `onClipStopped` in `track_clips/lifecycle.ts`. Every stop writes the clip's `clip_playback` document — the timeline's stop button (`commitStop`, a tab write), `POST /track-clips/:id/stop`, and MCP's `control_track_clip` (which calls that route) — so the lifecycle taps that collection rather than each caller. The tap is re-checked on every `onClipStopped` call and every sweep, so it follows the collection if the mesh is rebuilt or did not exist yet when the manager registered. A stop ends the clip's spawns even when the source's own transport was not playing. No signal node stops a clip today (`start_clip` / `track_clip_trigger` only start one);
  - a write of `stopped` that is the clip **running to its end** is not a stop: the sweep's own finish stops are marked as such, and a tab's finish stop is recognised by `isFinishStop` (the previous transport was playing, not looping, and its playhead is within 0.25 s of the duration). Every tab running the evaluator writes `stopped` when it sees the end, and the sweep does too, so one finish usually arrives as several writes; a `stopped` write with no playing transport before it, within 2 s (`FINISH_ECHO_S`) of the clip's last finish, is taken as one of those repeats. A stop after that window ends the spawns, so stopping an idle clip still works; a stop of an idle clip inside the window is ignored (a known gap of the time-window rule, chosen by Claude, 2026-12-23, not decided by the user). So a spawn fired while the source's own run was playing keeps its own end. Pausing doesn't end spawns. (Inferred by Claude, 2026-12-23: the decision says "stopping"; finishing and pausing were read as not stopping.)
- when its project is switched off: `reconcileProjectClips(projectId, false)` reports every clip of the project to `onClipStopped`, playing or not;
- on `stop(spawnId)`. Nothing in the app calls it;
- when its source, the source's scene, or its clip is removed: the manager taps `onCommitted` on the `scene_node`, `compose_layer` and `track_clip` collections. A spawn whose clip is gone could never finish, and tabs would draw it unanimated. Since mesh 0.4 a removed scene takes the spawns below it along by itself; the tap is still needed for the clip, and for copies that hang off our home.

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

A spawn the author makes of its own content hangs off its source's scene, so the author's collab grant on the scene delivers the spawn document to the mounting peer, and from there to that peer's tabs. The mounting peer already holds the source and the clip, so it draws the same copy.

A spawn the mounting server's graphs make of mounted content (**Decided**, user, 2026-12-23: runtime state about another home's documents lives in the writer's tree) carries `home` = the mounting server and hangs off its home (`SpawnManager.spawn` sets `home` when `peer.decider.isSelf(kind, sceneId)` is false; *inferred*). The mounting server decides and keeps it: the author restarting doesn't end it, and the mounting server restarting does. Its tabs draw the copy; the author, its tabs and other mounters don't hold it and don't draw it (open question Q1 in the plan). The overrides and `media_playback` written on the copy hang off the spawn id, so they follow it into the writer's tree, and the mounting server (not the author) runs the copy's media lanes. The spawn ends through the existing end hooks when its source, scene or clip leaves the mounting server's replica, including a forget (`dropped: true`) when the last mount goes, the share is withdrawn or access is lost. The `/ws` relay that used to carry spawns (`COLLAB_RELAY_KINDS`, `relayCollabRuntime`, `applyCollabRuntime`, `WSSync.setCollabRelay`, and the `runtime_control` collection in `mesh/streams.ts`) is gone. The `runtime_control` type stays declared in `models.ts` so an older peer's relays are accepted and ignored, following the precedent of `media_control`.

## Help

`help/content/{en,de}/logic.md` `{#spawn-clip}` ("Spawning copies" / „Kopien erzeugen“): what Spawn Clip does, the timeout, the end conditions, and the advice to set a timeout on a looping clip. The warning row on the Spawn Clip card links to it.

## Cross-references

- [track-clips.md](track-clips.md) — the lifecycle sweep (`onSweep`), the derived-playhead arithmetic a spawn's run uses.
- [runtime-overrides.md](runtime-overrides.md) — `set_*_param` writes against a copy; `registerTarget`.
- [signal-graph.md](signal-graph.md) — `spawn_clip` is the producer node; `SpawnRef` is the named type carrying the spawn id out to downstream consumers.
- [scene-graph.md](scene-graph.md) / [compose.md](compose.md) — copies are drawn by the same renderers as documents.
- [mesh.md](mesh.md) — the `RUNTIME` channel, where documents sit.

## Files

- `packages/shared/src/spawn.ts` — `SpawnDoc`, `isSpawnId`, `overlay`, `spawnedCopy`, `spawnEndsAt`, `spawnLoops`, `spawnPlayback`, `retargetToSpawn`, `withSpawnedCopies`
- `packages/shared/src/models/runtime.ts` — the `spawn` declaration
- `packages/backend/src/spawn/manager.ts`, `packages/backend/src/spawn/worldTransform.ts`
- `packages/backend/src/mesh/spawns.ts` — the collection and the tab grant
- `packages/backend/src/signal/nodes/spawn_clip.ts`
- `packages/backend/src/track_clips/lifecycle.ts` — `onSweep`, `onClipStopped`, `isFinishStop`
- `packages/backend/src/track_clips/mediaEvents.ts` — spawned clips' event lanes
- `packages/frontend/src/mesh/spawns.ts` — `useWithSpawns`, `withSpawnsNow`
- `packages/shared/src/signal/ports.ts` — `SpawnRef` in `SignalTypeMap`; `signal/nodeClass.ts` — colour entry in `SIGNAL_TYPE_COLORS`

## Out of scope

- Persisting copies beyond their lifetime.
- Spawning arbitrary entities from scratch: only copy-from-clip-owner is supported.
- Cross-graph events / pub-sub: each graph remains isolated.
