# Logic {#logic}

**Logic** lets you make things happen automatically in response to events,
without writing code. It's optional — many setups never need it — but it's how
you build interactive moments, like reacting to your chat or a channel reward.

You work with Logic on the **Logic** tab, by connecting boxes together on a
canvas.

## Actions or Logic? {#actions-or-logic}

Start with an [action](topic:actions) when your idea fits "when *this*
happens, do *these steps*" and the Actions drawer offers both: a hotkey, a
chat command, a keyword or a channel reward that plays a clip, sets an
expression, replies in chat and so on. You fill in a form and you are done.

Use Logic when an action can't say it, for example:

- reacting to something the Actions drawer has no trigger for, such as OBS
  switching scenes or a stream going live;
- deciding with a condition, or remembering something between events in a
  variable;
- driving a value all the time rather than once, such as a light that pulses.

Every action is a Logic graph underneath: **Open graph** on an action takes you
to it, so you can start with an action and grow it here later.

### Example: a sleepy face on the BRB scene

When OBS switches to a scene named *BRB*, the avatar looks relaxed. (This needs
an [OBS connection](topic:obs#obs-websocket).)

1. On the **Logic** tab, click **+** next to **Global Logic** and name the
   graph.
2. From the palette, drag **OBS Scene Changed**, **Regex Match**, **If / Else**
   and **Set Expression** onto the canvas.
3. Wire **OBS Scene Changed**'s **Name** into **Regex Match**'s **Text**, and
   type `^BRB$` into its **Pattern**.
4. Wire **Regex Match**'s **Matched** into **If / Else**'s **Condition**.
5. Wire **OBS Scene Changed**'s **Event** into **If / Else**'s **Input**, and
   **Then** into **Set Expression**'s **Run**.
6. On **Set Expression**, pick your avatar under **Avatar**, type `relaxed` into
   **Expression** and `1` into **Weight**.

Switch OBS to *BRB*: the event runs along the solid wires, and **If / Else**
reads the dashed value wires to decide. To clear the face when you come back,
wire **Else** into a second **Set Expression** with weight `0`.

## Automations {#automations}

An **automation** is a single logic setup: a canvas of connected nodes that does
one job. You can have several automations, each handling a different scenario.
Automations can belong to the whole project, to one scene node, or to a layer.
To rename one, open it and click its name in the list, or press **F2**, or
right-click it and choose **Rename…**. Type the new name and press **Enter**;
**Esc** keeps the old one.

### The bar above the canvas {#graph-header}

While a graph is open, a slim bar above the canvas shows its name and who it
belongs to — the project, a scene node or a layer. Click the name to rename
it right there, and use the **On** switch to turn the automation on or off
(the same as the dot in the list).

- An **action's** graph shows the action's name; its switch turns the action
  on or off, as the Actions list does.
- A **behavior's** graph shows the same **Modified**, **Template update** and
  **No graph** badges as the behavior's properties, and **Reset graph** (see
  [the behavior's graph](topic:behaviors#graph)).
- **Read-only** means the graph is running but has no stored copy, so it
  can't be changed here.
- **Detailed** and **Compact** choose how the nodes are drawn (see
  [Detailed and Compact](#compact)).

### Several graphs at once {#select-several}

In the graph list of the **Logic** tab or under an element in the tree, **Ctrl**-click (**⌘** on a
Mac) graphs to select several — also from different elements — and
**Shift**-click for a range. Right-click one of them to **Copy**, **Enable**,
**Disable** or **Delete** them all. Pasting copied graphs adds them all to
the element (or the project) you paste on; delete asks once, and one undo
brings everything back. Graphs that belong to an action or a behavior can't
be selected — they go with their action or behavior.

## Nodes and wires {#nodes}

![Event and value wires](/help/diagrams/logic-wire.svg)

*Nodes are wired output → input. A solid wire with square ends carries events (a moment); a dashed wire with diamond ends carries values (data read when needed). The colour shows the kind of data.*

A logic canvas is built from **nodes** (the boxes) joined by **wires** (the
lines between them). Each node does a small thing — wait for an event, pick a
random number, play an animation — and the wires carry information from one node
to the next, left to right.

To build something, drag nodes from the palette onto the canvas — or click a
palette card (or press **Enter** on it) to place it in the middle of the
canvas — and connect an output of one node to an input of another. An empty
graph suggests a few common triggers to start with: click one to place it.
To remove a wire, click it: it lights up and the panel on the right shows
where it runs, with **Remove wire**. **Delete** or **Backspace** removes it
too.

### Reading a node {#node-cards}

A node's header shows its name and when it last ran ("120ms ago" in green
while fresh, "never" if it hasn't yet). Each row is one connection point, in
plain words (hover a name to see the id behind it). An input that takes a value you can
type — text, a number, a tick box, a picker — shows its field on the same row:
type a value, or connect a wire instead. Once a wire feeds it, the field
steps aside for **← name of what feeds it**; hover it to see which node that
is. A few more settings may show under a line, then **+N more…**.

### The node in Properties {#node-inspector}

Click a node to see it in the **Properties** panel on the right: its name,
what it does, its kind and categories (in small grey type, for example
`text_contains · Utility`), and a full-size field for every input you can type
a value into — the same values as the fields on the card, so changing one
changes the other. Inputs a wire feeds are listed under **Connected**, with
what feeds them. The **?** next to the name opens the help for that kind of
node. With several nodes selected, Properties only asks you to pick one.

### Detailed and Compact {#compact}

The two buttons **Detailed** and **Compact** in the bar above the canvas
choose how the nodes are drawn. **Detailed** shows every connection point and
setting on every node. **Compact** keeps big graphs readable: a node shows
only its name, the connection points that have wires, a count of the hidden
ones (**+2 inputs**) and a one-line summary of its values (for example
`Happy · 3 s`). The node you select shows everything, and while you drag a
new wire every node opens up so you can drop it on any input. The choice is
remembered in this browser; it changes nothing in the graph itself.

The **Legend** at the bottom left of the canvas sums up shapes and colours;
click its title to fold it away.

## Events and values {#events}

Wires carry two kinds of information:

- **Events** are moments — "a message arrived", "the timer fired". They flow
  through the graph and make things happen.
- **Values** are data — a number, some text, a name. Nodes read values when they
  need them.

You can tell them apart on the canvas by shape:

- **Events** use a **solid** wire and **filled square** connection points. A
  wire lights up briefly when an event passes through it.
- **Values** use a **dashed** wire and **hollow diamond** connection points.

The **colour** of a wire and its connection points shows the kind of data, not
whether it is an event or a value: for example grey for a number or a plain
trigger, red for on/off, teal for text. Matching colours and shapes tell you
what can plug into what.

## Stream triggers {#triggers}

Logic can react to live stream events from connected [accounts](topic:overview)
— a new follower, a subscription, a chat command, a channel-point redemption,
and more. Pair a trigger node with an action node (play an animation, show an
overlay, spawn an effect) to create automated reactions for your audience.

Logic can also talk back: the **Send Chat** action posts a message to your
channel when it fires. Its message is a template — write fixed text mixed with
`${placeholders}`, then wire a value into each named input to fill the blanks
(for example, greet a new follower by name). Sending requires reconnecting the
account once so it grants chat-write permission.

## System hotkeys {#hotkeys}

The **System Hotkey** trigger fires when you press a keyboard shortcut anywhere
on the computer running vspark — even when vspark is in the background and
another app is focused. It's perfect for hands-free moments while you stream:
hit a key to play an animation, swap an expression, or show an overlay.

Click **Set shortcut…** on the node and press the keys you want, for example
`Ctrl + F8` (**Escape** cancels). The modifier boxes — **Ctrl**, **Shift**,
**Alt**, **Win / Cmd** (the Windows/Command key) — follow what you pressed; you can
also tick or untick them by hand. The match is exact: a `Ctrl + S` hotkey won't fire on
`Ctrl + Shift + S`. Wire the node's event output into an action to react.

Because it watches the keyboard system-wide, this only works when the server
runs on your own machine. On a headless or remote server, or where the
operating system blocks global keyboard hooks, the hotkey simply never fires —
nothing else is affected.

## Conditions and text {#conditions}

A few small nodes help you decide *whether* something should happen and *what* to
say:

- **If / Else** passes an event on to its **Then** output when its condition is
  true, and to **Else** otherwise. Wire any yes/no value into the condition.
- **Equals** tells you whether two values are the same (text is case-sensitive).
- **Chat Rank** checks whether a chatter is at least a subscriber, VIP,
  moderator or the broadcaster — wire in the matching outputs of a chat trigger
  and pick the minimum rank from its list (if you wire text into it instead,
  use `everyone`, `sub`, `vip`, `mod` or `broadcaster`).
- **Regex Match** checks text against a pattern and pulls pieces out of it. Name
  a part of the pattern, like `(?<user>\w+)`, and it gets its own output, so a
  command such as `!so bob` can hand `bob` to the next node.
- **Format Text** builds a message from a template with `${placeholders}` — the
  same way **Send Chat** does — filled from its labeled inputs or from the named
  parts of a Regex Match.

## Variables and counters {#variables}

Variables remember a value between events — a death counter, the last person who
redeemed a reward, a running total. **Set Variable** stores a value, **Increment
Variable** adds to a number (by 1 unless you say otherwise), and **Get Variable**
reads it back.

Every automation in the project shares the same variables, so one automation can
count and another can show the count. To keep a variable to one automation, wire
the **This Logic** node into its **Scope**. Tick **Keep after restart** to keep
the value when vspark restarts; otherwise it starts over.

As you type a variable's **Name** or **Scope**, the box suggests the names already
used in that scope (and the project's automations, for a scope) — pick one to use
the same variable, or type a new name. The same goes for cooldown **Group** names
and, below, trigger names.

## Cooldowns and combos {#combos}

- **Cooldown** lets an event through at most once per number of seconds; events
  that arrive too soon come out of **Blocked** instead. Give several cooldowns the
  same **Group** name and they share one cooldown — handy when a few chat
  commands should not be spammed together.
- **Combo Threshold** counts events that arrive close together (within the
  **Window (s)**) and fires once when the count reaches the threshold — say, five
  chatters posting the same emote.
- **Combo Timeout** fires when a run of events stops, with the final **Count**.
- Wire the chatter's name into a combo's **Count once per** to count each
  person only once.

## Triggers between automations {#custom-triggers}

**Send Trigger** fires a named trigger, and every **On Trigger** node with the
same name — in any automation of this project — reacts to it. You can send some
data along in **Data**. This lets one automation start another, for
example a chat command that sets off an alert built elsewhere. A trigger can't
set itself off again while it is still being handled, so loops stop on their
own. The **Name** box suggests the trigger names already used in the project.

## Spawning copies {#spawn-clip}

**Spawn Clip** shows a copy of a track clip's owner — a scene node or a layer —
and plays the clip on the copy, while the original stays as it is. Fire it
several times and you get several copies, each running the clip on its own.
It is made for short, one-off moments: a chat message flies across the screen
and disappears.

A copy disappears when:

- the clip reaches its end;
- the **Timeout (s)** runs out, if you set one (in seconds; empty or 0 means no
  timeout). With a timeout the copy goes at whichever comes first, the clip's
  end or the timeout;
- you stop the clip (the stop button on the timeline, or a stop from outside,
  e.g. the API);
- the project is switched off;
- the original, its scene or the clip is deleted.

Pausing the clip, or the original's own run of the clip reaching its end, does
not remove copies.

A looping clip never reaches its end, so its copy stays until you stop the clip
or switch the project off. If the clip loops, set a timeout. The node card
warns you when its clip loops and no timeout is set; a timeout wired from
another node counts as set.

## Lights in theme colours {#colour-lights}

**Colour Set Colour** gives one colour of your project's default colour set
(the one your topmost theme names): type its name into **Name**, such as
`accent`, `accent-2`, `accent-3`, `text`, `surface`, `backdrop` or `frame`. It
fires **Changed** when that colour changes — you edit the set, or another
song starts for a set that follows the song's cover — and once when the
automation starts. A set that follows an element's picture has no element
here, so it uses its fallback set.

To colour a light: wire **Changed** into **Set Object Property**'s **Run**,
the colour into its **Value**, the light into **Target**, and set its
**Property** to `light.color` (`light.intensity` sets the brightness). The light
keeps its own saved colour; the automation's colour applies while it runs.
Tick **Save change** to save the colour into the light instead: its settings then
show it, and it stays after the automation stops. Every change is then a
saved edit, so leave it off for values that change many times a second.

### Live values {#live-values}

What an automation sets while it runs — a position, an opacity, a light's
colour — doesn't change the saved value. The field in the properties keeps
showing and editing the saved value, and a **Live** line under it shows the
value in use right now. When the automation stops, the saved value applies
again.

**Smooth** eases a number or a colour toward its input over **Time (s)** seconds
instead of jumping. For a soft fade, fire Set Object Property from a
**Clock** and take its value through Smooth.
