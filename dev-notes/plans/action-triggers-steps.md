# Plan: Actions as Trigger → Step

> **Status:** in progress — phases 1–4 implemented on the branch (not released); step inputs as templates (phase 4b) implemented (commit `5354f9a6`, decided 2026-12-05, see below); phase 5 (e2e + controls bless) open. Decisions settled 2026-12-04 and 2026-12-05 (see end).

> Branch: `feature/action-triggers-steps`
> This plan is the seed context for the remodel. It is a starting point, not an
> airtight spec.

## Goal

Replace "action kind = a trigger with built-in behaviour" with **Action = one
swappable Trigger → Step(s)**, so users can mix and match (e.g. *Skip song* on a
hotkey instead of `!skip`) without touching the Logic graph. Ready-made
combinations stay one click away as **presets**.

## Constraints

- **[decided]** (user, 2026-12-04) An action has one trigger and a **list of steps**
  from day one, run in order, with a list mode *all* / *cycle* (cycle covers the
  former hotkey toggle/cycle). The editor offers *Add step*.
- **[decided]** (user, 2026-12-04) Plugin API: hard switch to `apiVersion` 2
  (trigger types, step types, presets); apiVersion-1 plugins stop loading. Spotify,
  the template repo and `@vspark/plugin-sdk` 0.2.0 ship with it.
- **[decided]** (user, 2026-12-04) Existing built-in actions are converted
  automatically (migration + rebuild); user-modified graphs are kept and flagged.
- **[decided]** (user, 2026-12-04) Workflow: the drawer has three tabs —
  **Actions** (ready-made trigger → step presets), **Triggers**, **Steps** — each
  grouped by category, usually the source plugin (All / Built-in / per plugin).
  A trigger card can replace an action's trigger or create an action without
  steps; a step card can replace/add a step or create an action without a trigger.
- **[decided]** (user, 2026-12-04) The action list can be grouped by action (step)
  or by trigger.
- **[decided]** (user, 2026-12-04) Existing "Spotify chat command" actions are dropped,
  not converted.
- **[decided]** (user, 2026-12-05) **Step inputs as templates** replace the
  `from` / `value` binding model — see phase 4b and the decisions at the end.
  The payload contract and binding text in "The model" below describe the
  phase 1–4 design that 4b replaced; the current model is in
  [modules/actions.md](../modules/actions.md#trigger-fields-and-step-inputs).
- **[decided]** (user, 2026-11-26) Plugins contribute through the injected shared SDK;
  contributed ids are prefixed `<pluginId>_`.
- **[decided]** (user) Mesh is the only client↔server channel; actions stay the
  `action` rtype, graphs stay `logic` documents owned by the action.
- **[observed]** Trigger nodes emit `event` with no payload; payload is pulled from
  the trigger node's value outputs (`displayName`, `args`, `text`, `message`,
  `rewardTitle`, `data`, `isMod`/`isSub`/`isBroadcaster`, `payload`…).
- **[observed]** Templates see only *shape* settings; every value setting is read
  live through `settings` nodes. Only `hotkey.mode`, `hotkey.positions`,
  `keyword_combo.mode` and `*.type` of response slots are shape today. Optional
  parts are switched by value settings (`if_else`, empty strings).
- **[observed]** Template fingerprints decide rebuild vs. keep-modified-graph
  (`backend/src/actions/lifecycle.ts` `followShape`, editor `commitActionSetting`).
  That mechanism carries over unchanged.
- **[observed]** No built-in response reads trigger payload; only replies
  (`text_format`) and `send_trigger` payloads do. The Spotify plugin's `addSource`
  (chat command / redemption / named trigger → `{pass, query, user}`) is the
  working precedent for a payload contract.
- **[observed]** Existing kinds that need *more than one* outcome per trigger:
  redemption (response + reply/counter + send trigger + mark complete), chat_keyword
  (response + send trigger), hotkey toggle/cycle (2–8 responses in rotation),
  keyword_combo (response + end message).
- **[observed]** An action whose kind is unknown is hidden in the editor
  (`ActionsPanel` groups only `ACTION_KINDS`), cannot be edited (guard rejects
  writes) and **its stored graph still runs**. Fixed by this remodel.

## The model

