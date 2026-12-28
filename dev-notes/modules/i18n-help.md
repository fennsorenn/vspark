# i18n + Help System

**Status: Implemented.**

Two linked frontend systems: an internationalisation (i18n) layer that makes all user-facing strings translatable, and a contextual help system that surfaces in-app documentation through `?` buttons, a floating window, and a full-page docs route.

## i18n infrastructure — `packages/frontend/src/i18n/`

### Bootstrap — `i18n/index.ts`

Initialises `react-i18next` with `i18next-browser-languagedetector`. Locale resources live under `i18n/locales/<lng>/<namespace>.json` and are loaded at bundle time via Vite `import.meta.glob` (eager). No explicit namespace registration is needed — dropping a new JSON file into the right directory is sufficient.

Key settings:

| Setting | Value |
|---------|-------|
| Supported languages (`SUPPORTED_LANGUAGES`) | `en`, `de` |
| Fallback language | `en` |
| Language persistence | `localStorage` key `vspark.lang` |
| Namespace discovery | `import.meta.glob('./locales/*/*.json', { eager: true })` |

Dependencies added: `i18next`, `react-i18next`, `i18next-browser-languagedetector`, `react-markdown`, `remark-gfm`, `rehype-slug`.

### Namespaces

One namespace per component area. Namespace names match the component area they cover:

`common`, `help`, `topbar`, `update`, `editor`, `home`, `sceneGraph`, `assets`, `properties`, `compose`, `signalGraph`, `clips`, `accounts`, `presets`, `media`, `assistant`, `misc`, `actions`, `composites`, `plugins`, `audio`, `connections`, `kinds`, `signalNodes`.

The `signalNodes` namespace holds the plain names of built-in logic node ports and settings (UX bundle B17): `names.<id>` shared by every kind, `outputs.<id>` for an output that reads differently than the input of that name, and per-kind `kinds.<kind>.<id>` / `kindOutputs.<kind>.<id>` where a kind means something else by the id. Resolution is in `components/editor/signal/portLabel.ts` (see [signal-graph.md](signal-graph.md)). `packages/backend/test/signal.portLabels.test.ts` fails when a built-in port or setting has no name in EN or DE, when the two files differ in keys, or when an entry names a kind or id that no longer exists — so a new node's ports need names here before the backend suite passes.

Plugin strings are **not** in these files: each plugin ships its own `locales/<lng>/*.json`, registered at runtime as namespace `plugin-<id>` (and its help pages as topics `plugin-<id>` / `plugin-<id>-<page>`) — see [plugins.md](plugins.md).

