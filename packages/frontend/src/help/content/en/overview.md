# Welcome to vspark {#overview}

vspark turns live motion into a 3D character on screen. You bring in movement
(from a webcam, a phone, or tracking gear), point it at a virtual avatar, and
vspark streams the result to a viewport you can put on stream or record.

You don't need to know any of the technical details to get started — this guide
explains each part in plain language. Look for the small **?** buttons around
the app: hover for a quick hint, click for the full explanation.

## The main pieces {#pieces}

vspark is organised into four areas. The tabs on the left switch between them:

- **[Stage](topic:scene)** — the 3D world. Your avatar, cameras, and lights all
  live here. This is what gets shown to your audience. Inside it you work with:
  - your **[avatar](topic:avatar)** — the character itself: how it loads,
    moves, shows expressions, and looks;
  - **[behaviors](topic:behaviors)** — the "drivers" attached to a node that
    make things move, such as reading your webcam or your microphone.
- **[Compose](topic:compose)** — a 2D layer layout on top of the 3D scene
  (overlays, images, webcam frames) for your final stream look.
- **[Logic](topic:logic)** — optional automation: make things happen in
  response to events (for example, a chat message or a channel reward).
- **[Actions](topic:actions)** — ready-made automations for common stream
  moments, set up with a form instead of wiring nodes: a hotkey that plays a
  clip, a chat command that replies.

## A typical first session {#first-session}

1. Add an **avatar** to the Stage and load a `.vrm` character file.
2. Attach a **behavior** that captures your movement (webcam tracking or VMC).
3. Watch your avatar come to life in the viewport.
4. Optionally add **Logic** and **Compose** layers to react to your stream.

Each of those steps has its own page in this guide — use the topic list on the
left, or the **?** buttons next to the controls in the app.

## Sound in the editor {#editor-audio}

The editor is quiet by default, so you can work without hearing every sound
and alert. The **Sound off / Sound on** button in the top bar switches that for
this editor tab: audio and video objects, sounds that actions play, and
generated speech. Viewers always play audio, whatever the button says.

## Changing the language {#language}

Use the language selector in the top bar to switch between **English** and
**Deutsch**. Your choice is remembered the next time you open vspark.

## What the editor remembers {#remembered}

The editor remembers which sections, groups and tree branches you opened or
folded, in this browser: they look the same after a reload. Sections that
every object has (for example **Materials**) are remembered once for all
objects; tree branches, material slots and bones each for themselves. A
different browser or computer starts with its own.

## Renaming a project {#rename}

On the start page, click a project's name on its card (or open the card's
**⋯** menu and choose **Rename…**) and type the new name; **Enter** keeps it,
**Esc** leaves it as it was. Click the description, or **Add a description**
when there is none (or choose **Edit description…** in the **⋯** menu), to
change it; **Ctrl+Enter** or clicking elsewhere keeps it.

