# Composites {#composites}

A **composite** is a ready-made overlay — an alert, a chat overlay — placed as
**one object with its own settings**. Instead of hunting through layers, a
track clip and a logic graph to change the message or the sound, you set them
on the composite itself.

Composites sit in the **Create** palette next to the ordinary objects and layers,
marked with a small **composite** tag. The same tag shows on the composite's
row in the scene or compose tree.

## Settings {#settings}

Select a composite to see its **Settings** in the properties panel. Each setting
writes straight into the parts inside the composite — there is no separate copy
of the value. So you can also edit the parts directly (move the message, pick
another font on it), and the setting shows the change.

Every change is one undo step. If a setting points at something you removed
from the composite's logic, it shows as _not available_.

## Demo data {#demo}

Widgets that show events (chat, goals, timers, recent events, latest event,
top supporters, ad breaks, and plugin overlays that support it) have a **Demo data** switch at
the top of their settings. Turn it on to fill the widget with sample content —
messages, a goal halfway there, a running timer — so you can pick a look and
set colours and sizes without waiting for real events. Your own texts (a goal
label, a title) stay as you set them.

Demo data only shows in the editor. Your stream output (the viewer page you
add to OBS) always shows the real data, so it does no harm if you forget to
switch it off.

## Look {#template}

Some overlays have a **Look**: a choice of ready-made designs for the same
content (for example a card with the cover, or a slim one-line bar). Pick one
and the overlay switches at once; the values you set that the new look also
has (colours, font) stay.

The chat overlays, goal, countdown, subathon timer, recent events, latest
event, top supporters, top supporter and ad break all have one — for example chat as bubbles, cards or
plain text, a goal as a bar or a ring, top supporters as a list, a podium or a
ticker. Looks work as described in **Looks & themes** in the help: the looks
of your project's themes come first in the list, the icon next to each value
(font, colours, sizes, …) shows whether it comes from the theme, the look or
this overlay, and a theme can name the look new overlays of a kind start
with.

Besides its own values, every built-in look has two folded groups: **Text**
(letter spacing, line height, weight, upper case) and **Panel** — a
background behind the whole overlay with padding, corners, a border and a
shadow. Left alone they change nothing.

**Detach and edit code…** turns the overlay's look into its own code (**Custom**),
starting from the look's template and CSS. The changes apply when you click out
of the field. Its values (font, colours, …) stay editable: they are CSS
custom properties set on the overlay — use them as `var(--w-accent)`.
Picking a look again replaces your code with that look (undo brings yours
back). **Save as look** keeps your version as a look of your own.

Plugin overlays placed before looks existed keep the older **Template**
setting (a newly placed one gets a look).

Sizes (font size, row corners, gaps, padding) take a CSS unit such as `px`,
`em` or `%`. A plain number gets `px` added when you leave the field.

## Alert {#alert}

An alert shows a badge, a message and a sound when something happens, then fades
out. Alerts that arrive at once wait in a queue and play one after another.

- **Trigger** — what shows the alert: a **Donation**, **Tip**, **Bits**,
  **Sub**, **Gift subs**, **Follow** or **Raid** on your connected account, or
  a **Named trigger**. A named trigger is
  sent by an Action's _send trigger_ option or by a _Send Trigger_ node in any
  logic graph; set the same **Trigger name** here.
- **Sub filters** — for a **Sub** alert: the **Tier**, **Gifted** (Sub alerts
  leave gifted subs out, existing ones included, because a gift already has its
  own **Gift subs** event; otherwise each gifted sub would show a Sub alert as
  well), **New or
  resub**, and **At least months**. Twitch only reports a resub when the viewer
  shares their resub message in chat. A resub alert can show `${months}` and
  `${streak}` in its message.
- **Gift filters** — for a **Gift subs** alert: **Gift size** (a single gifted
  sub, or a gift bomb of 2 or more), **At least subs** and the **Tier**. A new
  Gift subs alert shows gift bombs; for single gifted subs, add a second alert
  and set its gift size to single. The message can use `${count}`.
- **Message** — the text, with placeholders such as `${displayName}` filled from
  the event (for a raid also `${viewerCount}`; for a named trigger any field of
  what was sent with it, or `${payload}` for plain text).
- **Badge type** — a still **Image** or a **Video**, and which one to show.
- **Sound** and **Volume** — played each time the alert shows.
- **Show for** — how long the alert stays up, fades included.
- **Gap between** — how long the queue waits before the next alert.

A new alert is built in percent of its own box: resize the alert (or the group
it sits in, if that group is sized in percent) and the badge, the message and
its font size scale with it. Its **Font size** is then in **%** of the
message's height. Alerts placed before this keep their pixel sizes.

### Add-ons {#extensions}

Plugins can add a section to an alert — for example a text-to-speech plugin
that reads the message out. Each one shows as a switch under the alert's
settings; turn it on to add it to this alert, with its own settings below it.
Without the plugin installed the section does not show, and an alert that
already uses it keeps working without it.

Once an add-on is on, two more settings appear under **Add-ons**:

- **Wait for add-ons** — an alert waits until its add-ons are ready (for
  example, until the speech is generated) before it shows, at most this many
  seconds.
- **When an add-on runs longer** — what happens when the alert's time is up
  while an add-on is still busy (a long message is still being read):
  **Let it finish after the alert**, **Keep the alert up until it is done**
  (the alert holds before it fades out), or **Stop it with the alert**.

## Chat overlays {#chat}