The `composites` namespace covers composite settings, tags and the Dissolve menu items (`components/editor/composites/`); its help page is `help/content/{en,de}/composites.md` (anchors `{#composites}` `{#settings}` `{#alert}` `{#chat}` `{#widgets}` — with per-widget sub-anchors `{#goal}` `{#countdown}` `{#subathon}` `{#recent}` `{#top}` `{#adbreak}`, targeted by the per-type `HelpButton` in each composite's Settings header (`TYPE_ANCHOR` in `CompositeSettings.tsx`) — `{#parts}` `{#dissolve}`, `'composites'` in `TOPIC_ORDER` after `presets`). See [composites.md](composites.md).

The `actions` namespace covers the Actions panel (left-dock tab, `components/editor/actions/`); its help page is `help/content/{en,de}/actions.md` (anchors `{#overview}` `{#add}` `{#steps}` `{#inputs}` `{#hotkey}` `{#chat_command}` `{#chat_message}` `{#chat_keyword}` `{#keyword_combo}` `{#redemption}` `{#raid}` `{#named_trigger}` `{#reply}` `{#shoutout}` `{#trigger}` `{#placeholders}` `{#patterns}` `{#cooldown}` `{#counter}` `{#account}` `{#media}` `{#behavior}` `{#value-shape}` `{#modified}` `{#reset}` `{#graph}` — the trigger anchors equal the built-in trigger type ids because the trigger card's `HelpButton` targets `anchor={type}`; `{#chat_message}` replaced `{#chat_pattern}`; `'actions'` in `TOPIC_ORDER` after `logic`). See [actions.md](actions.md).

The `audio` namespace covers the Audio tab of the Settings window (`components/editor/AudioPanel.tsx`) and the audio page; help page `help/content/{en,de}/audio.md` (anchors `{#audio}` `{#modes}` `{#device}` `{#on-air}`, `'audio'` in `TOPIC_ORDER` after `obs`). See [audio-output.md](audio-output.md).

The `plugins` namespace covers the Plugins tab of the Settings window (`components/editor/PluginsPanel.tsx`, formerly `PluginsWindow.tsx`); the plugin block in the Accounts tab uses `accounts:plugins.*`, the missing-kind note `signalGraph:missingKind.*`. Help page `help/content/{en,de}/plugins.md` (anchors `{#overview}` `{#manage}` `{#registries}` `{#accounts}` `{#missing}`, `'plugins'` in `TOPIC_ORDER` after `assistant`). See [plugins.md](plugins.md).

The `assistant` namespace covers the in-app AI Assistant window; its help page (`help/content/{en,de}/assistant.md`, anchors `{#how-to-use}` `{#setup}` `{#capabilities}` `{#attach}` `{#limits}`, `'assistant'` in `TOPIC_ORDER`) documents the agent for end users; `{#attach}` covers the 📎 attach picker (attach editor elements so "this/that" resolves to a concrete id/url). See [mcp-assistant.md](mcp-assistant.md).

The `kinds` namespace names the things the user creates or attaches, keyed by stable id so every surface shows the same name: `node.<i18nKey>` (scene node kinds, `nodeKindI18nKey(node)` in `components/editor/nodeKindDefs.ts`), `layer.<kind>` and `layerName.<kind>` (a new layer's default name), `behavior.<kind>.label|description`, `effect.<kind>.label|description`, `count.*` (pluralised multi-selection chips). Look up with the registry's English label as `defaultValue`, so a kind without a translation (a plugin's) still has a name. Built-in presets are translated the same way, by id: `presets:builtin.<id without "builtin:">.*`, with the backend's English name as fallback (`PresetLibrary.tsx`).

Text the backend creates is named by the frontend where it can be: Home sends `seedNames` (camera, key / fill light, output, camera view) with the starter scene create (`POST` scenes, `routes/scenes.ts`), and the backend falls back to English for any it lacks.

### Language switcher — `components/LanguageSwitcher.tsx`

A language `<select>` (English / Deutsch) rendered in the `Home` page header, the `DocsPage` header and the editor's Settings › General tab (`GeneralPanel.tsx`, handle `vs-settings-language`). Its tooltip stays the bilingual "Language / Sprache". The editor top bar no longer has one (UX B3, plan decision MAIN-7).

### Component usage convention

```ts
import { useTranslation } from 'react-i18next';
const { t } = useTranslation('<namespace>');
// …
<button>{t('some.key')}</button>
```

In non-React modules (helpers, utils) use the shared instance directly:

```ts
import i18n from '../../i18n';
i18n.t('<namespace>:some.key');
```

Prefer doing translation at the component layer; only translate helper strings that are genuinely shown to the user.

### What is (and isn't) translated

Translated: button labels, headings/section titles, `title=` tooltips, `placeholder=`, `aria-label`, option labels, empty-state text, `window.alert`/`window.confirm`/`window.prompt` messages.

Not translated: `console.*`, internal ids/keys, values sent to the backend, CSS, data attributes, verbatim code/JSON. Emoji glyphs stay in JSX; only the words around them are translated.

Interpolation uses double-brace syntax: `t('count', { n })` paired with `"count": "{{n}} items"` in the JSON.

### Adding a new translation namespace

1. Create `src/i18n/locales/en/<namespace>.json` and `src/i18n/locales/de/<namespace>.json` with matching key structure. Nest keys semantically (e.g. `toolbar.add`, `empty.noScenes`).
2. No registration step — the glob picks it up automatically.
3. In the component add `const { t } = useTranslation('<namespace>')`.
4. Validate both JSON files after editing: `node -e "JSON.parse(require('fs').readFileSync('<path>'))"`.

**JSON safety:** German quotation marks must use the curly pair **„ … "** (U+201E / U+201C), not straight `"` which breaks JSON parsing.

### Vocabulary

Standard EN → DE mappings to use consistently across all namespaces. Product
names (`vspark`, `VRM`, `VMC`, `Twitch`, `StreamElements`, `MediaPipe`) are kept
as-is in all locales. (The migration plan `dev-notes/plans/i18n-help-migration.md`
carried the original copy; this table is the durable source of truth.)

| English | Deutsch |
|---------|---------|
| Scene | Szene |
| Stage (the 3D tab) | Bühne |
| Compose (the 2D tab) | Komposition |
| Node | Knoten |
| Avatar | Avatar |
| Camera | Kamera |
| Light | Licht |
| Group | Gruppe |
| Behavior | Verhalten |
| Logic | Logik |
| Action (project-level workflow, Actions tab) | Aktion |
| Response (what an Action does, e.g. play a clip) | Reaktion |
| Step (one thing an Action does; trigger → steps) | Schritt |
| Chat command (Action kind) | Chat-Befehl |
| Chat pattern (Action kind) | Chat-Muster |
| Keyword (chat) | Stichwort |
| Keyword combo (Action kind) | Stichwort-Combo |
| Redemption (channel points) | Einlösung |
| Reward (channel points) | Belohnung |
| Counter | Zähler |
| Pattern (regular expression) | Muster |
| Placeholder (`${user}` in a text) | Platzhalter |
| Automation | Automatisierung |
| Compose | Compose |
| Layer | Ebene |
| Cut-out (compose layer kind) | Ausschnitt |
| Asset | Asset |
| Animation | Animation |
| Idle (animation) | Leerlauf |
| Expression | Mimik |
| Material | Material |
| Materials window | Materialien-Fenster |
| Track clip | Track-Clip |
| Keyframe | Keyframe |
| Preset | Vorlage |
| Composite (one object with its own settings) | Widget |
| Part (of a composite) | Teil |
| Dissolve (a composite) | Auflösen |
| Named trigger | Benannter Auslöser |
| Template (a widget's look: preset or custom code) | Design (*Eigenes* when custom) |
| Look (a reusable design of an element kind, themes plan) | Design (*Eigenes* when custom code) |
| Image look (properties section of an image layer) | Bilddesign |
| Theme (a project's set of looks) | Theme |
| Multiplayer (the window and its top-bar button; formerly "Connections") | Mehrspieler |

**Decided (user, 2026-12-28, UX plan decision 13):** the window that pairs and connects with other servers, and its top-bar button, are called *Multiplayer* / *Mehrspieler* everywhere (UI text and help); "Connections" is no longer a UI name for it. Code identifiers (`ConnectionsWindow`, `connections.json`, `vs-topbar-connections`, the assistant's `ui_open_window` value `connections`) keep the old name. "OBS Connections" in Settings › Accounts is a different thing and keeps its name. *Mehrspieler* is the German term decision 13 gave as its example (`dev-notes/plans/ux-layout-b-bundles.md`).

**Decided (user):** a composite is a *Widget* in German (neuter: *das Widget*, *eines Widgets*) — the term German streamers know from alert/chat widgets, chosen over the literal *Baugruppe*. The other three composite rows (Teil, Auflösen, Benannter Auslöser) were chosen by Claude on `feature/composites` and are not yet confirmed by the user.

| Account | Konto |
| Project | Projekt |
| Properties | Eigenschaften |
| Add / Remove / Delete | Hinzufügen / Entfernen / Löschen |
| Notice / toast | Meldung |
| Variable | Variable |
| Cooldown | Abklingzeit |
| Trigger (event source; also an Action's trigger) | Auslöser |
| Modified (a graph that differs from its template) | Geändert |
| Detailed / Compact (how the logic canvas draws its nodes) | Ausführlich / Kompakt |
| Reset (rebuild a graph from its template) | Zurücksetzen |
| Audio output | Tonausgabe |
| Audio page | Tonseite |
| Output window | Ausgabefenster |
| Output device | Ausgabegerät |
| Output (top-bar button: OBS state, viewer links, Add to OBS) | Ausgabe |
| On air | Auf Sendung |
| Emotion overlap (Expression Limits rule) | Emotionsüberlappung |
| Child (in the tree; *Add Child*, *Paste as child*) | Unterelement |
| Unparent | Aus Elternelement lösen |
| Shadow map size | Schattenauflösung |
| Emissive (colour / intensity / map) | Leuchten (Leuchtfarbe / Leuchtstärke / Leucht-Textur) |
| Shader modes Toon / Realistic / Advanced (MToon / PBR / APBR) | Toon / Realistisch / Erweitert |
| Blend mode | Mischmodus |
| Font weight | Schriftstärke |
| Thickness (frame) | Dicke |
| Strength (colour set) | Stärke |
| Backdrop (colour slot) | Kulisse |
| Panel (look value group) | Fläche |
| Lettering (look value group) | Beschriftung |
| None (no look) | Ohne |
| Installed (version) | Installiert |

*Schritt* (Step) was chosen by Claude on `feature/action-triggers-steps` and is not yet confirmed by the user. So was *Design* for a widget's Template setting (chosen by Claude, 2026-12-06): *Vorlage* already means Preset, so it is not used here. *Design* for a Look and *Theme* for a Theme were chosen by Claude (2026-12-16, themes plan), extending that choice; not confirmed by the user. *Bilddesign* for an image layer's look (chosen by Claude, 2026-12-17) follows the same choice.

The audio-output rows (*Tonausgabe*, *Tonseite*, *Ausgabefenster*, *Ausgabegerät*, *Auf Sendung*) were chosen by Claude on `feature/audio-output` and are not yet confirmed by the user.

*Emotionsüberlappung* (Emotion overlap) was chosen by Claude on `bugfix/expression-limits` (2026-12-13) and is not yet confirmed by the user.

The rows from *Unterelement* to *Installiert* were chosen by Claude on `bugfix/ux-a5-ui-names` (2026-12-26, UX audit findings U40, U51, U62, U95, U129, U17) and are not yet confirmed by the user. They split German words that named several things: *Stärke* (font weight, frame thickness, colour strength), *Hintergrund* (backdrop slot, panel group, background value) and *Schrift* (font, lettering) now each keep only the last meaning.

#### Tab labels

Help pages and hints name tabs by the label the UI shows in that locale
(`sceneGraph:tabs`, `assets:tabs`, `topbar:settings.tab`). In German prose write
"der Tab **Bühne**", not "der **Stage**-Tab".

| Where | English | Deutsch |
|-------|---------|---------|
| Left dock | Stage / Compose / Logic / Actions | Bühne / Komposition / Logik / Aktionen |
| Bottom dock | Create / Models / Animations / Images / Videos / Audio | Erstellen / Modelle / Animationen / Bilder / Videos / Audio |
| Bottom dock | Behaviors / Effects / Timeline / Presets / Looks | Verhalten / Effekte / Timeline / Vorlagen / Designs |
| Settings window | General / Video / Audio / Accounts / Updates / Plugins | Allgemein / Video / Audio / Konten / Updates / Plugins |

Avatar and Behaviors are not tabs of their own: they are worked on inside
Stage. The track clip editor is the **Timeline** tab, not "Clips".

When you introduce a new recurring domain term, add it here so future
translations stay consistent.

---

## Help / documentation system — `packages/frontend/src/help/`

### Overview

The help system has three surfaces that share the same content:

| Surface | Entry point | Use case |
|---------|-------------|----------|
| Tooltip | `HelpButton` hover | One-line gloss on a control |
| Floating window | `HelpWindow` | In-context reference without leaving the editor |
| Full-page docs | `DocsPage` at `/docs` / `/docs/:topic` | Popped-out or linked directly |

### HelpButton — `help/HelpButton.tsx`

Inline `?` affordance. Props:

| Prop | Type | Purpose |
|------|------|---------|
| `topic` | `string` | Doc topic to open (`overview`, `avatar`, `scene`, `behaviors`, `logic`) |
| `anchor` | `string` | Heading id to scroll to within that topic |
| `tip` | `string` | Text shown in the hover tooltip |

On hover, renders a portaled tooltip. On click, calls `helpStore.openHelp(topic, anchor)` to open the floating window at the right section. `HelpButton` is placed next to section headers and non-obvious controls across: TopBar, SceneGraph, AssetManager, PropertiesPanel, Compose, Logic/signal palette, clips, accounts, presets, and media panels.

### HelpWindow — `help/HelpWindow.tsx`

Floating, draggable window mounted once in `pages/Editor.tsx`, on the shared `components/FloatingWindow.tsx` shell (see [frontend.md § Shared UI helpers](frontend.md#shared-ui-helpers)). Driven by `helpStore`. Has a pop-out button that navigates to `/docs/:topic#anchor` in a new tab/window, a resize grip and a close button; its place and size are remembered across closing (`lib/windowPlaces.ts`). Escape closes it as the topmost overlay (`escape="global"`). It has no `?` of its own (plan D68).

### helpStore — `help/helpStore.ts`

Zustand store with a minimal surface:

```ts
{ open: boolean, topic: string, anchor: string }
openHelp(topic, anchor)
goTo(topic, anchor)       // changes topic/anchor while window is already open
closeHelp()
```

### DocViewer — `help/DocViewer.tsx`

Shared markdown renderer used by both `HelpWindow` and `DocsPage`. Renders with `react-markdown` + `remark-gfm` + `rehype-slug` + the custom `rehypeHeadingIds` plugin. Features:

- Topic navigation sidebar listing all available topics (ordered by `TOPIC_ORDER` from `docs.ts`).
- Scoped dark-mode CSS styling.
- Scrolls to the requested anchor on topic/anchor change.
- Intercepts `topic:<name>` links (navigate to another topic) and `#<anchor>` links (scroll within current topic) without a full page navigation.

### rehypeHeadingIds — `help/rehypeHeadingIds.ts`

Custom rehype plugin. Converts a `{#id}` marker at the end of a heading into that heading's HTML `id` attribute. This keeps anchor links stable across locales even when the heading text is translated — the anchor is always the explicit `{#id}` value, never the auto-derived slug from the heading text.

### Content — `help/content/<lng>/<topic>.md`

Markdown files for each topic in each supported language. Current topics (25, `en` + `de` in lockstep): `actions`, `assets`, `assistant`, `audio`, `avatar`, `behaviors`, `camera`, `camera-effects`, `compose`, `composites`, `lighting`, `live2d`, `logic`, `materials`, `multiplayer`, `obs`, `overview`, `particles`, `plugins`, `presets`, `props`, `scene`, `streaming`, `track-clips`, `transform`. Each contains `{#anchor}` markers on section headings that serve as deep-link targets.

Available anchors per topic:

| Topic | Anchors |
|-------|---------|
| `overview` | `overview`, `pieces`, `first-session`, `editor-audio`, `server` (the top bar's server status), `language`, `remembered`, `rename`, `active`, `export-import`, `colours` (the colour picker, `ColorPicker.tsx`), `keyboard` ("Keyboard and mouse", the top-bar help menu's target), `settings`, `updates` |
| `avatar` | `avatar`, `loading`, `settings` (the avatar's Properties sections), `animation`, `tracking` (the Tracking section intro), `motion-filter`, `tracking-mix`, `tracking-mix-order`, `base-animation`, `expressions`, `materials`, `calibration`, `twist` |
| `scene` | `nodes`, `hierarchy`, `cameras`, `lights`, `compose` |
| `behaviors` | `behaviors`, `graph`, `vmc`, `ifacialmocap`, `ifacialmocap-firewall`, `eye-range`, `tracking`, `arm-solve`, `learned`, `lipsync`, `breathing`, `stylized`, `expression-limits`, `devices`, `media-button`, `api` |
| `logic` | `automations`, `nodes`, `events`, `triggers`, `hotkeys`, `conditions`, `variables`, `combos`, `custom-triggers`, `spawn-clip`, `colour-lights`, `graph-header`, `node-cards`, `node-inspector` (the node inspector in Properties), `compact` (the Detailed / Compact switch), `live-values` (the Properties panels' Live marker) |
| `lighting` | `lighting`, `type`, `color`, `intensity`, `shadows`, `work-light` (default light + work-light toggle) |
| `materials` | `materials`, `window` (the Materials window), `mode`, `basecolor`, `metalrough`, `emissive`, `advanced`, `env` |
| `actions` | `overview`, `add`, `steps`, `inputs`, `hotkey`, `chat_command`, `chat_message`, `chat_keyword`, `keyword_combo`, `redemption`, `named_trigger`, `reply`, `trigger`, `placeholders`, `patterns`, `cooldown`, `counter`, `account`, `media`, `behavior`, `value-shape`, `modified`, `reset`, `graph` |
| `audio` | `audio`, `modes`, `device`, `on-air` |

### docs.ts — `help/docs.ts`

Loads markdown at build time via `import.meta.glob('./content/*/*.md', { query: '?raw' })`. Exports:

- `getDocMarkdown(topic, lng)` — returns the markdown string for a topic/locale pair, falling back to `en` if the requested locale has no file.
- `listDocTopics(lng)` — returns available topics for a locale in `TOPIC_ORDER` sequence.
- `deriveTitle(markdown)` — extracts the first H1 as the display title.

### DocsPage — `pages/DocsPage.tsx`

Full-page route at `/docs` and `/docs/:topic`. Reads the anchor from `window.location.hash`. This is the pop-out target for the floating `HelpWindow`'s pop-out button.

---

## How to add a new help doc page

1. Create `src/help/content/en/<topic>.md` (and `de/<topic>.md` for German).
2. Add `{#anchor-id}` markers to section headings in both files.
3. Add the topic to `TOPIC_ORDER` in `docs.ts` so it appears in the nav.
4. `listDocTopics` and `getDocMarkdown` pick it up automatically — no other registration needed.
5. Point `HelpButton` instances at the new `topic` + `anchor` values.

## Cross-locale anchor convention

Anchors are declared with `{#id}` inline markers, not derived from heading text. This means:

- The German heading can be freely translated.
- All `HelpButton topic=… anchor=…` references work in every locale without change.
- When adding a new section, choose the anchor id in English (or a language-neutral slug) and use it consistently in all locale files.

Do not rely on `rehype-slug`'s automatic heading id (the heading text lowercased/slugified) for anything that a `HelpButton` links to — those ids change if the heading is retranslated. Only the explicit `{#id}` markers are stable.

---

## Keeping i18n + help in sync with the app

These two systems only stay useful if they're updated *alongside* the features
they describe. Treat the following as part of "done" for any frontend change:

- **New or changed UI text** → never hardcode. Add a key to the relevant
  namespace in **both** `en` and `de` locale files, validate the JSON, and use
  `t(...)`. See [the usage convention](#component-usage-convention).
- **New feature, concept, or panel** → add or extend the relevant
  `help/content/{en,de}/<topic>.md` page (with `{#anchor}` sections) and drop a
  `HelpButton` next to the new control pointing at it. A feature shipped without
  a hint or doc section is incomplete for non-technical users — the whole point
  of this system.
- **Renamed/removed concept** → update the doc prose, the affected
  `HelpButton topic/anchor` references, and the [vocabulary table](#vocabulary)
  if it's a recurring term. Removing a `{#anchor}` silently breaks every
  `HelpButton` that targeted it, so grep for the anchor before deleting it.
- **New recurring domain term** → add it to the vocabulary table above.

`packages/frontend/test/i18n.keysResolve.test.ts` (part of `pnpm test`) fails
when a literal `t('…')` key is missing from EN or DE — something EN/DE
parity alone cannot catch, since both can lack the same key. Keys built at run
time (`` t(`kind.${k}`) ``) are outside its reach; check those by hand.

When a task touches the UI, spawn the `doc-updater` agent (per the root
`CLAUDE.md`) with enough context to refresh both this module doc and the help
content. The agent maintains docs; it does not write the German translations or
place `HelpButton`s — do those as part of the implementing change.
