# Compose {#compose}

**Compose** is the 2D layout view for your stream. While the [Scene](topic:scene)
handles your 3D world — avatar, lights, cameras — Compose lets you place flat
layers on top of (or behind) that 3D render to build the final on-screen look
your viewers see. Think of it like a stack of transparent slides sitting in
front of your camera.

## Overview {#overview}

Open the **Compose** tab to see the layer tree on the left and a live preview
of the output in the centre. Each **Compose Scene** is a named layout you can
switch between — for example one layout for face-cam and another for a full-body
shot. Layers within a scene stack on top of each other; the order you arrange
them determines what appears in front.

To start a new layout from an existing one, right-click the scene and choose
**Duplicate scene**. The copy gets all the scene's layers, including widgets
such as alerts with their logic and animations, and works on its own: changes
to the copy don't affect the original.

To rename a scene, select it and click its name at the top of its settings
(or open **Scene settings** in the preview toolbar).

## The preview toolbar {#canvas-view}

The bar above the preview always shows, whatever is selected:

- The scene's **name**, its **resolution** (for example **1920 × 1080**) and how
  many layers it has. Click the resolution to open the scene settings.
- **Scene settings** — the scene's name, resolution, OBS window capture, Add to
  OBS and preview background, in a panel under the button. Your layer
  selection stays as it is.
