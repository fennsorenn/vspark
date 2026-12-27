# Actions {#overview}

**Actions** are ready-made automations for common stream moments — set one up
by filling in a form instead of wiring nodes. A hotkey that plays a clip, a
chat command that replies with a counter, or an emote combo that triggers an
animation is a single action.

Every action is a **trigger** — what starts it (a hotkey, a chat command, a
channel point reward, …) — followed by one or more **steps** — what it does
(play a clip, reply in chat, skip a song, …). The trigger can be swapped at
any time: an action that skips a song on `!skip` can be switched to a hotkey
without touching anything else.

Actions belong to the whole project and live on the **Actions** tab. Each
action is backed by a normal [Logic](topic:logic) graph that vspark builds for
you from the action's settings — you never have to look at it, but you can open
and change it any time.

## Adding an action {#add}

While the Actions tab is open, the drawer at the bottom has three modes:

- **Actions**: ready-made combinations of a trigger and a step, such as
  *Chat command reply* or *Hotkey clip*.
- **Triggers**: start an action from a trigger and add its steps afterwards.
- **Steps**: start an action from a step; it comes with a fitting trigger,
  which you can change.

The tabs sort the cards by category: **All** shows everything, the others
*Chat*, *Stream events*, *Input*, *Automation*, *Animation*, *Avatar*, *Media*
and *Scene*. A plugin's triggers and steps either join one of these or get a
tab of their own, named after the plugin. Type in the search box to find
something by name.

Each card has buttons that say what they do:

- **New action** adds a new action from the card.
- **Use as trigger** (trigger cards) makes it the trigger of the action that is
  open — it replaces the old one. The current trigger's button is greyed out.
- **Add step** (step cards) adds it as the last step of the open action.

The drawer shows which action is open; with none open, cards only create new
actions.

The new action opens in the main area right away. In the list on the left,
actions are grouped **by trigger category** — or, with the selector at the top,
by step category, by trigger or by step. The step groupings go by the first
step. Each row shows the action's name, its trigger, and one line per step.

- Click a row to edit that action.
- The checkbox at the start of a row turns the action on or off without deleting
  it.
- The **+** next to a group's name adds another action like it in one click.
- **Delete action** (at the bottom of the settings) deletes the action and its
  graph (**Undo** brings both back).

## Selecting several actions {#select-several}

Click an action to open it. **Ctrl**-click (**⌘** on a Mac) adds or removes
one from the selection, **Shift**-click selects a range, **Ctrl+A** all;
**Esc** clears. Right-click one of them to **Enable**, **Disable** or
**Delete** all of them. Delete (or the **Delete** key) asks once and removes
each action with its graph; one undo brings them back.

## Trigger, options and steps {#steps}

An action's settings have three parts:

- **Trigger**: what starts the action, with its own settings (the shortcut, the
  command, the reward, …). **Change trigger** switches the drawer to
  *Triggers*; click **Use as trigger** on the new one. The steps and options
  stay.
