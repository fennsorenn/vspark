# OBS Integration {#obs}

vspark can both _react to_ what OBS is doing and _control_ OBS back — all from
the **Logic** tab. Switch scenes on a timer, start the replay buffer when a
viewer appears, duck your music while you talk, celebrate a saved clip.

## Connecting vspark to OBS {#obs-websocket}

All of this runs over **obs-websocket**, which ships with OBS. Turn it on once:

1. In OBS, open **Tools → WebSocket Server Settings** and enable the server.
2. Copy the **Server Port** and **Server Password** shown there.
3. In vspark, open **Settings → Accounts → OBS Connections**, click **+ Add
   OBS** and paste them in. When OBS runs on the computer that runs vspark
   (the usual setup), the host stays `localhost`.

**OBS on another computer:** enter that computer's address as the **Host**
(and allow the port through its firewall). The OBS nodes below work over such
a connection, but [Add to OBS](topic:compose#add-to-obs) and OBS window
capture need OBS on the computer that runs vspark: the sources they add point
at that computer.

The connection lives on the backend and reconnects on its own. Its state is
shown as a pill next to the connection in Settings → Accounts, and the **OBS
Connection State** node lets your graph react when the link drops or returns.

Without a connection, the OBS nodes below do nothing — and say so in the
backend log, naming the node and the reason.

## The Output button {#output-button}

The **Output** button in the top bar is the one place to get your scenes into
OBS. It shows the state of the project's OBS connection:

- **Output** — the project has no OBS connection yet.
- **Output · OBS connected** (green) — the connection is up.
- **Output · OBS offline** (amber) — a connection is set up, but OBS is not
  reachable right now: it is not running, its WebSocket server is off, or the
  password is wrong. vspark keeps trying to reconnect.

Click it to open the Output popover:

- **The OBS row** says the same in words, with OBS's error when there is one.
  **Connection…** (or **Set up…** without a connection) opens **Settings →
  Accounts**, where the connection lives.
- **Compose scenes** — one row per compose scene. **Add to OBS** puts the
  scene into the scene OBS is showing right now (it works only while OBS is
  connected). To add it into a new OBS scene instead, use
  [Add to OBS](topic:compose#add-to-obs) in the compose scene's settings.
  **Open** shows the scene's viewer page in a new tab, and **Copy link** copies
  its address, for a Browser Source you add by hand.
- **Cameras** — one row per camera, with **Open** and **Copy link**. A camera's
  page shows only that camera's 3D view, without any compose layers.

Escape or a click outside closes the popover.

## Reacting to OBS {#events}

These nodes fire when something changes in OBS:

- **OBS Scene Changed** — fires when the active program scene changes. Outputs
  the new scene's name and canvas size. Set a scene name in the node to react to
  only that scene.
- **OBS Output State** — fires when streaming, recording, the replay buffer, or
  the virtual camera starts or stops. Outputs which output changed, the
  transition (started / stopped / paused / saved …), and whether it is now on.
  A saved replay clip is a great trigger for a celebration animation.
- **OBS Volume Changed** / **OBS Mute Changed** — react when you move a fader or
  mute a source.
- **OBS Connection State** — react when the OBS link connects or drops.

## Controlling OBS {#actions}

These nodes tell OBS to do something when triggered:

- **OBS Set Scene** / **OBS Set Transition** — switch the active program scene or
  the active transition, by name.
- **OBS Control** — start/stop streaming, recording (and pause/unpause), the
  replay buffer (including _save_), or the virtual camera.
- **OBS Set Volume** / **OBS Mute** — set an audio input's volume (in dB or as a
  linear multiplier) or mute / unmute / toggle it. Great for ducking music on a
  donation, or a boss-key mute.
- **OBS Replay Path** — fetch the file path of the last saved replay clip, so you
  can do something with the file itself.

> **Browser Source page permissions no longer matter.** Earlier versions of
> vspark sent scene and output control through the OBS Browser Source, where OBS
> quietly ignored anything above the source's permission level — actions could
> fail with nothing to show for it. Everything now goes over obs-websocket, which
> has no such gate and reports every failure. You can leave the Browser Source's
> page permissions alone.

## Scenes that are not on air {#off-air}

Every compose scene you add to OBS keeps rendering, even while OBS shows a
different scene. With several scenes, that adds up. Under **Settings → Video**,
switch on **Slow down scenes that are not on air**: those scenes stay loaded, so
OBS switches to them at once, but they render far less while OBS doesn't show
them.

- **Frame rate while not on air** — 2 fps by default. A low rate keeps OBS's
  preview and the first frame after a switch close to current. **0** stops
  rendering completely; after a switch, OBS may show an old frame for a moment
  until rendering resumes.
- **What counts as on air** — with an [OBS connection](#obs-websocket), what
  OBS has in its program scene, nested scenes included. This works for browser
  sources and output windows. Without a connection, a browser source still
  knows from OBS itself whether it is shown; an output window then renders
  normally.
- **When nothing is known** — no connection, OBS not answering, a page in an
  ordinary browser tab: the page renders normally.

Only the 3D and camera views slow down. Videos and animated text or alerts in a
scene keep playing.

## Reacting to viewers appearing {#lifecycle}

The **Client Lifecycle** node fires whenever a render client — an OBS Browser
Source or an ordinary browser tab — showing your scene connects or disconnects.
Use it to play an entrance animation when your overlay appears on screen, or to
idle when it goes away. It also reports how many clients are currently
connected. This one needs no OBS connection at all. To tell several sources
apart, give each one a stable marker by adding `?obsTarget=name` to its URL and
filtering on it in the node.
