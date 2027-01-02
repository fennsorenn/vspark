# Video output (off-air throttle)

**Status: Implemented** (branch `feature/offair-throttle`).

An optional per-project setting: an output page showing a compose scene that is
known to be **off air** renders at a low frame rate (or not at all) but stays
loaded, so it is ready the moment OBS switches to it. It reuses the presence
documents and the on-air set of the [audio output](audio-output.md); the shape
mirrors it (persisted settings doc → backend route doc → pages follow).

```
viewer ──viewer_presence (presence doc, from the audio output)──▶ backend
Video tab ──video_settings (persisted)──────────────────────────▶ backend
OBS program scene ──obs/onAir.ts────────────────────────────────▶ backend
backend: routeVideo(settings, presences, onAir) ──video_route──▶ viewers
viewer: own presence id in route.offAir → setFrameCap(route.fps)
```

**Decided** (user, 2026-12-14):

- The off-air rate is configurable; 0 stops rendering.
- On-air state comes from obs-websocket first, with the same fallback chain as
  the audio output (the browser source's own `obsActive`); unknown state renders
  normally.
- The setting is per project and off by default.
- It lives in a new Settings tab named **Video**, meant to collect other
  video/render settings later. (The name "Video" was picked by Claude over
  "Display"; the user can still rename it.)

**Decided** (user, 2026-12-14): keep the 0 fps option, and fix the Linux
pacing problem it exposed with `--disable-gpu-vsync` on the output windows
(see [Output windows on Linux X11](#output-windows-on-linux-x11)).

## Shared module — `packages/shared/src/videoOutput.ts` (`@vspark/shared/videoOutput`)

Registered in shared `package.json` exports, backend and frontend tsconfig
paths, `backend/bundle.mjs`, and frontend `vite.config.ts` + `vitest.config.ts`
(see the `shared_subpath_resolvers` note). Pure; no I/O.

- `VideoSettingsDoc` — id `vs:<projectId>` (`videoSettingsId`): `offAirThrottle`
  (default `false`), `offAirFps` (default `DEFAULT_OFF_AIR_FPS` = 2).
  `defaultVideoSettings(projectId)`; `clampOffAirFps` clamps to
  0..`MAX_OFF_AIR_FPS` (30).
- `VideoRouteDoc` — id `vr:<projectId>` (`videoRouteId`): `offAir` (presence ids
  to slow, sorted), `fps`.
- `routeVideo(settings, presences, onAir)` — empty `offAir` while the setting is
  off; otherwise every presence with `page: 'compose'` for which
  `onAirOf(p, onAir) === false`. Camera viewers and the audio page are never
  slowed (they have no on-air scene of their own).
- `onAirOf` is exported from `audioOutput.ts` (shared with the audio routing):
  the obs-websocket on-air set if there is one, else the browser source's own
  `obsActive`, else unknown — and unknown means render normally.

## Mesh models — `packages/shared/src/models/output.ts`

"`runtime`" below is the `RUNTIME` channel (see [mesh.md](mesh.md#runtime-state-the-runtime-channel)).

| Model | Channel | Notes |
| --- | --- | --- |
| `video_settings` | `committed` | Persisted: migration `057_video_settings` (`off_air_throttle INTEGER` default 0, `off_air_fps REAL` default 2), resource in `sync/resources.ts`, `@stored` class in `video_output/stored.ts`; tab-authored (`TAB_AUTHORED`). `guardVideoSettings` checks the project is known and the id belongs to it, and clamps the fps — a clamped write answers `corrected`. |
| `video_route` | `runtime` | Written by the backend only; tabs read. |

`video_settings` is in the project archive's `tables.ts`, so it travels with
export/import (see [project-archive.md](project-archive.md)).

## Backend — `packages/backend/src/video_output/manager.ts`

`initVideoOutput` / `resetVideoOutput`, called next to the audio output's
init in `mesh/index.ts`. It observes `viewer_presence`, `video_settings` and
`onOnAirChange` ([obs.md § On air](obs.md#4-on-air--packagesbackendsrcobsonairts)),
and publishes one `video_route` doc per project. `setVideoOnAirSource` is a test
seam for the on-air source.

## Frontend

- `packages/frontend/src/video/offAir.ts` — `useOffAirFrameCap(projectId)`, used
  in `pages/ViewerPage.tsx`. Sets the page-wide frame cap
  (`setFrameCap(route.fps)`) while the page's own presence id is in
  `route.offAir`, and lifts it (`setFrameCap(null)`) otherwise and on unmount.
  The cap applies only once the page has loaded (see
  [Load gate](#load-gate-cap-only-after-load) below).
- `components/frameBudget.tsx` — `setFrameCap(fps | null)`: a page-wide cap on
  the shared render loop; 0 means no frames. `frameResumes()` is a counter
  bumped each time a cap is lifted (`setFrameCap(null)` after a cap).
  `frameCapped()` says whether a cap is set; shared canvas sources
  (`lib/canvasSources.ts`, the 3D feed capture — see [data-channels.md](data-channels.md)) skip their redraws then, even
  at an off-air fps above 0 (**Decided**, user, 2026-12-22, audit P#6). See
  [frontend.md § Render loop and frame budget](frontend.md#render-loop-and-frame-budget--componentsframebudgettsx).
- Settings → **Video** tab (the first tab) — `components/editor/VideoPanel.tsx`:
  the on/off switch (`vs-video-off-air`), the fps input (`vs-video-off-air-fps`)
  and a status line (`vs-video-off-air-status`). `SettingsTab` `'video'`,
  `SETTINGS_TAB_FOR_WINDOW`, `open_window` `video`. See
  [frontend.md § Settings window](frontend.md#settings-window--componentseditorsettingswindowtsx).
- i18n namespace `video` (en/de) plus the top-bar tab label; help
  `help/content/{en,de}/obs.md` `{#off-air}`; the overview `{#settings}` list
  mentions the Video tab. See [i18n-help.md](i18n-help.md).
- Assistant: MCP `ui_open_window` accepts `video`. See
  [mcp-assistant.md](mcp-assistant.md).

## Load gate: cap only after load

**Decided (user, 2026-12-14):** cap an off-air page only after it has loaded.
Reason: finishing a load takes rendered frames (first render, GPU upload, the
400 ms fade-in), so a page capped at 0 fps right after it opened (e.g. an output
window just (re)opened while another scene is on air) stayed unloaded until it
went on air.

Implementation (`video/offAir.ts`): `useLoadSettled()` reads drei's
`useProgress` (THREE's loading manager, which every GLTF/VRM/FBX/texture loader
here goes through). It is false while anything is loading and for `WARM_MS`
(1000 ms) after a load ends; if nothing ever starts loading it turns true after
`NOTHING_LOADING_MS` (1500 ms) (an empty scene). A later load, e.g. an avatar
added while the page is off air, makes it false again, so the cap lifts until
that load settles too. `useOffAirFrameCap` applies `offAirCap(route, myId)` only
while `useLoadSettled()` is true.

## Resume: spring-bone settle

When a page comes back from a cap, the time since its last frame would
otherwise reach the spring bones as one huge physics step. Viewport.tsx's avatar
`useFrame` compares `frameResumes()` with the value it last saw and, when it
changed, calls `SpringSettler.resumed()` (`components/editor/springSettle.ts`);
the next frame then settles the spring bones (with a reset first if the avatar
jumped) instead of taking the whole rest as one step. See
[frontend.md](frontend.md#3d-viewport--componentseditorviewporttsx) (Spring-bone
settling).

## Output windows on Linux X11

On Linux X11 the Electron output windows run with `--disable-gpu-vsync`
(`packages/output-window/main.cjs`); Chromium then paces frames with its own
60 Hz timer. Details and measurements in
[compose.md § OBS window capture output](compose.md#obs-window-capture-output).
Short version: a lone output window on a workspace the user isn't on drew about
1 fps because Chromium's GPU vsync wait for it returns about once a second; two
windows that both kept drawing held each other at full rate, so it only showed
once the 0 fps off-air cap stopped one window and the on-air one dropped to
~1 fps.

## Current limitations

- **Resolved (2026-12-14):** a page capped at 0 fps right after it opened, before
  it had rendered, did not finish loading, and OBS showed an empty picture for
  about 2 s when it went on air. The load gate above fixes the loading part.
- **Resolved (2026-12-14):** the ~2 s blank had a second, independent cause in
  OBS's X11 window capture: it does not re-find an output window that was closed
  and reopened while its source is not on air (with the off-air setting off too).
  **Decided (user, 2026-12-14):** vspark re-applies OBS window-capture settings
  when an output window opens, which makes OBS find it at once. Mechanism and
  measurements in
  [compose.md § OBS window capture output](compose.md#obs-window-capture-output)
  (Reopened windows and OBS on Linux X11).

- Only the R3F canvases (3D / camera views) slow down, since the cap acts on the
  shared R3F render loop. DOM compose layers (videos, text, alerts) keep running
  on an off-air page. This describes the current implementation, not a decision.

## Tests

- `packages/backend/test/video.output.test.ts` — manager, route writes.
- `packages/frontend/test/videoOutput.test.tsx` — the hook following the route
  and the load gate. drei's `useProgress` is mocked with a zustand store: in
  vitest, drei's progress store does not see `DefaultLoadingManager.itemStart`
  (apparently a different `three` instance — inferred, not verified).
- `packages/frontend/test/frameBudget.test.ts` — the cap (incl. 0 = no frames)
  and the `frameResumes()` counter.
- `packages/frontend/test/springSettle.test.ts` — includes `resumed()`.
- `packages/frontend/test/settingsWindow.test.tsx` — `open_window` video/audio.
- `e2e/tests/cov-video-offair.spec.ts` — end to end.

## Extending

(Inferred from the code structure, not instructions from the user.)

- More video/render settings: add fields to `VideoSettingsDoc` (plus a
  migration column and the guard) and controls to `VideoPanel`.
- Slowing other page kinds: extend the `page` filter in `routeVideo` — they need
  some notion of being on air first.
- Slowing DOM layers too would need a separate mechanism; `setFrameCap` only
  governs the R3F loop.
