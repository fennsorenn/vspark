# Looks & themes {#looks}

A **look** is a reusable design for one kind of element: frames, text,
images, and plugin elements such as chat overlays and widgets. A **theme** is a named set of looks
of your project, with shared values such as an accent colour or a font.

## How restyling works {#restyling}

```
Themes ─ project-wide, in the order of your theme list; the top one wins
 ├─ theme values   fonts, sizes, spacing, colours
 └─ looks          frame, text, chat … and colour sets (one is the default)
        │
        ▼  an element wears a look
Element ─ may pick another colour set, or override single colours or values
```

**A value** comes from the first of these that sets it:

1. the element (a value you set on it),
2. the look,
3. the theme — only where the look follows a theme value.

**A colour** comes from the first of these that has one:

1. a single colour set on the element,
2. the colour set the element picks,
3. the colour set the look names,
4. the colour set of the nearest group around the element, then of the
   scene,
5. the default colour set of the look's theme (or, when that theme names
   none, of the topmost theme that does).

A colour set whose colours come from a picture that isn't there yet uses
its **Without picture** set instead, else the theme's **Fallback set** (see
[Colour sets](#colour-sets)).

## Picking a look {#picking}

An element that has looks shows its **Look** in its settings as a small
preview with the look's name. Click it to pick another from preview tiles:
choices like **Custom** or **None** first, then the looks of your project's
themes in the order of your theme list, then the built-in ones. Type in the
search field to narrow the tiles, and **Enter** takes the first one; the
**arrow keys** move between the tiles and **Enter** picks the one in focus.
**Esc** closes without changing anything.
**Custom** means the element uses its own code instead of a look. Frames,
a theme's defaults and colour sets are picked the same way.

An element *follows* its look: change the look, and every element using it
changes too. **Edit look** next to the look opens it in the look editor
(see [Editing a look](#editing)); the trail at the top of the editor leads
back to the element. Custom and None have no look to edit, so the button
is not shown for them.

## Where a value comes from {#sources}

Every value of a look has a small icon in front of it:

- **Palette** — the value comes from a theme (for example the theme's accent
  colour).
- **Brush** — the value comes from the look itself.
- **Pen** (highlighted) — you set the value on this element. It overrides the
  look and the theme.

Hover the icon to see what the value is bound to. Click a highlighted icon to
remove your own value: the element then follows the look (or the theme)
again.

Values you have not set where you are editing (they follow the look, the
theme or the default) are drawn paler, so the ones you changed stand out.

Values are set on three levels — theme, look, element — and each level
overrides the one before.

### Colours from other colours {#derived-colours}

A colour value — in a theme, a look or on an element — can be worked out
from other colours instead of being fixed. Click **Σ** next to the colour:
the row then shows the result as a swatch with the formula under it, and
the **colour formula** window opens. **Adjust** (the sliders button on the
row) opens it again later.

The window shows the colour **before** and **after** your change, with the
result's code, and the **Formula** itself, which you can type into. Pick a
colour to start **From**, then move **Lightness**, **Saturation**, **Hue**,
**Opacity**, or **Mix with** another colour (**Amount** appears once you
pick one). The value changes live while you work; **Apply** keeps it,
**Cancel**, **✕** or **Esc** put back what was there, and **Reset** puts
the sliders and **Mix with** back, so the result is the **From** colour
unchanged. Only one formula window is
open at a time, and it closes without changing anything when its row goes
away (you select something else, or fold the row's group). You can also
type a formula straight into the row. It is written in CSS, so anything you
learn about CSS colours works here:

- `oklch(from var(--accent) calc(l - 0.1) c h)` — the accent, 10 points darker
- `oklch(from var(--accent) l c calc(h + 30))` — the accent with its hue turned
- `oklch(from var(--accent) l c h / 40%)` — the accent, see-through
- `color-mix(in oklch, var(--accent) 30%, var(--surface))` — mostly the panel colour, a little accent
- `contrast-color(var(--surface))` — black or white, whichever reads better on the panel
- `readable(var(--accent), var(--surface))` — the accent, made lighter or darker just enough to read well on the panel

`readable()` is vspark's own, not CSS: `readable(colour, background, ratio)`.
It keeps the colour as it is when it already reads well; otherwise it
moves its lightness (the hue stays) until the two reach the contrast ratio.
The ratio is optional: 4.5 when left out (what normal-size text needs), 3
for large text, up to 21 (black on white). A see-through background counts
as solid, since vspark can't know what will be behind it.

`var(--name)` reads another value: in a theme its other values, in a look
(and on an element) the look's own values. When the colour it reads
changes, this one follows. vspark works out the result itself, so it works
in any browser; the swatch shows it, and a red note says what is wrong
when a formula can't be worked out (the colour then falls back to the
look's plain value). **Σ** again turns it back into a fixed colour — the
one it shows now.

### Standard colours {#colour-slots}

Every theme shares the same standard colours, so built-in looks, frames
and [colour sets](#colour-sets) all know what to use:

| Colour | Used for |
| --- | --- |
| Backdrop | behind everything (a scene's background) |
| Surface | panels and cards |
| Row | a row on a panel (follows Surface until you set it) |
| Frame | frames and window edges |
| Text on frame | text on a frame (black or white, whichever reads better) |
| Line | thin lines and borders (Text, see-through) |
| Text | text |
| Muted text | less important text (Text mixed into Surface) |
| Accent | what stands out: highlights, banners, filled bars |
| Text on accent | text on the accent (black or white) |
| Second accent | a second highlight: outlines, buttons (follows Accent until you set it) |
| Third accent | a third highlight (follows Second accent until you set it) |
| Empty bar | the empty part of a bar (Text, see-through) |

The theme editor lists all of them under **Theme values**: the first nine,
then **6 more standard colours**, which unfolds the rest. As long as a
[colour set](#colour-sets) gives them their values — the theme's default
set, or the next theme's — they are shown as that set has them, read-only,
under *From colour set …*: you change them in the set, which **Edit ›**
opens. Only a project without any colour set uses the theme's own standard
colours; then you edit them right there. The paler ones are not set in
this theme. The derived ones (Row, Text on frame, Line,
Muted text, Text on accent, Empty bar) follow a formula until you give
them a value; the reset button next to one brings the formula back. The
theme's own values, the ones that are not standard colours, are listed
apart under **Own values**, where you also add new ones.

### Colour sets {#colour-sets}

A **colour set** gives the [standard colours](#colour-slots) their values.
Every theme has one as its default; looks follow it, so changing the set
recolours everything of the theme, frames included. Add one with **+ Look → Colour set** under a theme in the Looks dock; its card shows its colours.

Wherever you pick a colour set — an element's **Colours**, a look's
**Colours**, the theme's **Colour set** and **Fallback set**, a set's
**Without picture** — each set is drawn as a strip of its colours.
**Inherited** (or **No say**, **Theme's fallback set**) shows the strip of
the set it stands for right now, with *now …* and its name. The list ends
with **+ New colour set…**: it makes a new set (Harmony, standard
sliders), picks it right there and opens it in the look editor, all in
one step that one undo takes back. From an element the new set goes into
your own theme; from a look, a theme or a set into that one's theme.

Under its name, a colour set says what uses it: how many elements (groups,
scenes) and looks pick it, and which themes have it as their default or
fallback set. Elements that only inherit it are not counted.

A set picks its colours one of three ways (**Colours**):

- **Pick each** — you set every colour yourself.
- **Harmony** — you pick a **harmony** and a hue on the colour wheel; the
  set works out its colours from them:

  | Harmony | Colours |
  | --- | --- |
  | One colour | everything in one hue |
  | Two colours, neighbours / opposite | a second hue next to the first, or across the wheel |
  | Three neighbours | the hue and one on each side |
  | Triad | the hue and two across from it |
  | Four colours | two pairs across the wheel |

  **Distance** sets how far apart the hues are. The first hue colours the
  backgrounds, frame, text and **Accent**; the others go to **Second
  accent** and **Third accent** (with fewer hues they repeat). The presets —
  **Balanced**, **High contrast**, **Vibrant**, **Soft** — and **Make
  light / Make dark** fill the sliders below: **Lightness** and
  **Strength** (how colourful) for backgrounds, frame, text and accents.
  Text is always kept readable.

- **Dynamic** — like Harmony, but a picture turns the wheel (see below).

**Following a picture.** A dynamic set **Follows** a picture:

- *The element's picture* — whatever the element wearing it shows: the
  cover in a Spotify widget, an image layer's image.
- A picture a plugin offers for the whole project, for example
  **Spotify: current song**. Every element using the set takes that
  song's colours — a scene, a group, a webcam frame — with no Spotify
  widget needed.

The picture's main colour sets the hue, the harmony picks the others from
colours that are really in the picture, and your sliders still decide how
light and strong each part is. A new picture blends in over about a
second. While there is no picture (no song playing, the plugin not
installed) the set uses its **Without picture** set, else the theme's
**Fallback set**. In the Looks dock and when picking a set, dynamic sets
carry a **Dynamic** tag; one following a plugin's picture shows the colours
it has right now.

**Which set is used** — the nearest one wins:

1. the element's own (its properties, under **Colours**),
2. the one its look names (the look editor, under **Colours**),
3. its group's, then the scene's (their properties, under **Colours**),
4. the theme's default **Colour set** (the theme panel, under *Colours of
   this theme*).

So one scene can follow the song while other scenes keep the theme's
colours: give that scene a dynamic set. **Change single colours** on an
element (or group) changes one colour of its set; colours worked out from
it change along.

## Your own code {#custom}

**Detach and edit code…** turns an element into your own code (**Custom**),
starting from its look's code. It asks first, because the element then stops
following the look; undo, or picking the look again, attaches it again.
Picking **Custom** in the chooser does the same. The code has two parts:

- **CSS** — `:scope` is the element's box. Use the look's values as
  `var(--name)`, for example `:scope { border: 4px solid var(--color); }`.
- **Template** (optional) — HTML in the same syntax as template layers.
  `${vars.title}` shows a value, `${name}` the element's name, and
  `<${Content} />` places the element's content (for a frame on an image: the
  image).

A text value may contain `{name}`, which becomes the element's name — a window
frame titled `{name}` shows "Guest cam" on a layer named Guest cam.

**Variables from your code.** Every CSS variable your code declares becomes a
value you can set without touching the code: write `--glow: #ff00ff;` and a
**glow** colour appears under the look's values, starting at `#ff00ff`. The
same goes for `${vars.title}` in the template (a text). The kind of value is
guessed from what you wrote — a colour, a size like `12px`, a number, a font
list, else plain CSS. To choose it yourself, add a comment right after the
declaration: `--glow: #ff00ff; /* @color Glow colour */` (kinds: `color`,
`length`, `number`, `font`, `text`, `toggle`, `image`; the rest of the
comment is the label). In the look editor these appear under **Used in the
code** in the variables, where **Declare** makes one a proper variable (its
type, label and theme value can then be set).

### Time in a template {#time}

Widgets that publish a song or a timer only send a new state when it changes,
never every second; two helpers keep time on the page instead:

- `<${Progress} state=${spotifyNowPlaying} className="bar" />` draws a bar
  whose inner element (`.bar > *`) grows as the song plays.
- `<${Countdown} state=${timer} />` shows the time left as a clock.

Give either one a function instead, and it calls the function with the
current position four times a second; draw anything you like with it:

```
<${Progress} state=${spotifyNowPlaying}>${(p) => html`
  <span className="time">-${p.remaining}</span>
`}<//>
```

`Progress` gives `p.fraction` (0 to 1), `p.elapsed` and `p.remaining` (as
`1:27`), `p.elapsedMs`, `p.remainingMs`, `p.durationMs` and `p.playing`.
`Countdown` gives `c.text` (the clock), `c.seconds` and `c.running`. A
number can go into the CSS as a value — `style=${{ '--p': p.fraction }}`,
then `width: calc(var(--p) * 100%)`. Everything inside the function is drawn
again four times a second, so put only the part that moves inside it: the
title, the cover and the rest stay outside.

### Idle content {#idle}

`<${State} idle=${!spotifyNowPlaying.isPlaying} changed=${spotifyNowPlaying.title} />`
tells the element what state its content is in. It draws nothing.

- `idle` — the content is idle (here: the song is paused).
- `changed` — a value whose change counts as a change (here: the title).
  The first value is not a change.

The element then shows at its **Visibility** levels (see *Visibility* in the
layers help), frame included, and the element and its frame carry
`data-idle` or, for a while after a change, `data-changed` — so a frame's or
the look's CSS can react too: `:scope[data-changed] .title { animation: pop
.4s; }`. Widgets already say this on their own; a look's `State` replaces
what the widget would say, part by part (`idle` and `changed` separately).

### Colours from an image {#image-colors}

`<${ImageColors} src=${spotifyNowPlaying.coverUrl} className="card">…<//>`
draws a box (with that class) that takes its colours from the image — an
album cover, an avatar. Inside it, the CSS can use:

- `--img-background` — the colour most of the image has,
- `--img-accent` — a lively colour from the image that stands out on it,
- `--img-text` — readable text on the background (near white or near black),
- `--img-accent-text` — readable text on the accent.

The box also carries `data-dark` when the image is dark. Until the colours
are known — and for an image from a site that doesn't allow it — the
variables are missing, so always give your own colour as a fallback:
`background: var(--img-background, var(--card))`. On a new image the old
colours stay until the new ones are ready, so `transition: background-color
.8s` blends one song into the next. Give it a function instead and it calls
it with the colours (`c.background`, `c.accent`, `c.text`, `c.accentText`,
`c.dark`; `null` until known). To let the user switch it off, add a toggle
and pass `src=${vars.album ? cover : null}`.

## The Looks dock {#dock}

The **Looks** tab of the bottom dock lists your project's themes, each with
its looks, and below them the built-in looks. A theme's looks are grouped by
what they are for — frames, text, images and each widget type get their own
section; a plugin's widgets carry the plugin's name ("Spotify · Now
playing"). Click a section's title to fold it away; the dock remembers which
ones are folded.

Each look is a card with a small preview: a frame around a sample picture,
text or an image in the look, a widget with its demo data inside the frame
the look is made for. Previews stand still until you point at them, then
they move. Click a card to edit the look on the right; select a layer again
to get its settings back.

A theme can bring looks for a plugin's widgets (for example a *Now playing*
for Spotify). Without that plugin they stay in the theme, in a section marked
**plugin not installed**; once the plugin is installed they work and its
widgets can use them.

The order of the themes matters: the look lists show the top theme's looks
first, and for new elements the top theme that names a default wins. Drag a
theme by its handle, or use the arrows, to change the order. **New theme**
adds one at the top.

Drag a frame look onto an element — in the compose tree or the preview — to
give it that frame (on a frame layer, that look).

**Save as look** (in an element's look settings, once you changed a value or
the code) saves what the element shows as a new look in your project's own
theme — **My looks** — and switches the element to it.

### Selecting several looks {#select-several}

**Ctrl**-click (**⌘** on a Mac) looks to select several, **Shift**-click for
a range, **Ctrl+A** for all; **Esc** clears. Right-click one of them:

- **Duplicate** makes a copy of each, in the same theme (a built-in look's
  copy goes to **My looks**).
- **Move to** moves them to another theme.
- **Delete** (or the **Delete** key) removes them. If elements use them, you
  are asked once whether those keep how they look or switch to another look.
  Built-in looks can't be moved or deleted. One undo brings everything back.

## Themes {#themes}

A theme has a name, **theme values**, its **colours** and **defaults**:

- **Theme values** are a shared palette — for example an `accent` colour or
  a `font`. A look of the theme can follow a theme value; change it once and
  every look following it changes. The [standard colours](#colour-slots)
  come first, the theme's **Own values** after them.
- **Colours of this theme** names the theme's default **Colour set** and
  its **Fallback set** (see [Colour sets](#colour-sets)). Changing them
  recolours the elements that use the theme right away. **Edit ›** next to
  the colour set opens it.
- **Defaults** say which look new elements start with. The theme panel
  lists them in three foldable groups, each with how many rows it has:
  - **Layers**: frame layers, text layers and 3D text (see **Compose** →
    *Text looks*), and image layers.
  - **Frames on elements**: the frame that images, videos, camera views,
    browser sources, plain feed layers and cut-outs start with (see
    **Compose** → *Frames on elements* in the help).
  - **Widgets**: one row per kind of widget, with the **Look** it starts with
    and the **Frame** drawn around it, for example a small window around
    every new *Latest event*. 3D widgets have no frame. Widgets from a plugin
    are listed under the plugin's name.

  **No say** leaves it to the next theme in the list; **None** means no look
  (no frame). A widget's frame comes only from its own row, not from the
  plain feeds' frame.

**Delete theme** removes the theme and its looks. If the theme owns files
or presets, you first choose whether they stay in the project or go with
it; files elements still use are listed. If elements use its looks, you
choose: **Keep as custom** keeps exactly what they show as their own code
(nothing changes on stream), **Switch to the next default** gives them the
look that would be the default without this theme.

## Editing a look {#editing}

The look editor opens on the right, in place of the properties: from the
Looks dock, or with **Edit look** in an element's properties. The blue
strip at the top is the **trail**: the element you came from, then each
look, theme or colour set you opened. Click an earlier name to go back to
it, the element's name to close the editor and show that element again,
**←** to go one step back, and **×** (or **Esc**) to close. In a text
field, **Esc** first leaves the field (or undoes what you typed there);
press it again to close. Under the trail you see what you are editing and
its name.

**Edit ›** next to the look's **Theme** or its **Colour set** opens that
theme or set in the same place, one step further along the trail. On
*Inherited* it opens the set the look gets: from the element's group or
scene when you came from an element, else the theme's default set.

A look has a name, the theme it belongs to, its **values**, its
**variables** and its **code**, with a preview at the top for frame looks.
The parts fold, and the editor remembers which ones you opened: **Values**
and **Colours** start open; **Frame**, **Edit variables** and **Code**
start folded and say what is inside them.

- **Values** set on the look apply to every element using it (unless an
  element sets its own). The icon in front of a value shows whether it comes
  from the theme or the look itself; click a highlighted icon to follow the
  theme again.
- **Edit variables** adds or removes variables, sets their type and lets a
  variable **follow a theme value**.
- The **CSS** and **Template** work as described under *Your own code*.
- **Frame** (not on frame looks) names the frame the look is made for:
  **No preference**, **None** (the look is meant to stand without a frame),
  or a frame look. Below it you fill in that frame's values for this look —
  for example the window title. Elements whose frame is **From look** wear
  it; see *Frames on elements* in the layers help.

Built-in looks can't be changed: **Duplicate into my looks** makes an
editable copy.

## Theme files {#files}

A theme can travel to another project — or to someone else — as a **theme
file** (`.vstheme`): its theme values, defaults, looks, the presets it
carries, the files it owns (see *Files in a theme*) and the images its
values use.

- **Export** (in the theme's editor) saves the file. Set a **Version** first
  if you hand out updates. A file of 50 MB or more — usually because the
  theme owns avatar models — is saved only after you confirm.
- **Import** (in the Looks dock) reads a file. A theme the project doesn't
  have yet lands at the top of the list. A file of a theme the project
  already has — an update — changes that theme in place after you confirm:
  elements using its looks follow, and their own values stay. If the update
  drops a look that elements still use, you choose as when deleting a look.

## Presets in a theme {#presets}

A theme can carry presets. In the **Presets** library, **Theme** on a
preset copies it into a theme; the theme's presets appear at the top of the
library under the theme's name and travel with its file. You can also drag
a preset between the sections (see *Files in a theme*). The files a preset
uses travel with it.

## Files in a theme {#theme-assets}

A theme can own files — images, sounds, fonts, even avatar models. The
**Assets** dock and the **Presets** library show a section per theme above the
project's own files and presets.

- **Drag** a file or preset onto a section to move it there; hold
  **Ctrl** (**⌘** on a Mac) while dropping to copy it instead. A file
  belongs to one theme at most; moving a preset doesn't move its files.
- Or right-click a file or preset: **Move to** and **Copy to** list the
  project and every theme. Select several files first to move or copy
  them together (see [Selecting several files](topic:assets#select)).
- Click a section's heading to fold it away; vspark remembers it.
- While you edit a theme (or one of its looks), its section shows even when
  it is empty, so you can drop things into it.
- Where you pick a file (an image layer, a look's image value, …) the
  project's own files come first, then each theme's under its name.
- A theme's files travel with its theme file. Elements keep using them
  wherever they sit.
- **Delete theme** asks whether its files and presets stay in the project
  or go with the theme.

## A theme from your elements {#from-elements}

**Theme from elements…** in the Looks dock lists the elements you
customized, grouped by how far they went:

- **Own code** — code edited by hand (Custom);
- **Another look** — a built-in look other than the usual one;
- **Own values** — values of their own on a look.

Tick the ones you want (a group's box ticks the whole group), name the
theme and **Create theme**: each element's look becomes a look of the new
theme — with its values — and the element uses it from then on, so nothing
changes on stream. Elements that look the same share one look.
