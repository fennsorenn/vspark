# Media (Video & Audio)

First-class **video** and **audio** in vspark: a 3D `video` scene-node kind, an
`audio` scene-node kind, the `video` / `audio` compose layers, **shared media
playback** (one `media_playback` document per entity that every player follows),
the `media_control` signal node, and a track-clip **event/marker lane** for
timed triggers.

**Status: Implemented** (including [media one-shots](#media-one-shots) and
[shared media playback](#shared-media-playback), workstream D of
[plans/setup-session-fixes.md](../plans/setup-session-fixes.md)).

Media playback does not live in the paramPath registry
([paramPaths.md](paramPaths.md), scalar-state-only) and is not carried by the
runtime-override or track-clip *scalar* lanes. Commands (play / pause / stop /
restart / seek / volume / mute) update a per-entity playback document instead.
Continuous *spatial* transform of a video plane / positional audio source still
flows through `components.transform` and `useTransformWithOverride`, so
clips/overrides animate position for free.

## Shared media playback

Every video/audio entity (a scene node's video or audio, a compose layer's video
or audio) has at most one **playback document**. Each player derives its
position from the document and its own clock, so every viewer, the editor
preview and late-loading OBS sources play the same frame. Before this, media
commands were fire-and-forget `media_control` events each tab applied at its
own moment, lost for clients that joined later.

**Decided** (user, 2026-12-11; plan D1–D4):

- Playback state is persisted in SQLite, like `clip_playback` (D1).
- Only the backend writes playback state for clip event lanes (it fires the
  clips' media events); tabs only follow (D2). As implemented, the backend is
  the only writer of all playback documents (tabs hold read / delete rights).
- Autoplay media anchors to the moment its entity became visible, written once
  by the backend and again after hide/show (D3).
- The backend's clock is the reference: `startEpoch` is written in backend time
  and the mesh's per-link clock translation maps it to each peer (D4; see
  [mesh.md § Clock fields](mesh.md#clock-fields)).

D3's OBS anchor and D5 shipped with the audio output (workstream I step 2):
with an OBS connection, autoplay anchors to the moment OBS switched to a scene
showing the entity, and the audio output plays on-air media. See
[audio-output.md](audio-output.md).

### Shared module — `packages/shared/src/mediaPlayback.ts` (`@vspark/shared/mediaPlayback`)

The arithmetic lives here once, for the backend (writer) and the players
(followers), like `clipPlayback.ts`.

- `MediaPlaybackDoc { id, targetKind, targetId, state: 'playing'|'paused'|'stopped', startEpoch, pausedAtT, sourceAssetId, volume, muted, origin: 'command'|'autoplay' }`.
  `startEpoch` is wall-clock ms at which position 0 played; `sourceAssetId` is a
  swapped-in collection video (see [Media one-shots](#play-a-collection-video-on-an-existing-video-entity));
  `volume` / `muted` are null when the entity's own setting applies.
- `mediaPlaybackDocId(targetId)` → `mp:<targetId>`: derived, not minted, so two
  writers starting one entity race on one document.
- `emptyMediaPlayback`, `mediaPositionAt`, `applyMediaCommand(cur, cmd, now)`
  (pure; returns `cur` itself when nothing changes so callers skip the write),
  `autoplayFrom(cur, now)`.
- `mediaTargetAt(doc, now, duration, loop)` → `{t, playing, ended, stopped}` or
  null without a document (the player holds its first frame). A swapped-in
  video never loops.
- `driftCorrection(current, target, duration, loop)` → seek above
  `MEDIA_SEEK_THRESHOLD` (0.1 s), normal rate below `MEDIA_DRIFT_DEADBAND`
  (0.02 s), otherwise a `playbackRate` nudge of at most ±`MEDIA_MAX_NUDGE`
  (0.05). Looping drift is measured the short way round.

### Mesh model + persistence

- `media_playback` in `@vspark/shared/models`: parented to its target
  (`scopedTo('targetKind', 'targetId')`, so it is removed with the target),
  `clockFields: ['startEpoch']`, retained.
- Backend collection (`backend/src/mesh/index.ts`): tabs read and delete only
  (`TAB_READ_DELETE`), table `media_playback` (migration `054_media_playback`),
  persisted only for entities stored in `scene_nodes` / `compose_layers`; a
  spawned instance's playback stays in memory. Row mapping in
  `backend/src/sync/resources.ts`.
- *(Historical: `media_control` stayed declared in the shared models, unused,
  for older collab peers; it was removed with the mesh compatibility check —
  peers on different models versions no longer link, see
  [mesh.md](mesh.md#compatibility-check-version-message).)*

### Writers (backend only)

- **Commands** — `media_control/manager.ts`: `MediaControlManager.dispatch(targetKind, targetId, command, now = Date.now())`
  applies `applyMediaCommand` and writes via `putMediaPlayback` (never
  undoable — playback is a view action, like clip transport). No-op without a
  target, before the mesh is up, or when nothing changes. Callers: the
  `media_control` graph node, clip event lanes, plugins.
- **Clip event lanes** — `track_clips/mediaEvents.ts`: `tickMediaEvents` runs
  every 50 ms (`startMediaEvents`, started in `index.ts`) and also from the
  finished-clip sweep (`lifecycle.ts`) so markers before a clip's end still
  fire. Crossings are computed in the clip's raw (unwrapped) time, so a looping
  clip's n-th pass is `marker + n × duration`; each command is dispatched
  stamped with the moment its marker was crossed, so the media is in phase with
  the clip however late the tick runs.
- **Autoplay anchor** — `media_control/autoplay.ts` (`startAutoplayAnchor`):
  an autoplay video starts when shown (its own flag or a graph `visible`
  override, and every parent's), restarts each time it is shown again, and when
  its source or autoplay setting changes. Audio is not hidden by visibility, so
  autoplay audio starts when it appears. An existing document is left alone at
  boot, so a looping video carries on in phase across a restart. Only entities
  of the server's own, active projects: a collaborator's server anchors its own
  ([projects.md](projects.md)).
  With an OBS connection, a compose layer counts as shown only while its
  compose scene is on air (`obs/onAir.ts`), so an autoplay video starts when OBS
  switches to its scene (D3). See [audio-output.md § On air](audio-output.md#on-air--packagesbackendsrcobsonairts).

### Followers (frontend) — `components/editor/mediaFollower.ts`

- `useMediaPlayback(targetId)` reads the entity's document live.
- `useMediaFollower(ref, playback, loop, src)` runs `followStep` every
  `FOLLOW_INTERVAL_MS` (100 ms) on an `HTMLMediaElement`: seek when far,
  nudge `playbackRate` when close; returns `{stopped, ended}`. Used by the
  compose `VideoLayer` / `AudioLayer` (`ComposeLayerStack.tsx`) and the 3D
  `VideoNode` (`Viewport.tsx`).
- The 3D `AudioNode` (WebAudio, no seekable position) follows the same target
  with its own loop: it records where it started the buffer on the audio
  clock and restarts from the target when off.
- Players never write the document. The old per-tab `mediaRegistry` /
  `MediaHandle` / `dispatchMediaCommand` and `mediaCommands` are removed.

### Signal node — `media_control`

`packages/backend/src/signal/nodes/media_control.ts`, registered in
`signal/registry.ts`. Class-instance/decorator node (tags `['media', 'output']`,
colour `#7a3a6a`):

- `@valueIn('target', 'SceneEntity')`, `@valueIn('t', 'Float')`,
  `@valueIn('volume', 'Float')`, `@valueIn('action', 'String')` (falls back to
  `config.action`), `@valueIn('assetId', 'String')` (falls back to
  `config.assetId`; forwarded only on `play` / `restart` — see
  [Media one-shots](#media-one-shots)).
- `@eventIn('fire', 'Trigger')` → `mediaControlManager.dispatch` with
  `config.action` (default `play`). Target id resolves from the wired `target`
  input, else `config.targetId`; `config.targetKind` (default `scene_node`)
  becomes the document's `targetKind` (parent and persistence check).
- `@eventIn('spawnRef', 'SpawnRef')` → a `SpawnRef` event from `spawn_clip` retargets
  the command to the spawned instance (`ref.tmpNodeId`) for that fire, mirroring the
  `set_*_param` spawnRef pattern. See [spawn.md](spawn.md).

Ports are static (no dynamic ports), so no `infer_nodes.ts` entry is needed.

### Shared types — `packages/shared/src/types/media.ts`

- `MediaTargetKind = 'scene_node' | 'compose_layer'`.
- `MediaAction = 'play' | 'pause' | 'stop' | 'restart' | 'seek' | 'setVolume' | 'mute' | 'unmute'`.
- `MediaCommand = { action: MediaAction; t?: number; volume?: number; assetId?: string }`
  (`t` only for `seek`, `volume` only for `setVolume`, `assetId` only for `play` /
  `restart`).
- `MediaControlMessage = { targetKind, targetId, command }` — the shape of the
  retired `media_control` document.

### Tests

- `packages/shared/test/mediaPlayback.test.ts` — playhead maths, commands, drift correction
- `packages/frontend/test/mediaFollower.test.ts` — `followStep`
- `packages/backend/test/media.playback.test.ts` — backend writers
- `e2e/tests/media-sync.spec.ts` — two viewers opened apart play the same video frame

## Media one-shots

**Status: Implemented** (on `feature/media-oneshots`, based on
`feature/actions`). Two additions next to the media commands: playing a
sound with no entity in the scene, and playing an arbitrary collection video on
an existing video node / layer, temporarily.

### Play a sound without an entity — the `sound_cue` model

- **Shared:** `SoundCue = { id, projectId, sceneId?, action?, assetId?, audio?, volume?, cueId }`
  (`packages/shared/src/types/media.ts`). `id` is `sc:<projectId>` (`soundCueId`; or `<sceneId>:sound`
  for a [collaborator copy](#sound-cues-for-collaborators), which never reaches
  a tab); `volume` is 0..1
  (default 1); `cueId` is fresh per cue so the same sound twice is still a
  change. The sound is a collection asset (`assetId`) or generated audio held
  on the mesh as a blob (`audio: BlobRefValue`, see
  [Generated audio](#generated-audio-plugin-generated-sound)).
  `action` defaults to `play`; `action: 'stop'` stops the earlier cue named by
  `cueId` in every tab still playing it. Mesh model `sound_cue` (`packages/shared/src/models/runtime.ts`): channel
  `control` (unretained), listed in `TAB_MODELS`. A project cue hangs off the `project`
  document (`inProject()`); a cue with `sceneId` is parented to that scene
  (`scene_node`).
- **Backend:** `mesh/runtime.ts` registers the `sound_cue` collection with the
  same tab read grant as the other runtime collections, exposed as
  `soundCueCollection()` (null before the mesh is up).
  `MediaControlManager.playSound(projectId, assetId, volume?)` publishes one
  document per project (key = `soundCueId(projectId)`, i.e. `sc:<projectId>`, so cues stay in order) with a fresh
  `cueId`; volume is clamped to 0..1, and an empty project or asset is a no-op.
  Being on the unretained `control` channel, a tab that connects later does not
  replay an old cue, and nothing reaches SQLite.
- **Signal node `play_sound`** (`signal/nodes/play_sound.ts`, label "Play
  Sound", tags `['output']`): `@eventIn('fire')`, `@valueIn('assetId',
  'String')`, `@valueIn('volume', 'Float')`, each falling back to config when
  unwired. The project comes from the `_projectId` config field that
  `LogicManager` injects; without it (or without an asset) the fire does nothing.
- **Frontend:** `mesh/soundCues.ts` — `useSoundCues(projectId, audible)` observes
  `sound_cue`, ignores removals and cues whose `projectId` is not this project
  (collaborators' sounds arrive as cues of this project, see
  [Sound cues for collaborators](#sound-cues-for-collaborators)), and hands each
  cue to `applySoundCue(cue, audible, fetchBlob)`: a `stop` cue stops the cue it
  names (whether or not the tab is audible); otherwise, while `audible`, it plays
  the asset (URL looked up in the editor store's `assets`; unknown asset →
  silent) or, without an `assetId`, the cue's `audio` blob — fetched with
  `peer.blobs.fetch`, played from an object URL that is revoked on end / stop
  — on a one-off `new Audio()` element at the cue's volume. A `stop` that
  arrives before the blob's bytes cancels the play.
  Playing elements are kept in a per-tab map by `cueId` until `ended` / `error`,
  so `stopSoundCue` can find them. Autoplay rejections are
  swallowed. Mounted in `ViewerPage` (audible only when the project's audio route gives
  that page the cues — see [audio-output.md](audio-output.md)) and `Editor`
  (audible only with `editorAudioPreviewEnabled`). The page's output device
  (`setSinkId`) applies to these elements too.
- The sound is **not positional**: a plain `HTMLAudioElement`, outside the
  three.js `AudioListener` graph.

### Generated audio (plugin-generated sound)

**Status: Implemented** (host hook 2026-12-07, commit `bcb4c418`; moved onto mesh
blobs in commit `3ce7beec`; released in vspark v0.17.0; for the TTS plugin —
[plans/tts-plugin.md](../plans/tts-plugin.md)).

- `MediaControlManager.playAudio(projectId, data, mime, volume?)` hashes the bytes
  (`node:crypto` sha256), puts them in the backend peer's mesh blob store
  (`meshBlobs().putHashed`, `mesh/runtime.ts`; TTL 10 min
  `GENERATED_AUDIO_TTL_MS`) and publishes a `sound_cue` whose `audio` is the
  `BlobRef` and a fresh `cueId` (returned; null before the mesh is up). It throws
  on empty data, more than 50 MB (`GENERATED_AUDIO_MAX_BYTES`) or a non-`audio/*`
  MIME. `stopCue(projectId, cueId)` publishes a `stop` cue.
- Tabs fetch the bytes over the mesh (see [mesh.md](mesh.md#blobs)): the cue is a
  `control` message, so the recipient may fetch the blob for 10 minutes.
- *Historical:* until `3ce7beec` the bytes sat in `media_control/transient.ts`
  (`TransientAudioStore`) and were served by `GET /api/media/transient/:id`; both
  are removed (principle 7 in [mesh.md](mesh.md#7-the-mesh-is-the-only-clientserver-channel)).
- Plugins reach this through `ctx.media.play` / `stop` — see
  [plugins.md](plugins.md#backend-host-packagesbackendsrcplugins); unchanged for
  plugins.
- Verified (booted stack with the TTS plugin): a real Chromium viewer tab played a
  TTS cue from a `blob:` URL with no HTTP audio request; warm trigger→play 317 ms.
  Tests: `packages/backend/test/media.generatedAudio.test.ts`,
  `packages/frontend/test/mediaOneshots.test.ts`.

### Sound cues for collaborators

**Status: Implemented** (commits `f446fb08`, `a7514a5c`; released in vspark
v0.17.0). **Decided (user, 2026-12-07):** per collab link, off by default.

- `collab_scenes.share_sounds` (migration 050) on the author's link rows;
  `setCollabShareSounds` / `soundSharedLinks` / `mountedProjectOf` in
  `multiplayer/collabScene.ts`.
- REST `PUT /api/connections/collab/:sceneId/peers/:peerId/sounds {on}`;
  `GET /connections/shares` returns `soundsFor` per scene share. The Connections
  window's "Shared by you" list has a per-grantee checkbox
  (`vs-collab-share-sounds`) with a `HelpButton` → `multiplayer#shared-sounds`.
  Collab links are not mesh documents yet, so this rides REST like the other
  collab endpoints — a mesh-sole-channel gap (see
  [plans/mesh-sole-channel.md](../plans/mesh-sole-channel.md) W1), not a decision.
- **Author:** `MediaControlManager` (`toCollaborators`) writes, for every link
  with the switch on, a copy of each cue **addressed to that link's peer**
  (`set(..., { channel: 'control', to: peerId })`): id `<sceneId>:sound`,
  `sceneId` set, parented to the scene so the scene's collab grant lets it
  through egress. An addressed write is not applied locally and is delivered
  only to the addressee, so another peer mounting the same scene with the switch
  off gets nothing (and, never sent the blob reference, cannot fetch the
  audio). Asset sounds go as blobs in the copy (`assetBlob` reads the file; the
  mounting peer lacks the asset); a missing file skips the copy. Stops are
  copied too.
- **Mounting server:** `relayCollaboratorCues` (`mesh/runtime.ts`, wired in
  `initBackendMesh`) turns a copy from another peer into an ordinary cue of the
  project it mounted that scene into from that author (`mountedProjectOf`;
  none → dropped): id and `projectId` = that project, `sceneId` removed. It is
  rewritten rather than passed on, because a write under the shared scene would
  go back to the author (who granted the mounting peer writes there) and on to
  every other peer mounting the scene. Its tabs then fetch the audio through
  their server (pull-through).
- History: the first version (`f446fb08`) wrote one unaddressed copy per scene,
  which reached every peer mounting the scene, switched on or not; fixed in
  `a7514a5c`.
- Relies on the mesh fix that indexes unstored documents by the parent they carry
  (the `@fennsorenn/mesh` design doc, [Reads](https://github.com/fennsorenn/mesh/blob/feature/vspark-redesign/dev-notes/modules/mesh.md#reads-synchronous-local-replica)).
- Tests: `packages/backend/test/media.collabSounds.test.ts`,
  `packages/backend/test/mesh.soundCueCollab.test.ts` (author → mounting server B
  with the switch on → B's tab, with pull-through; server C mounting the same
  scene with it off gets nothing and is refused the blob),
  `packages/frontend/test/mediaOneshots.test.ts`.
  Not covered by e2e: the Connections window checkbox (the e2e harness runs with
  multiplayer disabled). Not verified: two real servers with a real collab mount
  playing a cue.

### Play a collection video on an existing video entity

- `MediaCommand.assetId` (only meaningful on `play` / `restart`). The
  `media_control` node forwards its `assetId` input (config fallback) only for
  those two actions.
- The command sets `sourceAssetId` on the entity's playback document
  (`applyMediaCommand`); a `stop`, or a `play` from stopped without `assetId`,
  clears it. Each player resolves the asset's URL from the editor store's
  `assets` and plays it instead of the entity's own source (`swapUrl` in
  `Viewport.tsx` `VideoNode` and `ComposeLayerStack.tsx` `VideoLayer`):
  - the swapped video plays from the start, once (`mediaTargetAt` never loops
    it), then the entity's own `onEnd` applies (`hide` hides it; otherwise it
    stays on the last frame);
  - `restart` while swapped restarts the swapped video (it keeps
    `sourceAssetId`);
  - the entity's saved settings are unchanged and its configured video returns
    after a `stop`. The swap itself is part of the persisted playback document.
- Audio players ignore `sourceAssetId` (only the video players swap), so an
  `assetId` on an audio entity acts as the plain action — inferred from the
  code, not separately specified.

### Exposure as Action responses

`play_sound` and `play_video` response types — see [actions.md](actions.md)
(Hotkey kind). The help page section is `actions#media` ("Sounds and videos",
EN + DE).

**Decided** (user, 2026-11-08):

- Sound is a one-shot command, not a temporary audio entity.
- The video swap is temporary and not saved.
- Both features are available as Logic nodes and as Action responses.

## Video — 3D scene node (`video` kind)

`Viewport.tsx` `VideoNode`. A flat-mounted plane textured with a live `<video>` via
`THREE.VideoTexture`, mirroring `billboard` facing / backface / size. Like billboards
it is **flat-mounted** (rendered at the top level, not nested in the React tree by
`parentId`), so reparenting doesn't remount the element and restart playback.

`components.video` config: `assetId`/`sourceUrl`, `facing` (`screen`|`world`),
`backface` (`none`|`mirror`), `width`/`height`/`alpha`, and playback:
`autoplay`, `loop`, `onEnd` (`'freeze'` last frame | `'hide'`), `muted`, `volume`.
The element follows the node's playback document (`useMediaFollower`). Registered in
`createKinds.ts` (`NODE_KIND_DEFS` + `createSceneNode`), `SceneGraph` `KIND_ICONS`,
and a Video block in `PropertiesPanel`. A spawned (`spawn_clip`) video with
`autoplay:true` auto-starts when it appears — "autostart when spawned". Since autoplay
moved to the backend anchor (`media_control/autoplay.ts`) this is not re-checked for
spawned instances.

## Video — 2D compose layer (`video` kind)

Finished (was a hardcoded autoplay/muted/loop `<video>`). `ComposeLayerStack.tsx`
now has a config-driven `VideoLayer` with the same playback fields, surfaced in
`ComposeLayerProperties.tsx` (Playback controls). It follows the layer's playback
document (`useMediaFollower`). See [compose.md](compose.md).

The render `mode` (`'editor' | 'viewer'`) is threaded through
`ComposeLayerStack` → `LayerView` → `LayerContent` → `SceneIncludeLayer` so video
audio honours the audibility gate (muted in the editor unless preview is enabled;
audible in the viewer, subject to the layer's own `muted` flag).

## Audio — 2D compose layer (`audio` kind)

`ComposeLayerStack.tsx` `AudioLayer`: a non-visual `<audio>` element that registers
and follows the layer's playback document (`useMediaFollower`) so media commands
and the track-clip event lane can play/pause/restart it. It renders nothing visible and
keeps playing even when the layer is `visible:false` (the stack uses CSS
`visibility:hidden`, which doesn't stop playback). Honours the same audibility gate
as video (`mode==='viewer' || editorAudioPreviewEnabled`, plus its own `muted`
flag). Config: `assetId`/`sourceUrl`, `autoplay` (default off), `loop`, `muted`,
`volume`. Registered in `createKinds.ts` (`LAYER_KIND_DEFS`, icon 🔊, defaults
`{ autoplay:false, loop:false, muted:false, volume:1 }`), `ComposeTree.tsx`
`KIND_ICONS` (🔊), and an Audio asset selector + Playback section in
`ComposeLayerProperties.tsx` (the compatible-asset filter matches `audio/*` mimes).
See [compose.md](compose.md).

**Asset UX parity with the 3D audio node.** The audio (and image/video) asset
sections in `ComposeLayerProperties.tsx` gained a "Pick…" button that jumps to +
flashes the matching bottom-dock asset tab (`flashBottomTab`). `AssetManager.tsx` is
now aware of the selected compose layer (`selectedComposeLayerId`): it highlights the
relevant asset tab (image→images, video→videos, audio→audio) and shows an "Apply to
&lt;layer&gt;" button on image/video/audio assets that sets the selected layer's
`assetId` (compose media layers resolve their source from `assetId`).

## Video FX — chroma key + blend mode

Shared by both video surfaces (3D node + compose layer) and surfaced as an Effects
section in the properties panels.

### Shared module — `packages/frontend/src/components/editor/videoFx.ts`

- `CHROMA_GLSL` — a chroma-key GLSL function (`vfx_chroma`): keys by chrominance
  distance in **YUV** space with `similarity` (base threshold), `smoothness` (edge
  softness), and `spill` (residual-key-colour desaturation). Shared **verbatim** by
  the 3D node and the DOM layer so both key identically (the canvas path rewrites
  `texture2D` → `texture` for GLSL ES 3.00).
- `makeVideoMaterial()` — a Three.js `ShaderMaterial` for a 3D video plane: samples
  the video texture, applies chroma + `uOpacity`, supports a `uFlipX` backface
  UV-mirror flag, and linearises the (sRGB) sampled output (`pow(rgb, 2.2)`) so the
  renderer's output conversion lands back at source colour. `transparent`,
  `depthWrite:false`. `updateVideoMaterial(mat, {opacity, flipX, chroma})` pushes
  config into uniforms each render.
- `applyVideoBlend(mat, blend)` — maps `VideoBlend3D`
  (`'normal'|'additive'|'multiply'|'screen'`) to Three.js blending; `screen` is
  `CustomBlending` (Add / OneFactor / OneMinusSrcColorFactor).
- `readChroma(src)` / `CHROMA_DEFAULTS` — coerce a config blob to a
  `ChromaKeyConfig {enabled, color, similarity, smoothness, spill}`.
- `CSS_BLEND_MODES` — the full CSS `mix-blend-mode` list, used for compose layers.

### 3D video node (`VideoNode`)

Refactored from `MeshBasicMaterial` to the `videoFx` `ShaderMaterial`. Each render it
reads `components.video.chromaKey` (enabled/color/similarity/smoothness/spill) and
`components.video.blendMode: VideoBlend3D`, pushing them to the material uniforms /
blending via `updateVideoMaterial` / `applyVideoBlend`. Opacity is now a uniform
(`uOpacity` = transform opacity × `alpha`) rather than `useApplyOpacity`.

### Compose video layer DOM keying — `packages/frontend/src/components/editor/ChromaVideoCanvas.tsx`

CSS can't chroma-key a `<video>`, so DOM-layer keying needs a **WebGL2 canvas**.
`ChromaVideoCanvas` renders a playing `<video>` element to a chroma-keyed canvas per
`requestAnimationFrame` (resizes to the video's intrinsic dimensions, uploads the
frame via `texImage2D(... video)`, draws a full-screen quad with `CHROMA_GLSL`). The
`<video>` stays the source of truth and the element the follower drives; the
canvas only displays the keyed copy. `ComposeLayerStack.tsx` `VideoLayer` mounts it
**only when `config.chromaKey.enabled`** and renders the plain `<video>` otherwise.
`config.chromaKey` holds the same `ChromaKeyConfig` shape.

### Blend mode for ALL compose layers

`ComposeLayerStack.tsx` `layerStyle()` applies `config.blendMode` (any CSS
`mix-blend-mode` string) as the layer's `mixBlendMode` — skipped when `'normal'`. A
Blend select (full CSS list) was added to `ComposeLayerProperties.tsx` for **every**
layer kind, plus a Chroma key section for video layers. See [compose.md](compose.md).

### Properties — `PropertiesPanel.tsx`

The Video block gained an Effects section: Blend (`normal/additive/multiply/screen`)
+ Chroma key (colour picker + similarity/smoothness/spill sliders), writing
`components.video.blendMode` / `components.video.chromaKey`.

## Audio — scene node (`audio` kind)

`Viewport.tsx` `AudioNode`, modelled on `light` (non-visual; draws an editor gizmo
when not `viewerMode`). Web Audio via a **shared per-camera `THREE.AudioListener`**
(`getAudioListener(camera)` helper — one listener mounted on the active camera, reused
by all audio nodes).

- `audioType: 'simple'` → `THREE.Audio` (non-spatial).
- `audioType: 'directional'` → `THREE.PositionalAudio` positioned by the node
  transform (`useTransformWithOverride`) with `refDistance` / `rolloffFactor` /
  `maxDistance` + directional cone (`coneInnerAngle` / `coneOuterAngle` /
  `coneOuterGain`).
- Shared playback config: `autoplay`, `loop`, `volume`.

Follows the node's playback document with its own WebAudio loop (see
[Followers](#followers-frontend--componentseditormediafollowerts)). Registered in `createKinds.ts`,
`SceneGraph` `KIND_ICONS`, and an Audio block in `PropertiesPanel` (spatial params
shown only for `directional`).

### Audibility gate

In a viewer (and on the audio page), media audio is audible only where the
project's audio route says so: `useMediaAudible(viewer)` from
`frontend/src/audio/output.ts` replaced the former "viewer always audible" rule in
`ComposeLayerStack` (`VideoLayer` / `AudioLayer`) and `Viewport` (`VideoNode` /
`AudioNode`); other viewers show the media muted. See
[audio-output.md](audio-output.md). Audio is **muted in the editor** unless the
session-only `editorAudioPreviewEnabled` store flag is on (not persisted). It is
toggled by the labelled "Sound on / Sound off" `AudioPreviewToggle` button in the
editor top bar (`TopBar.tsx`, handle `vs-topbar-audio-preview`, `aria-pressed`
reflects the state; strings in the `topbar` i18n namespace under `audio.*`; help
section `overview.md#editor-audio`). It moved there from an icon button in the 3D
viewport overlay on user request (2026-12-07), because the overlay switch was easy to
miss, being shown only in one tab. Video audio honours the same gate, plus its own
`muted` flag.

## Track-clip event/marker lane

A second lane *flavour* on track clips carrying discrete timed markers (instead of
scalar keyframes) that fire media commands. See [track-clips.md](track-clips.md).

### DB — migration `021_track_clip_events`

Table `track_clip_events (id, clip_id, t, action, target_kind, target_id, payload)`,
`ON DELETE CASCADE` on clip delete, indexed `(clip_id, t)`. Registered in
`db/index.ts`. Flat per-clip table (not per-lane) — least invasive, leaves the scalar
lane evaluator untouched.

### Shared + routes

- Shared: `TrackClipEvent { id, t, action, targetKind, targetId, payload }`;
  `TrackClip.events: TrackClipEvent[]`.
- `routes/track-clips.ts`: events are loaded into the clip bundle
  (`loadClip`/`mapClip`/`mapEvent`); bulk-replace endpoint
  `PUT /track-clips/:id/events` writing the whole event map through the clip document (mirrors the
  keyframes bulk-replace pattern).
- `spawn/manager.ts` clones + retargets event markers for `spawn_clip`. See
  [spawn.md](spawn.md).

### Frontend

- `api/client.ts`: `TrackClipEventRecord` + `mapTrackClipEvent` +
  `api.replaceTrackClipEvents`. Store: `replaceTrackClipEvents`; `useWsSync` handler
  for the clip document's `events` map.
- Markers no longer fire in the tabs: the backend fires them
  (`track_clips/mediaEvents.ts`, see
  [Shared media playback](#writers-backend-only)). **Decided** (user,
  2026-12-11).
- `TrackClipTimeline.tsx`: an `EventLane` editor — a marker strip on the ruler + a
  list editor — targeting video/audio scene nodes and video compose layers.
- `ClipsSection` copy/paste carries events.

The built-in **event-alert presets** drive their sound/video through this lane rather
than a `media_control` graph node: each alert's "Alert Fade" track clip carries
markers at `t=0` that `restart` the bundled hidden `audio` "Sound" layer (and the
`video` badge for `-video` variants), fired by the backend into the target's playback
document on each released alert. See [presets.md](presets.md).

## Asset support

Video/audio are first-class asset kinds. See [asset-management.md](asset-management.md).

- Backend `routes/shared.ts`: `SUBFOLDER_BY_EXT` + `MIME_BY_EXT` recognise video
  (`.mp4 .webm .mov .m4v .ogv` → `videos/`) and audio
  (`.mp3 .wav .ogg .m4a .aac .flac` → `audio/`).
- Frontend `api/client.ts`: `AssetKind` is now
  `'model' | 'animation' | 'image' | 'video' | 'audio'`; `guessAssetKind` classifies
  the new exts.
- `AssetManager.tsx`: Videos + Audio bottom-dock tabs (upload/list/search/delete) with
  "Add as Video" / "Add as Audio" + apply-source actions. `BottomDockTab` in
  the editor store (now `layoutStore`) gained `'videos'` | `'audio'`. `AssetThumb.tsx` renders a first-frame
  `<video>` poster for video and a 🔊 icon for audio.
- Shared: `NodeKind` + `sceneNodeKindSchema` gained `'video'`, `'audio'` (and
  backfilled the missing `'billboard'`).

## Files

**Backend:**
- `media_control/manager.ts` — `MediaControlManager.dispatch` (command → playback document), `mediaPlaybackOf` / `putMediaPlayback`
- `media_control/autoplay.ts` — autoplay anchor (`startAutoplayAnchor`, `mediaSpecOf`)
- `track_clips/mediaEvents.ts` — clip event lanes fired by the backend (`tickMediaEvents`, `crossings`, `startMediaEvents`); `track_clips/lifecycle.ts` also ticks it from the finished-clip sweep
- `mesh/index.ts` — the `media_playback` collection (tab rights, table, `persists`); `sync/resources.ts` — its row mapping
- `db/migrations/054_media_playback.{sql,ts}`
- `media_control/manager.ts` `playSound` — one-shot sound cues; `playAudio` / `stopCue` — generated audio cues (mesh blobs); `toCollaborators` — per-link copies addressed to collaborators
- `mesh/runtime.ts` `meshBlobs()` — the backend peer's blob store
- `mesh/runtime.ts` — the `control` channel, and the `sound_cue` collection
- `signal/nodes/media_control.ts`, `signal/nodes/play_sound.ts` (registered in `signal/registry.ts`)
- `db/migrations/021_track_clip_events.{sql,ts}` (registered in `db/index.ts`)
- `routes/track-clips.ts` — event load + `PUT /track-clips/:id/events`
- `routes/shared.ts` — video/audio ext + MIME maps
- `spawn/manager.ts` — event-marker clone/retarget
- `index.ts` — starts `startMediaEvents()` and `startAutoplayAnchor()`

**Shared:**
- `types/media.ts` — `MediaTargetKind`, `MediaAction`, `MediaCommand` (incl. `assetId`), `SoundCue`,
  `MediaControlMessage`; `types/trackClips.ts` — `TrackClipEvent`, `TrackClip.events`;
  `types/wsMessages.ts` — `WSMessageKind` `MediaCommand` / `MediaControlMessage`;
  `types/scene.ts` — `NodeKind` (`video`/`audio`)
- `schema.ts` — `sceneNodeKindSchema` (`video`/`audio`/`billboard`)
- `mediaPlayback.ts` (`@vspark/shared/mediaPlayback`) — `MediaPlaybackDoc` and the playback / drift arithmetic
- `models/clips.ts`, `models/runtime.ts` — `media_playback` and `sound_cue` mesh models
- `actions.ts` — `play_sound` / `play_video` in `RESPONSE_TYPES`

**Frontend:**
- `components/editor/mediaFollower.ts` — `useMediaPlayback`, `useMediaFollower`, `followStep`
- `mesh/soundCues.ts` — `useSoundCues` (mounted in `pages/ViewerPage.tsx` and `pages/Editor.tsx`)
- `components/editor/videoFx.ts` — shared chroma GLSL + `ShaderMaterial` factory +
  3D blend mapping + `CSS_BLEND_MODES`
- `components/editor/ChromaVideoCanvas.tsx` — WebGL2 per-frame chroma keying for the
  compose video layer
- `components/editor/Viewport.tsx` — `VideoNode` (now `videoFx` ShaderMaterial),
  `AudioNode`, `getAudioListener`
- `components/editor/TopBar.tsx` — `AudioPreviewToggle` (editor sound switch)
- `components/editor/ComposeLayerStack.tsx` — config-driven `VideoLayer`
  (`ChromaVideoCanvas` when keying on) + `mode` threading + `layerStyle` blend mode
- `components/editor/ComposeLayerProperties.tsx` — video Playback controls + per-layer
  Blend select + video Chroma key section
- `components/editor/PropertiesPanel.tsx` — Video (incl. Effects: blend + chroma) +
  Audio blocks
- `components/editor/createKinds.ts` — `video`/`audio` defs + compose video defaults
- `components/editor/SceneGraph.tsx` — `KIND_ICONS` for video/audio
- `components/editor/AssetManager.tsx` + `AssetThumb.tsx` — Videos/Audio tabs + thumbs
- `components/editor/TrackClipTimeline.tsx` — `EventLane` editor
- `api/client.ts` — asset kinds + `TrackClipEventRecord` + `replaceTrackClipEvents`
- `store/mediaStore.ts` — `editorAudioPreviewEnabled`; `store/layoutStore.ts` — `BottomDockTab`,
  `replaceTrackClipEvents`

## Cross-References

- [scene-graph.md](scene-graph.md) — `video` / `audio` node kinds, flat-mount, gizmos.
- [compose.md](compose.md) — the finished `video` compose layer + `mode` threading.
- [track-clips.md](track-clips.md) — the event/marker lane alongside scalar lanes.
- [signal-graph.md](signal-graph.md) — the `media_control` and `play_sound` nodes.
- [actions.md](actions.md) — the `play_sound` / `play_video` response types.
- [paramPaths.md](paramPaths.md) — the scalar-state-only paramPath registry media
  playback is not part of.
- [audio-output.md](audio-output.md) — which page plays a project's sound
  (route-driven audibility, output device, audio page), the OBS on-air set the
  autoplay anchor uses.
- [mesh.md](mesh.md#clock-fields) — clock fields and the connect-time clock
  handshake that put `startEpoch` on each peer's clock.
- [spawn.md](spawn.md) — `spawnRef` retargeting on `media_control`; event-marker
  cloning for spawned clips.
