# Composites

**Status: Implemented** (in `dev`, merge 405d4ff). Plan:
[../plans/composites.md](../plans/composites.md).
**Batch 2 (stream widgets): implemented (in `dev`, merge
545225b).** Plan: [../plans/stream-widgets.md](../plans/stream-widgets.md). 3D variants
of the widgets: planned (second pass). **Latest Event + Top Supporter widgets:
implemented (in `dev`, merge 1ac4eb12)** — see
[One-viewer widgets](#one-viewer-widgets).

A composite is a built-in template placed as **one object** in the scene tree or the
compose tree, with its own settings ("Message", "Sound", "Show for", …). It is an
ordinary parent node: its parts are its children (plus the logic graphs and track
clips they own) and stay editable as usual. **Dissolving** removes the marker and
leaves the plain group behind.

## Decisions

- **Decided (user, 2026-11-08):** settings are a **live link**. A setting points at
  fields of the composite's parts and writes straight into them; the parts are the
  single source of truth, a setting stores no value of its own, and nothing is
  regenerated. This is "for now" — it may switch to generation (Actions-style
  templates with Modified / Reset) if a future composite needs settings that change
  its structure.
- **Decided (user, 2026-11-08):** built-in composite types only.
- **Decided (user, 2026-11-08):** first scope is alerts + chat overlays; one alert type
  with a trigger setting, including a generic **named trigger** (a consumer of
  `send_trigger` / On Trigger — the "alerts react to named triggers" consumer the
  Actions plan deferred).
- **Decided (user, 2026-11-08):** no separate category — composites sit with the base
  3D objects / 2D layers in the palette, marked with a "composite" tag.
- **Decided (user, 2026-11-08):** a composite is an ordinary parent node. Its parts'
  container and depth do not change and parts cannot be deleted on their own (the
  composite's logic may address them); reordering among siblings is allowed.
  Dissolving lifts both restrictions.
- **Decided (user, 2026-11-08):** the old alert / chat presets are kept until composites
  are confirmed to replace them.
- **Decided (user, 2026-11-08):** part protection lives in the editor + REST, not in the
  sync engine (there is no remove-validation hook in `@fennsorenn/mesh`).

Batch 2 (stream widgets) — the plan's `[decided]` items are the user's:

- **Decided (user, 2026-11-09):** scope is goals (manual and Twitch-fetched), the
  remaining alert triggers, countdown, subathon timer, recent + top tracking, ad break;
  2D only, 3D as a second pass. (The plan also records, as `[decided]` without a
  date, that redemptions get no widget of their own — alerts and Actions cover them.)
- **Decided (user, 2026-11-09):** no per-second updates from the backend. A timer's
  graph publishes only when its end time changes; the page counts down with the feed
  template's `<Countdown>` helper ([data-channels.md](data-channels.md)).
- **Decided (user, 2026-11-09):** prefer general-purpose nodes (`math`, `clamp`,
  `step_lookup`, `date_time`) plus one small timer-state node (`deadline`); caps and
  stages are computed upstream of it, not inside it. The decision also named an
  `alarm` node; it was not built (`deadline` fires `finished` itself — Claude's call,
  see the plan's Deviations).
- **Decided (user, 2026-11-09):** subathon — per-event amounts configurable; a hard
  limit (the timer never goes past the cap — implemented as a cap on total length,
  which is Claude's reading) and a soft limit as diminishing adds in
  stages, with stage thresholds measured against the timer's **total length**
  (initial time + everything added); the settings UI shows the end time each stage
  corresponds to given the planned start.
- **Decided (user, 2026-11-09):** goals are manual (counted from chosen events, or set
  by hand through a named project variable other graphs and Actions can change) or the
  channel's Twitch goals.
- **Decided (user, 2026-11-09):** recent / top tracking is a `tally` node whose state
  lives in a project variable.
- **Decided (user, 2026-11-09):** tabs may write project variables (the timer buttons,
  a goal set by hand) — see [variables.md](variables.md).
- **Decided (user, 2026-11-09):** a widget's shared variable is unique on creation —
  placing a second goal gives it `goal 2`, not the first goal's `goal`. Likewise the
  timer widgets' control triggers: a second countdown gets `countdown 2 start` …
  (`CompositeTypeDef.uniqueTriggerBase`, `renameTriggerBase`; both now in
  `@vspark/shared/placement`, see [Placement defaults](#placement-defaults)).
- **Decided (user, 2026-11-09):** variable / trigger-name settings suggest names in
  use and accept new ones — see [variables.md](variables.md#name-suggestions-editor).

## Shared model — `packages/shared/src/composites.ts`

Subpath `@vspark/shared/composites`. Registered in the shared `package.json` exports,
backend + frontend `tsconfig` paths, frontend `vite.config.ts` and `vitest.config.ts`
aliases, and backend `bundle.mjs`.

### Marker

`CompositeMarker { type, parts: role → id }` sits on the **root only**:

| Root rtype | Marker path |
|---|---|
| compose layer | `config.composite` |
| scene node | `properties.composite` |

Scene nodes use `properties`, not `components`, because `components` entries are typed
ECS components. `MARKER_PATH` holds the mapping; `compositeMarkerOf` reads it.
`owningComposite` walks up from an entity's parent to find a root whose `parts` list
the id.

### Types

- `CompositeTypeDef { type, rootRtype, parts: role → PartRtype, settings }`, where
  `PartRtype` is `compose_layer | scene_node | logic | track_clip`.
- `CompositeSetting { key, control, group, options?, assetKind?, min/max/step/percent?,
  links?, get?/set?, when?, node?, plan? }`. `control` is one of text / number /
  slider / select / color / asset / account, plus (batch 2) `toggle` (on / off),
  `duration` (seconds edited as H:MM:SS), `stages` (a `{ at, value }` list with
  planning help), `timer` (not a value: Start / Pause / Resume / Reset buttons and the
  time left of a `deadline`) and `variable` (a number kept in a project variable).
  `when` hides a setting based on the other settings' values (e.g. the account only
  for platform triggers). `node: { part, id }` names the graph node (`deadline` or
  Get Variable) whose `name` / `scope` / `persistent` address the variable for
  `timer` / `variable`; a `scope` wired from a `logic_id` node resolves to the graph
  part's id. `plan: { initial, start }` names the setting keys a `stages` control
  reads for its planning help.
  `suggest?: 'trigger' | 'triggerBase' | 'variable'` makes a text setting offer names
  in use (`triggerBase`: the `<base>` of timer trigger sets, via `triggerBases`);
  set on alert `triggerName`, goal `countTrigger` + `variable`, countdown / subathon
  `finishTrigger` + `controlName`.
  `cssLength?: boolean` marks a `text` setting that holds a CSS length (see
  [Size units](#size-units)).
- `FieldWrite { rtype, id, path, value }` — one dotted-path write on a part document;
  `null` deletes a keyed element.

### Link kinds

1. **Document field** by dotted path. A graph node's config is
   `descriptor.nodes.<nodeId>.defaultConfig.<port>`; clip keyframes are
   `lanes.<lane>.keyframes.<kf>`.
2. **CSS custom property** inside a CSS string field (`cssVar` on the link), via
   `readCssVar` / `writeCssVar`.
3. **Code-defined `get` / `set`** for settings that touch several things at once (see
   the alert and scrolling-chat settings below).

`readSetting` reads the **first** link: `undefined` means the part is gone (the UI shows
"not available"), `null` means the part is there but the field is unset (shown as
empty). `writeSetting` writes to every link that still exists. `settingVisible`
evaluates `when`. `dissolveWrite` produces the write that drops the marker.

### Size units {#size-units}

A unitless size is invalid CSS, so a look setting that wrote the raw text (e.g.
`--w-size: 30`) had no effect. `withPx(value)` (exported from
`packages/shared/src/composites.ts`) adds `px` to each plain number (`30` → `30px`,
`6 10` → `6px 10px`); values with a unit, `%` or `calc(…)` are left as they are.
`writeSetting` applies it to settings with `cssLength: true`. Currently set on the
`fontSize` setting of the chat looks (`--chat-size`) and the widget look
(`--w-size`), and on the list look settings `rowRadius`, `rowGap`, `rowPadding`. A
new text setting that holds a CSS length opts in by setting the flag.

In the UI, `CompositeSettings` passes `withPx` as `DraftText`'s `normalize` prop
(`components/editor/actions/draftInputs.tsx`) plus a tooltip
(`composites:cssLengthTip`) through its `title` prop. `normalize` rewrites the entry on
commit, and the field shows the result even when it equals the stored value.
**Decided** (user, 2026-12-14): a plain number gets `px` appended visibly (the field
shows the unit), not implicitly. The help page `composites.md` (en / de) has a note on
size units. Tests: `packages/shared/test/composites.test.ts` (`withPx`, chat
`fontSize` write), `packages/frontend/test/draftInputs.test.tsx`.

### Built-in types (`COMPOSITE_TYPES`)

| Type | Root | Parts |
|---|---|---|
| `alert` (`ALERT_COMPOSITE`) | compose layer | `badgeImage`, `badgeVideo`, `caption`, `sound` (layers), `fade` (track clip), `queue` (logic) |
| `chat_overlay` | compose layer | `panel` (the root itself), `feed` (logic) |
| `chat_overlay_3d` | scene node | `panel`, `feed` (logic) |
| `scrolling_chat` | scene node | `message` (scene node), `scroll` (track clip), `flow` (logic) |
| `goal` | compose layer | `panel` (the root feed layer), `flow` (logic) |
| `countdown` | compose layer | `panel`, `timer` (logic) |
| `subathon` | compose layer | `panel`, `flow` (logic) |
| `recent_events` | compose layer | `panel`, `flow` (logic) |
| `top_supporters` | compose layer | `panel`, `flow` (logic) |
| `latest_event` | compose layer | `panel`, `flow` (logic) |
| `top_supporter` | compose layer | `panel`, `flow` (logic) |
| `ad_break` | compose layer | `panel`, `flow` (logic) |

Code-defined settings:

- **Alert Trigger** — replaces the queue graph's head node `ev` and its edges
  (`alertTriggerEdges`, `ALERT_TRIGGER_SPECS`). Triggers: donation / tip / bits →
  `overlive_redemption` (tip = `currencyKind: 'tip'`, bits = `currencyKind: 'bits'`),
  sub → `overlive_subscription`, gift → `overlive_gift_bomb`, follow →
  `overlive_follow`, raid → `overlive_raid`, named → `on_trigger`. Bits is its own
  trigger, so the donation trigger's currency options no longer list bits.
- **Trigger filters (sub / gift)** — the sub trigger has a resub filter (New /
  Resub / Any) and a minimum months, the gift trigger a size (single / multiple
  gift bomb), minimum count and tier; they write the head node's filter config
  (see [overlive.md](overlive.md) node table). The builtin Sub alert defaults
  `isGift: false`. **Decided** (user, 2026-12-10): resubs are a filter on the Sub
  alert, not a separate trigger; gifted subs don't fire Sub alerts by default.
  A new Gift alert defaults to size `multiple` (gift bombs; `ALERT_TRIGGER_SPECS` in
  `packages/shared/src/composites.ts`). Migration `053_sub_alerts_skip_gifts` sets
  `isGift: 'false'` on `overlive_subscription` nodes whose `isGift` is unset or `''`
  in logic graphs owned by a compose layer (alerts); explicit values and graphs not
  owned by a layer are left alone. **Decided** (user, 2026-12-11, O1 in
  [plans/setup-session-fixes.md](../plans/setup-session-fixes.md)): gift bombs by
  default, existing Sub alerts switched to not gifted.
- **Show for** — sets the fade clip's duration and moves the fade-out keyframes; the
  fades keep their length.
- **Gap** — the pause after each alert: the `show_sequencer`'s `gap`. In an alert
  placed before composite extensions (queue released by a `clock`), it is still
  `1 / hz` of that clock.
- **Wait for add-ons** (`readyTimeout`) / **When an add-on runs longer** (`overrun`:
  `outlive` / `extend` / `cut`) — group `extensions`, the sequencer's config; shown
  only while the queue graph has extension (`x_…`) nodes. See
  [Composite extensions](#composite-extensions).
- **Badge type** — toggles image / video badge visibility and adds / removes the
  clip's video restart marker.
- **Scrolling chat Crossing time** — clip duration plus keyframe move.

### Percent alerts {#percent-alerts}

New alerts (the builtin composite alert payload and the builtin alerts in
`alerts.ts`) build the badge, video and message in percent of the alert's box
(`PCT_BOX` helper in `presets/builtin_presets/helpers.ts`), with the text font in
`%` (`config.fontSizeUnit`, see [compose.md](compose.md#text-font-size-unit)), so an
alert scales when its box is resized. Alerts placed earlier keep their px sizes —
**Decided** (user, 2026-12-11, O2): existing alerts are not converted to percent. `CompositeSetting.unit` shows
a unit after a number setting. **Decided** (user, 2026-12-10): alerts scale through
percent-sized parts; groups do not get a scale transform.

### Stream widgets (batch 2)

Each widget is one `feed` compose layer — the root, playing `panel` — whose template
renders data published by its logic graph through `set_data` (scoped to the root
layer). The look is CSS custom properties `--w-font`, `--w-size`, `--w-color`,
`--w-accent`, `--w-track` in the layer's CSS, addressed by the shared `widgetLook`
settings. List widgets also have list-style variables `--w-row`, `--w-radius`,
`--w-gap`, `--w-pad`, `--w-weight`, `--w-shadow`, each with a setting. Font settings
suggest fonts (`fonts/fontList.ts`, plus local fonts through `queryLocalFonts` where
the browser allows it). `SettingLink.cssDefault` together with `declareCssVar` lets a
setting work on a widget placed before its CSS variable existed: the variable is
declared on first write. Timers keep their state in a `deadline` node's variable and publish its
`state` on `changed`; the template counts down with `<Countdown>`.

| Type | Graph (as built) | Settings |
|---|---|---|
| `goal` | Twitch: `overlive_goal` → `set_data`. Manual: an event source `src` → `increment_variable`, Get Variable `get` (`changed` → publish), `overlive_stream_online` → `set_variable` 0 for per-stream goals. The variable defaults to `goal` in the shared scope, persistent. | source (twitch / manual, swaps edge sets), account, goal kind (Twitch), label, target, current (`variable` control — set by hand), count (none or an event source, swaps `src`), count trigger name (named), variable name, period (stream / always — the reset edge), look |
| `countdown` | `deadline` (variable `countdown`, graph scope, persistent); `date_time` → `duration` in "until" mode; `finished` → `send_trigger`; timer triggers | controls (`timer`), mode (duration / until — the `date_time` edge), duration, until, title, finish trigger name, control name, look |
| `subathon` | Per source: event node → `math` (amount × rate) → `pack_event`; merged by one `unpack_event` → `math` multiply by the `step_lookup` factor of `deadline.total` → `clamp` to `[0, cap − total]` (`math` subtract) → `deadline.add`. `deadline` variable `subathon`, graph scope, persistent; timer triggers | controls, account, initial length, title, per sub / gift / 100 bits / tip / follow, hard cap (0 = none, stored as `NO_CAP`), planned start, stages (`stages` control), control name, look |
| `recent_events` | Per source: event node → `pack_event` (with a config-only `label`) → one `unpack_event` → `tally` (variable `recent`, graph scope, persistent); stream-online → `tally.reset` for per-stream lists | account, show + label per source (follow / sub / gift / bits / tip / raid; `toggle`s over edges), max entries, period, look |
| `top_supporters` | One event source `src` → `tally` (variable `top`); stream-online reset | metric (bits / tip / gift / sub / raid, swaps `src`), account, title, max entries, period, look |
| `latest_event` | One event source `src` → `tally` (name `latest`, keep 1, persistent) → `set_data` fields `last`, `title`; stream-online reset edges only when period = stream | event (one of `RECENT_SOURCES`, swaps `src`), account, title, period, look |
| `top_supporter` | One event source `src` → `tally` (name `topone`, `topCount` 1, persistent) → `set_data` fields `top`, `title`; stream-online reset | metric (`TOP_METRICS`, swaps `src`), account, title, period, look |
| `ad_break` | `overlive_ad_start` → `deadline.start` with `durationSeconds`; `overlive_ad_end` → `reset`; `deadline` variable `ad`, not persistent | account, message, look |

Notes (observed, as built):

- Timer widgets are controlled by the editor's Start / Pause / Resume / Reset buttons
  (the `timer` control writes the variable directly) and by named triggers
  `<base> start | pause | resume | reset` (`on_trigger` nodes `tStart` … `tReset`);
  the base is the `controlName` setting.
- Subs count without gifted ones (`isGift: 'false'`); a gift bomb is its own event and
  adds per gifted sub (Twitch also sends one sub per recipient, which would count
  twice). The subathon's sub rate does not weight sub tiers (known limitation).
- The subathon graph is a loop (`deadline.total` feeds the add into the same
  `deadline`); it needs the inference fixpoint in
  [signal-graph.md](signal-graph.md).
- The goal's variable is in the shared scope (no `logic_id` wired), so two manual goal
  widgets left at the default name `goal` share one count (inferred from the payload,
  not tested). That is also what lets other graphs and Actions change it by name.

Shared helpers in `composites.ts` for these definitions:

- `EVENT_SOURCES` / `EVENT_SOURCE_SPECS` — events a widget can count or list (follow,
  sub, gift, bits, tip, raid, named) with each one's node kind, default config, user
  output and amount output; `readSource` maps a graph node back to its source.
- `swapNodeWrites(graphId, graphDoc, nodeId, next, edges)` — replace (or remove) a
  graph node and its edges; the account carries over between platform nodes.
- `edgeToggleWrites(graphId, graphDoc, edges, on)` — make a set of edges present or
  absent (the basis of the select / toggle settings that switch a graph's wiring).
- `gEdge(...)` — edge shorthand; `NO_CAP` — the stored "no hard cap" value (1e9 s).
- `singleSourceSetting(getDef, key, options, titles, edgesOf)` — a select that swaps a
  widget's one `src` node (`swapNodeWrites`) and, if the `sd` node's title still equals
  the previous source's default in `titles`, writes the new source's default title.
  Used by `latest_event` and `top_supporter`.
- Look settings: `listVar(key, cssVar, control, extra)` builds one look setting on a
  `LIST_VARS` custom property (with `cssDefault`). `listLook()` (list widgets: rowColor,
  rowRadius, rowGap, rowPadding, nameWeight, shadowColor) and `singleLook()` (one-viewer
  widgets: boxColor, boxRadius, boxPadding, nameWeight, shadowColor on `--w-row`,
  `--w-radius`, `--w-pad`, `--w-weight`, `--w-shadow`) are both built from it.

### One-viewer widgets (`latest_event`, `top_supporter`) {#one-viewer-widgets}

Two widgets that show a single viewer, next to the list widgets `recent_events` /
`top_supporters`:

- **Latest Event** (`LATEST_EVENT_COMPOSITE`, preset
  `builtin:composite-latest-event`, palette icon `BellRing`): the latest follower /
  sub / gifter / cheer / tip / raid. Setting `event` selects the kind
  (`LATEST_SOURCES` = `RECENT_SOURCES`; edges `latestEdges`, same as `topEdges`).
  Default titles in `LATEST_TITLES` ("Latest follower", …).
- **Top Supporter** (`TOP_SUPPORTER_COMPOSITE`, preset
  `builtin:composite-top-supporter`, palette icon `Crown`): the #1 of a ranking with
  their total. Setting `metric` over `TOP_METRICS`; default titles in `TOP_ONE_TITLES`
  ("Top cheerer", …).

As built:

- The backend payload builder is `singleWidget(...)` in
  `packages/backend/src/presets/builtin_presets/composites.ts` (graph nodes `src`,
  `online`, `lid` → `tally` `tl` → `set_data` `sd`, scoped to the root layer; a
  320×110 feed layer). Its `resetOnStream` flag decides whether `RECENT_RESET_EDGES`
  are wired at placement.
- The default title follows the chosen kind / metric while it still equals the
  previous kind's default; a user-written title stays (`singleSourceSetting`).
- The period setting (stream / always) toggles `RECENT_RESET_EDGES`, as in the list
  widgets.
- Top Supporter defaults to period "this stream", like Top Supporters — Claude's choice
  mirroring the list widget, not a user decision.
- **Decided (user, 2026-12-16):** Latest Event keeps its entry across streams by
  default (the preset has no reset edges), so there is no empty card at stream start.
- **Decided (user):** one kind per Latest Event widget — place several widgets for
  several kinds — rather than one multi-row widget.
- Looks: `LATEST_LOOKS` / `TOP_ONE_LOOKS`, see [Template presets](#template-presets).
- Demo data: latest event shows `captain_cozy`, top supporter `PixelPanda` with 2500;
  both keep the user's title.
- Frontend: palette entries in `compositeModel.ts`; help anchors `latest` / `topone`
  (`TYPE_ANCHOR` in `CompositeSettings.tsx`); i18n keys `type.*`,
  `setting.event` / `boxColor` / `boxRadius` / `boxPadding`, `option.event.*`,
  `option.template.card` / `line` / `bigName` in `composites.json`.

## Backend

- **Payloads** — `presets/builtin_presets/composites.ts` (`BUILTIN_COMPOSITES`, ids
  `builtin:composite-alert`, `-chat-overlay`, `-chat-overlay-3d`, `-scrolling-chat`,
  `-goal`, `-countdown`, `-subathon`, `-recent-events`, `-top-supporters`,
  `-ad-break`).
  Part ids inside the marker are written with `ref()`, so the preset id substitution
  remaps them on instantiation ([presets.md](presets.md)). The alert carries both
  badges and a `text_format` node `fmt` that builds the caption from a Message
  template with the event record as values, and `${payload}` for named triggers.
  Its queue graph packs `text` **and** `data` (the trigger's record, for
  extensions) and is released by a `show_sequencer` node `seq` (`clipId` = the fade
  clip, `holdAt` 4, `gap` 0.5, `readyTimeout` 20, `overrun` `outlive`) instead of the
  former 0.2 Hz `clock` — same pacing with the 4.5 s clip.
- **Lookup** — `presets/builtins.ts` `getBuiltinPreset` also resolves composite ids.
  `GET /api/presets/composites` (registered before `/presets/:id`) lists them for the
  palette. Composites are **not** in `GET /api/presets/builtin` (the preset library)
  and not in the MCP `list_presets` tool — a known gap, out of scope for this round.
- **Guard** — `composites/guard.ts`:
  - `guardPartMove` is called from the `scene_node` and `compose_layer` mesh bindings'
    `validate` (which now receives `prev`); it refuses a change of `parentId` / root
    for a listed part, for every writer.
  - `partDeleteRefusal` is used by `DELETE /api/scene-nodes/:id` and
    `DELETE /api/compose-layers/:id` → 409, code `COMPOSITE_PART`.
  - The PUT routes map a move refusal to 409 too (`refusalStatus`).
- **Overlive nodes** — `overlive_subscription`, `overlive_raid`, `overlive_follow` and
  `overlive_gift_bomb` have a `data` (Any) output with the whole event record; raid's
  and gift bomb's also carry `username` / `displayName` aliases (raider / gifter) so a
  template written for other events works unchanged. The goal widget uses
  `overlive_goal`. See [overlive.md](overlive.md).

### Placement defaults

Implemented on branch `bugfix/core-audit-bugs` (commit `1c8a50db`, audit bug #5).
**Decided (user, 2026-12-22):** placement defaults are applied by the backend on
instantiate, so every caller (editor, assistant) gets them.

- **Shared rules** — `packages/shared/src/placement.ts`, subpath
  `@vspark/shared/placement` (registered in the shared `package.json` exports,
  backend + frontend `tsconfig` paths, frontend `vite.config.ts` **and**
  `vitest.config.ts` aliases, backend `bundle.mjs`). It holds:
  - names in use — `ProjectDocs` (variables, logic, actions + a `lookup`),
    `graphProject`, `variableNames`, `triggerNames`, `scopeOptions`, `uniqueName`,
    `triggerBases`, `VARIABLE_NODE_KINDS`, `TRIGGER_NODE_KINDS`, `COOLDOWN_SCOPE`
    (moved from the frontend `mesh/names.ts`, which re-exports them and keeps the
    React hooks);
  - the renames `renameVariable`, `renameTriggerBase`;
  - `withThemeDefaults(payload, themes)` (default look + default frame per widget
    type, see [looks.md](looks.md#widget-default-frames-and-plugin-widget-looks));
  - `placementDefaults(payload, { projectId, themes, docs })`: for each composite
    type the payload's roots carry, rename its `uniqueVariable` /
    `uniqueTriggerBase` to the first free name, then apply `withThemeDefaults`.
- `uniqueVariable` / `uniqueTriggerBase` are fields of the shared
  `CompositeTypeDef` (`composites.ts`), so plugin composite types can declare them
  too (they used to be on the frontend `CompositeDef`).
- **Backend** — `presets/placement.ts` `placeFresh(payload, projectId)` reads the
  project's themes and the names in use from the mesh store and calls
  `placementDefaults`. `POST /api/presets/instantiate` applies it when the body
  has `place: true` (a fresh placement from the library). Paste and duplicate omit
  `place` and keep their own names and looks.
- **Callers that send `place: true`** — the editor palette
  (`compositeModel.ts` `placeComposite`) and the MCP `instantiate_preset` tool for
  library presets (`builtin:` / `plugin:` ids; a project's own saved preset is
  instantiated as it is). See [mcp-assistant.md](mcp-assistant.md).
- Tests: `shared/test/placement.names.test.ts`,
  `shared/test/placement.themeDefaults.test.ts`, `backend/test/composites.test.ts`
  (the route with `place`).

## Frontend

- `mesh/composites.ts` — marker reads (`compositeOf`, `isCompositeRoot`,
  `owningCompositeId`), `partMoveBlocked` / `refusePartMove` / `partDeleteBlocked`
  (with toasts), `dissolveComposite`, `compositeView`, and `commitSettingWrites` (one
  `meshBatch`).
- The write helpers in `mesh/writes.ts` and `mesh/layerWrites.ts` check on every move
  (patch / path containing `parentId`) and every delete. Delete-keeping-children on a
  composite root drops the marker in the same batch. `commitPromoteLayerToNode`
  refuses a part.
- `components/editor/composites/`:
  - `compositeModel.ts` — `COMPOSITE_DEFS` (palette entries) and `placeComposite`
    (`getBuiltinPreset` + `instantiatePreset` with `place: true`). Unique names and
    theme defaults are applied by the backend on instantiate since `1c8a50db`, not
    here — see [Placement defaults](#placement-defaults).
  - `CompositeSettings.tsx` — the Settings section and `CompositePartNote`; mounted in
    `ComposeLayerProperties` and `PropertiesPanel`. Its header carries a per-type
    `HelpButton` (`TYPE_ANCHOR`: type → help anchor).
  - `CompositeControls.tsx` — the batch-2 controls: `DurationInput`
    (`parseDuration` / `formatDuration`), `TimerControl` (applies `deadlineOps` from
    `@vspark/shared/variables` to the timer's variable; in "until" mode Start computes
    the length from the wired `date_time` text), `VariableControl` (a number in a
    variable; writes where it already lives, a new one persistent), `StagesControl`
    (stage list + the end time each threshold corresponds to, from the initial length
    and planned start). Variable reads / writes go through `mesh/variables.ts`
    ([variables.md](variables.md)).
  - `CompositeTag.tsx` — the tag on palette tiles and scene tree rows.
    **Decided** (user, 2026-12-21): the tag is removed from the layer list (compose
    tree) — it takes space and most users don't care about the difference.
    Implemented on `feature/look-frames-idle-previews`: removed from `ComposeTree`
    only; the scene tree and the create palette keep it (the user said "layer list").
- Context menus: **Dissolve** in `ComposeTree` and the `SceneGraph` node menu.
  `ComposeTree` hides "send to 3D" for parts and refuses cross-scene moves of parts.
- `vs-` handles: `vs-palette-composite`, `vs-composite-settings`,
  `vs-composite-setting` (+ `vs-composite-setting-<key>`), `vs-composite-dissolve`,
  `vs-node-ctx-dissolve`, `vs-composite-timer-start` / `-pause` / `-resume` /
  `-reset` / `-time`, `vs-composite-stage-add` / `-at` / `-factor` / `-remove`,
  `vs-composite-extension` (+ `vs-composite-extension-<id>`),
  `vs-composite-extension-toggle`.

## i18n + help

Namespace `composites` (EN / DE). Help page `help/content/{en,de}/composites.md`,
anchors `{#composites}` `{#settings}` `{#alert}` `{#chat}` `{#widgets}` (sub-anchors
`{#goal}` `{#countdown}` `{#subathon}` `{#recent}` `{#top}` `{#latest}` `{#topone}`
`{#adbreak}`) `{#parts}`
`{#dissolve}` `{#template}` `{#demo}` `{#extensions}` (EN "Add-ons", DE „Erweiterungen");
topic registered in `help/docs.ts` after `presets`. The German terms are in the [i18n-help.md](i18n-help.md)
vocabulary table: **Decided (user):** a composite is a *Widget*; Teil, Auflösen
and Benannter Auslöser were chosen by Claude and are not yet confirmed.

## Tests

- shared `packages/shared/test/composites.test.ts` (+ `variables.test.ts`, inference
  additions)
- backend `packages/backend/test/composites.test.ts` (each widget places, and every
  select / toggle setting keeps a valid, running graph) and
  `packages/backend/test/nodes.widgets.test.ts` (the new nodes)
- frontend `packages/frontend/test/composites.test.tsx`, `names.test.tsx`
- e2e `e2e/tests/cov-composites.spec.ts` (third test: timer buttons, stages, goal by
  hand, list toggles; a second goal gets `goal 2` and its variable input suggests
  `goal`; latest event / top supporter: switching the kind / metric swaps `src` and the
  default title follows, demo data shows)
- shared `packages/shared/test/widgetLooks.test.ts` includes `latest_event` /
  `top_supporter`; shared `composites.test.ts` covers the kind / metric swap, title
  following, and a widget without its graph reading as unavailable

## Plugin composites

Plugin-system phase 1 ([plans/plugin-system.md](../plans/plugin-system.md)):
`registerCompositeType(pluginId, def)` (shared; sets `def.plugin`),
`registerBuiltinComposite(pluginId, payload)` (backend; payload id
`plugin:<pluginId>:<name>`, listed by `GET /api/presets/composites` with
`plugin`) and `registerCompositeDef(pluginId, def)` (frontend palette; default
icon `Puzzle`). Each has an `unregister…` counterpart. A plugin type's labels
live in its namespace under the same keys as built-ins: `type.<type>`,
`group.<group>`, `setting.<key>`, `option.<key>.<option>`
(`CompositeSettings.tsx` `labelKey`, `compositeLabelKey`).

## Template presets

**Status:** implemented on `feature/action-triggers-steps` — host (commit 3f38bf8c)
and built-in feed widget looks (commit 3c6a5193).

**Decided (user, 2026-12-06):** "Preset select + editable code".

### Model (`@vspark/shared/composites`)

- `SettingControl` includes `'template'`. A template setting declares
  `CompositeSetting.presets?: TemplatePreset[]`, each `{ id, template, css }`.
- Value type `TemplateValue { template, css }`. `links[0]` is the template field,
  `links[1]` the CSS field; `readSetting` / `writeSetting` handle the pair (the value
  is `undefined` when either part is gone).
- `matchTemplatePreset(presets, value)` finds the preset matching the current value,
  comparing with whitespace collapsed and CSS custom-property values stripped
  (`--x:` kept, its value ignored), so look settings that write CSS variables don't
  flip the select to Custom.
- `applyTemplatePreset(preset, currentCss)` returns the preset's code, with every
  custom property declared by both the preset and the current CSS keeping its
  current value.

### Editor

- `TemplateControl` in `CompositeControls.tsx`: a select of the presets plus
  "Custom" (value `''`), an "Edit code" toggle (`vs-composite-template-code`) that
  shows draft textareas `vs-composite-template-markup` / `vs-composite-template-css`
  (committed on blur), and a `HelpButton` to `composites#template`.
- Preset labels: `composites:option.<key>.<id>` (the plugin's namespace for plugin
  types), with the id as `defaultValue`. Host strings: `composites:template.*`,
  `composites:setting.template`, `composites:help.template`.
- `ComposeLayerProperties` hides the generic feed Template / Styles sections when the
  layer's composite has a template setting, so the code is edited in one place only
  (Claude's call, not a user decision). `PropertiesPanel` does the same for a 3D feed
  node's raw Template / CSS textareas.
- Help: `{#template}` section in `help/content/{en,de}/composites.md`. German label
  "Design" for the setting (Claude's choice, since "Vorlage" already means Preset;
  listed in the [i18n-help.md](i18n-help.md) vocabulary).

### Built-in widget looks (`packages/shared/src/compositeLooks.ts`)

Re-exported from `@vspark/shared/composites`. The presets ("looks") of the built-in
feed widgets:

| List | Looks | Used by |
|---|---|---|
| `chatLooks(size)` | bubbles, cards, plain | `chat_overlay` (2D, `config.template` / `config.css`) and `chat_overlay_3d` (scene node, `components.feed.template` / `.css`) |
| `GOAL_LOOKS` | bar, slim, ring | `goal` |
| `timerLooks(cls)` | big, pill, box | `countdown`, `subathon` |
| `RECENT_LOOKS` | list, ticker, latest, latestLine, latestEach | `recent_events` |
| `TOP_LOOKS` | list, podium, ticker | `top_supporters` |
| `LATEST_LOOKS` | card, line, bigName | `latest_event` |
| `TOP_ONE_LOOKS` | card, line, bigName | `top_supporter` |
| `AD_LOOKS` | banner, pill, minimal | `ad_break` |

The `widgetCss` / `chatVars` helpers moved here from the backend. `LATEST_LOOKS` and
`TOP_ONE_LOOKS` both come from the internal `singleLooks(cls, …)` builder, which emits
the same three looks around a different CSS class; their CSS declares the list
variables through `listVars(...)`.

- `templateSetting(presets, prefix = 'config')` in `composites.ts` builds the setting
  (key `template`, control `template`, group `look`, links `<prefix>.template` +
  `<prefix>.css` on part `panel`). All 10 feed widget types have one (8 when template
presets shipped; `latest_event` / `top_supporter` added later); the alert and
  scrolling chat have no feed template, so no Template setting.
- The backend payloads (`presets/builtin_presets/composites.ts`) place each widget's
  `looks[0]`; the inline templates / CSS were removed from the backend. The generated
  code is byte-identical to the previous inline code, so widgets placed before this
  change match their first look rather than showing Custom.
- Every look of a widget declares the same CSS custom properties (`--chat-*` or
  `--w-*`), so the look settings keep working and `applyTemplatePreset` carries the
  values over.
- Labels: `composites:option.template.<id>` (en + de). They are shared across widgets,
  so one id has to mean the same thing everywhere (e.g. `list`, `ticker`, `pill`).
- Tests: a shared test enforces the same-CSS-vars rule, at least 3 looks per widget,
  and that each look matches itself; a frontend test checks en + de labels exist for
  every id.
- Help: the `{#template}` section of `help/content/{en,de}/composites.md` lists which
  widgets have looks.

**Adding a look:** append a `TemplatePreset` to the widget's list in
`compositeLooks.ts`, declaring all of that widget's CSS variables, and add en / de
labels under `option.template.<id>`. Changing `looks[0]` of a shipped widget makes
already-placed instances show Custom (an observed consequence, not a user decision).

### Plugin SDK and first user

- Plugin SDK 0.2.1 (published 2026-12-07) adds `'template'` to the control union, `presets?`
  and `TemplatePreset`, plus a README paragraph.
- First user: the Spotify plugin (separate repo `vspark_spotify`, commit 5185bfc on
  `feature/plugin-api-2`, pushed) — three looks each for now playing
  (card / bar / minimal), cover (square / framed / record), title
  (inline / stacked / pill) and requests (list / cards / upnext).
- Spotify Code bars — implemented in the Spotify plugin (2026-12-21, `../vspark_spotify`,
  branch `feature/theme-values`, local commit d007736, not pushed; not this repo):
  - `src/core/spotifyCode.ts` fetches and parses the SVG from
    `https://scannables.scdn.co/uri/plain/svg/000000/white/640/<trackUri>` — an
    undocumented public endpoint, so it may change without notice (an observation, not a
    decision). After the background there are 23 rects; height 11 + 7·level gives a level
    0–7. The first, middle and last bars are reference bars (0 / 7 / 0).
  - `SpotifyCodes` caches per track URI (50 entries). The service adds `code` to the
    now-playing field when it is known; otherwise it fetches it and republishes when it
    arrives, if that track is still playing.
  - `plugin.json` network permissions add `scannables.scdn.co`; the demo data has a
    made-up code.
  - Untested: whether a code drawn by a look (e.g. half-dimmed as a progress bar, without
    the Spotify logo) still scans.
  - Album colours for looks come from vspark's general `ImageColors` helper instead
    ([looks.md](looks.md#image-colours-in-looks)).

### Themes and looks (widget looks)

**Status:** implemented (themes plan phase 4, in `dev`). Plan:
[../plans/themes.md](../plans/themes.md); detail in
[looks.md](looks.md#widget-looks-phase-4).

The `TemplatePreset`s above are now also turned into built-in looks
(`builtin:<type>.<presetId>`, kind = composite type) by `registerWidgetLooks` in
`@vspark/shared/looks`; plugin types are registered through `onCompositeTypeChange`.
Widgets *refer* to a look at `<prefix>.look` (`config.look` 2D,
`components.feed.look` 3D) and keep their variable values there instead of in
`config.css` (**Decided**, user, 2026-12-16). Existing built-in widgets are converted
by migration 061, old presets on instantiate (`convertLegacyWidgets`). In look mode
`CompositeSettings` hides the look-value settings. Plugins map their CSS variables to
theme variables with `SettingLink.themeVar` (plugin SDK 0.2.5). Plugin widgets placed
before this version stay on the legacy Template UI (Claude's choice, not a user
decision).

## Demo data

**Status:** implemented on `feature/action-triggers-steps` (commit 256a72a6).

**Decided (user, 2026-12-06):** composites get a "Demo data" switch at the top of their
settings. It is saved on the widget but shown only in the editor; the viewer / stream
output always shows live data, so a forgotten switch cannot leak onto stream. Plugins
get it too (the user chose to include the Spotify plugin).

### Model (`@vspark/shared/composites`)

- `CompositeMarker.demo?: boolean` — parsed only when `=== true`.
- `demoWrite(rtype, rootId, on)` writes `<MARKER_PATH>.demo` = `true` or `null`.
- `CompositeTypeDef.demo?: (live) => Record<string, unknown>` — the feed fields laid
  over the live ones. It receives the live fields so it can keep the user's own texts
  (goal label / target, top supporters title, ad message) and fill only event-driven
  fields.
- `feedFieldsWithDemo(def, marker, live)` does the merge.
- All 10 built-in feed widgets have demo data: chat 2D / 3D (`DEMO_CHAT`), goal (74 % of
  the target), countdown / subathon / ad break (a running timer with ~20 min left, via
  `demoTimer()`), recent events, top supporters, latest event, top supporter.
- `RECENT_LABELS` (default per-source texts) moved from the backend presets into shared
  and is used by both.

### Editor / rendering

- `mesh/composites.ts`: `setCompositeDemo(rtype, rootId, on)` and the hook
  `useFeedDemo(rtype, doc, live, editor)`, memoised on the switch so a demo timer keeps
  its end time.
- Demo data is applied only in the editor: `ComposeLayerStack`'s `FeedLayer` receives
  `mode` and applies it only when `mode === 'editor'`; `Viewport`'s `FeedCanvasNode`
  applies it when `!viewerMode`.
- `CompositeSettings`: checkbox `vs-composite-demo` at the top when `def.demo` exists,
  with a `HelpButton` to `composites#demo`. i18n `composites:demo`, `demoTip`,
  `help.demo` (de "Demodaten"). Help section `## Demo data {#demo}` /
  `## Demodaten {#demo}` in `help/content/{en,de}/composites.md`.

### Plugin SDK

SDK 0.2.1 (published 2026-12-07) adds `CompositeTypeDef.demo` to `index.d.ts`, with a README
paragraph and example. The Spotify plugin (separate repo `vspark_spotify`, commit
7545f96) adds demo data; pushed on `feature/plugin-api-2` with the bump to `^0.2.1` (c2c309d).

### Tests

shared (marker flag, `demoWrite`, every template widget has `demo`, merge keeps own
texts); frontend (switch writes the marker; hook editor vs viewer); e2e
`cov-composites` (switch on recent events → REST `marker.demo` and demo entry visible;
template select → ticker; code editor shows `--w-accent`).

**Adding demo data to a type:** give its `CompositeTypeDef` a `demo(live)` returning
only the event-driven feed fields (spread `live` fields you want to keep).

## Widget states

**Status:** implemented on `feature/element-visibility` (2026-12-21, commit
9f1f57c5), merged into `dev` at `12af3b80`.

**Decided (user, 2026-12-21):** a widget type says by default what counts as idle
and as a change, for the element's Visibility setting
([compose.md](compose.md#element-visibility-and-layer-list)); a look's `State`
helper can override it ([data-channels.md](data-channels.md#element-state-helper)).
Widgets with change rules: song widgets (plugin), latest event, top supporter(s),
recent events, goal (up only), subathon (time added), chat overlay. Countdown and
ad break have none.

### Model (`@vspark/shared/composites`)

- `CompositeTypeDef.states?: WidgetStates`, `WidgetStates = { idle?(fields):
  boolean; changed?(now, before): boolean }`.
- `fieldChanged` helper compares by JSON.
- Rules as built: `latest_event` — `last`; `top_supporter` — the first name;
  `top_supporters` — `top`; `recent_events` — the first of `recent`; goal —
  `current` rose; subathon — seconds left rose by more than 1 s (`timerLeft` uses the
  publisher's `now`); `chat_overlay` — last message id. No built-in type has an
  `idle` rule (only the Spotify plugin's types do, see below).
- Frontend: `ComposeLayerStack`'s `FeedLayer` runs `useWidgetStates(def.states,
  fields)`, reporting to the element state sink as fallback. 3D widgets ignore it.

### Plugin SDK

`packages/plugin-sdk/index.d.ts` gets the same `states` (vspark 0.23; older hosts
ignore it). The Spotify plugin (`../vspark_spotify`, branch `feature/theme-values`,
commit 95b4736, local, not pushed) gives its types `states`: idle while no song
plays; changed on title / artist / cover; the requests widget changes when its queue
changes. Its overlay's own fade moved from `.paused` to a `dim` class added only
when `typeof State !== 'function'` (older hosts), so newer hosts don't fade twice;
its `pausedOpacity` setting now only matters on older hosts.

### Tests

`packages/shared/test/widgetStates.test.ts`.

**Adding change rules to a type:** give its `CompositeTypeDef` a `states` with
`changed(now, before)` (and `idle(fields)` if it has an idle condition), using
`fieldChanged` for JSON comparison.

## Composite extensions

**Status: Implemented** (2026-12-07, commit `666a8896`, released in vspark v0.17.0; for the TTS plugin, [plans/tts-plugin.md](../plans/tts-plugin.md)).
**Decided (user, 2026-12-06):** generic host hook — nothing in the host knows any
particular extension. **Decided (user, 2026-12-07):** when the plugin is missing, its
nodes are skipped and the composite keeps working; the overrun behaviour is configurable
per alert; the readiness timeout is a per-alert setting, default 20 s.

A plugin adds a section to an existing composite type: an on/off switch plus its own
settings. Turning it on writes the extension's graph nodes into a part's graph;
nothing else is stored (like every other setting, state is the parts themselves).

### Model (`@vspark/shared/composites`)

- `CompositeExtensionDef { id, type, group, enabled(v), enable(v), disable(v),
  settings, plugin? }` — `id` is `<pluginId>_<name>`; `enabled` returns undefined when
  the extension cannot be added to this instance; labels (`group.<group>`,
  `setting.<key>`, `option.<key>.<o>`) live in the plugin's namespace.
- `registerCompositeExtension(pluginId, def)` → `COMPOSITE_EXTENSIONS`;
  `extensionsOf(type)`; `extensible(def)` — a type takes extensions only if its
  `CompositeTypeDef.prepareExtensions(v)` exists (today: the alert).
- `prepareExtensions` returns writes that bring an older instance to the structure
  extensions build on; `extensionToggleWrites(view, def, ext, on)` applies them before
  `enable` (computed on `viewWithWrites(view, prepare)`), or returns `disable`.
- `EXTENSION_NODE_PREFIX = 'x_'` — extension node ids are `x_<extension id>`
  (`extensionNodeId`), so the host can tell them from the composite's own nodes.
- `COMPOSITE_EXTENSION_SDK` (`sdk.composites` in the backend and editor shared SDKs,
  since plugins do not bundle `@vspark/shared`): `graphPart(v, role)`,
  `graphNode(v, role, nodeId)`, `nodeWrites(v, role, nodeId, node | null, edges)` (put
  a node with exactly these edges, or remove it with its edges), `edge(...)`,
  `nodeConfigPath(nodeId, key)` (for setting links), `extensionNodeId`,
  `EXTENSION_NODE_PREFIX`.
- A missing plugin leaves its `x_` nodes as inert `MissingNode`s; the engine skips
  them and their edges ([signal-graph.md](signal-graph.md)).

### Alert: show sequencer

`show_sequencer` (`signal/nodes/show_sequencer.ts`; port inference
`inferShowSequencer` in `infer_nodes.ts` — `show` mirrors `item`'s payload type)
releases queued alerts one at a time; its doc comment is the protocol reference:
`prepare { instance, item }` → claimants answer `claim` synchronously, then `ready`;
the show starts when all are ready or after `readyTimeout` s (`show` + `started`);
the show lasts the clip's duration; an unfinished claimant is handled by `overrun` —
`outlive` (show ends, extension carries on), `extend` (clip pauses at `holdAt` until
every claimant sends `done`), `cut` (show ends, `stop` tells claimants to stop); then
`finished` and `gap`. Timing state is scratch (a graph restart drops the current
show). Edges into the queue graph: `ALERT_SEQUENCER_EDGES`.

`prepareAlertExtensions` upgrades an alert placed before extensions: the queue's
`pack` also packs `data`, and the `clock` is replaced by a sequencer with
`gap = clock period − clip duration` (keeps the pacing).

### Editor

`CompositeSettings.tsx` renders, for an extensible type, one section per registered
extension: a switch (`extensionToggleWrites`) and, while on, the extension's settings
(labels via `labelKey` in the plugin namespace). Help: `{#extensions}` on the composites
page. i18n: `composites` namespace, group `extensions`, settings `readyTimeout` /
`overrun` + options.

### Tests

shared `composites.extensions.test.ts`; backend `nodes.showSequencer.test.ts`,
`plugins.loader.test.ts` (fixture `hello` registers extension `hello_wave`, node
`x_hello_wave`); frontend `composites.test.tsx`, `plugins.loader.test.ts`.

**Adding an extension point to another composite type:** give its `CompositeTypeDef`
a `prepareExtensions` (may return `[]`) and make sure its graph tolerates added `x_`
nodes; the alert's sequencer protocol is alert-specific.

## Records settings {#records-settings}

**Status: implemented**, released in vspark v0.18.0 (2026-12-09); SDK 0.2.4.
A `CompositeSetting` may use `control: 'records'` (with `fields`, `newItem`,
`itemLabel`, `addLabel`, as on `FormField`): a list of entries, each edited with its
own fields. `CompositeSettings.tsx` `SettingRow` renders it with the shared
`RecordsEditor` from `actions/SchemaForm.tsx` (label row, editor below; "unavailable"
when the value is undefined); `read` is the section's `ctx.readOther`, command values
`ctx.values`. For plugin types and extensions, `registerCompositeType` /
`registerCompositeExtension` qualify the entry fields' and labels' i18n keys with the
plugin namespace (`qualifySettings`). Details: [plugins.md](plugins.md#records-field).

## Adding a composite type

1. Add a `CompositeTypeDef` to `packages/shared/src/composites.ts` and register it in
   `COMPOSITE_TYPES`.
2. Add a payload carrying the marker (part ids via `ref()`) to
   `presets/builtin_presets/composites.ts`.
3. Add an entry to `COMPOSITE_DEFS` in `components/editor/composites/compositeModel.ts`.
4. Add i18n keys for the type, its settings and select options
   (`composites:type.<type>`, `composites:group.<group>`,
   `composites:option.<key>.<option>`, …) in EN and DE.
5. Add a section to the help page and anchor it; map the type to the anchor in
   `TYPE_ANCHOR` (`CompositeSettings.tsx`).
6. For a setting that switches graph wiring, build it from `edgeToggleWrites` /
   `swapNodeWrites`, and extend the backend composites test so every option leaves a
   running graph.

## Cross-references

- [presets.md](presets.md) — composites are instantiated through the preset path; id
  substitution remaps the marker's part ids. The imported-graph document-form fix
  (graph descriptors committed keyed, so `descriptor.nodes.<id>…` paths work at once)
  is what lets settings address graph node config right after placement.
- [signal-graph.md](signal-graph.md) — `send_trigger` / `on_trigger` (named trigger),
  `text_format`, the queue / `show_sequencer` nodes the alert graph uses; `deadline`, `tally`,
  `math`, `clamp`, `step_lookup`, `date_time` behind the widgets.
- [variables.md](variables.md) — where timer / tally / goal state lives; tab writes.
- [data-channels.md](data-channels.md) — `set_data`, the `feed` layer, `<Countdown>`.
- [overlive.md](overlive.md) — the event nodes behind the alert triggers.
- [i18n-help.md](i18n-help.md) — namespace, help page, vocabulary.
- [plugins.md](plugins.md) — plugin composite types and `compositeExtensions`.
- [compose.md](compose.md), [scene-graph.md](scene-graph.md), [track-clips.md](track-clips.md)
  — the part document types.