- **Chat Overlay** (2D) and **Chat Overlay (3D)** show the latest chat messages of
  an account. Set the **Account**, how many **Messages** are shown, and the
  **Font**, **Font size**, **Text colour** and **Bubble colour**.
- **Scrolling Chat (3D)** sends each message flying across the scene. Set the
  **Crossing time** and the range of heights and depths the messages fly at.

## Stream widgets {#widgets}

Goal bars, timers and event lists for your overlay. They are 2D layers; each
shows its data on the page and only updates when something changes.

### Goal {#goal}

A bar filling up towards a target.

- **Goal from** — the channel's **Twitch goal** (pick which kind under **Twitch
  goal**), or **My own goal** with a **Label** and **Target**.
- For your own goal, **Count** picks the event that moves it forward (follows,
  subs, gifted subs, bits, the tip amount, raid viewers or a named trigger), or
  _Nothing_ to set it only by hand. **Current count** sets it by hand at any
  time.
- The count lives in a project **Variable** — `goal`, or `goal 2`, `goal 3`, …
  when that name is already taken, so two goals never share a count by accident.
  Actions and other logic can change it too; the box suggests the variable
  names already in use if you want two widgets to share one on purpose.
- **Keep** — reset the count when the stream starts (**This stream**), or keep
  counting (**Across streams**).

Twitch goals need your account to allow goal access: if a Twitch goal doesn't
show, reconnect the account once.

### Countdown {#countdown}

A timer counting down **a set time** or **to a time of day** (like `20:00`).
Use **Start**, **Pause**, **Resume** and **Reset** in its settings. The same
actions are named triggers — `countdown start`, `countdown pause`, … (change the
base name under **Trigger names**; a second countdown starts out as
`countdown 2 start`, … so one trigger never controls both) — so Actions,
hotkeys and other logic can control it. **At zero, send trigger** sends a named trigger when it runs out, for
example to switch scenes or show an alert.

A running timer keeps going after a restart of vspark.

While time is left, the **Restart** and **Reset** buttons ask first and show
how much would be lost: undo can't bring it back. The triggers act at once.

### Subathon timer {#subathon}

A timer that support adds time to.

- **Starting time** — what **Start** sets the timer to.
- **Time added per** — how much time a sub, a gifted sub, 100 bits, one unit of
  tip money, or a follow adds. Gifted subs count once per gifted sub, not again
  as subs.
- **Hard cap** — the most the timer's total length (starting time plus
  everything added) can reach; `0` means no cap.
- **Soft limit stages** — past a total length, each addition counts less, for
  example past 12 hours ×0.5 and past 24 hours ×0.25. Enter the **Planned start**
  to see the end time each stage corresponds to — the timer reaches a stage when
  it would end at that time.

Control it like the countdown (`subathon start`, `subathon pause`, …).

### Recent events {#recent}

The latest follows, subs, gifted subs, bits, tips and raids, newest first. Turn
each kind on or off, change the text shown with it, and how many **Entries** are
shown. **Keep** clears the list when the stream starts, or keeps it across
streams.

The **Template** picks the look: a list, a ticker, the newest entry large
(**Latest only**) or on one line, or **Latest of each kind** — one row per kind
that is on, such as the latest follower and the latest sub. To show only the
latest follower, turn every other kind off. The list keeps the newest
**Entries**, so for **Latest of each kind** raise it if a rarer kind drops out.

Under **Look**: the **Font** (pick from the list, or type any font installed
where the overlay runs — on the streaming PC for OBS), size and colours, and the
rows' **background**, **corners**, **space between rows**, **padding**, **name
weight** and **text shadow**. Corners, space and padding take CSS sizes such as
`8px` or `6px 10px`.

The list is kept across restarts of vspark; events from before it was set up
are not loaded.

### Top supporters {#top}

A leaderboard of who gave the most — **Ranked by** bits, tips, gifted subs, subs
or raid viewers — for **This stream** or **Across streams**.

### Latest event {#latest}

One viewer: the latest follower, subscriber, gifter, cheer, tip or raid. Pick
the **Event** to show — place the widget several times for several kinds. The
**Title** (for example "Latest follower") changes with the event until you
write your own. Amounts show for gifts, bits, tips and raids.

**Keep** is **Across streams** to begin with, so the last one from your
previous stream shows until someone new comes along; choose **This stream** to
clear it when the stream starts. The looks are a **Card**, **One line** and a
**Large name** without a background; under **Look** you set the box's
**Background**, **Corners** and **Padding** besides the font and colours.

To show several events in one list, use **Recent events** instead.

### Top supporter {#topone}

The #1 of the **Top supporters** ranking with their total — **Ranked by**
bits, tips, gifted subs, subs or raid viewers, for **This stream** or **Across
streams**. The **Title** ("Top cheerer", "Top gifter", …) follows the ranking
until you change it. It has the same looks as **Latest event**.

### Ad break {#adbreak}

Appears while an ad break runs, with your **Message** and the time until it
ends, and disappears when it's over.

## Parts stay in place {#parts}

The objects inside a composite are its **parts**. You can select and edit them
like any other object, and change their order, but you can't move one out of
the composite, into a group inside it, or delete it on its own: the composite's
logic addresses them where they are. Deleting the whole composite removes its
parts with it.

## Dissolving {#dissolve}

**Dissolve composite** (in the Settings section and the tree's right-click menu)
turns a composite into a plain group. Nothing inside changes, but the settings
disappear and the parts can be moved and deleted freely — for when you want to
customise it beyond what the settings offer. Dissolving can be undone.