```ts
ActionRecord {
  id, projectId, name, enabled, createdAt, templateFingerprint,
  settings: {
    trigger: { type: string, ...triggerSettings } | null,
    steps:   { type: string, ...stepSettings, inputs?: Bindings }[],   // run in order
    stepMode: 'all' | 'cycle',                                          // cycle: one step per firing, in rotation
    options: { cooldown, userCooldown, minRank, counter },              // shown when the trigger supports them
    derived: { … },                                                     // normalize-computed, value class
  }
}
```

### Payload contract

A **trigger type** declares the data it provides; a **step type** declares the
inputs it needs. One small vocabulary:

| Field | Type | Provided by |
|---|---|---|
| `user` | user (username + displayName) | chat command, chat message, keyword, redemption |
| `rank` | rank flags (isSub/isMod/isBroadcaster) | chat command, chat message, keyword |
| `text` | text — the trigger's main text | chat command → args; message/keyword → message; redemption → input; named trigger → payload as text |
| `groups` | record — regex named groups | chat command (args pattern), chat pattern |
| `reward` | text | redemption |
| `count` | number | keyword combo |
| `payload` | record — everything | all chat/redemption triggers (`data`), named trigger |

- A step input is `{ name, type, required, label }`. Its binding is either
  *from trigger field* (auto-bound by type: `text` ← the trigger's `text`) or a
  *fixed value* typed in the form. A required input with no source and no fixed
  value → badge "needs …", the action does not run.
- Options gate on fields: **rank** needs `rank`, **per-user cooldown** needs `user`.
  Their form rows are hidden when the trigger can't feed them (values are kept).
- Reply/template placeholders come from the trigger's provided fields (no more
  hard-coded `${user} ${args}` hints per form).

### Registries (shared)

```ts
TriggerTypeDef { type, label, icon, provides: PayloadField[], fields (shape/value), defaults, normalize,
                 build(b, shape) → { fire: Out, data: Partial<Record<PayloadField, Out>> }, preview, form? }
StepTypeDef    { type, label, icon, inputs: StepInput[], fields, defaults, normalize,
                 build(b, shape, { fire, inputs }) → { done?: Out }, preview, form?, defaultTrigger? }
ActionPresetDef { id, label, icon, trigger: {type, …settings} | null, steps: [{type, …settings}], options? }
```

Assembly (`buildActionGraph`): trigger part → option gates (rank, cooldown,
per-user cooldown — only those the trigger supports) → counter → step part(s),
inputs wired from the trigger's data outputs or a `settings` node for fixed
values. Shape = trigger type + trigger shape fields + step types + step shape
fields. Settings node paths: `trigger.<f>`, `steps.<i>.<f>`, `options.<f>`.

### Built-in triggers (from today's kinds)

| Trigger | Settings | Provides |
|---|---|---|
| Hotkey | shortcut | — |
| Chat command | account, command, aliases, args pattern | user, rank, text (args), groups, payload |
| Chat message (pattern) | account, pattern | user, rank, text, groups, payload |
| Chat keyword | account, keywords | user, rank, text, payload |
| Keyword combo | account, keywords, mode (shape), threshold, window, unique chatters, end message | count |
| Channel point redemption | account, reward, mark complete | user, text (input), reward, payload |
| Named trigger | name | payload, text |

### Built-in steps

- Every current response type becomes a step (Play clip, Spawn clip, Play sound,
  Play video, Set expression, Set property, Set layer property, Control media).
- **Reply in chat** — template (placeholders from the trigger), account (default:
  the trigger's account, else the project default).
- **Send named trigger** — name, payload ← trigger `payload`.

Plugin steps: Spotify Song request (inputs `text` required, `user` optional),
Wrong song (`user` required), Remove request (`number` required), Show queue,
Current song, Skip, plus the existing Spotify response types.

### Presets

Built-in: one per current kind's typical use (e.g. *Chat command → Reply*,
*Hotkey → Play clip*, *Redemption → Play sound*). Spotify: *Chat command `!sr` →
Song request*, *`!wrongsong` → Wrong song*, *`!skip` (mods) → Skip* …
Declared by plugins like compose-widget presets.

## Converting existing actions

Built-in actions are converted by a DB migration + `bootSync` rebuild:

| Old kind | New action |
|---|---|
| hotkey single | Hotkey → (response as step) |
| hotkey toggle/cycle | Hotkey → steps (one per position), list mode *cycle* |
| chat_command | Chat command → Reply in chat (+ options rank/cooldown/counter) |
| chat_pattern | Chat message → Reply in chat |
| chat_keyword | Chat keyword → response step + Send named trigger (if a name is set) |
| keyword_combo | Keyword combo → response step (end message stays a trigger setting) |
| redemption | Redemption → response + Reply in chat (if set) + Send named trigger (if set); mark complete is a trigger setting |
| named_trigger | Named trigger → response step |
| spotify_chat_command | dropped [decided] |
| spotify_song_request | Chat command / Redemption / Named trigger (its `source`) → Song request |

Old graphs that were **modified** by the user stay as they are (fingerprint
logic already keeps modified graphs); the action is converted, its graph marked
"template update available".

## Unknown types (plugin removed)

The action row shows "⚠ Missing: <type> (<plugin>)" and can be deleted; its graph
is not started (backend `logic/manager.start` checks trigger/step types). Covers
the hidden-but-running gap above.

## Editor UI

- **Drawer:** a switch *Actions | Triggers | Steps* on the left, category tabs
  (All / Built-in / per plugin) and search. Clicking a card **always creates** a
  new action (preset / trigger-only / step-only).
- **Replace is explicit:** the open action's trigger card has *Change trigger*,
  each step *Change step* (later *Add step*). That switches the drawer to the
  matching tab with the slot highlighted; the next card clicked fills the slot;
  Esc cancels. Replacing confirms when bound inputs would break.
