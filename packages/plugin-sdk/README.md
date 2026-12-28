# @vspark/plugin-sdk

TypeScript typings of the [vspark](https://github.com/fennsorenn/vspark) plugin
API (`apiVersion` 2). **Types only:** vspark injects the SDK into each entry
module's default-exported factory at runtime, so plugin code imports nothing
but types from here:

```ts
import type { BackendFactory } from '@vspark/plugin-sdk';

const plugin: BackendFactory = (sdk) => {
  const { Node, SignalNode, eventIn } = sdk.signal; // the host's own classes
  // … define node classes here, then:
  return { activate(ctx) { /* ctx.nodes.register(…) */ } };
};
export default plugin;
```

Start a plugin from the `vspark_plugin_template` repository. The package
version is `0.<apiVersion>.x` (0.1.x: API 1, 0.2.x: API 2): a plugin built
against one API version needs the matching range, e.g. `^0.2.0`.

API 2 replaced Action kinds and response types with **trigger types**, **step
types** and **action presets** (`triggerTypes`, `stepTypes`, `actionPresets`
in the shared module's output), plus `legacyConverters` that turn actions
stored with a plugin's API 1 kinds into the new form.

A trigger type declares the **fields** it provides (`fields: [{ name, type }]`,
`type` one of `text`, `number`, `record`). They are the placeholders users
write step inputs with. A step type declares **inputs** (`text` or `number`).
The user fills each one in as a template (`${message}`, `Song: ${payload.song}`,
plain text) or, for a number, as an expression (`${message} - 1`). The step's
`build` gets each input already rendered in `ctx.inputs`.

Trigger types, step types and presets may set a **category** (0.2.1). The
action drawer has a tab for each category, and the action list can be grouped
by category. Use one of vspark's ids (`chat`, `stream`, `input`, `automation`,
`animation`, `avatar`, `media`, `scene`) to join that category, or your own id
for a category of your plugin, labelled by the `categories.<id>` key in your
locales. Without a category, a type goes into one category named after the
plugin.

A composite (overlay) setting with `control: 'template'` (0.2.1) lets the user
pick one of several looks or edit the code. Its `presets` list
`{ id, template, css }`, `links` name the template field, then the CSS field
(`config.template`, `config.css` on a feed layer). The select shows the preset
whose code matches (CSS custom-property values are ignored, so the other look
settings don't turn it into "Custom"), and switching presets keeps those
values. Label each preset with `option.<key>.<id>` in your locales.

### Looks and themes for your widgets

Each preset of a `template` setting is a built-in **look** of your widget
type (the look kind is the type id, e.g. `spotify_now_playing`), and each
setting with a `cssVar` link is one of the look's values. So that themes fit
your widgets:

- Give `cssVar` links a `themeVar` (0.2.5) — a colour slot (`backdrop`,
  `surface`, `row`, `frame`, `frame-text`, `line`, `text`, `muted`,
  `accent`, `accent-text`, `track`; vspark 0.23) or `font`, `radius`,
  `shadow`, `gap`, `padding` — and the value follows the user's theme in
  your built-in looks, and its colour set (also one that follows a
  picture).
- Declare every `--…` property your settings link in every preset's CSS, so
  the settings keep working after the user switches looks.
- A theme can ship its own looks for your type (kind = your type id). They
  declare the same `--…` properties as values; the values' names come from
  your settings' labels. Without your plugin those looks stay in the theme,
  marked "plugin not installed".
- A theme can also name a default look and a default **frame** per widget
  type (vspark 0.23); the frame is drawn around your widget's feed layer. A
  preset whose background can be turned off (e.g. a `background` colour
  setting) sits well inside a frame.
- A preset's template can use the host's time helpers: `<${Progress}
  state=${…} className="bar" />` (a bar from `{ startedAt, durationMs,
  isPlaying, progressMs }`) and `<${Countdown} state=${…} />`. Given a
  function child (vspark 0.23), either calls it with the position four times
  a second — `${(p) => html`…`}` with `p.fraction`, `p.elapsed`,
  `p.remaining` and the same in ms — so a look can draw any progress display.
  Publish the state when it changes, never every second.
- Give your type `states` (vspark 0.23) so the user's **Visibility**
  setting works for every look of it, a theme's included:
  `states: { idle: (f) => !f.song?.isPlaying, changed: (now, before) =>
  now.song?.title !== before.song?.title }`. The host fades the whole
  element, frame included, to the user's levels for idle, normal and "just
  changed", and sets `data-idle` / `data-changed` on it. Use it instead of
  fading your own root (which can't reach the frame). A look can say it
  differently with `<${State} idle=${…} changed=${…} />`; `State` is not
  defined on older hosts, so guard it there with
  `${typeof State === 'function' && html`<${State} … />`}`.
- Give your type `picture` (vspark 0.23) — `picture: (f) =>
  f.song?.coverUrl` — and a colour set that follows "the element's
  picture" takes its colours on your elements. Your looks need nothing for
  it beyond `themeVar`s. The picture's server has to allow cross-origin
  reads.
- Offer `pictureSources` (SDK 0.2.5, vspark 0.23) for pictures that matter
  project-wide — `{ id: 'myplugin_song', name: 'pictureSource.song',
  picture: (f) => f.song?.coverUrl }` (`name` is a key in your locale
  files) — and a dynamic colour set can follow it: a whole scene, frames
  included, takes the song's colours, with no widget of yours needed.
- `<${ImageColors} src=${…} className="…">…<//>` (vspark 0.23) gives a look
  the colours of an image — e.g. your cover art — as `--img-background`,
  `--img-accent`, `--img-text` and `--img-accent-text` on its box (or, with a
  function child, as `c.background` etc.). The image's server has to allow
  cross-origin reads. Undefined on older hosts: guard with `typeof
  ImageColors === 'function'`.

A composite type's `demo(live)` (0.2.1) returns sample feed fields; the
settings then get a "Demo data" switch that shows them in the editor preview
(never in the stream output), laid over the live fields — return only the
fields events would bring, and keep the user's own ones from `live`.

**0.2.2** (vspark 0.17.0 — gate with `"vspark": ">=0.17.0"` in `plugin.json`):

- `ctx.media.play(projectId, { data, mime, volume })` plays generated audio
  (wav, mp3, …) once in the project's viewer tabs and returns a cue id;
  `ctx.media.stop(projectId, cueId)` stops it. Sounds still playing stop when
  the plugin is disposed.
- `ctx.dataDir` — the plugin's own data folder, kept across versions, for
  downloads, caches and models.
- `api_key` account providers (`auth: { kind: 'api_key', fields }`): accounts
  made of typed-in values (base URL, API key, …) instead of an OAuth sign-in.
  The Accounts window shows a form for them; `verify(values)` checks them;
  read them with `ctx.accounts.credentials(accountId)`. Node cards
  (`accountProvider` on the node) and composite `account` settings
  (`provider`) list a provider's accounts and link to the Accounts window
  when there are none yet.
- `compositeExtensions` in the shared module's output: a section on an
  existing composite type (the built-in alert), with an on/off switch and its
  own settings; `sdk.composites` has the helpers to write its graph nodes.
  The alert's `show_sequencer` lets an extension delay the alert until it is
  ready and decide what happens when it runs longer (see
  `CompositeExtensionDef`).
- `sdk.text.render(template, values)` (backend) renders a `${name}` template
  as Format Text does.

**0.2.3** (vspark 0.18.0 — gate with `"vspark": ">=0.18.0"`, or check that
`ctx.status` / `ctx.commands` exist):

- Field controls: a form field (Action step `form`) or composite setting may
  have a `status` and `buttons` (`FieldExtras`). `status(read)` names a
  status the backend publishes with `ctx.status.set(id, { state, progress?,
  action?, message? })`; the editor shows it as a small circle beside the
  field (download arrow, filling ring, check, red mark), and clicking runs
  its `action`. A button `{ id, icon, label }` runs the command registered
  with `ctx.commands.handle(id, (values, { projectId, locale }) => …)` with
  the form's current values; audio it returns (`{ audio: { data, mime,
  volume } }`) plays in the clicking editor tab only, even with the editor's
  sound switched off. `{ error }` shows as a toast (an i18n key in your
  namespace, or text).

**0.2.4** (vspark 0.18.0):

- `control: 'records'` (form fields and composite settings): a list of
  entries, each an object edited with `fields` (paths relative to the entry);
  `newItem()` gives a new entry's values, `itemLabel` / `addLabel` its
  heading and add button. Inside an entry, `when`, `status` and `buttons`
  read the entry's fields, and commands get the form's values with the
  entry's on top. Older hosts cannot edit it — gate with
  `"vspark": ">=0.18.0"`.
- `escape` on a step input: characters vspark backslash-escapes in the
  placeholder values it fills in, so the step can tell the template's own
  text from what viewers sent.

**0.2.7** (vspark after 0.25.0; older hosts ignore the fields):

- `portLabels` and `settingLabels` on a node's `@SignalNode` display: plain
  names for its ports and settings on the logic canvas, by port name or
  config key — `portLabels: { minRank: 'Lowest rank' }`. A name not listed
  shows humanized (`minRank` → "Min rank"). The names are shown as given
  (English); vspark's own nodes are translated.
