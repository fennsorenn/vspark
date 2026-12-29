# Learned Tracking (`learned_tracker`)

Webcam body tracking with a learned model. vspark runs the **motiontracker runtime**
(`mtservice`: camera → MediaPipe Holistic → learned body model → VRM bone rotations) as a child
process and receives its output as VMC over UDP on the normal 3D VMC pipeline. Since motiontracker
v0.1.0 the runtime runs motiontracker's merger (mg3): torso, head, shoulders, arms, **legs** and
**fingers**. It also sends hip position `/MT/Root` and up vector `/MT/Up`, which vspark ignores so
far. Facial expressions arrive as standard VMC blendshapes (`Blend/Val`, ARKit names; see
[Face](#face)). Leg influence can be turned down in the mixer when the
legs are out of view.

Status: **implemented** (in `dev`, merge 69a882e; backend a50750b, frontend a78cd6d; runtime
download 92ec4c19 backend, 7e0c9f92 frontend, 8f6026d2 help).

Related: [component-managers.md](component-managers.md#vmcmanager--vmc_receivermanagerts) (the
manager that runs it), [mediapipe-tracker.md](mediapipe-tracker.md) (the in-browser camera
tracker; see [Camera](#camera)), [i18n-help.md](i18n-help.md) (help anchor `behaviors#learned`).
Runtime side: motiontracker repo, `service/README.md` (setup, CLI, stdio protocol, VMC output) and
`service/src/mtservice/cli.py` (full command/event list).

## Decisions

**Decided** (owner, 2026-11-12):

- The runtime is **not bundled** into vspark. It is loaded lazily and started with `uv`, which
  installs its Python environment on first use.
- It is its **own behavior kind**, so it feels native (not a configuration of the VMC receiver).
- **VMC** is the transport for pose data.
- **Control runs over stdio** (JSON lines on the child's stdin/stdout).
- ~~vspark's frontend **One Euro render filter stays on** for it for now~~ — superseded
  2026-11-23: the One Euro filter and Motion Snappiness were merged into one per-avatar
  **motion filter** (`poseFilter.ts`, see [animation.md](animation.md)). **Decided** (owner,
  2026-11-23): every avatar defaults to its **Minimal** preset (interpolation only), which suits
  Learned Tracking: the runtime's output is already temporally smooth and arrives at 10 FPS.
  Measured end to end (virtual camera → runtime → rendered arm): halfway point 189 ms with the old
  filters → 107 ms with Minimal.

**Decided** (owner, 2026-11-14):

- The runtime can be **downloaded** from motiontracker's GitHub releases. The version is **pinned
  by vspark** (`MOTIONTRACKER_RUNTIME`) and updated together with vspark, not "latest release".
  A local checkout still works (see [Runtime location](#runtime-location)).

Everything below describes the current implementation.

## Files

- `packages/backend/src/behaviors/learned_tracker/runtime.ts` — `LearnedRuntime` (one child
  process per behavior), `RuntimeStatus`,
  `learnedRuntimeLocation()` / `learnedRuntimeDir()` (lookup), `isRuntimeDir()`, `uvCommand` (the
  spawn command; a `CommandBuilder` is injectable for tests).
- `packages/backend/src/behaviors/learned_tracker/download.ts` — `MOTIONTRACKER_RUNTIME` (the pin),
  `ensureLearnedRuntime`, `startRuntimeDownload`, `downloadStatus`, `onRuntimeInstalled`
  (see [Runtime download](#runtime-download)).
- `packages/backend/src/behaviors/vmc_receiver/manager.ts` — the `learned_tracker`
  `@BehaviorKind` declaration, `LEARNED_TRACKER_PORT`, `VMC_MANAGER_KINDS`, `_applyRuntime`,
  `_avatarFilePath`, `refreshLearnedRuntimes`. The `/MT/Present` handling moved to
  `packages/backend/src/vmc/vmc_packet.ts` (`VmcPacketReader`) in `eb1b7b2a`.
- `packages/backend/src/behaviors/templates.ts` — `learned_tracker` → graph prefix
  `learned-tracker:`, same `VMC_PIPELINE_TEMPLATE` as `vmc_receiver`.
- `packages/backend/src/routes/learned-tracker.ts` — `GET /api/learned-tracker/cameras`,
  `GET /api/learned-tracker/runtime`, `POST /api/learned-tracker/runtime/download`.
- Kind lists that include it: `behaviors/refresh.ts` (`refreshVmc`), `index.ts` (startup
  `syncBehaviors` query), `routes/signal.ts` (`_stripPrefix` prefixes).
- Frontend: `LearnedTrackerProps` in `components/editor/PropertiesPanel.tsx` (incl. the Install
  row); `components/editor/learnedCamera.ts` (which camera a config means, see
  [Camera selection](#camera-selection));
  `TrackingStatus.runtime` / `LearnedRuntimeStatus` in `mesh/behaviorReads.ts`;
  `api.getLearnedTrackerCameras`, `getLearnedRuntime`, `downloadLearnedRuntime` in `api/client.ts`; icon `BrainCircuit` in
  `components/icons.tsx`; connection dot in `SceneGraph.tsx`; `Viewport.tsx` counts it as a
  pose-driving behavior (`vmcComp`) alongside `vmc_receiver` and `mediapipe_tracker`.
- i18n/help: `kinds.json`, `properties.json` (`learned.*` incl. `learned.install*` and
  `learned.download*`, `help.learnedTracking`), `help/content/{en,de}/behaviors.md` section
  `{#learned}` (covers the download, legs and fingers).
- Tests: `packages/backend/test/learned_tracker.runtime.test.ts` (a fake runtime script speaking
  the protocol: start/ready/status, live camera/avatar changes, restart on port change, crash +
  restart, stop, missing runtime, missing executable, env override, "switches the screen refinement over stdin, at
  start and live", the camera arguments and stdin command by id / name / index) and the
  `/MT/Present` and `/VMC/Ext/Blend/Val` tests in `nodes.mocapSources.test.ts` (moved from
  `managers.test.ts` in `eb1b7b2a`); `learned_tracker.download.test.ts`
  (8 tests: download, checksum, unpack, marker, state);
  `packages/frontend/test/components.learnedCamera.test.ts` (the picker's camera lookup). No Playwright spec: the learned controls had
  none before, and a seeded behavior would start the real runtime.

## How it relates to VmcManager

`learned_tracker` is the third kind `VmcManager` runs (`VMC_MANAGER_KINDS`: `vmc_receiver`,
`vmc_receiver_2d`, `learned_tracker`). Per behavior, `syncBehaviors` does what it does for a 3D VMC
receiver (load the avatar skeleton, `start(id)`: build and run the graph from the stored/template
program, whose `vmc_packet_source` listens on the port from the `port` setting through the shared
UDP socket pool) and additionally calls `_applyRuntime` with the same port, which creates
the behavior's `LearnedRuntime` on first sight and passes it the current options:

- `runtimeDir` — `learnedRuntimeDir()` (see [Runtime location](#runtime-location))
- `camera` — `config.camera` (rounded, ≥ 0): the camera's index, used only when neither of the next
  two is set
- `cameraId` / `cameraName` — `config.cameraId` / `config.cameraName` (non-empty string, else
  `null`): the camera's persistent device id and its name; they win over the index (see
  [Camera selection](#camera-selection))
- `port` — `config.port`, default `LEARNED_TRACKER_PORT` = 39541 (not 39539, so it can run next to
  a VMC receiver on its default port)
- `vrmPath` — the avatar scene node's `file_path` made absolute (`join(process.cwd(), …)`), or
  null. The runtime reads the avatar's rest pose (and, for retargeting, its mesh) from this file.
- `retarget` — `config.retarget === true` (default off): the runtime retargets to the avatar's
  proportions instead of copying rotations (motiontracker `mtcore.relretarget`, needs a VRM).
  Always sent as the stdin `retarget` command, also at start (never as `--retarget`), so an older
  runtime without it reports an unknown command instead of failing to start.
- `screenRefine` — `config.screenRefine === true` (default off; panel row **Screen fit**, added
  2026-12-05, commit 1aa4001d): after the tracker's pose, the runtime turns the arms and hands onto
  MediaPipe's on-screen landmarks (motiontracker `mtcore.screen_refine`; fixes crossed or
  overlapping hands in contact poses; for the trackers `mg3`, `s2h`, `nz2b` and `m1`, not the
  deterministic tracker, which fits the screen itself; about 3 ms per frame).
  Always sent as the stdin `refine` command (at start only when on, and on change), never as a CLI
  flag, so an older runtime without it reports an unknown command instead of failing to start.
- `refineFx` — `config.refineFx` (number, commit 4cfbd9cf): the camera's focal length for the screen
  fit, in image widths. Valid 0.2..10; anything else becomes `null` = the runtime's default (1.0).
  Sent as `fx` in the same `refine` command, at start when the screen fit is on and whenever
  `screenRefine` or `refineFx` changes. **Decided** (owner, 2026-12-05): the focal length is a plain
  input for now, no calibration step.
  **Not in the pinned runtime yet** (see [Screen fit](#screen-fit)).
- `fps` — `config.fps` (10/15/20/30 in the panel, clamped 1–60, default 10) and `historyShift` —
  `config.historyShift` (`none` default / `every` / `alternate`; motiontracker's experiment for 20 FPS:
  history steps half a step older so neighbouring outputs mix both sets of frames). Sent as the stdin
  `fps` / `history_shift` commands, at start only when not the runtime's defaults (never as CLI flags, so
  an older runtime reports an unknown command instead of failing to start), and live on change. The
  runtime's `settings` event is kept as `RuntimeStatus.settings`; the panel notes when it differs from
  the configured values. **Decided** (owner, 2026-11-23): switchable in vspark so the owner can compare
  the shift modes live before choosing; which mode (if any) and the default rate are still open.
  Measured (motiontracker PLAN.md): 20 FPS halves the end-to-end time to the rendered arm (107 → 57 ms
  to halfway) at about twice the runtime's CPU, with a little more visible shake.

`stop(id)` stops and drops the runtime along with the graph.

From the UDP side on, it is an ordinary VMC receiver: packets go through `vmc_packet_source →
rhylive_bone_mapper → body_calibration → arm_ik_calibration → eye_range_map → pose_broadcast`
(graph id prefix `learned-tracker:`). It was checked end to end by hand with the real runtime on a
video: the poses coming out of `rhylive_bone_mapper` matched the runtime's output.

<a id="face"></a>**Face**: the runtime sends facial expressions as standard VMC blendshapes, one
`/VMC/Ext/Blend/Val <name> <value>` per ARKit shape followed by `/VMC/Ext/Blend/Apply`. The VMC
receiver (any VMC kind, commit fe18fbe2; now `VmcPacketReader` in `vmc/vmc_packet.ts`) collects
values whose name is an ARKit shape in `pendingBlend` and, on `Apply`, emits them as the same `arkit` event RhyLive's `/Face`
produces, so they take the usual `arkit_vrm_mapper ×3 → blendshapes_sum → blendshapes_broadcast`
path. Names that are not ARKit shapes (VRM clip names from other VMC senders) are ignored. The
runtime filters the face itself (blink and eye handling, `mtcore.face_filter`) and sends it at its
own rate (60 Hz, interpolated between camera frames), separately from the 10 FPS bone packets.

**Tracking on/off** comes from motiontracker's `/MT/Present` flag (handled for any VMC kind):
`1` reads as motion (clears `quietSince`, tracking on); `0` as still (stamps `quietSince`), and the
250 ms sweep of `UdpSource` (`signal/udp_source.ts`) turns tracking off once the avatar's grace
period has passed (same path as the `/Body` frame-diff, see component-managers.md). The connection
dot comes from packets arriving (`lastSeen`), as for the other UDP receivers; the graph's Tracking
Status node publishes both. `/MT/Conf` (per-joint confidence) is sent by the
runtime but not read by vspark today.

Observation (not a decision): plain `/VMC/Ext/Bone/Pos` carries no tracking signal and the `/Body`
frame-diff is RhyLive-only, so a VMC sender that sends neither `/Body` nor `/MT/Present` never turns
tracking on. That gap predates this feature and is unchanged for other VMC apps.

## Runtime process (`LearnedRuntime`)

Started as:

```
uv run --project <runtime dir>/service mtservice --stdio <camera args> --vmc 127.0.0.1:<port> [--avatar-vrm <file>]
```

`<camera args>` (`cameraArgs(o)`): `--camera <id> --camera-name <name>` when an id or a name is stored
(each flag only when its value is set), else `--camera <index>`.

Protocol summary (authoritative: motiontracker `service/README.md` and `service/src/mtservice/cli.py`):

- **Commands** (vspark → stdin): `{"cmd":"camera","id":…,"name":…}` when an id or a name is stored,
  else `{"cmd":"camera","index":N}` (`cameraCommand(o)`),
  `{"cmd":"avatar","vrm_path":…}` or `{"cmd":"avatar","rest_positions":null}` (default rest pose),
  `{"cmd":"retarget","enabled":bool}` (sent at start only when on),
  `{"cmd":"refine","enabled":bool,"fx":number|null}` (screen fit and its focal length, null = the
  runtime's default; sent at start only when on),
  `{"cmd":"preview","image":bool,"landmarks":bool}` ([camera preview](#preview)), `{"cmd":"fps","value":n}`,
  `{"cmd":"history_shift","mode":…}` (answered by a `settings` event), `{"cmd":"stop"}`. The runtime also has `cameras`, unused by vspark (the camera list goes through
  `--list-cameras`, below).
- **Events** (stdout, one JSON object per line): `ready` (carries `model.run`), `status` (about
  once a second: `fps`, `latency_ms`, `detect_ms`, `model_ms`, `present`), `retarget`
  (`enabled`, `active`, `reason`; after start, each avatar change and each `retarget` command;
  kept as `RuntimeStatus.retarget`, the properties panel shows the reason when it is requested
  but not applied), `refine` (`enabled`, `active`, `fx`, `reason`; kept as `RuntimeStatus.refine`
  with `enabled`, `active`, `fx`, `reason`; see [Screen fit](#screen-fit)), `error` (`message`), `stopped`. Non-JSON lines are ignored.
- stderr: lines starting `[mtservice]` are forwarded to vspark's log; the last 20 lines are kept
  for the crash message (MediaPipe's native `W0000`/`I0000` lines are filtered out of it).

Option changes (`apply`): `camera` / `cameraId` / `cameraName` (a change of any of the three sends one `camera` command), `vrmPath`, `retarget`, `screenRefine`, `refineFx`, `fps` and `historyShift` go to the running process over stdin; a new `port`
or `runtimeDir` restarts it. Stopping sends `stop`, closes stdin (the runtime exits on stdin EOF,
so it never outlives vspark), then SIGTERM after 3 s and SIGKILL 3 s after that if it hangs.

<a id="preview"></a>**Camera preview** (the runtime holds the webcam, so vspark can't show it itself): the
**Camera preview** button in the behavior's properties opens `LearnedPreviewWindow` (frontend
`components/LearnedPreviewWindow.tsx`, mounted by `TopBar` from `windowsStore.learnedPreviewBehavior`), a
draggable floating window with **Picture** / **Landmarks** checkboxes and a size (320/480/640 px), kept in
`localStorage`. It subscribes over /ws with `{kind: 'learned_preview', behaviorId, image, landmarks}`, repeated
every 3 s (survives reconnects), and sends both false when it closes. The backend's `PreviewHub`
(`learned_tracker/preview.ts`, owned by the VMC manager) keeps subscriptions per behavior and socket (dropped on
socket close) and sets the runtime to the union via `LearnedRuntime.setPreview` (stdin
`{"cmd":"preview","image":bool,"landmarks":bool}`, resent at spawn; not a saved option). The runtime then sends
a `preview` event per processed frame (~10/s: the detector's mirrored 320x240 frame as base64 JPEG, ~6 KB, and/or
normalized 2D landmarks pose/hands/face, ~10 KB with the face mesh); `LearnedRuntime.onPreview` hands it to the
hub, which sends `learned_preview_frame` only to subscribed sockets, stripped to what each asked for (not a
broadcast: viewer pages and OBS sources are tabs too). The frontend routes it through `learnedPreviewStore.ts`
to the window, which draws the picture and the overlay with `CameraCapture.drawLandmarksSync` (same colours and
legend as the Media Input window). Nothing is sent while no window is open. Needs a runtime with the `preview`
command (motiontracker after v0.2.0); an older one answers "unknown command".

**Tracker** (config `tracker`, default `mg3`): which tracker the runtime runs (motiontracker v0.5.0+: `mg3`, `m1`,
`s2h`, `nz2b`, `algo`, as far as the installed runtime has their models). Sent over stdin
(`{"cmd":"tracker","name":...}`) at spawn when not the default and live on change; the runtime keeps the camera
running and answers with a `tracker` event. `RuntimeStatus.tracker` / `trackers` come from the `ready` and `tracker`
events; the properties dropdown lists `trackers` (labels translated by name, `learned.trackerOptions`) and warns when
the runtime runs a different tracker than configured (an older runtime answers "unknown command" and stays on mg3).

<a id="screen-fit"></a>**Screen fit** (config `screenRefine`, default off): row "Screen fit" in `LearnedTrackerProps`,
checkbox `vs-learned-refine`, label "Match arms and hands to the camera image". While it is on and the runtime is
running but not applying it, the state line `vs-learned-refine-state` shows the runtime's reason ("Not applied: ...",
from `RuntimeStatus.refine.reason`), or "Not available in this runtime version" when the runtime sent no `refine`
event. The runtime applies it for the trackers `mg3`, `s2h`, `nz2b` and `m1`; for the deterministic tracker it
reports "not used by this tracker". While the checkbox is on, a number input `vs-learned-refine-fx` ("Focal length",
step 0.05; config `refineFx`) is shown, with a tooltip explaining the unit: image widths, 0.5 / tan(half the
horizontal field of view); 1.0 is about 53 deg. The input shows 1 while nothing is saved and clamps what is typed to 0.2..10; a saved value outside that range is
sent as null (the runtime's default 1.0). The value
the runtime reports is in `RuntimeStatus.refine.fx`. Owner decision 2026-12-05: the focal length is a plain input
for now, no calibration step. Locale keys `learned.refine` / `refineLabel` / `refineInactive` / `refineUnsupported` /
`refineFx` / `refineFxHint` (en, de).
`e2e/controls-manifest.json` was re-blessed for the controls; no e2e test exercises them. **Status:** released in motiontracker v0.6.0 (2026-12-07), which `MOTIONTRACKER_RUNTIME` pins, so the toggle works
with the downloaded runtime; an older runtime shows "Not available in this runtime version".

Unexpected exit: restart with backoff 2 s / 5 s (the last repeats; capped at 5 s, owner 2026-11-23: someone is
usually waiting for it); a run longer than
60 s resets the backoff. A failed spawn (`uv` missing → ENOENT) is handled like a crash. A missing
runtime (`service/pyproject.toml` not found) is reported as an error without spawning (the message
points to the download); the next `syncBehaviors` pass tries again.

**Manual restart**: the panel's **Restart runtime** button (`vs-learned-restart`) calls
`POST /api/learned-tracker/:behaviorId/restart` → `VmcManager.restartLearnedRuntime` →
`LearnedRuntime.restartNow()`: a fresh process (also when one is running), at once when a crash retry
is pending, backoff reset. Added 2026-11-23 after the webcam dropped off USB and the runtime waited on it:
a runtime blocked waiting for camera frames doesn't read its stop command, so it ends by SIGTERM after
3 s. That holds for runtimes before motiontracker v0.7.0. From v0.7.0 the runtime reads `stop` while
its camera is stalled (no leftover runtime processes after a vspark restart) and exits with an error
when the camera sends no frames for 5 s; vspark shows that as the behavior's error status and retries
with the usual backoff.

## Runtime status

`LearnedRuntime` publishes every change via `publishTracking({ behaviorId, runtime })`, i.e. as the
`runtime` field of the behavior's tracking document in the `server_status` collection (see
[mesh.md](mesh.md#runtime-state-the-runtime-channel)). Fields (`RuntimeStatus`, mirrored by the
frontend's `LearnedRuntimeStatus`):

| Field | Meaning |
|-------|---------|
| `state` | `starting` / `running` / `error` / `stopped` |
| `message` | error text, or what a slow start is doing (first start: uv installs the runtime, can take minutes) |
| `fps` | frames processed per second (runtime target 10) |
| `latencyMs` | camera capture → bones sent, ms (may be null) |
| `detectMs` | MediaPipe detection time per frame, ms |
| `modelMs` | learned model + conversion time per frame, ms |
| `present` | share of frames with a detected body, 0..1 |
| `model` | model run name from the `ready` event |

The properties panel shows these as a status line (state colour, fps, latency, model time, errors).

## Configuration

Behavior config (`defaultConfig`): `{ camera: 0, port: 39541, mirror: false }`. The properties panel
edits the camera (`camera`, `cameraId`, `cameraName`; select filled from the runtime's camera list,
with a Refresh button; see [Camera selection](#camera-selection)) and `port`, and shows the VMC
`CalibrationSection` on the `learned-tracker:` graph.

### Camera selection

Added 2026-12-08 (commit bb5f6973). The camera is stored by its persistent device id, with the name
as fallback, because the index (`/dev/videoN` on Linux) changes when a camera is replugged.

Config fields:

| Field | Meaning |
|-------|---------|
| `camera` | index, as before; what the runtime opens when the other two are unset (older configs) |
| `cameraId` | `string \| null`: the `id` from the camera list |
| `cameraName` | `string \| null`: the `name` from the camera list |

The runtime (motiontracker v0.7.0) resolves id → name → error "camera not connected". A runtime
older than v0.7.0 (e.g. one set via `learnedTracker.runtimePath`) rejects a non-numeric `--camera`.

Picker (`LearnedTrackerProps`, helpers in `components/editor/learnedCamera.ts`):

- `configuredCamera(cfg, cameras)` finds the connected camera a config means, the way the runtime
  does: by id, then by name; by index for a config with neither. `storedByDevice(cfg)` is true when
  the config has an id or a name.
- Picking a camera stores `cameraConfigOf(camera)`: id, name and the index it has now.
- A config with only an index adopts the id of the camera at that index once the camera list is
  loaded (one config write, only while the panel is open, and only when that camera has an id).
- A stored camera that is not in the list shows as "<name> (not connected)" (locale key
  `learned.cameraMissing`, en + de) instead of meaning whatever sits at the old index. An
  index-only config whose index is not in the list still shows as `learned.cameraIndex`.

Limits: two cameras of the same model and serial share an id; there are no persistent ids off Linux
for now (`id` is null there, so only the name fallback applies, and names there are "camera N").

### Runtime location

`learnedRuntimeLocation()` returns `{ dir, source }`; `learnedRuntimeDir()` is its `dir`. First
match wins:

1. `env` — env `VSPARK_MOTIONTRACKER_PATH`
2. `config` — `learnedTracker.runtimePath` in `config.json` (`VSPARK_CONFIG_PATH` or
   `<install dir>/config.json`; relative paths resolve from the install dir)
3. `download` — the pinned runtime, if downloaded and verified (`isDownloaded()`)
4. `checkout` — the nearest `motiontracker` folder containing `service/pyproject.toml` beside the
   install dir or any of its parents (in dev the install dir is `packages/backend`, so
   `~/projects/motiontracker` next to the vspark repo is found)
5. `missing` — `dir` is where the download would go

The runtime also needs `uv` on PATH. A checkout needs an exported model bundle (motiontracker
`service/README.md`, Setup); the download includes the bundles.

## Runtime download

`download.ts`, same pattern as the output windows' Electron download (`output_window/runtime.ts`,
see [compose.md](compose.md)):

- **Pin** `MOTIONTRACKER_RUNTIME`: `version` (v0.7.0, cameras by device id), `asset` (`motiontracker-runtime-v0.7.0.zip`),
  `sha256`, `bytes` (download size, ~42.6 MB with the joint models, shown before the download starts), `folder` (top
  folder in the zip, `motiontracker-v0.7.0`), `repo` (`fennsorenn/motiontracker`). Each motiontracker release bumps the pin
  (motiontracker `dev-notes/modules/service.md`, Releases); a new folder means vspark offers the download again,
  the old version's folder stays in `runtime/` until deleted. The zip holds `core/`, `service/`
  and the model bundles; uv still builds the Python environment on first start.
- **`ensureLearnedRuntime`**: fetches
  `https://github.com/<repo>/releases/download/<version>/<asset>`, hashes while streaming, rejects a
  SHA-256 mismatch, unpacks with `extract-zip` into a staging dir, checks for
  `<folder>/service/pyproject.toml`, writes a `.vspark-verified` marker, then renames into
  `<runtime cache>/<folder>`. Runtime cache: `VSPARK_RUNTIME_DIR`, else `<install dir>/runtime/`
  (in dev `packages/backend/runtime/`, gitignored; in-app updates leave it alone). No-op when
  already downloaded.
- **`startRuntimeDownload`**: one download at a time (a second call joins it); `downloadStatus()`
  is `idle` / `downloading` (+ `progress` 0..1) / `error` (+ `message`).
- **`onRuntimeInstalled`** listeners run after a successful download. `VmcManager` registers
  `refreshLearnedRuntimes()`, which re-applies every Learned Tracking runtime so it restarts on the
  downloaded copy (a changed `runtimeDir` restarts the process).

Routes:

- `GET /api/learned-tracker/runtime` → `{ version, bytes, source, dir, downloaded, download }`
  (`download` = `downloadStatus()`).
- `POST /api/learned-tracker/runtime/download` starts the download in the background and returns
  the same body; the client polls GET for progress.

Frontend: the **Install** row in `LearnedTrackerProps` (`vs-learned-install`,
`vs-learned-download`) shows where the runtime comes from, a **Download runtime** button with the
size, progress (polls every 500 ms while downloading) and errors, and a hint when env/config
overrides the download. The camera list reloads after the download.

**Releasing a new runtime:** in motiontracker, `tools/release/package-runtime.sh <tag>` prints the
zip and its SHA-256; upload the zip to the GitHub release; update `MOTIONTRACKER_RUNTIME`
(`version`, `asset`, `sha256`, `bytes`, `folder`).

## Camera list route

`GET /api/learned-tracker/cameras` runs `uv run --project <runtime dir>/service mtservice --list-cameras`
(timeout 5 min, since the first call may install the runtime) and returns
`{ ok: true, data: { cameras: [{ index, name, id }] } }` from the last stdout line (`id`: the
persistent device id, null where the system has none, which is anything but Linux for now; see
[Camera selection](#camera-selection)). Failures (uv missing,
checkout broken, unparseable output) return 502 `RUNTIME_UNAVAILABLE` with a message.

## Camera

The runtime opens the webcam itself (OpenCV in the child process), not through the browser. The
in-browser [MediaPipe tracker](mediapipe-tracker.md) and Learned Tracking can't use the same webcam
at the same time; the help page tells the user to turn off camera tracking on that webcam. Nothing in
vspark detects or prevents the conflict today.

## Open points

- Camera by device id (merged into `dev` 2026-12-09 and released in v0.18.0, with the pin on
  motiontracker v0.7.0): not tried in the live app yet.
- `/MT/Conf` confidences are not consumed.
- Whether vspark should also interpolate face values itself is open (the runtime already glides
  them at 60 Hz).
- `/MT/Root` (hip position) and `/MT/Up` are sent by the runtime but ignored by vspark.
- The motiontracker OSC namespace (`/MT/*`) is marked provisional on the runtime side.