- **Action editor:** Trigger card (form) → Options (rank, cooldowns, counter — only
  what the trigger supports) → Step card(s) (form + input bindings: "Song: from
  chat message ▾ / fixed: ___").
- **List:** toggle *Group by step / by trigger*. Badges: no trigger, no step,
  needs input, missing plugin, modified.
- i18n en+de and help pages rewritten (`actions.md`: triggers, steps, presets,
  payload/placeholders), `vs-` handles + controls bless.

## Plugin API

`apiVersion` 2: `registerTriggerType`, `registerStepType`, `registerActionPreset`
replace `registerActionKind` / `registerResponseType` (a response type is a step
with no inputs — keep a thin adapter in the host for one version?). Publish
`@vspark/plugin-sdk` 0.2.0; update the Spotify plugin and the template repo;
Spotify 0.2.0 (queue rework, not yet released) ships with it.

## Files in scope

- `packages/shared/src/actions.ts` (split: `actions/triggers.ts`, `actions/steps.ts`,
  `actions/assemble.ts`, `actions/presets.ts`, `actions/convert.ts`), `types.ts`,
  `schema.ts`.
- `packages/backend/src/actions/lifecycle.ts`, `logic/manager.ts` (unknown types),
  `db/migrations/050_actions_v2.*`, `sync/resources.ts`, `routes/actions.ts`,
  `plugins/loader.ts`.
- `packages/frontend/src/components/editor/actions/*` (editor, drawer, list,
  forms → trigger forms + step forms, bindings), i18n `actions` en/de,
  help `actions.md` en/de.
- `packages/plugin-sdk/index.d.ts`; external repos `vspark_spotify`,
  `vspark_plugin_template`.
- Tests: shared/backend/frontend action suites, e2e `cov-actions*`, `cov-plugins`.

## Out of scope

- Conditions/branching inside an action (that is the Logic graph).
- New trigger sources (e.g. plugin-provided triggers beyond what Spotify needs,
  timers, OBS events) — the registry allows them later.
- The known gaps listed in `modules/actions.md` (double placeholder rendering in
  `overlive_send_chat`, reward matched by title) unless touched anyway.

## Approach (phases, each a commit, all gates green)

1. **Shared model** — registries, payload vocabulary, built-in triggers/steps,
   assembly, normalize, presets, `convertLegacyAction()`; unit tests incl. graph
   equivalence of converted actions with today's templates where the semantics
   are unchanged.
2. **Backend** — migration 050 (convert rows), guard, `bootSync`, unknown-type
   handling, REST schema; backend action tests ported.
3. **Editor** — drawer (3 tabs), action editor (trigger/options/steps/bindings),
   list grouping, replace flow, badges, i18n, help.
4. **Plugin API v2** — SDK, host loaders, Spotify + template repos, SDK publish.
   **Implemented locally, not released** (commits `8f799db1`, `54bf198a`):
   `PLUGIN_API_VERSION` 2, loaders register `triggerTypes` / `stepTypes` /
   `actionPresets` / `legacyConverters`, `sdk.actions.sinkStep`, API 1
   registration removed, `@vspark/plugin-sdk` 0.2.0 typings. Still pending:
   npm publish of 0.2.0; releases of `vspark_spotify` and
   `vspark_plugin_template` (ported on their `feature/plugin-api-2` branches,
   still depending on `^0.1.0`). Answer to the open question above: no thin
   response-type adapter was kept — API 1 plugins load as incompatible.
   At the time: `number` step inputs bound to `text` dropped the edge on a
   `Float` port — closed by phase 4b.
4b. **Step inputs as templates** — **implemented, not released** (commit
   `5354f9a6`; Spotify port `d7e80a6` and template port `17b464a` on their
   `feature/plugin-api-2` branches). Triggers declare named `fields` (+ a
   `rank` flag, optional `recordKeys`); each step input is stored as
   `steps.<i>.inputs.<name>` = a template string (a value setting) and
   rendered by a per-input formatter (`text_format` / new `format_number` /
   new `format_record`). Stored bindings and reply templates migrate in
   `normalizeActionSettings`. Details: [modules/actions.md](../modules/actions.md#trigger-fields-and-step-inputs).
   This closed the `number`-from-`text` edge gap (`!srremove 3` delivers
   position 3 in the real host). Implementation choices made without a user
   decision: the reply message became a required input `inputs.text`; bare
   named-group placeholders migrate to `${groups.x}`; `forward` defaults to
   true; the per-user cooldown keys on the `username` field; the Spotify
   Song request keeps the trigger's payload wired as a fallback.
   Still open (not decided): "needs input" is only a badge; REST `PUT`
   deep-merges (no step removal); a hot-installed plugin's legacy actions
   convert only after restart; the shared branch-coverage gate (89.34% vs 90%).
5. **e2e** + controls bless; doc-updater.

## Acceptance / verification

- `pnpm lint`, all unit suites, `cov-actions*` / `cov-plugins` e2e green.
- Every existing built-in action in a project converts and behaves the same
  (backend kind tests re-run against converted actions).
- A *Skip song* action can be switched from `!skip` to a hotkey in the editor
  without opening the Logic graph; a Song request on a Redemption reads the
  viewer's input.
- An action whose plugin is removed is listed as missing, deletable, and does not run.

## Decisions (settled 2026-12-04, user)

1. Several outcomes → **steps list from day one** with list mode *all* / *cycle*.
2. Plugin API → **hard switch to apiVersion 2**.
3. Built-in actions → **converted automatically**.

## Decisions (settled 2026-12-05, user) — step inputs as templates

Replaces the binding model of decisions above ("Payload contract": `from` /
fixed `value` per input).

1. **Text step inputs are string templates** with `${…}` placeholders — the
   same syntax as reply fields. Example: Song defaults to `${message}`; a
   fixed song is plain text.
2. **Number inputs are expressions** using the same placeholders (e.g.
   `${message} - 1`), evaluated by a small safe evaluator.
3. **Triggers declare named fields** instead of the fixed slots
   user / text / groups / payload / rank. Examples: `message`, `user`
   (display name), `username` (login), `reward`, `count`, `payload` (a record,
   read through dot paths like `${payload.song}`), and pattern named groups as
   `${groups.<name>}`.
4. The editor **highlights placeholders the current trigger doesn't provide**.
   "Needs input" is derived from the templates.
5. The **`user` and `record` input types are removed**. *Send named trigger*
   builds its payload from key → template rows, with an option to forward the
   received payload.
6. **Stored bindings are migrated.**
7. **Plugin API 2 SDK typings change accordingly, before SDK 0.2.0 is
   published.**
8. The **Spotify plugin and the plugin template are ported**.
9. Records are read through **dot paths** (`${payload.song}`), not unwrapped
   to the top level.
10. **`${user}` and `${username}` are exposed separately** (display name /
    login).

Observed in the implementation: the action counter is the `count`
placeholder every action has; the Keyword combo's own count is the field
`combo`.