- **Options**: how often the action may run — [who may use it](#chat_command),
  a [cooldown](#cooldown), a cooldown **per viewer**, and a [counter](#counter).
  Only the options the trigger supports are shown: a hotkey has no viewer, so
  it has no rank or per-viewer cooldown.
- **Steps**: what the action does. **Add step** switches the drawer to
  *Steps*; click **Add step** on a card to add it at the end. **Remove** deletes
  one — to swap a step, add the new one and remove the old. With more than one
  step you choose how
  they run:
  - *Run all, in order* — every run does every step.
  - *One per run, in turn* — each run does the next step, then starts over.
    Two steps make an on/off toggle.

A step that comes from a plugin which is not installed or not running is shown
as **missing**, and the action does not run until the plugin is back.

## Step inputs {#inputs}

Some steps need a value to work with — a song request needs the song,
*Wrong song* needs to know who asked, a reply needs its message. Each such
**input** is a text you write, with [placeholders](#placeholders) for what the
trigger provides:

- `${message}` — the text after a chat command, or the text a viewer entered
  with a reward;
- `Never Gonna Give You Up` — a fixed song, for example on a hotkey;
- `${message} (requested by ${user})` — both mixed.

Below each input, the placeholders the action's trigger provides are listed;
click one to add it. A placeholder the trigger does **not** provide is flagged
in red — for example `${user}` after you switched the trigger to a hotkey. It
stays empty when the action runs.

An input that takes a **number** (a position in the queue, say) can also be a
calculation: `${message} - 1`, `${count} * 2`. When the result is not a number,
the step gets no value.

A required input that is empty, or uses a placeholder the trigger does not
provide, shows **needs input** on the action.

## Hotkey {#hotkey}

A **Hotkey** reacts to a key combination pressed anywhere on the computer
running vspark — even when vspark is not the focused window.

- **Shortcut**: click the button, then press the keys you want (for example
  `Ctrl + Shift + 1`). Press `Esc` to cancel.

To switch between several reactions on the same key, give the action several
steps and choose *One per run, in turn*.

### When hotkeys don't fire {#hotkey-trouble}

vspark listens to the keyboard itself, without a separate helper program. If it
can't, the hotkey's settings show a red note with the reason and a **Retry**
button. Common causes:

- **Security software** blocked the keyboard hook. Allow vspark in it, then
  click **Retry**.
- **Linux with Wayland**: vspark only sees keys typed into X11 (XWayland)
  windows, so a yellow note says hotkeys may not fire while a Wayland app has
  focus. Log in to an X11 session for hotkeys everywhere.
- **macOS**: allow vspark under *System Settings → Privacy & Security →
  Accessibility* (and *Input Monitoring*), then click **Retry**.

## Chat command {#chat_command}

A **Chat command** reacts when someone types a command such as `!hug` in your
chat (Twitch).

- **Command** and **Aliases**: the command name (with or without `!`) and other
  names that do the same, separated by spaces or commas — `!hug` with aliases
  `cuddle snuggle` also reacts to `!cuddle` and `!snuggle`. Upper and lower case
  do not matter.
- **Args must match** (optional): a [pattern](#patterns) the text after the
  command has to match, for example `^@?(?<target>\w+)$` for "exactly one name".
  When it does not match, nothing happens. Named groups become
  [placeholders](#placeholders).
- **Who may use it** (an option): everyone, or only subscribers, VIPs,
  moderators or the broadcaster (each rank includes the ones above it). The
  options are in the **Options** section below the trigger.

Example: command `!hug`, step *Reply in chat* with
`${user} hugs ${args}! (${count} hugs so far)` and the counter on.

## Chat message {#chat_message}

A **Chat message** reacts to any chat message whose *whole* text matches a
[pattern](#patterns). Named groups in the pattern become
[placeholders](#placeholders).

Example: the pattern `"(?<quote>.+)" - (?<who>[^.]+)\. (?<year>\d{4})` matches
`"I'll be back" - Terminator. 1984`, and a reply can use `${quote}`, `${who}`
and `${year}`.

## Chat keyword {#chat_keyword}

A **Chat keyword** reacts when one of its keywords or emote names shows up
anywhere in a chat message — as a whole word, ignoring upper and lower case
(`LUL` matches "haha lul!" but not "LULZ").

- **Keywords**: words, phrases or emote names, separated by commas.

## Keyword combo {#keyword_combo}

A **Keyword combo** reacts when a keyword or emote is spammed: it counts the
chat messages containing it, as long as each new message arrives **within** the
given number of seconds of the previous one. When no message arrives for that
long, the combo ends and the count starts over.

- **Mode** decides when the steps run:
  - **On threshold**: as soon as the count reaches the **Threshold**.
  - **After timeout**: when the combo ends, if the count reached the
    **Threshold** by then — so they run after the spam has died down.

  Changing the mode rebuilds the action's graph (see
  [Settings that rebuild the graph](#value-shape)).
- **Count each chatter once**: a chatter who repeats the keyword neither counts
  again nor keeps the combo alive. Turn it off to count every message.
- **End message** (optional): a chat message sent when a combo that reached the
  threshold ends, with `${count}` for the final count.

## Redemption {#redemption}

A **Redemption** reacts when a viewer redeems one of your channel-point rewards.

- **Reward**: the reward's title, exactly as it is named on Twitch (upper and
  lower case do not matter).
- **Mark the redemption as complete**: marks it as fulfilled on Twitch when the
  action runs, so it leaves your reward queue. This needs the account's
  permission to manage redemptions and only works for rewards created by the
  same app.

## Incoming raid {#raid}

An **Incoming raid** starts the action when another channel raids yours. The
raider is `${user}` (display name) and `${username}` (login), `${viewers}` is
how many viewers came along. Use it with the [Shoutout](#shoutout) step to
shout out every raider (preset **Raid shoutout**).

## Named trigger {#named_trigger}

A **Named trigger** starts the action when a trigger with a given name is sent —
by another action's [Send named trigger](#trigger) step, a
[Logic](topic:logic) graph's **Send Trigger** node, a widget, or a plugin.

- **Trigger name**: the name to listen for, exactly as it is sent. The box
  suggests the names already used in the project. Empty: the action never runs.

## Reply in chat {#reply}

The **Reply in chat** step sends a chat message. The **Message** is an
[input](#inputs) — write it with [placeholders](#placeholders) for what the
trigger provides. Leave it empty to send nothing. **Account** picks who sends
it (see [Account](#account)).

## Shoutout {#shoutout}

The **Shoutout** step gives a channel a Twitch shoutout. **Channel** is an
[input](#inputs), `${username}` by default: the raider with an
[Incoming raid](#raid), or for example `${args}` with a chat command like
`!so somebody` (a leading `@` is ignored).

Twitch allows one shoutout every 2 minutes, and the same channel once an hour,
and only while you are live. With **If it is too soon, wait and try again** on
(the default), a shoutout Twitch refuses as too soon waits and is sent as soon
as it is allowed. Several waiting shoutouts go out one after another, and a
channel that is already waiting is not added twice. They are dropped when your
stream ends, or after **Wait at most** minutes (0: until the stream ends).
Turned off, a shoutout that is too soon is skipped.

vspark only knows about the shoutouts it sent itself. After one you gave by
hand in chat, it tries again every 2 minutes until Twitch takes it. Waiting
shoutouts are forgotten when vspark restarts. The account needs Twitch's
permission to manage shoutouts.

## Send named trigger {#trigger}

The **Send named trigger** step sends a named *trigger* each time the action
runs. Any [Logic](topic:logic) graph in the project can react to it with an
**On Trigger** node of the same name, and any action with a
[Named trigger](#named_trigger) of that name runs. Leave the name empty to send
nothing. The box suggests the trigger names already used in the project;
cooldown group names are suggested the same way.

The trigger carries **data**:

- **Add field** adds a name and a value, written like an [input](#inputs) — for
  example `song` = `${message}`. The receiving action reads it as
  `${payload.song}`.
- **Pass on the data this action received** (on by default) sends along
  everything the trigger provided (the chat message, the redemption, the data
  of a named trigger); your fields are added on top.

## Placeholders {#placeholders}

Replies, messages and step [inputs](#inputs) can contain placeholders in the
form `${name}`, which are replaced when the action runs. Which ones there are
depends on the trigger:

| Placeholder | Meaning |
|---|---|
| `${user}` | The display name of the chatter or viewer |
| `${username}` | Their login name (lower case, never changes with the display name) |
| `${message}` | The trigger's text: everything after the command, the chat message, or the text entered with a redemption |
| `${args}` | Everything after the command (chat command) |
| `${reward}` | The reward's title (redemption) |
| `${userId}` | The raider's Twitch user id (incoming raid) |
| `${viewers}` | How many viewers came with the raid (incoming raid) |
| `${combo}` | The count of a keyword combo |
| `${count}` | The counter's value after counting (see [Counter](#counter)) — every action has it |
| `${groups.…}` | A *named group* of a pattern, e.g. `${groups.quote}` for `(?<quote>…)` |
| `${payload.…}` | A field of the trigger's data, e.g. `${payload.song}` for a named trigger sent with a `song` field |

A placeholder with no value is left empty.

## Patterns {#patterns}

Patterns are *regular expressions* — a compact way to describe text. A few
building blocks go a long way:

- `.` any character, `\d` a digit, `\w` a letter, digit or underscore, `\s` a
  space;
- `+` "one or more", `*` "any number", `?` "optional";
- `^` the start and `$` the end of the text;
- `(?<name>…)` a *named group*: whatever it matches becomes the placeholder
  `${name}`.

Upper and lower case are ignored. An invalid pattern never matches.

## Cooldown {#cooldown}

The **Cooldown** is the number of seconds the action waits after running before
it reacts again; `0` turns it off. Uses during the cooldown are ignored.

Give several actions the same **shared group** name and they share one
cooldown: after any of them runs, all of them wait. Without a group, each action
has its own cooldown.

**Per viewer** (for triggers that know the viewer) is a second cooldown that
only blocks the viewer who just used the action — others can still use it.

## Counter {#counter}

With **Count each use**, the action counts how often it ran, and `${count}` in
a reply shows the number. **Step** is how much each use adds.

- Without a name, the counter belongs to this action alone.
- With a name, it is a shared counter: actions using the same name count
  together, and any Logic can read it with a **Get Variable** node. The name
  box suggests the shared names already in use.
- **Keep after restart** stores the counter, so it survives restarting vspark.
- **Count each viewer separately** (chat triggers) gives every chatter their
  own count: `${count}` shows how often *that* viewer used it, for example
  "you have hugged 5 times". A named per-viewer counter can be read in Logic
  with a **Get Variable** node and the scope `user:<login name>`.

## Account {#account}

Chat and redemption triggers listen on a streaming **account** from the
project's accounts (**Settings** in the top bar → **Accounts**), and *Reply in chat* sends
with one. *Default account* is the project's default; pick another one if you
have several.

## Sounds and videos {#media}

- **Play sound** plays a sound from your collection once, at the chosen
  **Volume** (0–1). You don't need to place an audio object for it. It is heard
  in the viewer, and in the editor only while
  [sound is on in the top bar](topic:overview#editor-audio).
- **Play video** plays a video from your collection on a video object or video
  layer you already placed (**On**), without changing that object: it plays
  once, then the object's own *On end* setting applies, and the next time the
  scene loads it shows its own video again. *Stop* (with *Control media*) also
  brings its own video back. One video object can so show any number of
  different clips.

In a Logic graph the same is done by the **Play Sound** node and the **asset**
input of the **Media Control** node.

## Turning behaviors on and off {#behavior}

The **Turn behavior on/off** step switches one of your
[behaviors](topic:behaviors) — for example Emotion Detection or Breathing on an
avatar. Pick the **Behavior** (listed as *object — behavior*) and the **Mode**:

- **Toggle** (the default) turns it off when it is on, and on when it is off.
- **Turn on** / **Turn off** always leave it in that state.

The change is saved, exactly like the behavior's checkbox in the scene tree: the
editor shows it, everyone working on the project sees it, and it stays after a
restart. Only behaviors on this project's own objects are listed.

In a Logic graph the same is done by the **Set Behavior Enabled** node.

## Settings that rebuild the graph {#value-shape}

Most settings — the shortcut, which clip to play, a value to set — are read by
the graph while it runs. Changing them takes effect right away and never touches
the graph itself.

A few settings decide what the graph *looks like*: the **trigger**, adding,
removing or changing a **step**, how several steps **run**, where a step
**input** comes from, and a keyword combo's **mode**. Changing one of these
rebuilds the graph. If you have edited the graph yourself, vspark asks first,
because the rebuild discards those edits.

## Modified and template updates {#modified}

- **Modified** means the action's graph was changed by hand and no longer
  matches what its settings would generate. Moving nodes around on the canvas
  does not count as a change.
- **Template update** means a newer version of vspark generates this action
  differently. Unmodified actions are updated automatically when vspark starts;
  modified ones keep your edits and show this badge instead.

## Reset {#reset}

**Reset** throws away your edits to the graph and builds it again from the
action's current settings. vspark asks for confirmation first. **Undo** brings
the edited graph back.

## Opening the graph {#graph}

**Open graph** shows the action's graph on the Logic canvas, where you can
change it like any other Logic — add nodes, rewire, tweak values. The graph
reads the action's settings through **Settings** nodes, so the form keeps
working after you edit the graph. The Logic tab lists every action's graph in
its own **Action Logic** section.
