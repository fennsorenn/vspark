# Audio output

**Status: Implemented** (step 2 of workstream I in
[plans/setup-session-fixes.md](../plans/setup-session-fixes.md), together with
D3's OBS anchor and D5; merged to `dev` from `feature/audio-output`).

A project's sound plays **once**, on one page, instead of in every open viewer.
"Sound" means the project sounds (sound cues: Play Sound, Action sounds, plugin /
TTS audio — see [media.md § Media one-shots](media.md#media-one-shots)) and the
audio of video/audio entities (2D layers and 3D nodes). Every viewer publishes
where it is and what it shows; the backend decides who plays what and writes a
route document; pages follow the route.

```
viewer / audio page ──viewer_presence (presence doc)──▶ backend
Audio tab ──audio_settings (persisted)──────────────────▶ backend
OBS program scene ──obs/onAir.ts────────────────────────▶ backend
backend: routeAudio(settings, presences, onAir, prev) ──audio_route──▶ pages
```

## Modes

Set per project on Settings → Audio (`AudioSettingsDoc.mode`, default `auto`).
**Decided** (user): the four modes below; auto picks one source, not all, for now;
a scene shown in an output window plays only in the window, for now.

| Mode | Who plays |
| --- | --- |
| `auto` | One page: an output window if any, else one OBS browser source, else one browser tab. A page whose scene is on air is preferred; the previous choice is kept while still valid (no flapping). Note `auto-guess` when it picked one of several equal pages without on-air information. |
| `manual` | For each compose scene picked on the Audio tab, the best page showing it (window > OBS source > browser tab). Project sounds (cues) play only on the first. Picking several scenes shows a warning on the tab. Note `no-scene` when none of them is open. |
| `web` | The audio page (`/audio/<projectId>`) opened as an OBS browser source or tab. |
| `app` | The audio page in a small transparent output window (see [Application window](#application-window-mode-app)). |

Note `no-output` when nothing can play. The editor plays sound only as a local
monitor (top-bar audio preview) in every mode — unchanged by this feature.

## Shared module — `packages/shared/src/audioOutput.ts` (`@vspark/shared/audioOutput`)

Registered in the four resolver configs plus `bundle.mjs` (see the
`shared_subpath_resolvers` note). Pure; no I/O.

- `ViewerPresenceDoc` — id `vp:<participant id>` (`viewerPresenceId`):
  `projectId`, `page` (`compose` | `camera` | `audio`), `sceneId`, `source`
  (`window` | `obs` | `browser`), `obsActive` (browser-source fallback, below),
  `devices` (output devices an output window can list, for the device picker).
- `AudioSettingsDoc` — id `as:<projectId>` (`audioSettingsId`): `mode`,
  `scenes` (manual picks), `device` (output device **label**).
- `AudioRouteDoc` — id `ar:<projectId>` (`audioRouteId`): `media` (presence ids
  that play entity audio), `cues` (one presence id that plays sound cues),
  `scenes` (what the audio page plays), `device`, `note`
  (`no-output` | `auto-guess` | `no-scene` | null).
- `routeAudio(settings, presences, onAir, prev)` — the routing rules in the table
  above. `onAir` is `OnAirScenes` (a set, or `null` = no OBS information).
- `onAirOf(presence, onAir)` — whether a presence's scene is on air: the OBS
  on-air set, else its `obsActive`, else unknown. Also used by `routeVideo`
  ([video-output.md](video-output.md)).
- `audioPageScenes(...)` — scenes the audio page plays: the OBS on-air set; else
  the scenes of OBS sources reporting `obsActive`; else the picked scenes; else
  the scenes open in any viewer.

## Mesh models — `packages/shared/src/models/output.ts`

"`runtime`" below is the `RUNTIME` channel (see [mesh.md](mesh.md#runtime-state-the-runtime-channel)).

| Model | Channel | Notes |
| --- | --- | --- |
| `viewer_presence` | `runtime` | One per page, a child of that page's home document (that place, not its id, says which page it is of), so the page decides it (see mesh.md [presence documents](mesh.md#presence-documents)). The page grants its server read on its home; the server holds a cache of it while the page is linked, and the cache goes when the link drops (a remove with `dropped: true`, which re-routes). The server's `tabs:viewer_presence` grant to its tabs is read-only: the editor lists every page's presence through it. `guardPresence` in the backend manager (`validate` of `ServerViewerPresence`) checks that a page's document is its own and names a project. |
| `audio_settings` | `committed` | Persisted: migration `055_audio_settings`, resource in `sync/resources.ts`, `@stored` class in `audio_output/stored.ts` with `guardAudioSettings`; tab-authored (`TAB_AUTHORED`). |
| `audio_route` | `runtime` | Written by the backend only; tabs read. |

## Backend — `packages/backend/src/audio_output/manager.ts`

`initAudioOutput(peer)` opens the presence and route collections with their
grants. On any presence, settings or on-air change (`scheduleRoute`) it routes
every own project (`routeAll`) and writes the `audio_route` docs. In mode `app` it
hands the projects to the output-window manager (`setAudioWindowSink` →
`OutputWindowManager.setAudioProjects`); only active projects get an audio
window. The routes of inactive projects are still computed and written; only the
window is skipped. `initAudioOutput` registers `onProjectActivation(() =>
scheduleRoute())`, so the audio window closes and reopens with the project switch
(see [projects.md](projects.md)). The on-air source is injected with
`setOnAirSource` (the OBS module below).

### Application window (mode `app`)

`output_window/manager.ts`: `audioWindows` / `audioPageUrl` give one window per
project — id `audio:<projectId>`, URL `/audio/<projectId>?output=window`, 64×64,
transparent. The Electron process now also starts when only an audio window is
wanted (before, only for compose scenes with OBS window capture). OBS captures it
with Application Audio Capture, or the user routes it to a device (virtual cable)
with the device picker. See [compose.md](compose.md) and
[plans/obs-output-window.md](../plans/obs-output-window.md) for the output-window app.

## On air — `packages/backend/src/obs/onAir.ts`

Which compose scenes OBS has on air, per project (`onAirScenes(projectId)`;
`null` = no OBS connection).

- `programComposeScenes` walks the OBS program scene (nested scenes, groups,
  enabled items only) for vspark viewer browser sources (URL
  `/viewer/<project>/compose/<id>`, `composeSceneOfUrl`) and output-window
  captures (window title `vspark – <name>`, `windowTitleOf`; Windows
  `window_capture` and Linux `xcomposite_input`).
- `withIncludes` adds the targets of `scene_include` layers.
- `onOnAirChange` listeners; `setOnAir` / `resetOnAir`.
- `obs/ws_manager.ts` re-reads it (100 ms debounce) on connect and on
  `CurrentProgramSceneChanged`, `SceneItem*`, `InputSettingsChanged` and renames;
  `ws_client.ts` now subscribes to the SceneItems event category. See
  [obs.md](obs.md).

Users of the on-air set: the routing above, the off-air throttle
([video-output.md](video-output.md), via the shared `onAirOf` — exported from
`audioOutput.ts`), and the autoplay anchor
(`media_control/autoplay.ts`): with an OBS connection a compose layer counts as
shown only while its compose scene is on air, so an autoplay video starts when OBS
switches to its scene (D3; see [media.md](media.md#shared-media-playback)).

**Decided** (user): the on-air fallback chain is OBS websocket → browser-source
events → page loaded. Without an OBS connection, browser sources report OBS's
`obsSourceActiveChanged` into their presence (`obsActive`); without that, a loaded
page counts.

## Frontend

- `packages/frontend/src/audio/output.ts` — `useAudioOutput` publishes the page's
  presence and follows the route into `store.outputAudio` `{media, cues, sinkId}`;
  `presenceSource()` tells window / OBS / browser apart. `useMediaAudible(viewer)`
  replaces the former "viewer always audible" gate in `ComposeLayerStack`
  (`VideoLayer` / `AudioLayer`) and `Viewport` (`VideoNode` / `AudioNode`) — see
  [media.md § Audibility gate](media.md#audibility-gate).
- Output device: `setSinkId` on media elements, sound-cue `Audio` elements and the
  THREE `AudioListener` context (`applySink`, `useElementSink`, `useSinkId`). The
  device is stored and matched by **label**, because device ids differ per browser
  profile.
- Viewer page (`ViewerPage.tsx`) publishes presence and plays sound cues only when
  the route gives it `cues`.
- Audio page — `pages/AudioPage.tsx`, route `/audio/:projectId`. `audioEntities`
  collects the video/audio layers of the route's scenes, of their
  `scene_include`s, and the 3D video/audio nodes of scenes their camera views
  show. 3D audio plays non-positionally on this page (Claude's choice, not
  confirmed by the user). File URLs come from the project's `asset_file`
  documents (`useAssets` / `useAssetUrl`, `mesh/assets.ts`), not a one-time
  REST load, so a sound uploaded while the page runs (e.g. an Alert widget's
  sound with mode `web` in OBS) plays there. Until `feature/assets-on-mesh`
  the page loaded the file list once and never played such a sound; see
  [asset-management.md](asset-management.md#the-file-list-is-a-mesh-document-type-asset_file).
- Settings → **Audio** tab — `components/editor/AudioPanel.tsx`: mode radios,
  scene checkboxes (multi-scene warning in manual), the audio page URL to copy
  (web), runtime status (app), the device picker (shown when an output window is
  open or in mode `app`; **Decided** (user): a device selector wherever an
  Electron window plays sound), "Playing now" and the route note. Handles
  `vs-audio-*`. See [frontend.md](frontend.md#settings-window--componentseditorsettingswindowtsx).
- i18n namespace `audio` (en/de); help page `help/content/{en,de}/audio.md`
  (anchors `{#audio}` `{#modes}` `{#device}` `{#on-air}`); overview Settings
  section and the compose video line updated. See [i18n-help.md](i18n-help.md).
- Assistant: `ui_open_window` accepts `"audio"`; the `UI_CONTROLS` settings group
  lists the `vs-audio-*` handles. See [mcp-assistant.md](mcp-assistant.md).

## Tests

- `packages/shared/test/audioOutput.test.ts` — `routeAudio`, `audioPageScenes`.
- `packages/backend/test/audio.output.test.ts` — manager, grants, route writes;
  switching a project off removes its audio window, on brings it back.
- `packages/backend/test/obs.onAir.test.ts` — program-scene walk, includes.
- `packages/backend/test/output_window.manager.test.ts` — the audio window.
- `packages/frontend/test/audioOutput.test.tsx` — hooks and route following.
- `e2e/tests/audio-output.spec.ts` — two viewers → exactly one audible; manual /
  web modes move the sound; persistence; device picker with an output window.

## Not verified / open

- Whether OBS fires `obsSourceActiveChanged` at the default browser-source page
  permission level (needs the user's OBS).
- OBS Application Audio Capture of the Electron app on Windows (Chromium plays
  audio from a helper process).
- Checked locally: Electron output windows list output devices with labels
  without a permission prompt.

## Extending

- A new page kind that can play sound: add it to `PresencePage`, publish presence
  from the page with `useAudioOutput`, and teach `routeAudio` how to rank it.
- A new route reason: add to `AudioRouteNote` and give it an `audio` namespace
  string on the Audio tab.
- A new on-air signal: feed `setOnAir` (or the presence `obsActive` fallback);
  routing and autoplay pick it up through `onOnAirChange`.

(The "Extending" steps are inferred from the code structure, not instructions
from the user.)
