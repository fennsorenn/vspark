# Actions

**Status: implemented, released in vspark v0.16.0 — the trigger → steps model
(plan phases 1–3), plugin API 2 (phase 4) and step inputs as templates (phase
4b, commit `5354f9a6`), from branch `feature/action-triggers-steps`.
`@vspark/plugin-sdk` 0.2.0 / 0.2.1 / 0.2.2 / 0.2.4 are published to npm (0.2.3 was never published on its own). The Spotify
port is released (plugin 0.2.0); the plugin-template port is still on an
unmerged branch (`feature/plugin-api-2` in that repo). Open: phase 5 (e2e,
controls bless).**

**Actions UI rework implemented** (2026-12-06, commits `aa28865a`,
`3a9bbb0e`, released in v0.16.0): trigger / step / preset
[categories](#categories), category tabs in the drawer, drawer-card buttons
replacing the editor's slot mode, list grouping by category or type, visual
polish. `@vspark/plugin-sdk` 0.2.1 (adds `category`) is published (2026-12-07).
See
[plans/action-triggers-steps.md](../plans/action-triggers-steps.md) (the
remodel) and [plans/actions.md](../plans/actions.md) (the original Actions
plan). Behaviors getting the same stored-graph treatment is implemented — see
[component-managers.md](component-managers.md#stored-editable-graphs).

## Raid → Shoutout

**Status: implemented** (2026-12-26, branch `feature/raid-shoutout-action`,
commits `fda04917` (feature) and `d100c256` (e2e); not yet merged into `dev`).

- **Incoming raid** trigger (`raid`) — see [Built-in triggers](#built-in-triggers).
  The `overlive_raid` node has a `fromUserId` output for it (see
  [overlive.md](overlive.md#signal-node-kinds-14)).
- **Shoutout** step (`shoutout`) — see [Built-in steps](#built-in-steps). The
  channel name is looked up to a Twitch user id and the shoutout goes through
  the per-account shoutout queue in `OverliveManager`
  (`backend/src/overlive/shoutoutQueue.ts`; see
  [overlive.md](overlive.md#shoutout-queue)).
- **Raid shoutout** preset (`raid_shoutout`) combining the two — see
  [Presets](#presets).

**Decided** (user, 2026-12-26):

- Retry lives in a per-account shoutout queue in the Overlive manager. A
  shoutout Twitch refuses as too soon waits for the next allowed time (Twitch:
  one shoutout every 2 min, the same channel once every 60 min) and is sent
  then. Queued shoutouts go out one at a time.
- The step has a setting whether to use the queue, default on. Off: send once,
  skip if refused.
- A queued shoutout is dropped when the stream goes offline, and after a
  maximum wait.
- The same channel queued twice is sent once.
- Retries and drops go only to the log for now; no editor display.

Maximum wait as implemented: the step setting `maxWait`, in minutes, default
30, clamped to 0..`SHOUTOUT_MAX_WAIT_LIMIT` (120); 0 = no limit, only the
stream going offline drops it. (The values are in the feature commit; whether
the user chose 30 / 120 is not recorded here.)

Implementation choices (not user decisions; the queue file's header marks
them as inferred): when Twitch refuses a shoutout the queue expected to be
allowed (one given outside vspark, e.g. `/shoutout` in chat), it retries every
2 min; any other refusal (not live, unknown channel) drops it; the queue is in
memory, so a backend restart empties it; the id-based `overlive_shoutout`
node also goes through the queue (with the queue off) so the queue knows
about every shoutout vspark sends.

An **Action** is a project-level, preauthored workflow configured by a settings
form. It is to the project what a [Behavior](component-managers.md) is to an
object. An action is **one Trigger → a list of Steps**: the trigger decides
when it runs and which named fields it provides (`user`, `message`, …), the steps decide what
it does. The graph is assembled from those parts, stored as a normal, editable
[Logic](project-graphs.md) graph owned by the action, and reads the action's
settings through `settings` nodes.

Decisions this module follows (Actions plan, user, 2026-11-06, unless dated
otherwise):

- **Decided:** the name is *Actions* (DE *Aktionen*); an Action belongs to the
  project, a Behavior to an object.
- **Decided:** the graph is always editable; when it differs from the template
  output it was generated from, the UI shows a **Modified** badge and a
  **Reset** button (with confirmation).
- **Decided:** two classes of settings — *value* settings reach the graph
  through `settings` nodes live and never touch its structure; *shape* settings
  regenerate the graph (silently when unmodified; with a "discards your edits"
  confirmation when modified).
- **Decided:** a separate `actions` table, coupled to its graph by
  **ownership** (`logic.owner_kind = 'action'`, `owner_id = <action id>`);
  plain Logic rows carry no action fields; deleting the Action deletes its
  graph.
- **Decided:** the graph is stored, not generated on load.
- **Decided:** one shared settings node for Behaviors and Actions (the former
  `behavior_config`, now kind `settings`, palette label "Settings").
- **Decided:** each list row previews its most important settings; the
  settings live in the main view, a row keeps only the enable toggle; one line
  per action.
- **Decided (user, 2026-11-08):** the Keyword combo has two modes. *Threshold*:
  the action runs as soon as the count reaches the threshold; the count resets
  once the window passes after the last hit. *Timeout*: it runs once the
  window passes after the last hit, if the count reached the threshold. The
  mode is a shape setting, and the end message is sent in both modes.
- **Decided (user, 2026-12-04):** one trigger + a list of steps from day one,
  with step mode *all* / *cycle* (cycle covers the former hotkey
  toggle/cycle).
- **Decided (user, 2026-12-04):** the drawer has three modes — Actions
  (presets), Triggers, Steps — each grouped by source (All / Built-in / per
  plugin). (The source tabs were replaced by category tabs — see the
  2026-12-06 decisions below.)
- **Decided (user, 2026-12-04):** the action list can be grouped by step or by
  trigger. (Supersedes the earlier "grouped by kind"; extended by the
  2026-12-06 grouping decision below.)
- **Decided (user, 2026-12-04):** built-in actions of the former kinds are
  converted automatically; existing `spotify_chat_command` actions are
  dropped, not converted.
- **Decided (user, 2026-12-04):** the plugin API switches hard to
  `apiVersion` 2 (trigger types, step types, presets) — implemented (phase
  4); see [Plugin contributions](#plugin-contributions).
- **Decided (user, 2026-12-05):** step inputs are templates — text inputs
  are `${…}` templates, number inputs arithmetic expressions over the same
  placeholders; triggers declare named fields; records are read through dot
  paths (`${payload.song}`), not unwrapped to the top level; `${user}`
  (display name) and `${username}` (login) are separate fields; the `user`
  and `record` input types are removed; *Send named trigger* builds its
  payload from key → template rows with an option to forward the received
  payload; stored bindings are migrated. See
  [Trigger fields and step inputs](#trigger-fields-and-step-inputs).
- **Decided (user, 2026-12-06):** drawer cards get buttons *use as trigger* /
  *add to action* (acting on the current action) and *new action*, replacing
  the editor's slot mode (*Change trigger* / *Change step* / *Add step* arming
  the drawer).
- **Decided (user, 2026-12-06):** the action list can be grouped by trigger
  category (default), step category, trigger type or step type.
- **Decided (user, 2026-12-06):** categories are declared on the trigger /
  step / preset defs; the drawer tabs use the same categories; a plugin may
  declare any category, and a plugin type without one is in a category named
  after the plugin (Spotify declares none → "Spotify").
- **Decided (user, 2026-12-06):** slot mode is removed; the editor's *Change
  trigger* / *Add step* only switch the drawer mode; the per-step *Change*
  button is removed — swapping a step is add + remove.

The fingerprint-based boot regeneration was *proposed, not decided* in the
original plan; it is implemented as proposed (below).

## Files

| File | Role |
|---|---|
| `packages/shared/src/actionCore.ts` | Building blocks: `ActionKindDef`, `Tpl` (incl. `value(field)`), `settingsNode` / `valueEdge`, the response sink table `RESPONSE_TYPES` + `responsePreview`, matchers (`commandNames`/`commandPattern`, `keywordList`/`keywordPattern`, `fullTextPattern`, `rewardPattern`, `escapeRegExp`), cooldown / counter / rank normalizers, plugin id checks (`checkContributionId`, `pluginKey`, `qualifyForm`, `RegistrationError`). |
| `packages/shared/src/actionModel.ts` | The trigger → steps model: trigger fields / step inputs, placeholder helpers, `TRIGGER_TYPES` / `STEP_TYPES` / `ACTION_PRESETS`, the built-in triggers, steps and presets, normalize / shape / `assembleAction` / preview, `composedActionKind`, `missingTypes` / `unmetInputs`, creation helpers, `convertLegacyAction`, `sinkStep`, plugin registration functions (API 2). |
| `packages/shared/src/actions.ts` (`@vspark/shared/actions`) | Re-exports `actionCore` + `actionModel`; the kind registry `ACTION_KINDS` (only `composedActionKind`), `shapeOf`, `buildActionGraph`, fingerprints, `actionGraphStatus`, `actionRunnable`, `unregisterActionContributions`, `PLUGIN_ACTIONS_SDK`. Shared so backend and editor run the same template code. |
| `packages/backend/src/db/migrations/045_actions.sql` | `actions` table. |
| `packages/backend/src/sync/resources.ts` (`action` resource) | Row ⇄ DTO. |
| `packages/backend/src/mesh/index.ts` (`action` binding) | Tab rights, `guardAction` validation, `withPrev` tap → lifecycle. |
| `packages/backend/src/actions/lifecycle.ts` | What a committed action write does to its graph; create / reset / boot sync (incl. conversion of former kinds) / status. |
| `packages/backend/src/db/index.ts` (`backupDb`) | DB file backup, shared by pre-migration backups and the boot conversion. |
| `packages/backend/src/routes/actions.ts` | REST CRUD + reset + `/action-kinds`. |
| `packages/backend/src/signal/nodes/text_format.ts`, `signal/textTemplate.ts` | The formatter nodes step inputs are rendered with (`text_format`, `format_number`, `format_record`); the shared renderer (dot paths via `pathLookup`, `evalArithmetic`). |
| `packages/backend/src/logic/manager.ts` | Runs action-owned graphs (skips non-runnable actions); injects the action's settings into `settings` nodes. |
| `packages/frontend/src/mesh/actions.ts` | Read hooks + tab-authored writes. |
| `packages/frontend/src/components/editor/actions/` | `ActionsPanel` (list), `ActionEditor` (main view), `ActionKindDrawer` (bottom drawer), `TriggerForms` / `StepForms` (part forms, `StepInputs` / `TemplateInput`), `modelKeys.ts` (i18n keys), `useCategoryLabel.ts` (category labels), `actions.css` (styling), `useAddAction`, shared fields / inputs (`fields.tsx`, `draftInputs.tsx`, `FieldEditor.tsx`, `responseFields.ts`, `SchemaForm.tsx`, `ShortcutRecorder.tsx`, `keymap.ts`, `parts.tsx`, `kindKeys.ts`). |
| `packages/frontend/src/help/content/{en,de}/actions.md` | Help page. |

## Data

### `actions` table (migration 045)

`id`, `project_id` (FK → projects, cascade), `kind`, `name`, `enabled`,
`settings` (JSON), `template_fingerprint` (nullable), `created_at`, `updated_at`.
No migration was added for the remodel: the stored rows are converted at boot
(see [Converting former kinds](#converting-former-kinds)).

### Mesh model `action`

DTO `{ id, projectId, kind, name, enabled, settings, templateFingerprint,
createdAt }`. Hangs off its `project` document (`inProject()`), and its graph
(`logic`, `ownerKind: 'action'`) off the action.
In `TAB_MODELS`; tabs have full rights (`TAB_AUTHORED`). The backend
`validate` (`guardAction`) refuses, **for tab writes only**, an unknown kind
and a project that is not this server's; it refuses a missing name for every
writer and normalizes `settings` for every writer. Server writes — hydration
included — may carry an unknown kind (an action of a former kind awaiting
conversion, or of a missing plugin). Before the remodel hydration silently
dropped such rows, which is why actions of a removed plugin's kind were
"hidden" in the editor.

### The graph

A `logic` document with `ownerKind: 'action'`, `ownerId: <action id>`, created
under the derived id `actionGraphId(actionId)` (`<actionId>-graph`), looked up
by ownership. The `logic` model's `parent` maps action-owned graphs to the
action, so `removeTree(actionId)` — a tab's delete, or the backend tap on any
remove — removes the graph with it, in one undo step.
`logic.persists` requires the owning `actions` row.

The derived id exists so two writers that both create the graph (the editor
and the boot repair) converge on one document. (Inferred design choice, not a
user decision.)

## The trigger → steps model (`actionModel.ts`)

Every action of the model is stored with kind `ACTION_KIND = 'action'`:

```ts
settings: {
  trigger: { type, …triggerSettings } | null,
  steps:   { "0": { type, …stepSettings, inputs: { <name>: "<template>" } }, "1": … },
  stepMode: 'all' | 'cycle',
  options: { minRank, cooldown: { seconds, group }, userCooldown: { seconds }, counter },
  derived: { counterName, counterScope, userCooldownGroup, … },
}
```

- **Steps are a keyed map** (`"0"`, `"1"`, … in order), not an array: mesh
  paths treat an array as one value, and a value edit addresses
  `steps.<i>.<field>`. `stepsOf()` reads the steps in order (accepting an
  array too). Adding, removing or reordering steps is a shape change that
  rewrites the whole `settings` (and renumbers the keys).
- Settings prefixes: trigger settings under `trigger.`, step settings under
  `steps.<i>.`, options under `options.` — so the parts' `settings` nodes
  (`cfg_<path>`) never collide.
- A trigger's own computed values (a command's regex) live under
  `trigger.derived`; the action-wide ones (counter scope, per-user cooldown
  group) under `derived`. Both are value settings written by `normalize`.

### Trigger fields and step inputs

(Phase 4b, replacing the phase 1–4 `from` / `value` bindings, `PayloadField`,
`INPUT_SOURCES` and the `user` / `record` input types.)

- A trigger declares the **fields** it provides: `fields: TriggerField[]`
  (`{ name, type: 'text' | 'number' | 'record' }`), `rank?: true` when it
  provides the chatter's rank, and optionally `recordKeys(settings)` — the
  known keys of a record field for these settings (e.g. `groups` →
  `patternGroupNames(pattern)`). A record without an entry may hold any key.
  `build` returns `fields: Record<name, Out>` and `rank?: RankOuts`.
- `count` (`COUNT_FIELD`, the action counter after this run's increment) is
  available to every action.
- A step declares typed **inputs**: `StepInput { name, type: 'text' |
  'number', required?, label, default? }`. Each is stored as
  `steps.<i>.inputs.<name>` = a template string. A text input is a `${…}`
  template; a number input is an arithmetic expression over the same
  placeholders (numbers, `+ - * / %`, parentheses — `evalArithmetic`; not a
  number → no value).
  Option `escape?: string` (text inputs only; implemented, released in vspark
  v0.18.0; SDK 0.2.4, published 2026-12-09): `assembleAction` passes it into the
  input's `text_format` node config (`escape`); the node's `escapeChars(value,
  chars)` puts a backslash before those characters and before backslashes in every
  substituted value (non-null values are stringified first). Template text stays as
  written. Plugin `SchemaForm`s also gain the `records` control, see
  [plugins.md](plugins.md#records-field).
- Placeholders are `${name}` or dot paths into a record (`${payload.song}`,
  `${groups.name}`); the renderer's regex and `pathLookup` resolve both.
  Helpers (`actionModel.ts`): `templatePlaceholders(template)`,
  `placeholderStatus(trigger, name)` → `ok` / `maybe` (a key of a record
  without known keys) / `missing`, `availablePlaceholders(trigger)` (the
  editor's chips: each field, a record's known keys as `record.key`, and
  `count`), `missingPlaceholders(trigger, template)`.
- `unmetInputs()` reports a required input that is empty or uses a
  `missing` placeholder (editor badge "needs input"; the action is still
  started — `actionRunnable` checks only missing types).
- Templates are **value** settings (read by a `settings` node): editing one
  never rebuilds the graph. Inputs are not part of the shape.

Options gate on the trigger: the **rank** gate is assembled only when the
trigger declares `rank`, the **per-user cooldown** only when it provides a
`username` field (`hasUserCooldown`; the cooldown group is rendered from
`username`). Their form rows are hidden otherwise (the stored values stay).
Keying the per-user cooldown on `username` was an implementation choice, not
a user decision.

**Migration** of stored phase 1–4 steps happens in `normalizeActionSettings`
(no DB migration):

- a former `{ from, value }` binding → `text` → `${message}`, `user` →
  `${user}`, `reward` → `${reward}`, `count` → `${combo}`; otherwise the
  fixed `value` as text;
- Reply's former `template` setting → `inputs.text`; when the trigger has a
  `groups` field, a bare placeholder that is not a trigger field (a former
  named group) becomes `${groups.<name>}` (implementation choice);
- Send named trigger's `inputs.payload.from === 'payload'` → `forward: true`
  (otherwise `false`).

### Registries

- `TriggerTypeDef { type, label, icon, labelKey?, category?, fields, rank?,
  recordKeys?, defaultCooldown?, shapeFields?, defaults, normalize,
  build(b, shape) → { fire, fields, rank?, afterRun? }, preview, form?,
  plugin? }`
- `StepTypeDef { type, label, icon, labelKey?, category?, inputs?, defaultTrigger?,
  shapeFields?, defaults, normalize, build(b, shape, ctx), preview, form?,
  plugin? }` with `StepContext { fire, inputs, fields, counter,
  format(field, 'text' | 'number' | 'record', x, y) }` — `inputs` are the
  rendered inputs by name, `fields` the trigger's field outputs, `format`
  adds another formatter fed by every placeholder whose template is the
  step setting `field`.
- `ActionPresetDef { id, label, icon, category?, trigger | null, steps[],
  stepMode?, options?, plugin? }`

(`category?` is on the shared `PartDef` base of trigger and step types; see
[Categories](#categories).)

`build` gets a `TemplateBuilder` (`PartBuilder`): node ids are local to the
part and prefixed in the graph (`''` trigger, `opt_` options, `s<i>_` step
*i*); settings fields are relative to the part's prefix; outputs handed in
from another part are absolute and start with `@`.

### Built-in triggers

| Trigger | Settings (value unless marked) | Fields (+ rank) | Graph |
|---|---|---|---|
| `hotkey` | `shortcut {key, ctrl, shift, alt, meta}` | — | `system_hotkey` |
| `chat_command` | `account`, `command`, `aliases`, `argsPattern`; derived `commandPattern` | `user` (display name), `username` (login), `message`, `args`, `groups` (args-pattern named groups); rank | `overlive_chat_command` → command regex gate → optional args-pattern gate (empty = skip) |
| `chat_message` | `account`, `pattern`; derived `fullPattern` | `user`, `username`, `message`, `groups` (pattern named groups), `payload`; rank | `overlive_chat_message` → whole-message regex gate |
| `chat_keyword` | `account`, `keywords`; derived `keywordPattern` | `user`, `username`, `message`, `payload`; rank | `overlive_chat_message` → keyword gate |
| `keyword_combo` | `mode` (**shape**: `threshold`/`timeout`), `account`, `keywords`, `threshold`, `window`, `uniqueChatters`, `endMessage`; derived `keywordPattern`, `comboKey` | `combo` (the combo count) | keyword gate → `combo_threshold` + `combo_timeout`; graph-local `comboReached` variable; end message via `overlive_send_chat`; fires from `threshold.reached` or the end gate |
| `redemption` | `account`, `reward` (title), `markComplete`; derived `rewardPattern` | `user`, `username`, `message` (the viewer's input), `reward`, `payload` | `overlive_redemption` → reward gate; `afterRun`: `if_else(markComplete)` → `overlive_redemption_status(FULFILLED)` on the gated fire |
| `raid` | `account` | `user` (raider display name), `username` (login), `userId` (Twitch user id; empty when the platform gives none), `viewers` | `overlive_raid` (`fromDisplayName` / `fromUsername` / `fromUserId` / `viewerCount`); fires on its `event` |
| `named_trigger` | `name` | `payload` | `on_trigger` |

Chat triggers default to a 10 s cooldown for new actions (`defaultCooldown`).
Matching details (in `actionCore.ts`): command names drop a leading `!` and
duplicates; keywords match as whole words (`(?<![\p{L}\p{N}_])` …
`(?![\p{L}\p{N}_])`, flags `iu`); a reward matches its title exactly,
case-insensitive, surrounding spaces ignored; an empty command / keyword
list / pattern / reward never matches. The chat message pattern is anchored
to the whole message.

The `account` setting (empty = the project's default overlive account) is
wired into the trigger node's `account` port. `OverliveManager` resolves a
trigger node's `account` / `channel` with `logicManager.pullInput`;
`overlive_send_chat` and `overlive_redemption_status` fall back to the default
account when theirs is empty (see [overlive.md](overlive.md)). `HotkeyManager`
resolves a hotkey's combo the same way, so a combo wired from a `settings`
node matches.

### Built-in steps

- **Every response type is a step** (`responseStep()`, same id and flat
  settings): `play_clip` → `start_clip`, `spawn_clip`, `set_expression`,
  `set_property` → `set_scene_node_param`, `set_layer_property` →
  `set_compose_layer_param`, `control_media` → `media_control`, `play_sound`
  → `play_sound`, `play_video` → `media_control` (see
  [media.md](media.md#media-one-shots)). The step is a sink fired by the
  action, its fields read from the step's settings. Its label reuses
  `responses.<id>` (`labelKey`). The editor's field controls per response
  come from `actions/responseFields.ts` / `FieldEditor.tsx` (asset pickers,
  `videoEntity`, `slider`, `behavior`), kept in step by `test/responseFields.test.ts`.
- **`set_behavior_enabled`** (Turn behavior on/off; implemented 2026-12-09
  on branch `feature/toggle-behavior-step`, commit `219e66c6`, not yet in
  `dev`) — a response type in `RESPONSE_TYPES` with fields `behaviorId`,
  `mode` (`toggle` default / `on` / `off`), category `scene`. Its sink is the
  `set_behavior_enabled` signal node (see
  [signal-graph.md](signal-graph.md#outputbroadcast)), which writes the
  behavior's saved `enabled` flag — the same field as the editor checkbox and
  `PUT /api/behaviors/:id`. **Decided (user, 2026-12-09):** the switch is
  saved (the persistent `enabled` flag), not a temporary runtime override;
  the step has a mode toggle / on / off, default toggle. Implementation
  choices (not user decisions): the write is `undo: false` (an automation
  write); the picker lists only behaviors on the open project's own nodes
  (`node.projectId === projectId`), not mounted collab scenes, because the
  step runs on this server and writes its local behavior docs.
  `responsePreview` emits a `ref` token of `ResponseRefKind` `'behavior'`
  plus `behaviorMode.<mode>`. Editor: field control `'behavior'` (picker from
  `useBehaviorOptions()` in `FieldEditor.tsx`, labels "<object> — <behavior
  kind label>" from `store.behaviorKinds`; also used by `useRefName` in
  `parts.tsx` for the preview); the mode select labels its empty option via
  `ResponseField.emptyLabelKey` (`behaviorMode.toggle`). `StepForms` shows a
  `HelpButton` → `actions#behavior`.
- **`reply`** (Reply in chat) — required text input `inputs.text` (the
  message; making it an input was an implementation choice), setting
  `account`. The rendered input feeds `overlive_send_chat`'s `template`; an
  empty message sends nothing.
- **`send_trigger`** (Send named trigger) — `name`, `payload: [{ key, value
  }]` rows (each value a template), `forward` (bool, default `true` — an
  implementation choice; a value setting). A `format_record` renders the
  rows (`ctx.format('payload', 'record', …)`); with `forward` on, they are
  merged over the trigger's `payload` field when it has one. An empty name
  sends nothing.
- **`shoutout`** (Shoutout; category `chat`) — required text input
  `inputs.user` (the channel, default `${username}`), settings `account`,
  `queue` (bool, default `true`), `maxWait` (minutes, default 30, clamped
  0..`SHOUTOUT_MAX_WAIT_LIMIT` = 120, 0 = until the stream goes offline).
  `defaultTrigger: 'raid'` — the first built-in step with a default trigger,
  so a new action started from the step gets an Incoming raid trigger. Graph:
  one `overlive_shoutout_user` node fired by the action, its `user` fed by the
  rendered input and `account` / `queue` / `maxWait` by `settings` nodes (see
  [overlive.md](overlive.md#shoutout-queue)). An empty channel sends nothing.
  Preview: the channel text (or `preview.noShoutoutUser`), plus
  `preview.shoutoutQueued` when the queue is on. Form (`ShoutoutStep` in
  `StepForms.tsx`): queue checkbox `vs-action-shoutout-queue`, max-wait number
  `vs-action-shoutout-max-wait` (shown only with the queue on), account
  field; `HelpButton` → `actions#shoutout`.

### Presets

`ACTION_PRESETS` (built-in, 8): `chat_reply` (Chat command → Reply),
`hotkey_clip`, `redemption_sound`, `keyword_clip`, `combo_clip`,
`pattern_reply` (Chat message → Reply), `raid_shoutout` (Incoming raid →
Shoutout, category `stream`), `trigger_clip`.
`settingsFromPreset` / `settingsFromTrigger` / `settingsFromStep` build a new
action's settings (the latter uses the step's `defaultTrigger`, if any);
`triggerDefaults` / `stepDefaults` build one part.

### Assembly (`assembleAction`)

1. **Trigger part** (`trigger.` settings). No trigger, or an unknown one → an
   empty graph.
2. **Option gates** (`opt_` ids, `options.` settings), a fixed structure
   switched by value settings: rank gate (`chat_rank` → `if_else`, only if the
   trigger declares `rank`) → `cooldown` (seconds + group; empty group =
   private to the node, a named one is shared across graphs) → per-user
   `cooldown` (only if it provides `username`; group rendered from
   `derived.userCooldownGroup` = `${id}:${user}`, its `user` port fed from
   the `username` field).
3. The trigger's `afterRun` (e.g. marking a redemption complete) on the gated
   fire.
4. **Counter**: `if_else(counter.enabled)` → `increment_variable` (name
   `derived.counterName`, scope rendered from `derived.counterScope` —
   graph-local when unnamed, shared when named), a `variable` read exposes the
   value to the steps. Incremented before the steps run. `CounterSettings.perUser`
   counts per viewer instead of one count for the action (setup-session fixes C;
   the exact keying is not recorded here — see the counter code).
5. **Steps** (`s<i>_` ids, `steps.<i>.` settings): all fire from the same
   signal (mode `all`), or a `cycle` node (count = number of steps) fires one
   per run in rotation (mode `cycle`, only with > 1 step). Each input gets
   its own formatter (`text` → `text_format`, `number` → `format_number`),
   fed by every trigger field plus `count`, its template read by a
   `settings` node on `steps.<i>.inputs.<name>`. An unset or unknown step
   type leaves its output unconnected.

**Shape** = trigger type + its `shapeFields`, step types + their
`shapeFields`, the step mode, and the step list itself (`actionShape`).
Inputs are not shape. `composedActionKind` declares the shape paths
(`trigger.type`, `stepMode`, `steps.*.type`) and supplies its own `shape()`
projection.

## Settings, templates, fingerprints (`actions.ts`)

`ActionKindDef` (in `actionCore.ts`) declares `label`, `icon`, `fields`
(dotted paths, `*` = every key, each `value` or `shape`), `defaults()`,
`normalize(raw)`, optional `shape(normalized)`, `build(shape) → { nodes,
edges }`, `preview(settings)`, optional `form`.

- **Value vs shape is enforced by projection:** `build` receives only
  `shapeOf(kind, settings)` = `def.shape(def.normalize(settings))` (`{}` for
  an unknown kind or one without `shape`), so a template cannot bake value
  settings into the graph. The field-pick path (shape fields picked by
  `fields`) and `settingClassOf` were removed with the API 1 kinds.
- `graphFingerprint(descriptor)` (also used for Behaviors' stored graphs —
  [component-managers.md](component-managers.md#stored-editable-graphs))
  hashes node ids, kinds and `defaultConfig` plus the edges; positions, the
  graph's id/label/readonly and edge transport hints are excluded. cyrb53 over
  canonical JSON.
- `templateFingerprint(kind, settings)` = fingerprint of the template output;
  `changesShape(kind, prev, next)` compares them, so a shape-field edit that
  does not change the output is not a rebuild.
- `actionGraphStatus(action, graph)`: `modified`, `templateUpdateAvailable`,
  `missingGraph` (as before the remodel).
- `actionRunnable(kind, settings)`: false when the kind is not registered or,
  for `ACTION_KIND`, when `missingTypes()` reports a trigger or step type that
  is not registered (its plugin is missing).

## Lifecycle (`backend/src/actions/lifecycle.ts`)

Driven from the `action` binding's persistence tap, so it holds for REST,
tabs, undo and redo alike. The binding sets `withPrev`, which reads the
previous row back from SQLite before the save and hands it to `onSaved`.

| Committed change | Effect |
|---|---|
| create (no previous row) | Nothing structural — the creator writes the graph next to the action (REST `create`, the editor in one batch). The graph's own tap starts it. |
| value setting | `logicManager.setActionSettings` swaps the running graph's settings in place; `settings` nodes resolve config live. The graph is not written. |
| shape setting, graph **unmodified** | Graph rebuilt from the template; `templateFingerprint` follows. |
| shape setting, graph **modified** | Graph kept; the action then reads "template update available". The backend never discards user edits on its own. |
| shape setting, graph already equals the new template (the writer rebuilt it) | Only the fingerprint is made consistent. |
| `enabled` toggled | `logicManager.reconcileOwnedBy('action', id)` starts / stops the graph. |
| remove | The tap's `removeTree` removes the graph; its own tap stops it. |

`reset(id)` rewrites the graph from the template for the current settings
(creating it if missing) and sets the fingerprint.

`bootSync()` (called in `index.ts` after the mesh hydrated and the plugins
loaded, before `logicManager.startAllEnabled()`): first `convertLegacy()`
(below); then for each action of a registered kind, a missing graph is
created; an unmodified graph whose template output changed is regenerated; a
graph that already equals the current template only gets its fingerprint
aligned; a modified graph is left alone.

### Converting former kinds

`convertLegacy()`:

1. Rewrites `ACTION_KIND` actions whose `steps` were stored as an array
   (early converted rows) into the keyed form.
2. If any action has a former kind that `convertLegacyAction` knows, takes a
   DB backup (`backupDb('action-trigger-steps')`, the same helper as the
   pre-migration backup; no-op in memory), then for each: replaces the row
   with `kind: 'action'` and the converted settings, **keeping
   `templateFingerprint`** — so the boot pass regenerates an unmodified graph
   and leaves a modified one flagged "template update available". A converter
   returning `null` drops the action (its graph goes with it). Kinds nobody
   converts are left as they are (their plugin may be missing).

`convertLegacyAction(kind, settings)` maps:

| Former kind | Trigger → steps |
|---|---|
| `hotkey` single | Hotkey → response step |
| `hotkey` toggle / cycle | Hotkey → one step per position (2, or 2–8), step mode *cycle* |
| `chat_command` | Chat command → Reply (rank / cooldown / counter as options) |
| `chat_pattern` | Chat message → Reply |
| `chat_keyword` | Chat keyword → response step + Send named trigger (if a name was set) |
| `keyword_combo` | Keyword combo (mode, end message as trigger settings) → response step |
| `redemption` | Redemption (mark complete as trigger setting) → response + Reply (if set) + Send named trigger (if set); counter as option |
| `named_trigger` | Named trigger → response step |

Other former kinds go through a converter registered with
`registerLegacyConverter(pluginId, kind, fn)` — plugins declare them as
`legacyConverters` in their shared module (backend only; see
[plugins.md](plugins.md#contribution-ids-and-labels)). Plugins load before
`bootSync`, so their converters take part in the boot conversion. Inferred from
the code: a plugin installed or enabled live gets its legacy actions converted
only at the next restart. The Spotify port (released as plugin 0.2.0) registers
converters and drops `spotify_chat_command` (decided); until it is installed,
such actions stay as former plugin kinds.

## Running (`logic/manager.ts`)

- `startAllEnabled` includes `owner_kind = 'action'`; `start` skips an action
  graph whose action is missing, disabled, or not `actionRunnable` (missing
  kind / trigger / step type).
- `_resolveProjectId` resolves an action graph's project through
  `actions.project_id`, so routing (overlive, hotkeys, OBS, trigger nodes) and
  `_projectId` injection work in action graphs.
- `settings` nodes in an action graph get `_settings` = the action's current
  settings (replaced in place by `setActionSettings`).
- `validateDescriptor` (the kinds' `owners` metadata, `checkNodeOwners`; see
  [project-graphs.md](project-graphs.md)): `settings` is allowed only when `ownerKind` is
  `action` (or `behavior`); `behavior_id` stays forbidden in all Logic; `scene_entity` is not
  allowed in action graphs.

## REST (`routes/actions.ts`)

| Method + path | Purpose |
|---|---|
| `GET /api/action-kinds` | `{ kinds, triggers, steps, presets }` — stored kinds; trigger types with `fields`, `rank` and defaults; step types with `inputs` and defaults; presets with their resulting settings. Each with `plugin` and `category`. |
| `GET /api/projects/:projectId/actions` | List, with `graphId`, `modified`, `templateUpdateAvailable`, `missingGraph`. |
| `POST /api/projects/:projectId/actions` | Create (`CreateAction`: `id?`, `kind`, `name?`, `enabled?`, `settings?`); writes the graph. |
| `GET /api/actions/:id` | One action (same read model). |
| `PUT /api/actions/:id` | `UpdateAction`: `name?`, `enabled?`, `settings?` (deep-merged). Follows the lifecycle table. |
| `POST /api/actions/:id/reset` | Regenerate the graph. |
| `DELETE /api/actions/:id` | Delete the action and its graph. |

All writes go through the mesh collections (mesh.md principle 5). MCP tools for
Actions do not exist yet.

## Categories

(Implemented 2026-12-06, commit `aa28865a`.) Trigger types, step types,
presets and `sinkStep`'s def carry an optional `category?: string`
(`actionModel.ts`). Categories are declared on the defs (**decided**, user,
2026-12-06); the drawer tabs and the list's category groupings use them.

- `BUILTIN_CATEGORIES`, in display order: `chat`, `stream`, `input`,
  `automation`, `animation`, `avatar`, `media`, `scene`.
- `categoryOf(def)`: a built-in id → itself; a plugin def with another id →
  `plugin:<pluginId>:<id>`; a plugin def without one → `plugin:<pluginId>`;
  otherwise `other`.
- `presetCategory(p)`: the preset's own category, else its first step's.
- `compareCategories`: built-ins in display order, then plugin categories by
  id, `other` last.
- Built-in assignments: `hotkey` → input; `chat_command` / `chat_message` /
  `chat_keyword` / `keyword_combo` → chat; `redemption` / `raid` → stream;
  `named_trigger` → automation; `reply` / `shoutout` → chat; `send_trigger` →
  automation; preset `raid_shoutout` → stream;
  response steps via `RESPONSE_CATEGORIES` (`play_clip` / `spawn_clip` →
  animation, `play_sound` / `play_video` / `control_media` → media,
  `set_expression` → avatar, `set_property` / `set_layer_property` /
  `set_behavior_enabled` → scene).
- Labels (`frontend/.../actions/useCategoryLabel.ts`): a built-in →
  `actions:categories.<id>`; `plugin:<p>` → the plugin's display name from
  the plugin mesh doc; `plugin:<p>:<id>` → `categories.<id>` in the plugin's
  namespace, falling back to the id.
- `GET /api/action-kinds` reports `category` on triggers, steps and presets.
- Plugins: `category?` on `PartDef`, `ActionPresetDef`, `SinkStepDef` in
  `@vspark/plugin-sdk` 0.2.1 (README paragraph). A plugin may declare any
  category (**decided**); Spotify declares none, so its types appear under
  "Spotify".

## Editor

### Writes (`frontend/src/mesh/actions.ts`)

- `commitActionCreate(projectId, kind, name, initial?)`: action + graph in one
  batch (one undo step), action first so the graph's owner exists.
- `commitActionSetting(action, path, value)`: a **value** edit is one field
  write, plus `settings.derived` and `settings.trigger.derived` when the edit
  changes them (same batch). A **shape** edit replaces `settings` wholesale
  (`col.set(id, 'settings', next)` — so a removed step key does not survive a
  merge), writes `templateFingerprint`, then the rebuilt graph, in one batch.
  Undo replays in reverse (graph first), so the server sees the restored graph
  before the restored settings and leaves it alone.
- `commitActionReset`, `commitActionDelete` (`removeTree`, action + graph),
  `commitActionPatch(id, {name, enabled})`.

### Panel (`ActionsPanel.tsx`)

Left-dock tab `actions`, after Logic; the selected action's settings show in
the main view (`ActionEditor.tsx`, rendered by `Editor.tsx` when
`leftTab === 'actions'`). Grouping (`actionsViewStore.actionGrouping`, type
`ActionGrouping`, control `vs-action-grouping`; in memory, not persisted):
`triggerCategory` (default), `stepCategory`, `trigger` (type) or `step`
(type); the step groupings use the **first** step. Category groups sort by
`compareCategories` and are labelled via `useCategoryLabel`; type groups by
registry order. Actions without a trigger / step get a "no trigger" / "no
step" group; a missing type gets a "missing" group. An action whose kind is
not `ACTION_KIND` (a plugin's former kind, or one whose plugin is missing) is
grouped by its kind. A **type** group header's `+` (`vs-action-group-add`)
adds another action from that group's step / trigger (`settingsFromStep` /
`settingsFromTrigger`); category groups have no `+`.

A row spans several lines: line 1 has the enable checkbox, the trigger's
icon, the name and the badges — Modified / Template update / No graph,
**missing** (plugin gone, `actionRunnable` false) and **needs input**
(`unmetInputs`). Below it `PreviewLine` (`parts.tsx`) renders the preview
(`previewAction`) as a column: the trigger headline (+ option tokens), then
one "→ step" line per step (`#n` prefixes in cycle mode), each ellipsized
with its own tooltip. The selected row has an accent border.

The Logic panel lists action graphs in their own *Action Logic* section
(**decided** by the user), labelled with the action's name; the row's dot
switches the action itself.

#### Selecting several actions

Multi-select step 9 (`c54426e0`; model in
[frontend.md](frontend.md#multi-selection--storelistselectionts)). Selection kind
`action`; a plain click still opens the action, Ctrl/Shift select. Rows carry
`aria-selected` (in the selection) beside `aria-pressed` (open). The list
(`vs-action-list`) handles Esc / Ctrl+A / Delete. A new row context menu: **Enable N /
Disable N / Delete N** — delete confirms once and removes each action with its graph
(`removeDoc`), all in one batch. Help `actions.md` `{#select-several}` (en/de); e2e
`cov-actions-multiselect.spec.ts`.

### Action editor (`ActionEditor.tsx`)

Header: the trigger's icon tile, the name (`vs-action-name`), the badges
and the Enabled toggle (`vs-action-editor-enable`). Sections with uppercase
kickers: Trigger card (the trigger's form — `TRIGGER_FORMS` from
`TriggerForms.tsx`, or a plugin trigger's `SchemaForm`; *Change trigger* /
*Choose trigger*; a `HelpButton` to the trigger's help anchor) → Options
(rank and per-user cooldown only when the trigger declares `rank` / provides
`username`; cooldown; counter) → Steps (step mode select; per step block:
*Remove step*, `StepInputs` (one `TemplateInput` per input, above the step's
form), `StepForm`, and with more than one step ↑ / ↓ to move it (`vs-action-step-up` /
`-down`; the reordered list is written back as the `steps` setting); *Add step*). Then Open graph, Reset (confirmed), delete.
`useSetSetting` (exported) confirms a shape edit on a modified graph before
committing.

*Change trigger* / *Choose trigger* / *Add step* only switch the drawer mode
(`setActionDrawerMode('triggers' | 'steps')`); the part is then chosen with a
drawer card's button (below). There is no per-step *Change*: swapping a step
is add + remove (**decided**, user, 2026-12-06). The former slot mode
(`actionSlot` / `ActionSlot` in the former `editorStore`) is removed. Observed: replacing the
trigger does not ask separately when step inputs would lose their
placeholders; the inputs then show the missing placeholders in red. Only the
modified-graph confirmation applies.

### Drawer (`ActionKindDrawer.tsx`)

Bottom dock while the Actions tab is open. Modes **Actions** (presets) /
**Triggers** / **Steps** (`vs-action-drawer-mode-<mode>`), held in the store
(`actionsViewStore.actionDrawerMode`, `setActionDrawerMode`). Tabs: **All + one
per category present** in the mode (`categoryOf` / `presetCategory`, sorted
by `compareCategories`, labelled via `useCategoryLabel`;
`vs-action-drawer-tab-<category>` with `:` → `-`), search across tabs. A
header label (`vs-action-drawer-target`) shows *Editing “<name>”* for the
open action, or a hint when none is open.

Cards are divs with buttons:

- `vs-action-card-new` (*New action*, always): creates an action
  (`useAddAction`, named "<label> <n>", selected) from the preset, with only
  that trigger, or with that step (and its default trigger).
- `vs-action-card-use` (trigger cards, when a trigger → steps action is
  open): replaces its trigger (`trigger` ← `triggerDefaults`) through
  `useSetSetting`, so it confirms when the graph is modified; disabled
  "Current trigger" when the action already has that type.
- `vs-action-card-add` (step cards, when an action is open): appends
  `steps.<n>` (`stepDefaults`).

Styling lives in `actions.css` (classes prefixed `ac-` / `is-`, styling
only — `vs-` stays reserved for control handles): cards, rows (selected
accent border), editor step blocks, header and section kickers.

### Forms and i18n

- `TriggerForms.tsx`: the built-in trigger forms; every field is a value
  setting except the keyword combo's mode.
- `StepForms.tsx`: `StepForm` (response fields, Send named trigger rows +
  forward checkbox, plugin `SchemaForm`) and `StepInputs` (one
  `TemplateInput` per step input).
- `TemplateInput.tsx`: a draft text field (commits on blur / Enter) with
  placeholder chips from a `PlaceholderVocab` (click inserts). Two vocabularies:
  - `triggerVocab(trigger)` (step inputs): what the trigger provides
    (`availablePlaceholders`; a record without known keys inserts `${name.` to
    complete). Placeholders the trigger does not provide are listed in red
    (`vs-action-placeholder-missing`, red border); unknown record keys are
    listed as "maybe".
  - `listVocab(names)` (plugin form fields): a text field's declared
    `placeholders`; any other `${…}` is flagged "Not available in this text: …"
    (`editor.placeholderUnknown`). See [plugins.md](plugins.md) (form fields).
- **Decided (user, 2026-12-05, option 1 of 3):** a plugin text field with
  declared `placeholders` (e.g. a reply text) is checked against its own
  declared list, not against the trigger — the plugin's node fills it, not the
  trigger. Left open, not done: option 2 (a declared placeholder following a
  step input's state) and option 3 (trigger placeholders inside plugin reply
  texts, rendered by the host first).
- `modelKeys.ts`: `triggers.<type>.*`, `steps.<type>.*` (response steps:
  `responses.<id>` via `labelKey`), `presets.<id>.*`; plugin parts in the
  plugin's namespace (`pluginKey`). `actionTitleKey` names a new action after
  its first step, else its trigger.
- Text and number fields commit on blur / Enter (`DraftText` / `DraftNumber`;
  registered in `COMPONENTS` of `e2e/scripts/controls.mjs`, file excluded in
  `e2e/coverage-ignore.json`). Trigger name, counter name and cooldown group
  fields suggest names in use — see
  [variables.md](variables.md#name-suggestions-editor).
- `actions` namespace: `triggers`, `steps`, `presets`, `stepMode`, `payload`,
  `input`, `group`, `drawer.modes`, `categories.<id>`, plus editor / badge / preview keys; the
  former `kinds` block is gone. Help anchors: see
  [i18n-help.md](i18n-help.md).

`vs-` handles (blessed): `vs-tab-actions`, `vs-action-drawer`,
`vs-action-drawer-mode-<mode>`, `vs-action-drawer-tab-<tab>`,
`vs-action-drawer-search`, `vs-action-drawer-target`,
`vs-action-card-<mode>-<id>`, `vs-action-card-{new,use,add}`,
`vs-action-grouping`, `vs-action-group-<key>`, `vs-action-group-add`,
`vs-action-row`, `vs-action-enable`, `vs-action-editor`,
`vs-action-editor-empty`, `vs-action-editor-enable`, `vs-action-name`,
`vs-action-trigger-card`, `vs-action-change-trigger`, `vs-action-options`,
`vs-action-steps`, `vs-action-step-<i>`, `vs-action-step-mode`,
`vs-action-add-step`, `vs-action-remove-step`, `vs-action-inputs`,
`vs-action-input-<name>`, `vs-action-placeholder`,
`vs-action-placeholder-missing`, `vs-action-payload-{add,key,value,remove,forward}`,
the field
handles (`vs-action-shortcut`, `-account`, `-command`, `-aliases`,
`-args-pattern`, `-pattern`, `-keywords`, `-combo-mode`, `-threshold`,
`-window`, `-unique`, `-end-message`, `-reward`, `-mark-complete`,
`-trigger-name`, `-trigger`, `-shoutout-queue`, `-shoutout-max-wait`, `-min-rank`, `-cooldown-seconds`,
`-cooldown-group`, `-user-cooldown`, `-counter-*`, `-field-<field>`,
`-schema-field-<path>`), `vs-action-reset`, `vs-action-open-graph`,
`vs-action-delete`; badges `vs-action-badge-{modified,template,missing,input}`.

### Tests

Shared `actions.model` / `actions.model.edges` / `actions` / `actions.kinds` / `actions.registry`;
backend `actions.model`, `actions.kinds` (scenarios run on converted actions,
overlive events delivered through `OverliveManager`'s routing),
`api.actions`, `nodes.formatters`, `plugins.loader` (fixture `hello`: trigger, `sinkStep` step,
preset, legacy converter); frontend `actions`, `actions.kinds`,
`plugins.registry`, `plugins.loader`; e2e
`cov-actions.spec.ts`, `cov-actions-kinds.spec.ts`, `cov-plugins.spec.ts`.
Categories: shared `actions.model.edges`, backend `api.actions` (category in
`/action-kinds`), frontend `actions` / `plugins.registry` (card buttons,
category tabs, grouping default).
Turn behavior on/off: backend `nodes.set-behavior-enabled`, `actions.kinds`
("Turn behavior on/off step" — a named trigger fires the action, the flag
flips twice); shared `actions` (preview, `FILLED_STEPS`); frontend
`actions.behaviorOptions`, `responseFields` (`emptyLabelKey` labels); e2e
`cov-actions.spec.ts` ("Turn behavior on/off step …", handles
`vs-action-field-behaviorId` / `vs-action-field-mode`).
Raid → Shoutout: shared `actions.model` ("raid shoutout": preset graph,
placeholders, default trigger, `maxWait` clamp); backend
`overlive.shoutoutQueue` (the queue with fake timers: gaps, same channel,
order, dedupe, unexpected refusal, queue off, other refusal, offline, max
wait, per account, error parsing), `overlive.shoutouts` (`OverliveManager`:
name lookup, offline drop, 429 retry, id-based node counted),
`nodes.overlive.actions` / `nodes.overlive.rest` (node → manager, raid
`fromUserId`); frontend `actions.kinds`; e2e `cov-actions-kinds.spec.ts`
(handles `vs-action-card-triggers-raid`, `vs-action-shoutout-queue`,
`vs-action-shoutout-max-wait`).

## Extending

### A new trigger type

1. `addTrigger({...})` in `actionModel.ts` (plugins: `registerTriggerType`):
   `fields` (+ `rank`, `recordKeys` where they apply), `defaults`,
   `normalize` (computed values → `derived`), `build(b, shape)` returning
   `fire`, an output per declared field in `fields` and `rank` (read value settings only
   through `b.setting` / `b.value`; stable local node ids — they are part of
   the fingerprint), `preview`, `shapeFields` for anything structural.
   Optional parts are switched by value settings (`if_else`, empty strings)
   rather than made shape. Set `category` (a `BUILTIN_CATEGORIES` id, or
   for plugins any id — label `categories.<id>` in the plugin namespace).
2. A form in `TRIGGER_FORMS` (built-ins) or a declarative `form` (plugins).
3. i18n `triggers.<type>.label|description` in en + de, a `{#<type>}` section
   in `help/content/{en,de}/actions.md` (the trigger card's `HelpButton`
   targets `anchor={type}` for built-ins).
4. Tests as above; a converter if it replaces a former kind.

### A new step type

`addStep({...})` (plugins: `registerStepType`) with a `category` (response
steps: `RESPONSE_CATEGORIES`) and `inputs` (text / number
templates, `default` e.g. `${message}`) for anything that should come from
the trigger; `build(b, shape, ctx)` wires `ctx.fire` into its entry and reads
`ctx.inputs.<name>` (already rendered); `ctx.format` adds a formatter for
another template-valued setting (e.g. payload rows). A plain
built-in sink can be a response type (`RESPONSE_TYPES` → `responseStep`); a
plugin's plain sink uses `sinkStep(type, { nodeKind, entryPort?, fields?,
inputs?, form?, icon?, defaults?, preview?, defaultTrigger? })`
(`sdk.actions.sinkStep`): one sink node fired by the action, each of `fields`
fed from the step's setting of the same name, each of `inputs` (templates)
into the sink's port of the same name; its label is the plugin's `steps.<type>.label` (no
`labelKey`). Add
`steps.<type>.*` i18n keys, a form branch in `StepForms.tsx` if needed, help.

### A preset

Push an `ActionPresetDef` (plugins: `registerActionPreset`) and add
`presets.<id>.label|description`. `category` is optional (defaults to the
first step's).

Changing a template is safe: unmodified graphs are regenerated at the next
boot; modified ones show "Template update".

## Plugin contributions

**Plugin API 2** (`PLUGIN_API_VERSION = 2`; API 1 plugins load as
`incompatible`). A plugin's shared module returns `triggerTypes`,
`stepTypes`, `actionPresets` and `legacyConverters`; the backend and editor
loaders register them (the editor skips converters) — see
[plugins.md](plugins.md#contribution-ids-and-labels).

- `registerTriggerType`, `registerStepType`, `registerActionPreset`,
  `registerLegacyConverter` (`actionModel.ts`) check the `<pluginId>_`
  prefix and qualify preview `msg` keys, form labels, step input labels and
  preset labels with the plugin namespace. A plugin trigger without `fields`
  registers with `[]`.
- Labels the editor reads in the plugin namespace (`modelKeys.ts`):
  `triggers.<type>.label|description`, `steps.<type>.label|description`,
  `presets.<id>.label|description`.
- `unregisterActionContributions(pluginId)` →
  `unregisterModelContributions`: removes the plugin's trigger / step types,
  presets and converters.
- `registerActionKind`, `registerResponseType`, `addResponseStep` and the
  plugin response-field code in the editor (`pluginResponseFields`) were
  removed; `StepForms` renders `ResponseStep` for every `RESPONSE_TYPES` id
  (all built-in now).
- `PLUGIN_ACTIONS_SDK` (`sdk.actions`): `sinkStep`, `commandNames`,
  `commandPattern`, `escapeRegExp`, `rewardPattern`, `normalizeRank`,
  `normalizeCooldown`, `sources`. Typings: `packages/plugin-sdk` 0.2.1 (0.2.0 + `category?` on
  `PartDef` / `ActionPresetDef` / `SinkStepDef`)
  (`TriggerTypeDef` with `fields` / `rank` / `recordKeys`, `TriggerField`,
  `TriggerParts`, `StepTypeDef`, `StepInput`, `RankOuts`, `StepContext` incl.
  `format`, `ActionPresetDef`, `LegacyConverter`, `SinkStepDef` incl.
  `inputs`, `TemplateBuilder` incl. `value()`); published to npm (tag
  `plugin-sdk-v0.2.1` → GitHub workflow; 0.2.2 since 2026-12-08, 0.2.4 since 2026-12-09).

## Known gaps (observed, not decided)

- Row previews show a counter's name, not its live value (tabs do not open the
  variable collections yet — see [variables.md](variables.md)).
- The Redemption reward is matched by title only (not by reward id) and the
  form has no reward picker; "mark complete" only works for rewards created by
  the same Twitch app (a Twitch API rule).
- The `payload` field is the trigger node's `data` record (chat message,
  keyword, redemption) or the named trigger's payload; the Keyword combo and
  Chat command triggers provide no `payload`.
- `overlive_send_chat` renders `${name}` placeholders again in the already
  formatted reply, so a `${word}` typed by a chatter is blanked.
- `PUT /api/actions/:id` deep-merges `settings`, so a step cannot be removed
  through REST (a key missing from the keyed map is kept by the merge).
- "Needs input" is only a badge: an action with an unmet required input still
  runs (`actionRunnable` checks only missing types).
- Swapping a trigger gives no confirmation when step inputs lose their
  placeholders (they are flagged in red afterwards).
- Shared coverage gate: branch coverage is 89.34% against the 90% threshold
  after phase 4b (89.17% after phase 4; `dev` was already failing at
  88.85%) — a pre-existing gap, not fixed. `actions.model.edges.test.ts` (table-driven edge cases) recovered
  part of it.
- Presets and project export do not include Actions.
- Deleting a project (`DELETE /api/projects/:id`) removes its action documents
  and their graphs through the mesh (the project's `removeTree`, a tombstone
  each, which also deletes their rows) since mesh phase 1; before that the
  `logic` rows were left behind and the documents stayed in the replica until
  restart.

- The behaviors list route `GET /api/scene-nodes/:id/behaviors` returns
  `enabled` as 0/1, not a boolean (noticed while adding the Turn behavior
  on/off step; not changed).

## Cross-references

- [project-graphs.md](project-graphs.md) — Logic, owner kinds, validation.
- [signal-graph.md](signal-graph.md) — the `settings` node, live config.
- [component-managers.md](component-managers.md) — Behaviors (same settings
  node, injected by their managers; the Turn behavior on/off step writes
  their `enabled` flag).
- [mesh.md](mesh.md) — models, tab writes, undo.
- [plugins.md](plugins.md) — plugin host, registries.
- [i18n-help.md](i18n-help.md) — `actions` namespace, help page, vocabulary.