To delete a project, choose **Delete project…** in its card's **⋯** menu.
vspark asks first, because a deleted project can't be brought back. Export it
first if you might want it again (see
[Exporting and importing projects](#export-import)).

With no projects yet, the start page offers **+ New project**, **Import a
project…** and a link to [A typical first session](#first-session).

## Active and inactive projects {#active}

Each project on the start page has an **Active** switch. The short note next
to it says what the switch means right now: **tracking and output are live**
while it is on, **off** while it is off. Any number of projects can be active
at once.

An **inactive** project keeps everything: you can open it, edit it and export
it. But nothing in it runs: no behaviors (tracking receivers, breathing, lip
sync…), no logic graphs, actions or hotkeys, no autoplay clips or media, and no
Twitch, StreamElements or OBS connections. Viewers still show its scene, but
nothing in it moves.

Switch a project off when you are not using it, so it doesn't use your computer
or hold on to ports and accounts. When you open an inactive project, a strip
under the top bar says so; click **Activate** there to switch it on.

## Exporting and importing projects {#export-import}

To move a project to another computer, keep a backup, or give a copy to
someone, click **Export…** on its card on the start page. Choose what goes into
the file, then click **Export**. vspark saves a `.vspark` file:

- **Project data** — scenes, objects, behaviors, logic, actions, presets and
  settings.
- **Asset files** — the models, sounds, animations and images of the project.
- **Logins and passwords** — account tokens, app secrets and the OBS password.
  This is off unless you turn it on. Without it, your accounts and connections
  are still in the file, but you log in again after importing. Only include
  logins if you keep the file to yourself.

A file without project data is an **asset pack**: just the files, for sharing
models and sounds.

To import, click **Import…** at the top of the start page and pick a `.vspark`
file. A project file becomes a **new project**. You can import it next to the
project it came from, and as often as you like. When you import an asset pack,
vspark asks which project the files should go into.

An imported project starts **inactive** (see [Active and inactive projects](#active)):
nothing in it runs until you switch it on. If you activate a copy next to its
original, both may try to receive tracking on the same port: turn the receivers
off in one of them, or keep one of the two inactive.

A file from a newer vspark version can't be imported. Update vspark first.

## Duplicating a project {#duplicate}

To try something out without touching a project, open its card's **⋯** menu
on the start page and choose **Duplicate**. vspark makes a full copy next to
it, called "*name* (copy)": scenes, objects, behaviors, logic, settings, the
asset files, and the logins and passwords too, because the copy stays on this
computer. You can rename the copy afterwards.

A big project takes a while to copy; its card shows **Duplicating…** and how
long it has taken so far. You stay on the start page, and a notice with an
**Open** button appears when the copy is ready.

Like an imported project, the copy starts **inactive** (see
[Active and inactive projects](#active)), so it doesn't fight the original
over tracking ports and accounts. Switch it on when you want to use it, and
keep the original off at the same time if both receive tracking on the same
port.

## Colours {#colours}

Every colour field shows a small swatch. A checkerboard behind it shows
through where the colour is transparent; a red diagonal line means no colour
is set yet. Click the swatch to open the colour picker:

- Drag in the large field and on the hue bar to choose the colour. The change
  is saved when you let go.
- Where a colour can be **transparent** (text, frames and backgrounds on the
  2D stage, feed nodes in the 3D scene, most look colours of overlays), a
  third bar sets the transparency. Such a colour is saved as an eight-digit
  code, for example `#ff880080` for half-transparent orange. Colours of the
  3D scene (lights, materials, particles, effects, 3D text) and chroma-key
  colours have no transparency; their picker says so.
- Type a colour code into the field below the picker and press Enter, for
  example `#ff8800`.
- The **pipette** button picks a colour from anywhere on the screen. A colour
  picked this way keeps the transparency the field already had.

Click outside the picker or press Escape to close it.

## Keyboard {#keyboard}

- **Esc** closes the window or menu on top, one at a time: a question asked
  inside Settings closes and Settings stays open. In a field you have just
  changed, **Esc** first puts the old value back.
- **Right-click menus** work with the keyboard too: the **arrow keys** move
  through the entries, **Enter** runs one, **→** opens a submenu and **←**
  closes it, **Esc** closes the menu. Where an entry has a key of its own
  (**Ctrl+C**, **Ctrl+D**, **Del**), the menu shows it on the right.
- **Number fields** keep a value when you press **Enter** or click
  elsewhere; **Esc** puts the old value back. On a slider, click the number
  to type a value.
- In the lists of the editor (objects, layers, files, presets, actions,
  looks, logic), **Delete** or **Backspace** removes the selected entries.
- **F2** renames the selected scene (Stage tab) or the open logic graph
  (Logic tab) right in its row.

## Settings {#settings}

**Settings** in the top bar opens one window with a tab for each area:

- **Video** — how your output pages render, such as slowing down scenes that
  are not on air (see [Scenes that are not on air](topic:obs#off-air)).
- **Audio** — which page plays your project's sound (see [Audio output](topic:audio#audio)).
- **Accounts** — your Twitch and StreamElements accounts and OBS connections
  (see [Streaming](topic:streaming#what)).
- **Updates** — the installed version, the release channel and updates.
- **Plugins** — install, update and manage plugins (see [Plugins](topic:plugins#manage)).

A yellow dot on the button or a tab means something waits for you there, such as
a plugin update.

## Updating vspark {#updates}

vspark checks for updates automatically in the background. When a new version
is available, a notification appears in the top bar. Click it, or open
**Settings → Updates**, to see what has changed and install the update.

**How it works.** Click **Update Now**. vspark asks first, then downloads the
new version while you keep working and restarts on its own as soon as the
download is complete. Your projects are preserved — no manual file-moving is
needed. While vspark restarts, output pages and OBS browser sources lose the
picture until it is back, so avoid updating during a live stream.

**Release channels.** You can choose how cutting-edge your updates are:

- **Stable** — thoroughly tested releases recommended for everyday use.
- **Recent** (beta) — finished features that are still being polished. Mostly
  reliable, but occasional rough edges are possible.
- **Experimental** (alpha) — the latest work-in-progress builds. Great for
  trying new things early, but expect occasional instability.

Switch channels in the **Updates** panel at any time. vspark will check for the
newest release on the selected channel straight away.
