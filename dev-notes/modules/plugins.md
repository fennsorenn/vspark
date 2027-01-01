# Plugins

**Status: Implemented — plugin-system phases 1–4** (plan:
[plans/plugin-system.md](../plans/plugin-system.md); first plugin:
[plans/spotify-plugin.md](../plans/spotify-plugin.md)). Phase 5 (the plugin repo's
CI, the npm publish of the SDK) lives outside this repo. **Plugin API 2** (Actions
remodel phase 4, [plans/action-triggers-steps.md](../plans/action-triggers-steps.md)):
implemented on branch `feature/action-triggers-steps`, released in vspark v0.16.0;
`@vspark/plugin-sdk` 0.2.0 is published to npm; 0.2.1 (2026-12-06, commit
`aa28865a`) adds an optional `category` on `PartDef` / `ActionPresetDef` /
`SinkStepDef`, and later on the same branch the composite `'template'` setting control
(`presets`, `TemplatePreset`) and `CompositeTypeDef.demo`
([composites.md](composites.md#template-presets), [#demo-data](composites.md#demo-data)) — published to npm 2026-12-07 (tag `plugin-sdk-v0.2.1`); see [actions.md](actions.md#categories). **Step inputs as
templates** (phase 4b, commit `5354f9a6`): implemented on the same branch —
**Decided** (user, 2026-12-05): the API 2 SDK typings change before 0.2.0 is
published (done: `TriggerField`, trigger `fields` / `rank` / `recordKeys`,
`StepContext.format`, `SinkStepDef.inputs`), and the Spotify plugin and the
plugin template are ported. See
[actions.md](actions.md#trigger-fields-and-step-inputs).

**Generic host hooks for the TTS plugin — implemented (2026-12-07, released in
vspark v0.17.0; SDK 0.2.2 published to npm, tag `plugin-sdk-v0.2.2`;
[plans/tts-plugin.md](../plans/tts-plugin.md)):** `ctx.media` play/stop of generated
audio and `ctx.dataDir` (see [Backend host](#backend-host-packagesbackendsrcplugins)),
`api_key` account providers and account pickers with an Accounts setup link
([Accounts](#accounts)), composite extensions with the alert's show sequencer
([composites.md](composites.md#composite-extensions)), `sdk.text.render`.
**Decided (user, 2026-12-07):** no apiVersion bump (still API 2); plugin SDK minor
bump; a plugin that needs the hooks gates on `"vspark": ">=0.17.0"` in `plugin.json`.
The TTS plugin (id `tts`, separate public repo `fennsorenn/vspark_tts`) is released as
v0.1.0 (2026-12-08; stable channel, apiVersion 2, `"vspark": ">=0.17.0"`, depends on
`@vspark/plugin-sdk` `^0.2.2` from npm) and listed in `plugins/registry.json`.

A plugin extends vspark without a release: signal-graph nodes, Action trigger
types, step types and presets, composites (layer widgets), account providers, i18n strings and help
pages. Plugins are installed from a registry manifest in git, from inside the editor.

## Decisions

- **Decided (user, 2026-11-26):** installed and managed in the editor; the list comes
  from a manifest in a git repository — for now `plugins/registry.json` in this repo,
  URL configurable in the app.
- **Decided (user, 2026-11-26):** only the official registry is trusted by default; a
  third-party registry needs an explicit "trusted" opt-in. Plugins run unsandboxed.
- **Decided (user, 2026-11-26):** first-party plugin source lives in separate repos
  (`vspark_spotify`; new plugins start from `vspark_plugin_template`).
- **Decided (user, 2026-11-26):** SDK typings are published to npm (`@vspark/plugin-sdk`).
- **Decided (user, 2026-11-26):** plugins are per installation; plugin accounts are per
  project (like Twitch).
- **Decided (user, 2026-11-26):** a restart is acceptable where live activation would
  be hacky.
- **Decided (user, 2026-11-27):** plugin code reaches the editor as static files; the
  list, status, locales, help and all management travel over the mesh (principle 7).
- **Decided (user, 2026-11-27):** installed plugins are shared with peers by **name
  only**, so a peer can say which plugin a node it cannot run needs.

## Package format

A release zip, unpacked to `<install dir>/plugins/<id>/<version>/`
(`VSPARK_PLUGINS_DIR` overrides; `paths.ts`):

```
plugin.json   id, version, apiVersion (2), vspark (semver range), name, description,
              author, homepage, entries { backend, shared, ui }, network (hosts)
backend.mjs   export default (sdk) => ({ activate(ctx) { … } })
shared.mjs    export default (sdk) => ({ triggerTypes, stepTypes, actionPresets,
              legacyConverters, compositeTypes, compositePresets,
              compositeExtensions })
                                           — loaded by backend AND editor
                                             (the editor ignores legacyConverters)
locales/<lng>/*.json   merged into i18n namespace `plugin-<id>`
help/<lng>/*.md        help topics `plugin-<id>` (index.md) / `plugin-<id>-<page>`
```

**The SDK is injected, never bundled.** Node display and port metadata live in
module-level WeakMaps in `@vspark/shared/*`; a plugin that bundled its own copy would
register into maps the engine never reads. So every entry is a factory receiving the
host's SDK, and node classes are defined inside it. `registerNodeKinds` refuses a class
without the host's `@SignalNode` metadata (that mistake surfaces at load, not in a
graph). Types: `packages/plugin-sdk` (types only; `apiVersion` 2, package version
0.2.4 — the README states the package version is `0.<apiVersion>.x`; 0.2.0, 0.2.1, 0.2.2 and 0.2.4
are published to npm; 0.2.2 on 2026-12-08, tag `plugin-sdk-v0.2.2`; 0.2.4 on 2026-12-09, tag
`plugin-sdk-v0.2.4`; trusted publishing). 0.2.3 was never published on its own: 0.2.4
contains both the 0.2.3 field controls and the 0.2.4 records control / step input `escape`.
The README carries a per-version changelog (0.2.2: `ctx.media`, `ctx.dataDir`, `api_key`
providers, account pickers, `compositeExtensions`, `sdk.text.render`).

**Node lifecycle hooks in the typings** (commit `ba9f2762`, branch
`feature/graph-input-changes`; the commit did not change the package version, which `package.json` gives as 0.2.5): `SignalNodeBase` in
`index.d.ts` gained `onGraphStart()`, `onInputsChanged()` and `announceChange()`, and no
longer claims `onBind()` runs after edges are wired (it runs before). The engine skips the
new hooks on a node whose class lacks them. Semantics: [signal-graph.md](signal-graph.md)
→ *Lifecycle hooks*, *Change propagation*.

**API version.** `PLUGIN_API_VERSION = 2` (`manifest.ts`; editor
`EDITOR_SHARED_SDK.apiVersion` 2). `PluginHost.load` marks a plugin whose
`apiVersion` differs `incompatible` (an API 1 plugin no longer loads), and the
registry's `pickVersion` only offers versions with `apiVersion` 2.

Backend SDK (`loader.ts` `BACKEND_SDK`): `apiVersion`, `actions`
(`PLUGIN_ACTIONS_SDK` from `@vspark/shared/actions`: `sinkStep`, `commandNames`,
`commandPattern`, `escapeRegExp`, `rewardPattern`, `normalizeRank`,
`normalizeCooldown`, `sources`; API 1's `Tpl` / `addRankGate` / `addCooldown` are
gone from the SDK), `signal` (`Node`, `SignalNode`,
`eventIn/Out`, `valueIn/Out`, `listIn`, `mkEvent`), `fetch`, `composites`
(`COMPOSITE_EXTENSION_SDK`, see [composites.md](composites.md#composite-extensions)),
`text.render(template, values)` (renders a `${name}` template as Format Text does —
`.key` paths into records, unresolved names empty). The editor's shared factory
(`EDITOR_SHARED_SDK`) gets `apiVersion` + `actions` + `composites`. `ui.mjs` is
reserved (not loaded yet).

## Contribution ids and labels

Every id starts with `<pluginId>_` (`checkContributionId`). Labels are i18n keys in the
plugin namespace (`plugin-<id>:<key>`; qualified at registration by `pluginKey`):

| Contribution | Registry | Labels |
|---|---|---|
| Node kind | `registerNodeKinds` (backend `signal/registry.ts`) | `@SignalNode` label (English; node labels are not translated in vspark) |
| Trigger type | `registerTriggerType` (`@vspark/shared/actions`), from `triggerTypes` (a type without `fields` registers with `[]`) | `triggers.<type>.label/description`, preview `msg` keys, `form[]` |
| Step type | `registerStepType`, from `stepTypes` (`sdk.actions.sinkStep` builds the one-sink-node case) | `steps.<type>.label/description`, preview `msg` keys, `form[]`, `inputs[].label` (as given) |
| Action preset | `registerActionPreset`, from `actionPresets` | `presets.<id>.label/description` |
| Legacy converter | `registerLegacyConverter` (backend only), from `legacyConverters` (`{ <former kind>: settings => settings \| null }`) | — |
| Composite type | `registerCompositeType` (`@vspark/shared/composites`) | `type.<type>`, `group.<g>`, `setting.<key>`, `option.<key>.<o>` |
| Composite payload | `registerBuiltinComposite` (backend), from `compositePresets` via `compositePreset.ts` | preset id `plugin:<id>:<type>` |
| Palette entry | `registerCompositeDef` (editor), from `compositePresets` | as composite type |
| Composite extension | `registerCompositeExtension` (`@vspark/shared/composites`; backend and editor loaders), from `compositeExtensions` — not counted in the plugin's `contributes.composites` summary (that counts placeable widgets) | `group.<group>`, `setting.<key>`, `option.<key>.<o>` |

Generated forms (`SchemaForm.tsx`) render `FormField`s: text, textarea, number,
slider, select (option labels `option.<path>.<value>`), toggle, color, duration,
account (`overlive` or a plugin provider), rank, cooldown, list; `when` hides a field.
A `color` field renders the shared `ColorPicker` (see
[frontend.md](frontend.md#colour-picker--componentscolorpickertsx)) without
transparency, writing `#rrggbb`; a field opts in to transparency with
`FieldExtras.alpha: true` (then the value may be `#rrggbbaa`). Only for fields
whose consumer reads 8-digit hex (CSS). Built-in composite CSS colour settings
set it.
A text field (not a `list` control) that declares `placeholders` renders as
`TemplateInput` with `listVocab` (see [actions.md](actions.md#forms-and-i18n)):
buttons insert the declared placeholders, any other `${…}` is flagged as not
available. Before, the declared list was only a hint. The SDK doc comment on
`FormField.placeholders` says the plugin's own node fills them, and the field is
checked against that list, not the trigger (user decision 2026-12-05).

How the actions model uses these parts: [actions.md](actions.md#plugin-contributions).

**Legacy converters run at boot only.** Plugins load before
`actionLifecycle.bootSync` (`index.ts`), whose `convertLegacy` uses the registered
converters to turn actions stored with a plugin's former API 1 kinds into
trigger → steps actions. Inferred from the code (not tested): a plugin installed or
enabled live does not get its legacy actions converted until the next restart —
the manager does not call `convertLegacy`.

**First-party plugin ports (external repos, not released):** `vspark_spotify` and
`vspark_plugin_template` each have a pushed branch `feature/plugin-api-2` porting
them to API 2 (Spotify: song request, five queue commands and the playback controls
as steps, 7 presets, legacy converters; `spotify_chat_command` dropped). Their
The Spotify plugin's `package.json` depends on `@vspark/plugin-sdk` `^0.2.0`
(commit `565b12c`); its later commits need 0.2.1. Both are ported to step-input templates (Spotify `d7e80a6`, template
`17b464a`, same branches):

- Spotify: Song request inputs Song `${message}` and Viewer `${user}`; the
  trigger's `payload` field is still wired into the node as a fallback (an
  implementation choice, not a user decision). Remove request: position is a
  number input `${message}` (verified in the real host: `!srremove 3` delivers
  position 3). Legacy named-trigger song requests convert to
  `${payload.message}` / `${payload.displayName}`.
- Spotify (`60b6f90`): each queue command declares its own reply
  placeholders; the remove node now fills `${requestedBy}` (the default
  "Removed … (requested by ${requestedBy})" rendered an empty name before); a
  test keeps every default text within its field's declared list.
- Template: the greet step's name is a template input `${user}`; the hotkey
  preset sets a fixed name.

## Backend host (`packages/backend/src/plugins/`)

- `loader.ts` — `PluginHost`: `loadAll` (enabled installed plugins from `state.json` +
  config `plugins.dev` folders), `load` (validate `plugin.json` → API / version check →
  shared factory → register (`SharedOutput`: trigger / step types, presets, legacy
  converters, composites) → backend factory → `activate(ctx)`); **all-or-nothing**:
  a throwing activate runs the plugin's disposers and unregisters everything it added;
  the plugin shows `failed`, boot continues. `closeAll`, `browserFile` (what
  `/plugin-files/<id>/*` may serve — never the backend entry, nothing outside the
  folder).
- `context.ts` — `ctx`: `nodes.register`, `accounts` (below), `logic.routeEvent`
  (fires into running nodes of a kind in a project; `account` input matched like
  Overlive routing, empty = any) and `hasConsumers`, `data.publish` (data fields in the
  project's scope `project:<id>` — **decided (user, 2026-11-27): plugin data is not
  shared between projects**) and `isReferenced`, `storage` (JSON file in `<plugins>/<id>/data/`, plus
  per-project prefix), `projects` (from `plugins/projectEvents.ts`, events `loaded` / `unloaded` via
  `emitProjectLoaded` / `emitProjectUnloaded`; `projects.loaded()` returns the
  **active** projects, and `onLoaded` / `onUnloaded` fire on activation and
  deactivation, on creating an active project, and on deletion — see
  [projects.md](projects.md); `emitProjectCreated` / `emitProjectDeleted` were
  removed),
  `http.router()` (mounted at `/api/plugin/<id>/` — for outside callers only), `log`,
  `config` (config.json `plugins.settings[<id>]`), `onDispose`, `media` and
  `dataDir` (below).
- `ctx.media.play(projectId, { data, mime, volume? })` → cue id (or null without a
  live mesh) — plays generated audio once in every audible tab of the project through
  `MediaControlManager.playAudio` (the bytes go into the mesh blob store and the
  `sound_cue` carries a blob reference that tabs fetch over the mesh, replacing the former HTTP route; see
  [media.md](media.md#generated-audio-plugin-generated-sound)); throws on empty,
  oversized (> 50 MB) or non-`audio/*` data. `ctx.media.stop(projectId, cueId)`
  stops it. The plugin-facing API is unchanged by the move to blobs. The context
  tracks the cues it started and stops them in an `onDispose` (plugin disabled /
  uninstalled / failed); entries older than the generated-audio TTL
  (`GENERATED_AUDIO_TTL_MS`, 10 min) are dropped from that list.
- `ctx.dataDir` — `<plugins>/<id>/data` (same folder as `storage`), created on access,
  kept across versions; for downloads, caches, models.
- `ctx.status` / `ctx.commands` — field controls, see [below](#field-controls).
- `manifest.ts` — `plugin.json` validation, `compareVersions`, `satisfies`.
- `state.ts` — `state.json` (installed version, enabled, registry, sha256, pending).
- Boot (`index.ts`): `applyPendingChanges` → `loadAll` → `publishPlugins` → manager →
  background registry refresh — all before `actionLifecycle.bootSync` /
  `logicManager.startAllEnabled`, so plugin kinds exist when graphs are built.

## Field controls {#field-controls}

SDK 0.2.3 (published as part of 0.2.4) / released in vspark v0.18.0 (2026-12-09;
implemented 2026-12-08, branch `feature/plugin-field-controls`).
**Decided (user, 2026-12-08):** generic host controls any plugin can use,
declared on fields — not plugin-supplied components (`ui.mjs`) and not
TTS-specific editor code. First user: the TTS plugin (voice download circle,
test-voice button).

- A field (`FormField`, `CompositeSetting`) may declare `FieldExtras`:
  `status(read) → statusId | undefined`, `buttons: { id, icon, label, when? }[]`
  and `alpha?: boolean` (colour fields only: offer transparency, see above)
  (`packages/shared/src/actionCore.ts`). `qualifyForm` stamps `plugin` on each field
  and qualifies button labels; composite extensions know their plugin already.
- Editor: `components/editor/PluginFieldExtras.tsx`, rendered after the control in
  `SchemaForm` (via `Field`'s `extra`) and in `CompositeSettings`' `SettingRow`. The
  circle reads the `plugin_status` document `<pluginId>:<statusId>` and shows nothing
  until it exists; states `missing` (download icon) / `busy` (ring, spinning without
  `progress`) / `ready` (check) / `error`. Clicking runs the status's `action` command.
  Handles `vs-plugin-field-status[-<state>]`, `vs-plugin-field-button[-<id>]`.
- A click sends a `plugin_command` request `{ action: 'run', pluginId, command,
  projectId, values, locale }` (`mesh/pluginCommands.ts` `runPluginCommand`, 10 min
  timeout — a first run may download). `values` = every field of the form by path
  (composite: setting key). Backend: `plugins/fieldControls.ts` looks up the handler
  and holds returned audio with `MediaControlManager.holdAudio` (mesh blob, 10 min
  TTL); the reply carries the blob ref and the tab plays it with `playSoundCue`,
  **not** through `sound_cue` — so only the clicking tab hears it and the editor's
  sound switch does not apply (**Decided**, user, 2026-12-08: the test button
  bypasses that switch). Errors become a toast (plugin key, then
  `plugins:fieldControl.error.<code>`).
- Handlers and statuses are cleared in an `onDispose` of the plugin's context.
- User help: `plugins.md#field-controls` (en/de).

## Records field control {#records-field}

**Status: implemented**, released in vspark v0.18.0 (2026-12-09; branch
`feature/plugin-records-field`, commit `08038123`, based on
`feature/plugin-field-controls`). Released together with field controls; SDK 0.2.4
published to npm 2026-12-09 (tag `plugin-sdk-v0.2.4`).
First user: the TTS plugin's advanced mode (separate repo `vspark_tts`, branch
`feature/advanced-tts`).

### Model

- `FormControl` (`packages/shared/src/actionCore.ts`) gains `'records'`; `FormField`
  gains `fields?: readonly FormField[]` (one entry's fields, paths relative to the
  entry), `newItem?: () => Record<string, unknown>` (a new entry's values, default
  `{}`), `itemLabel?` (i18n key of an entry heading, `{{n}}` = its number; used when
  the entry's first field is empty) and `addLabel?` (i18n key of the add button).
  The value is an array of objects (non-object items are ignored by the editor).
- `qualifyForm` recurses into `fields` and qualifies `itemLabel` / `addLabel` with
  the plugin namespace (`pluginKey`).
- `SettingControl` / `CompositeSetting` (`packages/shared/src/composites.ts`) gain the
  same control and properties. A private `qualifySettings` qualifies `records`
  settings (entry fields via `qualifyForm`, labels) in both
  `registerCompositeExtension` and `registerCompositeType`.

### Editor

- `components/editor/actions/SchemaForm.tsx` exports `RecordsEditor`: entries as
  collapsible cards (heading = the first field's value, else `itemLabel`), ↑ / ↓ / ✕
  buttons, and "+ Add" with a `HelpButton` to help topic `plugins`, anchor `records`.
  An internal `SchemaFields` renders the rows of the top form and of each entry (with
  `PluginFieldExtras`); `withPath(obj, path, value)` (exported) writes a dotted path
  into a copy.
- Inside an entry, a path whose first segment is one of the entry's fields reads the
  entry; any other path reads the outer form. So `when` / `status` / `buttons` can
  look at both. Commands get the outer form's values with the entry's values on top.
- `CompositeSettings.tsx` `SettingRow` renders `RecordsEditor` for control
  `records` — label row, editor below (see
  [composites.md](composites.md#records-settings)).
- Handles: `vs-records`, `vs-records-entry`, `vs-records-toggle`, `vs-records-up`,
  `vs-records-down`, `vs-records-remove`, `vs-records-add` (manifest blessed).
- i18n: `actions` namespace `form.records.{item,add,up,down,remove,help}` (en + de).
  User help: `plugins.md` `{#records}` (en + de).

### Step input `escape`

`StepInput.escape` — see
[actions.md](actions.md#trigger-fields-and-step-inputs). Added in the same SDK
release so a plugin step (e.g. TTS inline tags) can tell its template text from
viewer-supplied text.

### SDK and tests

- Plugin SDK 0.2.4 (`packages/plugin-sdk`): `index.d.ts` types, README changelog,
  `test/example.ts`.
- Tests: frontend `plugins.recordsField.test.tsx`; shared `actions.model.test.ts`
  (qualify + escape) and `composites.extensions.test.ts` (qualify); backend
  `nodes.formatters.test.ts` (escape). The `hello` fixture's `hello_greet` step has a
  `friends` records field; e2e `cov-plugins.spec.ts` adds, edits, presses a button in
  and removes an entry.

## Mesh documents

| rtype | Channel | Written by | Read by | Notes |
|---|---|---|---|---|
| `plugin` | runtime | server | own tabs | id `<serverPeerId>:<pluginId>`; hangs off the server's home; status, contributions (`contributes: PluginContributes` — `nodes`, `triggers`, `steps`, `presets`, `composites`; the Settings → Plugins tab shows the counts), merged locales, help, providers, code base URL (`mesh/plugins.ts`) |
| `plugin_name` | runtime | server | own tabs; peers we share with | `PluginNameDoc` `{ id, server, pluginId, name }`, id `pn:<serverPeerId>:<pluginId>` (`pluginNameId`); the plugin's localized names only, written next to each `plugin` doc and removed with it (`publishPlugins`); hangs off the server's home, not off the `plugin` doc, because a peer that reads the names does not hold the `plugin` doc |
| `plugin_account` | committed (`plugin_accounts`) | server creates; tabs rename / default / delete | own tabs | no tokens (server-only column) |
| `plugin_app` | committed (`plugin_apps`) | tabs | own tabs | id `<projectId>:<provider>`; declared app fields only |
| `plugin_catalog` | runtime | server | own tabs | Settings → Plugins tab rows (`mesh/pluginCatalog.ts`) |
| `plugin_command` (a message, not a document) | mailbox | tabs (requests) | server (replies) | `{ ok, error? }`; `run` replies may carry `audio` (a blob ref) |
| `plugin_status` | runtime | server | own tabs | id `<pluginId>:<statusId>`; field status circles (`ctx.status`) |
| `server_status` `plugins:main` | runtime | server | own tabs | registries, `restartRequired`, `canRestart` |
| `server_status` `plugin_account:<id>` | runtime | server | own tabs | account status |

Grants (`mesh/plugins.ts`), both rooted at this server's home: our tabs get
`tabs:plugin` (read on `plugin` and `plugin_name`); a peer we share with gets
`plugin-names:<peer>` (read on `plugin_name` only, so it never sees a `plugin` doc).
Grants are per document, which is why the names are a type of their own rather than a
field of `plugin`. The peer's grant is held while a collab scene or object share with
that peer exists (`holdPluginNameGrant` / `releasePluginNameGrant`, refcounted by
holder, called from `mesh/collab.ts` and `mesh/shares.ts`). A missing-kind node shows
the plugin name from the `plugin_name` document whose `pluginId` matches the kind
prefix (`pluginForKind`).

REST that remains: `GET /api/plugins` (outside callers: MCP, scripts), the OAuth popup
routes, plugin routers, `/plugin-files`. **The editor uses none of these for data.**

## Editor (`packages/frontend/src/plugins/loader.ts`)

Before the first render (`main.tsx`), wait (≤ 3 s) for the `plugin` subscription, then
for each active plugin of our server: add the locale bundles, register help topics,
import `shared.mjs` (static file) and register its trigger / step types, presets,
composites and composite extensions (idempotent per id; legacy converters ignored); keep observing and
load plugins that become active later (live install). Idempotent.

## Accounts {#accounts}

`accounts/` — providers (`defineProvider`, `auth: OAuthPkceAuth | ApiKeyAuth`;
`oauth_pkce` needs `fetchIdentity`, its app fields may be `secret`, see
[Secrets](#secrets); `api_key` below), `store.ts` (`list` / `get` / `defaultFor` / `withToken` with refresh and
rotation, `needs_reauth` on a refused refresh / `invalidate` / `setStatus` /
`onChanged`; one default per project + provider), `oauth.ts` (`/api/plugin-auth/start`
→ provider → `/api/plugin-auth/callback`; PKCE S256; state map in memory, 10 min;
redirect URI `http://127.0.0.1:<PORT>/api/plugin-auth/callback`,
`VSPARK_OAUTH_REDIRECT_BASE` overrides), `guards.ts`. Editor:
`PluginAccountsSection.tsx` inside the Accounts tab of the Settings window (`AccountsPanel.tsx`).

**`api_key` providers** (2026-12-07, `accounts/apiKey.ts`): `auth: { kind: 'api_key',
fields: AccountField[] }` — accounts made of typed-in values (base URL, API key, …), no
sign-in. `AccountField { path, control: 'text', label, hint?, placeholder?, secret?,
required? }`; `required` defaults to true for secret fields, false otherwise; paths are
validated at registration (identifier-like, unique, at least one field). Tabs cannot
create `plugin_account` documents, so the editor saves with the `plugin_command`
`save_api_key_account { projectId, provider, accountId?, label?, values }` (no
`accountId` = create; an empty / missing secret keeps the stored one) and re-checks
with `check_api_key_account { accountId }`. All values (secrets included) live in the
server-only `credentials` column as `{ apiKey: { … } }`; the document's `identity` is
`PluginApiKeyIdentity { fields, hasSecret }` (non-secret values + which secrets are
set). Optional `verify(values)` (15 s timeout) sets the status: resolve → connected
(optionally a label when the user gave none), reject → `error` with the message;
without `verify` a saved account counts as connected. The plugin reads values with
`ctx.accounts.credentials(accountId)` (undefined for unknown / other-kind accounts).
The `plugin` doc's provider entry carries `kind: 'api_key'` + `accountFields`; the
editor's `ApiKeyForm` (in `PluginAccountsSection.tsx`) renders it.

**Account pickers** (`components/editor/accounts/PluginAccountPicker.tsx`):
`usePluginAccounts(provider, projectId)`, `AccountSetupLink` ("Set up in Accounts",
`vs-account-setup-link` — opens Settings → Accounts scrolled to the provider via
`windowsStore.openAccounts(provider)` / `accountsFocus`) and `PluginAccountSelect`
(shows the link when the project has no account of that provider). Used by
`SchemaForm` (`account` fields with a plugin provider), composite `account` settings
with `provider: '<pluginId>:<provider>'` (`CompositeSetting.provider`; absent /
`overlive` = Overlive accounts) and `SignalNodeCard` for nodes whose display sets
`NodeDisplay.accountProvider`.

A plugin node names its ports and settings on the logic canvas with the optional
`NodeDisplay.portLabels` / `settingLabels` maps (SDK 0.2.7; shown as given, not
translated); without them the editor humanizes the ids (see
[signal-graph.md](signal-graph.md), B17).

A node kind can also limit which logic owners may hold it with `NodeDisplay.owners`
(e.g. `['behavior']`; absent = every owner), honoured by the palette and by the
backend's write check (see [project-graphs.md](project-graphs.md)). The host reads it
from any kind, plugin kinds included, but the SDK's `NodeDisplay` type
(`packages/plugin-sdk/index.d.ts`, 0.2.7) does not declare `owners` yet, so a plugin
written against the typings can't set it without a cast.

## Secrets {#secrets}

**Decided (user, 2026-12-03):** a stop-gap until the mesh has a secret type; the
principle-9 secret type (own rtype, write-only, encrypted at rest) is **deferred** —
the extracted mesh repo (`~/projects/mesh`) does not have it either
([plans/mesh-secrets-handoff.md](../plans/mesh-secrets-handoff.md)).

A provider app field with `secret: true` (e.g. `clientSecret`) is written with the
`plugin_command` request `set_app_secret { projectId, provider, field, value }` (value
`''` clears). The server stores it in `plugin_apps.secrets` (migration 049, plaintext,
like the other credentials); the `plugin_app` document only carries
`hasSecret: { <field>: true }`, which tabs cannot set (`guardPluginApp`), and its
`fields` never hold a secret field. `appCredentials()` merges both for the token
endpoints: the code exchange and refresh send `client_secret` when one is stored, and
`/api/plugin-auth/start` refuses until every app field (secret ones included) is set.
Editor: `SecretField` in `PluginAccountsSection.tsx` (password input, *Save / Replace /
Remove*, never displays the value). Same guarantees as the Twitch client secret / OBS
password: write-only to the editor, server-only storage, not encrypted.

## Managing {#managing}

`manager.ts` (`PluginManager`) + `registry.ts` + `installer.ts`: registries from config
`plugins.registries` (default: the official URL, trusted); entries validated
(https URL, sha256), newest compatible version on the user's update channel
(`stable` → stable; `recent` → + recent; `experimental` → all). Commands:

| Command | Running plugin | Not running |
|---|---|---|
| install | — | download → SHA-256 check → unpack → `state.json` → **load live** → restart graphs using its node kinds |
| update | download now, swap at next start (`pending.update`) | as install |
| enable | — | load live |
| disable / uninstall | at next start (`pending`) | now |
| cancel_pending, refresh, set_registries | | |
| restart | packaged builds only: exit **42** after 500 ms | `not_packaged` |

**Restart reuses exit code 42** (the self-update code): the release start scripts
relaunch on it; with no update zip present `unzip` / `Expand-Archive` prints an error
and the loop continues. *(Claude's choice — a clean separate code needs a
`release.yml` change that could not be pushed from the cloud session; see
[plans/plugin-system.md](../plans/plugin-system.md#open-follow-ups).)*

## Registry {#registry}

`plugins/registry.json` (repo root), schema 1 — see `plugins/README.md`.

## Tests

Backend: `plugins.registry.test.ts` (phase 1), `plugins.loader.test.ts`,
`plugins.accounts.test.ts` (incl. `api_key` accounts), `plugins.manager.test.ts`,
`media.generatedAudio.test.ts` (generated audio as mesh blobs, `ctx.media`;
renamed from `media.transient.test.ts`), `plugins.fieldControls.test.ts` — fixture plugins in
`test/fixtures/plugins/` (`hello`, `broken`; both API 2 — `hello` contributes trigger
`hello_wave`, `sinkStep` step `hello_greet`, preset `hello_wave_greet`, a legacy
converter for kind `hello_wave`, the alert extension `hello_wave` (node `x_hello_wave`),
an `api_key` account provider `hello:key`, and on `hello_greet`'s `name` field a status
circle `name` and a button `hello_echo`, with a `/runs` route listing the commands run) are **built with esbuild per test**
(`test/helpers/plugins.ts`, also `zipPlugin`). Frontend: `plugins.registry.test.tsx`,
`plugins.loader.test.ts`, `plugins.accounts.test.tsx`, `plugins.window.test.tsx`,
`plugins.fieldExtras.test.tsx`,
`signal.missingKind.test.tsx`. e2e: the stack loads `hello` from a dev folder
(`e2e/fixtures/pluginFixture.ts`, registries pointed at a refusing address);
`cov-plugins.spec.ts`.

## Known gaps (observed, not decided)

- Behavior graphs using a newly installed plugin's nodes are not restarted live (Logic
  and Action graphs are).
- `ui.mjs` (custom React forms) is not loaded.
- Legacy converters of a plugin installed / enabled live only run at the next
  restart (inferred, see above).
- A plugin step's `number` input bound to a trigger's `text` drops the edge on a
  `Float` port — see [actions.md](actions.md#known-gaps-observed-not-decided).
- A remote peer sees plugin names only while a share exists; the existing Twitch /
  StreamElements accounts in the same window still use REST (pre-existing).

## Cross-references

- [actions.md](actions.md#plugin-contributions), [composites.md](composites.md#plugin-composites),
  [signal-graph.md](signal-graph.md) (node registry, unknown kinds),
  [mesh.md](mesh.md), [i18n-help.md](i18n-help.md), [updates.md](updates.md) (exit 42).