- **Add to OBS** — puts this scene into OBS (see [Add to OBS](#add-to-obs)).
- **Snap** and **Attach to bone** — switch [snapping](#positioning) and
  [attach mode](#attach-bone) on and off. A highlighted button is on.
- **−**, the zoom level, **+** and **Fit** — zoom the preview. **Fit** shows
  the whole stage and follows the panel's size; the zoom level is the real
  size, so **100 %** is one stage pixel per screen pixel (click the
  percentage to jump there). A zoom you chose stays the same when the panel
  is resized. Switching to another scene goes back to **Fit**.
- **↗ Viewer** — opens what your viewers see (the same page OBS shows) in a
  new tab. The **↗** on the scene row in the tree does the same.

With the mouse over the preview:

- **Alt + scroll** zooms in or out around the mouse pointer.
- Hold **Space** and drag, or drag with the **middle mouse button**, to move
  the stage around.
- The layer a click would select gets a thin outline, and over the selected
  layer the cursor turns into a move cursor.

Zoom and position are only for you while editing; they don't change the
output.

On a scene row, **+** adds a layer (it opens the Create palette), the arrow
icon opens the scene's broadcast viewer, and **⋯** holds **Delete scene**.
Right-click the row for everything else.

## Layers {#layers}

A layer is one flat element in your Compose Scene. Among the kinds:

- **Image** — a still picture from your assets. Use it for frames, logos, or
  any static graphic that sits over the 3D render.
- **Video** — a video file that plays back in the layout. Supports autoplay
  (starts when the layer becomes visible — with an OBS connection, when OBS
  switches to a scene showing it), looping, and chroma-key (green-screen
  removal). Every viewer shows the same moment of it; which page plays its
  sound is set in [Audio output](topic:audio#audio).
- **Browser source** — a live webpage rendered inside a layer. Useful for
  alert boxes, donation tickers, or any web-based overlay tool.
- **Template / feed** — a dynamic layer powered by data from your stream (see
  [Feed layers](#feed) below).
- **Frame** — only a frame, drawn around the layer's box (see
  [Frames](#frames) below).
- **Cut-out** — a see-through hole in the layers below it, for a game
  capture behind the overlay (see [Cut-outs](#cutouts) below).

Select a layer in the tree to edit its settings in the Properties panel on
the right. To rename it, click its name in the tree once it is selected, choose
**Rename…** in its right-click menu, or press **F2** with the layer selected:
the name turns into a field right in its row. **Enter** or clicking elsewhere
keeps the new name, **Esc** the old one.

Each layer row shows its name and, below it, its kind — with the camera of a
camera view, the scene a scene include shows, or how many layers a group holds.
The lock, eye and **⋯** buttons show when you point at the row, move to it
with **Tab**, or select it (also when several are selected): the lock keeps the
layer from being moved in the preview, the eye hides or shows it, and **⋯**
opens the [layer menu](#layer-menu), the same one a right-click opens, with
**Delete** and everything else. When idle, a locked layer keeps a grey lock, and a hidden layer
its red crossed eye and a dimmed name. On a camera view, the **3D** lock stays
in view: gold while 3D objects in it can't be clicked. A layer with layers
inside has an arrow to fold them away; the tree remembers it. Shift-click and
**Ctrl+A** skip the layers of a folded group, and dropping a layer into a
folded group unfolds it.

The selected row also reads, for example, **1 clip · no logic**: click either
to jump to the layer's **Clips** or **Logic** section at the bottom of its
Properties, where you add, paste and open its clips and logic graphs. Any
other layer that has clips or logic graphs shows a small clapperboard (clips)
or flow-chart icon (logic) after its name instead: point at it for how many,
click it to select the layer and jump to that section.

A hidden layer can't be clicked in the preview, and neither can a layer inside a
hidden group or a hidden included scene — select it in the tree instead. A
hidden layer selected in the tree still shows its outline and handles in the
preview: drag inside its outline to move it, or use the handles to resize or
rotate it.

To add a picture, video or sound, drag it from the asset drawer at the bottom
(or from your desktop) onto the layer tree or the preview. Dropped **onto** a
layer of the same kind — an image onto an image layer — it **replaces** that
layer's file; hold **Shift** to add it as a new layer instead. Dropped onto a
group, it goes into the group. Tiles from the Create palette can be dropped onto
the preview too, and the new layer appears where you drop it.

## The layer menu {#layer-menu}

Right-click a layer — its row in the tree **or** the layer itself in the
preview — for its menu. Both places show the same menu. In the preview it
belongs to the front-most layer under the pointer that a click could select
(locked layers are skipped, as by a click), and that layer becomes selected.
Over the 3D objects of a camera view it is the camera view layer's menu.
Over an empty part of the canvas nothing opens.

- **Rename…** (**F2**) edits the name in the layer's row.
- **Copy layer**, **Duplicate layer**, **Paste layer as child** (when a layer
  is copied), **Paste logic here** (when logic is copied) and **Dissolve
  composite** (on a composite).
- **Bring to front** (**Ctrl+Shift+↑**) and **Send to back**
  (**Ctrl+Shift+↓**) move the layer to the top or the bottom of its level,
  **Bring forward** (**Ctrl+↑**) and **Send backward** (**Ctrl+↓**) one step
  (see [Layer ordering](#ordering)).
- **Group selection** (**Ctrl+G**) puts the layer into a new group, and on a
  group **Ungroup** (**Ctrl+Shift+G**) takes its layers out again (see
  [Grouping layers](#group)).
- **Frame** picks a frame look, **Remove frame** takes it off (see
  [Frames on elements](#element-frames)).
- **Lock** / **Unlock**, **Lock 3D** / **Unlock 3D** (camera views) and
  **Hide** / **Show** do the same as the lock, 3D and eye buttons on the row.
  A layer you lock from the preview stops reacting to clicks there at once;
  select it in the tree to unlock it.
- **Send to 3D** (see below) and **Delete**.

With several layers selected, right-click one of them for the menu of the whole
selection: **Copy N layers**, **Duplicate N layers**, **Arrange** (see
[Arranging layers](#arrange)), **Group selection** (and **Ungroup** when a
group is among them), **Lock**, **Lock 3D**, **Hide** and **Delete N
layers**. Lock and Hide act on all of them: if every one is locked (or hidden)
already they unlock (show) them all, otherwise they lock (hide) them all.

## Selecting several layers {#select-layers}

- **Click** a layer to select it; **Ctrl-click** (**⌘-click** on a Mac) adds
  a layer or takes it out again; **Shift-click** selects every layer between
  the last one you clicked and this one, as the list shows them. **Ctrl+A**
  selects all layers of that compose scene, **Esc** (in the list or the
  preview) clears the selection.
- The preview outlines every selected layer and draws one dashed box around
  them all. Dragging on the preview moves all of them together (locked
  layers stay put), and **Ctrl+Z** undoes it in one step. The handles to
  resize and rotate belong to the layer you clicked last.
- The Properties panel shows what the selected layers have in common:
  position, size and rotation at the top, then their kinds with a count (for
  example "3 Image · 1 Text"). A change at the top goes to every selected
  layer. Click a kind to open its settings: a change there goes to every
  selected layer of that kind — only the value you changed, so their other
  settings stay. With only one kind selected, its settings are open right
  away. A field shows **mixed** when the layers have different values in it.
  The name stays per layer.
- **Delete** (the Delete or Backspace key, or the right-click menu) removes all selected layers
  after one question — and if some of them contain other layers, one choice
  for all: delete those too, or keep them. **Ctrl+Z** brings everything back
  in one step. Parts of a composite stay where they are.
- **Drag** one of the selected layers to move them all to that spot, in the
  same compose scene; their order stays the same, and **Ctrl+Z** undoes it in
  one step.
- **Copy** several layers at once: **Ctrl+C**, **Copy N layers** in the
  right-click menu, or a drag with **Ctrl** held (dragging them into another
  compose scene moves them there). **Save** in the Presets tab makes one
  preset of all selected layers; pasting or adding it brings them back side
  by side.
- **Duplicate** with **Ctrl+D** or **Duplicate layer** / **Duplicate N layers** in the right-click menu: each
  selected layer is copied with the layers inside it and placed in the same
  spot of the tree, and the copies are selected. Parts of a composite aren't
  duplicated on their own.

## Arranging layers {#arrange}

With several layers selected, right-click one of them (in the layer list or
the preview) and open **Arrange**:

- **Space evenly horizontally / vertically**: the two outermost layers stay
  where they are, the ones between move so the gaps between them are all the
  same, whatever their sizes.
- **Even centres horizontally / vertically**: the two outermost stay, the
  centres of the others are spread evenly between theirs. With layers of
  different sizes the gaps then differ.
- **Same width / Same height (average)**: every selected layer gets the
  average width or height of the selection; each keeps its centre where it
  is.

Spacing needs three layers, a size match two. Layers are arranged with the
others in the same group (layers in different groups each with their own
group), a rotated layer by the box around it. Locked layers are left out.
**Ctrl+Z** undoes an arrangement in one step.

## Grouping layers {#group}

**Group selection** (**Ctrl+G**, **⌘+G** on a Mac) puts the selected layers
into a new group layer. The group's box fits around them, and nothing moves
on the canvas: each layer keeps its units (px or %) and its anchor, only its
numbers change to measure from the group. The group takes the place of the
front-most of them in the list, and they keep their order inside it. The new
group is selected, so you can move, turn or hide them together right away.

**Ungroup** (**Ctrl+Shift+G**) does the opposite for the selected groups:
their layers move out into the group's place in the list, again without
moving on the canvas, and the group itself is deleted. If the group was
turned, its layers keep its turn. What was set on the group itself (its
opacity, colour set or logic) goes with it.

Both are in the [layer menu](#layer-menu) too, and **Ctrl+Z** undoes either
in one step. Only layers with the same parent can be grouped (all at the top
level, or all in the same group); a layer inside another selected one goes
along with it. Locked layers and the parts of a composite can't be grouped,
and a composite can't be ungrouped. When grouping isn't possible the menu
entry is greyed out; point at it to see why.

## Layer ordering {#ordering}

![Layer stacking order](/help/diagrams/compose-order.svg)

_The 3D render (highlighted) is a layer like the others: layers above it in the list are in front of it, layers below it behind._

Layers are arranged in a list from top (front) to bottom (back). Drag a layer
**between** two rows (or to the top or bottom of a level) to reorder it there, or
drop it **onto** another layer to nest it as a child — a blue line shows a
reorder, a highlighted row shows nesting. Drop onto the empty area of a compose
scene to move a layer back to its top level, or onto **another** compose scene to
move it there. Hold **Ctrl** (**⌘** on Mac) while dropping to drop a **copy**
instead of moving.

The **Stack order** buttons in a layer's Properties do the same without
dragging: **Front** and **Back** move it to the top or bottom of its level,
**Forward** and **Backward** one step. The [layer menu](#layer-menu) has the
same four moves, and so do the keys with one layer selected (**⌘** instead of
**Ctrl** on a Mac): **Ctrl+Shift+↑** and **Ctrl+Shift+↓** for Front and Back,
**Ctrl+↑** and **Ctrl+↓** for Forward and Backward.

The 3D scene is not a fixed backdrop: it reaches the output through a
**Camera View** layer, which sorts like any other layer. Put an overlay above
the Camera View layer to show it in front of the 3D render, below it to show it
behind.

## Positioning layers {#positioning}

Select a layer and use the **Properties** panel to set its position, size, and
rotation. All values default to pixels, but you can switch to percentage units
to make a layer scale with the output resolution.

Percent is always relative to the layer's parent: a top-level layer measures
against the canvas, a layer nested in a group against the group's box, so it
scales when the group is resized. Switching a value between px and % keeps the
layer where it is. A **text** layer's font size can be in **%**
too — percent of the layer's height — so the text grows and shrinks with its
layer.

The **Anchor** setting controls which corner, edge or centre of the parent (the
canvas, for a top-level layer) X/Y measure from. For example, anchoring to the
bottom-right corner and setting X/Y to zero puts the layer in the bottom-right
corner. With a **centre** anchor, X/Y are the distance from the parent's centre to
the layer's centre, so X/Y = 0 centres the layer — and it stays centred when the
parent changes size. Switching the anchor keeps the layer where it is; only the
numbers change.

When you drag **or resize** a layer in the preview it **snaps** to the centre and
edges of its parent (the whole canvas, for a top-level layer): the layer's own
edges and centre — or the edge you're resizing — pull onto the parent's edges and
centre, and a pink guide line shows each active snap. It also snaps to the other
layers at the same level (in the same group, or other top-level layers): their
edges and centres line up with yours. Hidden layers don't count; a rotated layer
counts by the box around it. Hold **Alt** while dragging
to move freely without snapping, or toggle snapping off entirely with the **Snap**
button in the preview toolbar.

You can lock a layer in 2D so it cannot be accidentally dragged in the preview,
or lock its 3D interaction if it overlaps the 3D viewport. A locked layer looks
in the preview exactly as your viewers see it: clicks pass through it, and even
when you select it in the tree it gets no outline and no handles (the lock
shows in the layer list). That way you can lock away whatever you don't need
to touch while live.

### Keys while placing layers {#layer-keys}

- The **arrow keys** move the selected layers by one pixel of the canvas,
  **Shift+arrow** by ten. A quick series of presses is undone in one step.
- Hold **Shift** while dragging a layer to move it straight along one axis,
  while resizing to keep its proportions, and while rotating to turn it in
  15° steps.
- **Esc** while dragging, resizing or rotating cancels it: the layer goes back
  to where it was.
- **Ctrl+Shift+↑** brings the selected layer to the front of its level,
  **Ctrl+Shift+↓** sends it to the back; **Ctrl+↑** and **Ctrl+↓** move it one
  step forward or backward.
- **Ctrl+G** groups the selected layers, **Ctrl+Shift+G** ungroups the
  selected groups (see [Grouping layers](#group)).
- **F2** renames the selected layer in its row.

When an image or video layer overlaps a **camera view** layer, right-clicking it
(in the layer list **or** in the preview) offers **Send to 3D**: this creates a
matching billboard (or video plane) inside that camera's 3D scene, positioned and
sized so it lines up with where the 2D layer sat in the camera's view, then
removes the flat 2D layer — the new 3D object shows through the camera view in its
place. Handy for promoting a flat overlay into the 3D scene so it can be parented,
animated, or lit like any other object. You stay in the compose view; a notice
names the new object and its scene, and its **Show in 3D** button opens that
scene on the Stage tab with the object selected. **Ctrl+Z** undoes the whole
move.

## Editing 3D objects in a camera view {#camera-view-editing}

Click a 3D object shown inside a **camera view** layer to select it, then
manipulate it right there without leaving compose. The selected model gets a
warm orange outline that follows its shape, and a small tag above it, for
example **Avatar · 3D in Camera View**, however you selected it (on the
canvas, in the Stage tree, or elsewhere). Where something in front of the
model covers part of it, that part's outline shows dimmer, so you can still
see where the model is. The outline and the tag only show in the editor;
your viewers and OBS never see them.

While a 3D object is selected (and no layer), the Properties panel on the right
shows its settings, the same as on the Stage tab.

A [locked](topic:scene#lock) 3D object can't be clicked, dragged or scrolled
here: a click goes to whatever is behind it. Lock and unlock it in the Stage
tree or in its Properties. To keep every 3D object of a camera view still, use
the camera view layer's **3D** lock instead.

- **Drag** — move it on the plane facing the camera.
- **Ctrl + drag** — rotate it around its own axes: drag left/right to spin around
  the object's vertical axis, up/down to tip it around its side-to-side axis.
- **Ctrl + scroll** — roll it around its own front-to-back axis.
- **Scroll** — resize it under an orthographic camera, or move it toward/away from
  the camera under a perspective one.
- **Shift + scroll** — swap those two: resize under a perspective camera, or move
  along the view axis (adjust depth) under an orthographic one.

## Attach to a bone {#attach-bone}

Inside a **camera view** layer you can drag the 3D objects it shows. Turn on
**Attach mode** with the **Attach to bone** button next to **Snap** in the
preview toolbar (or hold **Shift** while dragging), then drag an object onto a model and
release it over the body part you want. The object binds to the bone that drives
that part — the one with the strongest influence there — so drop it on a hand and
it follows the hand, drop it on the head and it follows the head. While you
drag, that bone lights up on the model. Its on-screen
position is preserved, and from then on its Transform is measured relative to that
bone. Drop it clear of any model and it returns to the scene's top level, again
keeping its position. This is the quickest way to put a sword in a hand or a hat
on a head without hunting through the scene tree.

## Template / feed layers {#feed}

A **template** layer is a live, data-driven layer. It uses a small snippet of
markup (JSX-style htm syntax) that can reference data published by your logic
graph — for example a running list of chat messages, a subscriber alert, or a
current song name.

You do not need to write code to use basic templates: the built-in presets
cover common use cases like chat overlays and alert boxes. For custom layouts,
the template field accepts standard HTML elements and can reference any field
that a **set_data** node publishes into the layer's scope.

Static visual styles can be added in the **Styles (CSS)** field; dynamic styles
(colours or sizes that change with the data) go inline inside the template
markup itself.

## Frames {#frames}

A **Frame** layer draws only a frame around its box — put it over a camera view
or an image to frame it. Add one from the Create palette, then size it like any
other layer. The frame is drawn inside the layer's box.

Pick the frame's **Look**: the looks of your project's themes come first, then
the built-in ones — **Solid**, **Dashed**, **Double**, **Glow**, **Gradient**
and **9-slice image**. Below the look you set its values, such as **Colour**,
**Thickness** and **Corners** (a gradient frame always has square corners).
The icon next to each value shows where it comes from; see
**Looks & themes** in the help — hover it for details, click it to undo your own change.

- **9-slice image** uses a picture of a frame. **Slice** says how many pixels
  of the picture's top, right, bottom and left edge are the corners and sides:
  the corners keep their shape, the sides stretch (or repeat, under **Sides**)
  to fit the layer, so the frame works at any size. **Width** is how wide the
  frame is drawn. Drop an image from the asset drawer onto a frame to use it.
- **Detach and edit code…** turns the frame into your own code (**Custom**), starting from
  the look's: CSS where `:scope` is the frame's box, and optionally an HTML
  template — for example a window title bar showing `${vars.title}`.

## Frames on elements {#element-frames}

Images, videos, camera views, browser sources, feeds and cut-outs can carry a
frame of their own — no separate frame layer needed. It is drawn inside the element's
box, so the content shrinks by the frame's width and rounded corners clip it.

- In the layer's settings, **Frame** picks the frame look (**None** removes
  it). The values and **Detach and edit code…** work as for a frame layer (see
  [Frames](#frames)).
- **From look** wears the frame the element's look is made for, shown as
  for example "Panel (from look)" or "None (from look)". Change the look and
  the frame follows. The values the look fills in show paler; set your own
  over them. Picking a frame yourself keeps it, whatever the look.
- New elements start with the frame your themes name for their kind — for
  example images with a wood frame, videos with none. Set it under
  **Defaults** of a theme (see **Looks & themes** in the help). Where no theme
  names one, new elements start with **From look**.
- Hold **Alt** while dropping an image, a video or a palette tile to place it
  without its default frame.
- Right-click a layer in the tree for **Frame ▸** (pick a look) and
  **Remove frame**.
- Drag a frame look from the **Looks** dock onto an element, in the tree or
  in the preview, to frame it with that look.

A small frame icon in the tree marks the elements that carry a frame.

## Visibility {#element-visibility}

A feed — every widget is one — can say what state its content is in, and
the element sets how visible it is in each:

- **Normal** — most of the time (multiplied with the layer's opacity).
- **Idle** — while the content is idle, for example while no song plays.
- **Stand out after a change** — for **For (s)** seconds after something
  changes (a new song, a new follower, a new top supporter), the element
  shows at **After a change**, then goes back.
- **Fade in (s)** and **Fade out (s)** — how fast it gets more and less
  visible; a quick fade in with a slow fade out suits a highlight.

For example: Idle 0 %, Normal 30 %, after a change 90 % for 10 s — the song
widget is gone while nothing plays, quiet while it plays, and steps forward
when a new song starts. Idle wins: a change while nothing plays doesn't show.

What counts as idle or a change comes with the widget (a new song for the
song widgets, a new event for *Latest Event*, the goal moving up, time added
to a subathon, a new chat message). A look can say it differently (see *Idle
content* in the **Looks & themes** help). In the editor, a selected element
stays at least 25 % visible so you can still work on it.

## Text looks {#text-looks}

A text layer can use a **text look** — font, colour, weight, letter spacing,
upper case, an **outline**, a **shadow** and a **panel** behind the text
(background, padding, corners). New text layers start with the text look
your themes name as the default for **Text** (else **Plain**); an alert's
caption takes it too when the alert is placed.

The layer's own **font**, **colour** and **weight** are its values of the
look: set one and it overrides the look; click its source icon to follow the
look again. Pick **None** to draw the text with no styling. Size, alignment
and HTML stay settings of the layer.

## Image looks {#image-looks}

An image layer can use an **image look**. Two are built in:

- **Plain** draws the image as it is, with optional rounded **corners**.
- **Mask (colour)** uses only the image's **shape** (its transparent parts
  stay empty) and fills it with a **colour**. The colour follows your theme's
  **accent** colour, so changing the theme recolours the image — handy for
  icons. Use an image with a transparent background (an SVG or PNG).

Set the colour on the layer to override the theme; click its source icon to
follow the theme again. **None** draws the image with no styling. New image
layers start with the look your themes name for **Image layers** (by default
none). In a look's own code the image is available as `var(--image)` (a CSS
url) and its fit as `var(--image-size)`.

## Cut-outs {#cutouts}

A **cut-out** layer draws nothing itself: the layers **below** it are
see-through inside its box. Put one where OBS shows your game capture (or a
camera) underneath the vspark source — the background and everything else
under the cut-out leave a hole, so the capture shows there.

- It cuts through the layers below it in the **same group** (or the whole
  scene, when it sits at the top level), including what is inside them.
  Layers above it are drawn as usual.
- Give it a **frame** (a window look, for example) to draw a window around
  the hole; new cut-outs start with the frame your themes name for
  **Cut-out frame**. With a frame, the hole is only the frame's **inside**:
  the frame's border, title bar and rounded corners show what lies below
  them, and the frame's inside is always see-through, whatever colour its
  look gives it.
- Two cut-outs on top of each other look like stacked windows: the upper one
  also cuts through the lower one's frame. Move one up or down in the list to
  bring it to the front.
- In the editor a dashed outline marks the hole; the output shows nothing
  there.
- The hole is the cut-out's box (or its frame's inside) without its
  rotation, at its set position (an animated position does not move the
  hole).

## OBS window capture {#obs-window-capture}

Usually you add a compose scene to OBS as a **Browser Source** (the broadcast
viewer link). That works well, but all Browser Sources in OBS share one
browser engine. When a game runs **fullscreen with an unlimited frame rate**
and keeps your graphics card fully busy, Browser Sources can drop to a choppy
frame rate — especially with several animated Browser Sources at once.
Tabbing out of the game makes it smooth again, which is the typical sign.

For those cases, tick **Enable for OBS window capture** in the compose scene's
settings. While vspark is running, it then keeps this scene in a hidden
window — off-screen and not in the taskbar. The first time you enable it,
vspark downloads the window runtime once (about 100 MB); the settings panel
shows the progress. In OBS:

1. Add a **Window Capture** source.
2. Pick the window named **vspark – *scene name*** (the settings panel shows
   the exact name).
3. Remove the old Browser Source for this scene.

Transparency is kept, and the window keeps its full frame rate while a
fullscreen game is running. If you rename the compose scene, the window title
changes too; while OBS is connected, vspark points the Window Capture at the
new title by itself (see **Add to OBS** below).

Independent of the capture method, two settings help a lot: **limit your
game's frame rate** (in-game limiter or graphics driver), and tick **Shutdown
source when not visible** on Browser Sources you don't need in every scene.

## Add to OBS {#add-to-obs}

Once OBS is connected (**Settings → Accounts → OBS Connections**; the **Set up OBS connection** link opens it), the **Add to OBS**
button in the preview toolbar (or the same section in the compose scene's
settings) puts the scene into OBS for you — no copying links or picking
windows by hand.

For a quick add, the top bar's [Output button](topic:obs#output-button) has an
**Add to OBS** button for every compose scene: it always adds into the scene
OBS is showing right now.

1. Choose where it goes: **Into the current OBS scene** (the scene OBS is
   showing right now) or **Into a new OBS scene**, and give the new scene a
   name.
2. Click **Add to OBS**.

What vspark adds depends on **Enable for OBS window capture**:

- **Off:** a **Browser Source** named **vspark – *scene name***, showing this
  compose scene at its resolution.
- **On:** a **Window Capture** source named **vspark – *scene name* (window)**,
  pointed at the scene's hidden window. This works with OBS on Windows and on
  Linux with X11. On macOS, or with OBS on Wayland, add the Window Capture
  source by hand (see above). On Linux the hidden window is kept on a
  workspace you are not on (the desktop needs at least two workspaces); if you
  switch to that workspace you will see it there.

If the compose scene's resolution differs from the OBS canvas, the source is
scaled to fit the canvas. Adding the same compose scene again reuses its source
instead of making a copy: it is added to the chosen OBS scene and its settings
are refreshed.

If you rename the compose scene while OBS is connected, OBS follows: the window
capture looks for the window under its new title, and the source and the OBS
scene vspark made are renamed too. Names you changed in OBS yourself stay as
they are. A rename while OBS is not connected is not carried over; the next
**Add to OBS** then creates a source under the new name.
