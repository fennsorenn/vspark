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

## Mesh models — `packages/shared/src/models.ts`

Both are in `TAB_MODELS`.

| Model | Channel | Notes |
| --- | --- | --- |
| `video_settings` | `committed` | Persisted: migration `057_video_settings` (`off_air_throttle INTEGER` default 0, `off_air_fps REAL` default 2), resource in `sync/resources.ts`, binding in `mesh/index.ts`; tab-authored (`TAB_AUTHORED`). `guardVideoSettings` checks the project is known, derives the id, and clamps the fps — a clamped write answers `corrected`. |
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
- `components/frameBudget.tsx` — `setFrameCap(fps | null)`: a page-wide cap on
  the shared render loop; 0 means no frames. See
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

## Current limitation

Only the R3F canvases (3D / camera views) slow down, since the cap acts on the
shared R3F render loop. DOM compose layers (videos, text, alerts) keep running
on an off-air page. This describes the current implementation, not a decision.

## Tests

- `packages/backend/test/video.output.test.ts` — manager, route writes.
- `packages/frontend/test/videoOutput.test.tsx` — the hook following the route.
- `packages/frontend/test/frameBudget.test.ts` — the cap (incl. 0 = no frames).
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
