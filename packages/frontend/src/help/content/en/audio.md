# Audio output {#audio}

Your project makes sound in several ways: **Play Sound** steps and nodes,
text-to-speech, and the audio of video and audio layers and objects. Every page
that shows your project — an OBS browser source, a vspark output window, a
browser tab — could play that sound. If they all did, OBS would hear every sound
two or three times.

So exactly one place plays it. You choose which in **Settings → Audio**. The
tab also shows which page is playing right now.

The **editor** never counts: it plays sound only while **audio preview** is on,
so you can listen in while you work.

## Modes {#modes}

- **Viewer: automatic** — vspark picks one page by itself: an output window if
  one is open, otherwise an OBS browser source, otherwise a browser tab. If OBS
  tells vspark which scene is on air, the page showing that scene wins (see
  [On air](#on-air)). If several pages could play and OBS doesn't tell, one is
  picked and the tab says so.
- **Viewer: pick scenes** — the viewers of the compose scenes you tick play the
  sound. If a scene is open both in an output window and somewhere else, it
  plays in the window. You can tick several scenes, but if OBS shows more than
  one of them, their media are heard twice. Project sounds always play only
  once, in the first picked scene.
- **Dedicated audio: browser source** — a separate **audio page** plays all
  sound, and every viewer stays silent. Copy its address from the tab and add it
  to OBS as its own Browser Source (tick *Control audio via OBS*).
- **Dedicated audio: application capture** — the audio page runs in a hidden
  vspark window. In OBS, add **Application Audio Capture** and pick the vspark
  output window app. vspark starts the window by itself while this mode is on.

The audio page plays the project sounds and the media of the scenes on air.
Without an OBS connection it plays the scenes ticked in the tab, or, with none
ticked, the scenes open in a viewer. A 3D audio object plays there without its
position in space, since the audio page has no camera to hear it from.

## Output device {#device}

Pages in a vspark output window — the windows for OBS Window Capture and the
audio window — can play to a chosen **output device** instead of the system
default, for example a virtual audio cable that OBS records as an input. The
list shows the devices the open output windows see.

## On air {#on-air}

vspark knows which scene is on air from your **OBS connection** (see
[OBS Integration](topic:obs#obs-websocket)): the compose scenes shown in the OBS
program scene. Without a connection, an OBS browser source still reports when
OBS shows it. Output windows can't report this; there the mode decides alone.
