# Themes and looks

Status: all phases of [../plans/themes.md](../plans/themes.md) **implemented** (in `dev`):
look model + frame looks (1), Looks dock + editor (2), frames on elements (3), widgets
refer to looks (4), variables found in custom code (5), theme files (6), text looks (7).

A **look** is a reusable design for one kind of element (frames, and since phase 4
widgets: one look kind per composite type with a Template setting). A
**theme** is a project-wide, ordered set of looks plus theme variables and per-slot
defaults. Elements *refer* to a look and may set their own values.

## Decisions (user, 2026-12-16)

**Decided** — reversing these needs the user's agreement:

- Themes are project-wide (stored in the project, travel with the archive); reuse
  across projects is export / import.
- The theme list order is the order of looks in every picker and decides defaults
  (topmost theme that names one wins). The mesh keeps the order of themes and of a
  theme's looks ([mesh.md](mesh.md#sibling-order)); `moveTheme(id, index)` in
  `mesh/looks.ts` moves a theme, and shared helpers expect lists in order.
- Elements refer to a look; editing an element's code detaches it into Custom.
- Values are set on three levels: theme → look → element. A look variable follows a
  theme variable only through an explicit reference (`ref`), never by name.
- A theme's look reads its **own** theme; built-in looks read the **topmost theme
  that defines** the variable (so reordering themes can restyle placed elements).
- Every value shows a source icon; clicking it resets the value, only on the level
  being edited.
- Removing a theme / look that elements use: the user picks keep-as-custom, switch to
  the next default, or cancel.
- Frames on elements are part of the element, drawn inside its box; the default frame
  is configurable per element kind. Frames-as-slots is deferred.
- Theme files are a zip with a json inside (`theme.json` + `files/`), like the
  `.vspark` project archive — because looks may need assets.

## Choices made by Claude (inferred, not user decisions)

These were decided by the implementing session without asking; they can be revisited
freely:

- Widget looks keep the existing CSS variable names (`--chat-font`, `--w-accent`, …)
  with explicit theme references, rather than renaming them to the shared vocabulary.
- The extra text + panel values (`WIDGET_EXTRA_VARS` / `WIDGET_EXTRA_CSS`) are added
  to the look only, so a preset's code still matches old widgets.
- Plugin widgets placed before phase 4 stay on the legacy Template UI (not converted).
- Text looks (phase 7): the element's existing `fontFamily` / `color` / `weight`
  fields are its values of the look's `font` / `color` / `weight` (no migration;
  an alert's caption settings keep writing those fields). Text size, alignment and
  HTML stay layer settings, not look values.
- Placing a composite whose payload has text layers (an alert's caption) gives them
  the theme's default text look and drops their preset font / colour / weight, so the
  theme's style shows. Only when a theme names a text default.
- 3D text draws a subset: rich (canvas) text draws font, weight, spacing, case,
  outline, shadow and background; troika text draws colour plus outline (or, without
  one, the shadow as an offset outline). Lengths are CSS px; troika maps them at a
  48 px reference size.
- Theme presets live inside the theme mesh doc (`Theme.presets`) to stay mesh-native.
  Risk: large payloads when presets embed base64 files.

Still to confirm with the user (Claude's interpretation): "right drawer" = the
right-hand Properties panel, which is where the look/theme editor is shown today.

## Model — `@vspark/shared/looks` (`packages/shared/src/looks.ts`)

- `VarDecl` — one variable: `type` (`color | length | number | font | text | enum |
  toggle | image`), `label?`, `order?`, `default?`, `ref?` (theme variable key),
  `value?` (the look's own value), `options` / `alpha` / `min` / `max` / `step`,
  `group?`. `VarDecls` is keyed by variable key; a removed key is stored as `null`
  (mesh documents cannot drop a key).
- `Look` — `{ id, kind, name, template, css, vars,
  sourceId? }`. `sourceId` identifies the look across theme file imports.
  A look's parent is its theme: `themeIdOf(look)` (null = built-in). In the editor,
  `createLook(themeId, look)` and `moveLook(id, themeId)` (`mesh/looks.ts`).
- `Theme` — `{ id, name, sourceId, version, own, vars, defaults,
  presets }`. `presets`: theme presets (preset id → preset, `null` = removed).
  `own` marks the project's own theme ("Save as look" target). `defaults`: slot key →
  look id; `null` = none; `''` / absent = no say, next theme decides.
- `LookRef` — on an element: `{ id (null = Custom), vars?, decls? }` (`decls`: Custom
  only, the element's own variables).
- `ElementFrame` — a `LookRef` plus `template?` / `css?` for a Custom frame; stored at
  `config.frame` on frame-capable layers, `null` = no frame.

### Resolution

`resolveLookVars(look, ownValues, themes, { name })` returns one `ResolvedVar` per
variable, in `order`: element value → look `decl.value` → theme (via `decl.ref`: own
theme for a theme look, topmost defining theme for a built-in; skipped if the types are
not `compatible`) → `decl.default` → fallback. It also returns the `bound` value and
source (what the value would be without the element's own) for tooltips and reset.
`{name}` in text values becomes the element's name.

`lookRootProps(resolved, assetUrl)` turns that into the root's custom properties
(`--<key>`), `data-<key>` attributes for toggles, and the template's `vars` (images as
URLs). Other helpers: `findLook` (project looks, then built-ins),
`defaultLookFor(slot, themes, fallback)`, `looksForPicker(kind, looks, themes)`.

### Built-in looks and slots

- `BUILTIN_FRAME_LOOKS` (`FRAME_LOOK_IDS`: `builtin:frame.solid | dashed | double |
  glow | gradient | image`), collected in `BUILTIN_LOOKS`. In code, not stored.
- `ELEMENT_FRAME_KINDS` = `image, video, camera_view, browser, feed, cutout`; `canHaveFrame`.
  (`cutout` added 2026-12-16 — its slot is `cutout_frame`; see
  [compose.md](compose.md#cut-out-layer). Since 2026-12-20 a framed cut-out's
  hole is the frame's measured inside, and the boxes behind that inside get
  `background: transparent !important` via `data-cutout-behind`.)
- `DEFAULT_SLOTS` — the keys a theme can name a default for: `frame` (frame layers),
  `text`, `image`, `<kind>_frame` per frame-capable kind (`frameSlotKey`), and per
  registered widget type `<type>` plus `<type>_frame` (see
  [Widget default frames](#widget-default-frames-and-plugin-widget-looks)). `defaultFrameFor(kind,
  themes)` gives a new element's frame (none when no theme names one).
- `LOOK_KINDS` — kinds a theme can hold (the dock's "+ Look"); starts as `['frame']`,
  widget kinds join when their composite type is registered.
- Legacy frames: `legacyFrameLook` / `frameConfigWithLook` convert the pre-look frame
  config (`mode` / `style` / `color` / …) into `config.look` (+ own `css` for old custom
  declarations). Used by migration 060 and when an old-shape config arrives (old
  preset, REST-created layer).

## Widget looks (phase 4)

A composite type whose settings include a `control: 'template'` setting gets built-in
looks generated from that setting's `TemplatePreset`s (still declared in
`compositeLooks.ts` / by plugins, see [composites.md](composites.md#built-in-widget-looks-packagessharedsrccompositelooksts)).

- `registerWidgetLooks(def)` / `unregisterWidgetLooks(type)` — look id
  `builtin:<type>.<presetId>`, `kind` = the composite type. The code is the preset's
  code without the variable declarations; each look setting's CSS variable becomes a
  `VarDecl`. Plugin types register / unregister through `onCompositeTypeChange` in
  `composites.ts` (a listener, so `composites.ts` does not import `looks.ts` — that
  would be a cycle).
- `widgetLookSite(def)` — where a widget keeps its template / css / look: the
  template setting's `<prefix>.look`, i.e. `config.look` on a 2D feed layer,
  `components.feed.look` on a 3D feed scene node.
- `WIDGET_THEME_VARS` — maps the built-in CSS variable names (`--chat-font`,
  `--w-accent`, …) to the shared theme vocabulary (`font`, `text`, `accent`,
  `surface`, `track`, `radius`, `shadow`, `gap`, `padding`) as `ref`s. Plugins name
  theirs with `SettingLink.themeVar` (plugin SDK 0.2.5).
- `WIDGET_EXTRA_VARS` / `WIDGET_EXTRA_CSS` — text + panel values added to every
  built-in widget look; their defaults change nothing visually.
- Conversion of old widgets (code copied into the part): `widgetLookFromCode` /
  `convertWidgetPart`. Used by migration `061_widget_looks` (built-in widget parts),
  `presets/deserialize.ts` `convertLegacyWidgets` (presets on instantiate).
  `plugins/context.ts` `isReferenced` reads a look's template too.
- Frontend: `WidgetLookSection.tsx`; `CompositeSettings.tsx` hides the look-value
  settings in look mode (the look's vars replace them); `useLookCode` in `LookView`;
  the Viewport `FeedCanvasNode` renders 3D widgets through the look;
  `withThemeDefaults` (`@vspark/shared/placement`, applied by the backend on
  `POST /api/presets/instantiate` with `place: true` since `1c8a50db`; see
  [composites.md](composites.md#placement-defaults)) applies theme defaults on
  placement only (not on paste / duplicate). `LookVarsEditor` groups are foldable.
- Look values editor (`LookVarsEditor.tsx`): a value not set on the level being
  edited (element / look / theme) is drawn paler (label `#777`, control at opacity
  0.5); on the look level the look's fallback (`source === 'default'`) counts as its
  own and is not paler. The user asked (2026-12-20) for inherited fields to be "a bit
  paler"; the exact styling is Claude's choice. Values are reordered so each group's
  values are contiguous (groups in order of their first value), so a group header is
  not repeated when a look interleaves groups. Help `looks.md` `{#sources}` (en/de)
  mentions the paler values. Test: `frontend/test/lookVarsEditor.test.tsx`.

## Widget default frames and plugin-widget looks

Status: **implemented** on branch `feature/widget-default-frames` (2026-12-20/21),
merged into `dev` at `70c64b24`.

- **Widget slots are generated at registration.** `DEFAULT_SLOTS` entries carry an
  optional `widget` (the widget type the slot belongs to). `registerWidgetLooks(def)`
  adds, per widget type, the look slot `<type>` and — only when
  `widgetTakesFrame(def)` — the frame slot `frameSlotKey(type)` = `<type>_frame`
  (`lookKind: 'frame'`). `widgetTakesFrame` is true when the widget's look site part
  is a `compose_layer`; 3D widgets (look on a scene node) get no frame slot.
  `unregisterWidgetLooks(type)` removes every slot whose `widget` is that type. A
  type without template presets registers no looks and so no slots.
- **Default frame per widget type.** **Decided:** by the user (2026-12-20) —
  themes name a default frame per widget type. `defaultWidgetFrameFor(type, themes)`
  gives the topmost theme's `<type>_frame`, else `null`. Widgets do not fall back to
  `feed_frame`; that slot stays for plain feed layers created from the Feed tile.
  `withThemeDefaults` (`@vspark/shared/placement`; on a fresh placement — the Create
  palette or the assistant's `instantiate_preset` of a library preset — applied by
  the backend)
  sets `config.frame` on the widget's panel layer from it, unless the preset already
  framed that layer, next to setting the default look.
- **Known limit:** a default slot names only a look id (`{ id, vars: {} }`), no
  values, so a widget framed by default shows the frame look's default title.
- **Theme panel "Defaults for new elements"** — `components/looks/ThemeDefaults.tsx`,
  rendered by `LookEditorPanel`. **Decided:** by the user (2026-12-20) — table by
  section. Sections: Layers (`frame` / `text` / `image` slots), Frames on elements
  (one row per `ELEMENT_FRAME_KINDS` kind), Widgets as a grid with Look and Frame
  columns (a "—" in the Frame column for widgets without a frame slot), and plugin widgets under
  "Widgets: <plugin name>" — grouped by `COMPOSITE_TYPES[type].plugin`, the name from
  `pluginForKind` over the mesh `plugin` collection. Built-in widgets come first.
- **Looks for a plugin that is not installed.** `useKindLabel` (`LookPicker.tsx`)
  labels a look kind nobody registered as "<plugin>: <name> (plugin not installed)"
  (i18n `looks` `kind.missingPlugin`, en/de). Theme import does not filter looks by
  kind, so a theme keeps such looks until the plugin is back.
- **Plugin authors:** `packages/plugin-sdk/README.md` section "Looks and themes for
  your widgets" — link look values to theme values with `SettingLink.themeVar`,
  declare all CSS variables in every preset, themes can ship looks per widget type,
  and a theme can name a default look and frame per type.
- The Spotify plugin's look values are linked via `themeVar` (user decision
  2026-12-20); that change lives in the `vspark_spotify` repo (branch
  `feature/theme-values`, waiting on plugin SDK 0.2.5 being published).

## Look frames, element visibility and looks library

Status: looks library and look frames **implemented** on branch
`feature/look-frames-idle-previews` (2026-12-21); element Visibility **implemented**
on `feature/element-visibility` (2026-12-21, commit 9f1f57c5), branched from it.
Merged into `dev` at `2c87dc3f` and `12af3b80`.

Decisions (user, 2026-12-21):

- **Decided:** **visibility belongs to the element, not the look.** The element
  (layer) has a Visibility setting — Idle, Normal and "Just changed" levels, with
  fade-in / fade-out times — applied to the whole element box including its frame
  ([compose.md](compose.md#element-visibility-and-layer-list)). This replaces
  per-look paused opacity, which was behaviour rather than look. (It also replaces
  the idle-only element setting first built on `feature/look-frames-idle-previews`,
  never released.)
- **Decided:** what counts as idle / a change comes from the widget type
  ([composites.md](composites.md#widget-states)); a look can override it with the
  `State` template helper (`idle`, `changed` props —
  [data-channels.md](data-channels.md#element-state-helper)). The box carries
  `data-idle` / `data-changed` so frame looks may style it.
- **Decided:** **looks library layout.** Collapsible sections per kind / widget
  (plugin widgets grouped by plugin); looks shown as cards with a scaled preview of a
  sample element wearing the look. Previews are lazy: only visible cards render, and
  their animations are paused.
- **Decided:** **a look can name a frame.** A look either names a frame (frame look +
  values) or explicitly no frame. Frame pickers (on elements and on theme default
  slots) get a "From look" option, resolved at render time, so switching the
  element's look switches its frame; a frame picked by hand stays. A frame that cannot
  be found falls back to none. Within a theme, the reference uses the theme-file
  source id.

### Look frames (as built)

- **Model** (`@vspark/shared/looks`): `Look.frame?: LookFrame | null`,
  `LookFrame = { look: string | null; vars?: Record<string, VarValue> }`. Absent /
  `null` = the look has no preference; `{ look: null }` = the look is meant to have
  no frame. Stored in `looks.frame` (JSON TEXT, migration `064_look_frames`).
- **Element side:** `ElementFrame.fromLook?: boolean` (with `id: null`) = follow the
  element's look — `config.look`, the content look of feed / widget / image layers.
- **Shared helpers:** `FROM_LOOK` (`'@look'`, the value a default slot holds for
  "From look"), `fromLookFrame()`, `findFrameLook` (by id, else by `sourceId`, same
  theme first), `lookFrameOf` (the frame look with the content look's values set as
  declaration `value`, so they show as the look's own, paler values),
  `resolveElementFrame`.
- **Frontend:** `components/editor/elementFrame.ts` — `contentLookOf`,
  `drawnElementFrame`, `shownElementFrame` (the `fromLook` choice flattened to the
  concrete frame; used when switching away from "From look" or saving as a look).
  `LookView` / `useEffectiveLook` take a `lookOverride` look.
- **Pickers:** `LookPicker` has a `fromLook` option labelled "{{frame}} (from look)"
  (`useFromLookLabel`). Used in the element frame section, the layer tree context menu
  Frame ▸, and the theme default frame slots (there the label uses the frame named by
  the slot's default content look).
- **Look editor:** `LookFrameEditor` in `LookEditorPanel.tsx` — "Frame" section:
  No preference / None / a frame look plus that frame's values (written to
  `frame.vars.<k>`).
- **Theme files** carry `frame` with the source id; `planThemeImport` maps it to the
  new id in a second pass; an update writes removed values as `null`.
  `duplicateLook` / `saveAsLook` copy `frame`.
- **Default for new elements** (choice made by Claude, flagged to the user, not a user
  decision): when no theme names a default frame, new framed elements and widgets
  start with "From look" (previously no frame). That resolves to no frame unless the
  look names one.

### Looks dock (as built)

- `components/looks/LookCard.tsx` — `LookPreview`: a fixed 560×315 stage scaled to
  168 px wide, rendered lazily (IntersectionObserver). It stays still until hovered:
  `FeedClockContext` (from `lib/feedTemplate.tsx`) stops `Countdown` / `Progress`
  ticking, and CSS animations are paused. Widget previews use `def.demo({})` and the
  look's named frame.
- `LooksLibrary.tsx` — `KindSection` is foldable; folded state in localStorage
  `vspark.looksDock.collapsed`. `sortKinds` order: frame / text / image, built-in
  widgets by name, plugin widgets by plugin, unregistered kinds last. Plugin widgets
  are labelled "<plugin> · <widget>".
- Help: `looks.md` `#editing` (Frame), `#idle` (rewritten on `feature/element-visibility`
  to cover `changed` too), `#dock` (en + de).

## Image colours in looks

Status: **implemented** on branch `feature/image-colors` (2026-12-21, branched from
`feature/element-visibility`), merged into `dev` at `d9ec49e7`.

- **Decided** (user, 2026-12-21): album colours are a **general vspark look helper for
  any image** ("option 2"), not computed in the Spotify plugin's backend.
- The `ImageColors` template helper computes `background`, `accent`, `text`,
  `accentText` and `dark` from an image URL in the browser and exposes them as
  `--img-background`, `--img-accent`, `--img-text`, `--img-accent-text` (+ `data-dark`)
  on its wrapper, or to a function child. Algorithm, CORS behaviour and API:
  [data-channels.md](data-channels.md#imagecolors-helper).
- The helper has no fallback of its own: when there are no colours (no image,
  CORS-blocked, first image still loading) the variables are unset and the look's CSS
  fallback applies, e.g. `var(--img-background, var(--card))`.
- No built-in looks or theme variables use the `--img-*` variables. The only users so far
  are three looks in the user's local Kiraya Fern theme 1.10.0 (not
  committed), which add an "Album colours" toggle and pass
  `src=${vars.album ? cover : null}`.
- Related work in the Spotify plugin (separate repo): the now-playing field carries the
  Spotify Code bar levels, so a look can draw the scannable code as a progress bar — see
  [composites.md](composites.md#plugin-sdk-and-first-user).
- Still open: whether built-in looks or themes should adopt image colours (no decision).

## Derived colours and colour sources (planned / WIP)

Status: on branch `feature/colour-sources` (2026-12-21, branched from
`feature/image-colors`), merged into `dev` at `9019a6cd`. Steps 1–4 are **implemented** on the branch:
step 1 [derived colours](#derived-colours-step-1-as-built), step 2
[colour slots](#colour-slots-step-2-as-built), step 3
[sampling schemes](#sampling-schemes-step-3-as-built), step 4
[colour sources](#colour-sources-step-4-as-built). Still open: e2e for the step 2–4
controls (being run next). Plan:
[plans/colour-sources.md](../plans/colour-sources.md). (The heading keeps "planned / WIP"
so existing links to this anchor stay valid.)

- **Derived colours** (step 1, implemented): theme, look and element values can be CSS
  colour formulas (relative colours, `color-mix()`, `contrast-color()`, `var()`, and the
  non-CSS `readable()`), computed by `resolveLookVars` into a plain hex colour.
- **Colour slots** (step 2, implemented): a shared set of colour slots for all themes,
  with default formulas for the derived ones.
- **Sampling schemes** (step 3, implemented): turn a picture into a full slot set per
  scheme (two colours, monochrome, high contrast, vibrant, soft); schemes, targets and
  snapping live in `packages/shared/src/colorSchemes.ts` (the plan had named the
  frontend picture sampler `lib/imageColors.ts`, which now only loads and caches).
- **Colour sources** (step 4, implemented): a source (a widget's picture now, e.g. the
  Spotify cover; screen capture later) recolours the theme for one element or the whole
  project, frames included.

Decisions (copied from the plan's constraints):

- **Decided** (user, 2026-12-21): recolouring overrides the theme values a look follows
  (by `ref`); looks need no changes. Colours a look hardcodes stay.
- **Decided** (user, 2026-12-21): frames take the picked colours too; the base set of
  colour slots is large enough to colour a frame fully.
- **Decided** (user, 2026-12-21): every element can use it; there is also a project-wide
  switch so the whole theme follows a colour source. Sources are open-ended: a widget's
  picture now (Spotify cover), screen capture later.
- **Decided** (user, 2026-12-21): derived colours — theme, look and element values can be
  formulas of other values, written in CSS syntax (relative colours
  `oklch(from var(--accent) calc(l - 0.1) c h)`, `color-mix()`, `contrast-color()`),
  computed by vspark itself (not left to the browser). A formula can live in its own
  value or directly in a setting.
- **Decided** (user, 2026-12-21): sampling — from a few base colours, the targets for the
  other slots come from lightness (etc.) adjustments; each target snaps to a close colour
  actually in the picture, else stays the target. Several schemes to pick from
  (monochrome, two colours, high contrast, …).
- **Decided** (user, 2026-12-16): a look follows a theme value only through an explicit
  `ref`, never by name. So `var(--x)` in a theme value means that theme's `x`; in a look
  or element value it means the look's own `x`.

### Colour sets (planned)

Status: phases 1–3 of the plan **implemented** on `feature/colour-sets` (2026-12-21,
branched from `feature/colour-sources`), merged into `dev` at `e8bf87b1`: shared model (commit f5dcaeb0),
storage (45b3f8e0, migration 066), frontend (c2b53a25..1fe0904b, see
[as built](#colour-sets--frontend-phase-3-as-built)). Three set modes and project-wide
picture sources from plugins **implemented** (2026-12-22, commit ada05583, see
[as built](#dynamic-sets-and-plugin-picture-sources-as-built)). Backend picture decoding
**implemented** on `feature/backend-picture-colours` (2026-12-22, commit `dc91d2ce`); lights
get set colours through a graph node (implemented, commit `e96d31b5`), not as set consumers
on 3D nodes — see [Colour sets on the backend](#colour-sets-on-the-backend-wip). Still planned: the Kiraya
theme update (the user's local, uncommitted theme).
Plan: [plans/colour-sets.md](../plans/colour-sets.md).
(The heading keeps "planned" because other docs link to its anchor.) The colour sets
replace the step 4 colour sources: `look_settings` (dropped by migration 067),
`ProjectColors` / `ElementColors` and `ColorSourceSettings.tsx` are gone, so the step 3–4
"as built" sections below are partly historical (marked there).

User decisions (copied from the plan's `[decided]` entries):

- **Decided (user, 2026-12-21):** colour sets become a kind of look, like frame looks and
  text looks.
- **Decided (user, 2026-12-21):** a theme has a default colour set. It replaces the
  theme's colour values; it is not a second place to store them. Fonts, sizes and spacing
  stay theme values.
- **Decided (user, 2026-12-21):** looks declare a colour-set property, which usually falls
  back to the theme's default colour set.
- **Decided (user, 2026-12-21):** widgets / elements can switch to a different colour set
  and can override individual colours.
- **Decided (user, 2026-12-21):** the picture source is a property of the colour set.
  Source kinds (proposed by Claude, accepted by the user) work in any project: none (the
  set's own colours), this element's picture, a project-wide picture a plugin publishes
  (e.g. "Spotify: current cover", present without a widget), an image file in the theme,
  later screen capture. A specific element id is only an element-level override, since
  ids do not survive a `.vstheme` export.
- **Decided (user, 2026-12-21):** colour schemes split into **harmony** (mono, two
  colours, adjacent, triad, tetrad, plus main + adjacent and main + inverse
  (complementary) — in those two-colour harmonies `accent-2` and `accent-3` are the same)
  and **intensity** (balanced, high contrast, vibrant, soft).
- **Decided (user, 2026-12-21):** with a picture, colours stay sampled: a harmony is a
  template fitted onto the picture's existing colours, not hues constructed at fixed
  angles; colours are built only where the picture has nothing near a part of the
  template. A picked hue must differ from the hues already picked by a minimum amount;
  where the picture has nothing far enough away, the colour is built. Harmonies also work
  without a picture, from a base colour.
- **Decided (user agreed to Claude's proposals, 2026-12-21):**
  1. The theme's default set holds the standard slots plus any custom colour values;
     looks keep linking by name (`frame`, `accent`), resolved against the active set.
  2. A group's colour set flows into its children unless a child picks its own.
  3. Frame and content: with no set chosen on the element, each look uses its own
     declared set; a set chosen on the element applies to both.
  4. Overriding one colour (e.g. `accent`) on an element changes every look value linked
     to it inside that element, frame included. Overriding a single look value (e.g.
     `sp-color`) stays as it is.
  5. Text layers get the colour-set choice too.
- **Decided (user, 2026-12-21):** colour sets replace the project "Theme colours follow"
  setting (`look_settings`, migration 065) and the element Colours section
  (`config.colours`). Nothing of it is released, so no user migration is needed.
- **Decided (user, 2026-12-21, after the example sheet):** a harmony's 3rd and 4th colours
  go into new slots `accent-2` / `accent-3` (each with a readable text colour), not onto
  existing slots. Kiraya Fern defaults to the monochrome harmony so it looks as it does
  now, but its looks link `accent-2` / `accent-3` where a second or third accent fits.
- **Decided (user, 2026-12-21):** Kiraya links `accent-2` to its frame outlines and window
  buttons ("V1"); title, window fill and content stay on `accent`. Kiraya puts `accent-3`
  on the cover rim and ♪, names in lists, row lines and desktop dots (dots as a light
  shade of `accent-3`); names use `readable(var(--accent-3), var(--surface), 4)` so they
  look unchanged under monochrome.
- **Decided (user, 2026-12-21):** in a set with fixed colours, monochrome makes
  `accent-2` / `accent-3` equal to `accent`; other harmonies build them from the accent's
  hue.
- **Decided (user, 2026-12-21):** `accent-2` / `accent-3` and harmonies are built as the
  first step of colour sets, not added to the colour-sources settings being replaced.
- **Decided (user, 2026-12-21):** a colour set has two modes: **explicit colours** (each
  colour picked by hand) or **harmonic** (a Paletton-style picker: harmony, hues,
  intensity generate the colours). Static sets can use either. A source (picture) drives
  the same harmonic picker automatically.
- **Decided (user, 2026-12-21):** the harmonic mode has its own controls for how light
  and how strong the colours are (no template set, not only fixed profiles).
  **Proposed (Claude, 2026-12-21, not yet confirmed):** per role — background (backdrop,
  surface, row), frame (frame, line), text (text, muted), accents — a lightness and a
  strength slider; the intensities become presets that fill these sliders; with a source
  the same sliders set the targets the picture's colours snap to.
- **Decided (user, 2026-12-21):** a set that samples a picture needs a fallback for when
  there is no picture (e.g. no song playing). The theme names a **fallback set**, which
  must be static (no source). Each set may name an explicit fallback; while a set has no
  picture the walk follows those fallbacks and ends at the theme's fallback set (also on a
  loop or a missing set).
- **Decided (user, 2026-12-21):** a scene's or a group's colour set replaces the default
  set for everything inside it; a look that names its own set keeps it, and an element's
  explicit choice wins over both. Chain: element's choice → look's own set → nearest
  group's set → … → scene's set → theme's default set.
- **Decided (user, 2026-12-21):** scenes get a colour-set picker (e.g. a screen-capture
  set only on scenes that have a screen capture).
- **Decided (user, 2026-12-22):** project-wide picture sources are declared by plugins
  now (option B, chosen over "follow another element's picture"): the plugin SDK's
  `SharedPlugin` gains `pictureSources` — a picture computed from the project's feed
  fields, like a widget type's `picture`, but without an element. A dynamic set can follow
  one (e.g. Spotify's current song) and falls back while it gives no picture or the
  plugin is missing.
- **Decided (user, 2026-12-22):** colour sets have three modes: **explicit** (colours by
  hand), **harmonic** (hues by hand) and **dynamic** (hues from a source: the element's
  picture or a plugin picture source; has the fallback). Before this, "dynamic" meant a
  harmonic set with a source.
- Future idea (user, 2026-12-21, not planned): 3D scene lights as another consumer of
  colour sets. Superseded 2026-12-22: sets stay 2D; lights get set colours through a
  behaviour / graph (see [Colour sets on the backend](#colour-sets-on-the-backend-wip)).

The data model in the plan (colour set as a `Look` with `kind: 'colours'`,
`theme.defaults.colours` / `colours_fallback`, `look.colours`, `config.colours`) was
approved by the user and is built.

### Colour sets — frontend (phase 3, as built)

Commits c2b53a25, 56d6bd7b, 1fe0904b on `feature/colour-sets`. The shared model (f5dcaeb0)
and storage (45b3f8e0: `look.colours`, theme colours moved into a set, migration 066) are
not described in more detail here yet. `colorSchemes.ts` now holds `pictureColors`,
harmonies and `harmonicColors`.

**`components/looks/colourSets.tsx`** (renamed from `pictureColors.tsx`):

- `ColourChoice` / `colourChoiceOf(config)` — an element's colour-set choice.
- `ColourChainContext` + `InheritColours` — groups, `scene_include` and the scene root
  merge their `config.colours` choice into the chain for their children.
- `ElementColours` — an element's own choice plus its picture (`ElementPictureContext` /
  `ReportPicture`).
- `useLookColours` / `useColourThemes` — resolve the set for a look (element → `look.colours`
  → inherited → theme default) and overlay its colours on the themes
  (`themesWithSetColours`). `useEffectiveLook` (`LookView`) uses `useColourThemes`.
- `blendColors` / `useBlend` — colour changes blend over `BLEND_MS`.

**Wiring in `ComposeLayerStack`:** `FramedContent` wraps framed kinds in `ElementColours`;
text and frame layers are wrapped too (`LayerView`); children are wrapped in
`InheritColours`; the root uses the `compose_scene` row's choice.

**UI:**

- `ColourSetSection.tsx` — properties section "Colours" for framed kinds, text, frame,
  group, `scene_include`, `compose_scene`: set select `vs-layer-colour-set` (`""` =
  inherited); "Change single colours" (`vs-layer-colours-single`) edits
  `config.colours.vars` per slot through `LookVarsEditor`.
- `ColourSetEditor.tsx` — the look editor for kind `colours`: mode buttons explicit /
  harmonic / dynamic (`vs-colour-set-mode-*`, the dynamic one and tooltips added in
  ada05583; they and the help button wrap in their own flex-wrap container,
  `bugfix/ux-b-layout-fixes`); explicit colour rows; harmonic / dynamic: in dynamic mode only, the Follow
  select (`vs-colour-set-source`, see [below](#dynamic-sets-and-plugin-picture-sources-as-built))
  and the fallback select; harmony select, `HueWheel` (click sets the hue; read-only while a source drives it), hue /
  spread sliders, intensity preset buttons + light / dark toggle, lightness / strength
  sliders per role (background, frame, text, accent). Its `PALETTE` swatches are also used
  by `LookCard`'s colour-set sample.
- `LookEditorPanel` routes colour sets to `ColourSetEditor`; other theme looks get a
  "Colours" field (`vs-look-colour-set`, `look.colours`).
- `ThemeDefaults` — "Colours" part: default set (`vs-theme-default-colours`) and fallback
  set (`vs-theme-default-colours_fallback`, only non-dynamic sets offered).
- `LooksLibrary` — "+ New look → Colour set" creates a harmonic set (`createLook` with
  `newColourSetVars()` from `mesh/lookActions.ts`, mode harmonic); colour sets sort first
  among kinds.

**Colour set choosers, usage and standard colours (UX bundle B20, as built):**

- `LookChooser` takes `sets` (every choice drawn as `SetStrip.tsx`, a one-row strip of the
  `PALETTE` colours via `useSetThumbnailColours`, with a small Dynamic tag in tiles; the
  tile window stays, plan decision 50) and `actions` (`ChooserAction[]`, rendered below a
  divider after the choices, not filtered by search; the window closes before
  `onRun`). `ChooserItem.note` is grey text after the name.
- `ColourSetSection.tsx` exports `useInheritedItem()` (an Inherited / No say / Theme's
  fallback set choice gets the strip of the set it resolves to and `note` "now <set>")
  and `useNewColourSetAction()` ("+ New colour set…", `vs-colour-set-new`). Choosers using
  both: the element's Colours (resolves: its own `config.look`'s `colours` →
  `inheritedColourSetId` → theme default; new set goes to the own theme and opens with
  the element as trail origin), the look editor's Colours (scene/group of the origin →
  theme default; new set in the look's theme, pushed on the trail), `ThemeColours` default
  and fallback (No say → the topmost other theme's set; new set in that theme),
  `ColourSetEditor`'s Without picture (theme's fallback set; the set's theme).
- `inheritedColourSetId(layerId, all)` (in `colourSets.tsx`, moved from
  `LookEditorPanel`) — nearest group's, then the root scene's `config.colours.id`.
- `mesh/lookActions.ts` `newColourSetAssigned({ themeId, name, ownThemeName, assign })` —
  inside one `meshBatch`: creates the own theme if `themeId` is null and none exists
  (pre-generated id, so it stays synchronous), the set, and calls `assign(id)`; returns
  `{ id, done }` (the id is in the replica at once). One undo removes all of it.
- `colourSetUses(id, { layers, looks, themes })` — elements whose `config.colours.id`
  names the set, non-set looks whose `colours` names it, themes naming it as default /
  fallback (plan decision 53: picks, not inheritance). The look editor shows it for a set
  as "Used by N elements · M looks · default of X · fallback of Y" (`vs-look-used-by`).
  Delete still decides on `elementsUsingLooks` (look/frame refs, always 0 for a set), so a
  set always confirms; when it is picked the confirm names the count
  (`selection.confirmSetPicked`), and when a theme has it as default or fallback the
  confirm names those themes too (`selection.confirmSetThemes`). A set gets this confirm
  only, never the remove chooser (no "replace with…" for sets); that was the B20
  implementer's choice, not a recorded decision — open for the user to confirm.
- The element "Inherited · now <set>" hint (`ColourSetSection`) reads the element's
  content look's set, else — for frame-only kinds (video, camera view, browser, feed,
  cutout) — its drawn frame look's (`drawnElementFrame`, "From look" resolved), matching
  `lookColourSetId` in the renderer.
- U111 (plan decision 48 (b)): while `themeColourSetId(themes, COLOURS_DEFAULT, theme.id)`
  names an existing set, the theme editor's standard colours are read-only rows
  (`SlotsFromSet`, `vs-theme-slot-from-set`) showing that set's colours, with "Edit ›"
  (`vs-theme-slots-set-edit`); without one they stay editable as before (the theme's own
  slot values only apply when no set resolves). Theme data and export are unchanged.
- Tests: `test/lookEditor.colourSets.test.tsx`, `test/lookChooser.test.tsx`,
  `test/lookActions.test.ts` (batch + undo, usage counts).

**Removed:** the project-wide colour source (`look_settings` doc, `ProjectColorSource`,
`ColorSourceSettings.tsx`; migration 067 drops the table; mesh rtype, guard, sync
resource, archive table entry and their tests) and the old shared API (`LookSettingsDoc`,
`lookSettingsId`, `elementColoursOf`, `COLOUR_FOLLOW`, `themePictureColors`,
`PICTURE_THEME_ID`, `COLOR_SCHEMES` / `DEFAULT_SCHEME` / `schemeColors`).

**Help / i18n:** help `looks.md` (en + de) `{#colour-sets}` replaces `{#colour-sources}`;
the standard colours table gains Second / Third accent. Keys: `looks:colourSet.*`,
`looks:kind.colours`, `looks:colorSlot.accent-2` / `accent-3`;
`compose:properties.colourSet*` / `coloursSingle*`.

**Tests:** frontend `test/colourSets.test.tsx`; e2e `tests/cov-colour-sets.spec.ts`
(replaces `cov-colour-sources`).

Known limits (observed, not decisions):

- `elementsUsingLooks` does not count colour-set uses (`colourSetUses` does, for the
  usage line); deleting a set leaves "(deleted set)" choices, which fall back.
- The single-colour editor shows a dynamic set's fixed (`asStatic`) colours.

### Dynamic sets and plugin picture sources (as built)

Commit ada05583 on `feature/colour-sets` (2026-12-22).

**Shared — `composites.ts`:**

- `PictureSourceDef` — `{ id, name, picture(fields) }`. `id` is `<pluginId>_<name>`;
  `name` is a key in the plugin's locale namespace `plugin-<id>`; `picture` computes an
  image URL from the project's feed fields (like a widget type's `picture`, without an
  element).
- `PICTURE_SOURCES` registry; `registerPictureSource(pluginId, def)` checks the id prefix
  and rejects duplicates; `onPictureSourcesChange` / `pictureSourcesSnapshot` (a version
  counter) for subscribers; `unregisterCompositeContributions` also removes a plugin's
  sources.
- Registration: the frontend `plugins/loader.ts` registers `pictureSources` from a
  plugin's shared factory. Since commit `e96d31b5` (`feature/backend-picture-colours`) the
  backend `plugins/loader.ts` registers them too, see
  [Colour sets on the backend](#colour-sets-on-the-backend-wip).
- Plugin SDK `index.d.ts`: `PictureSourceDef`, `SharedPlugin.pictureSources`; README
  section. SDK 0.2.5, not published yet.

**Shared — `looks.ts`:**

- `COLOUR_SET_MODES`: `explicit` | `harmonic` | `dynamic`; `isDynamicSet` is mode
  `dynamic`.
- `source` is a text variable: `ELEMENT_PICTURE` (`'picture'`, the element's own picture)
  or a picture source id.
- Compatibility: a set whose `source` declaration is the old enum (none / picture), with
  mode harmonic and a source, reads as dynamic. The editor rewrites the old `source`
  declaration when the mode is changed.

**Frontend — `components/looks/colourSets.tsx`:**

- `SourcePictures` provider, at the `ComposeLayerStack` root (project id from the scene
  row): computes each picture source's URL from `useFeedFields(projectId)` and loads its
  picture colours; the last colours are kept while a new picture loads.
- `useLookColours` uses the element's picture for `ELEMENT_PICTURE`, otherwise the named
  source's. Outside a stage (e.g. dock previews) there are no source pictures, so the
  fallback applies.

**UI — `ColourSetEditor`:** three mode buttons (`vs-colour-set-mode-dynamic` is new) with
tooltips. In dynamic mode only: Follow select (`vs-colour-set-source`) listing the
element's picture and the registered plugin sources by their translated name (a source
that is no longer registered is shown as "plugin not installed"), and the fallback select.

**Help / i18n:** help `looks.md` (en + de) `{#colour-sets}` describes the three modes and
plugin sources; keys `colourSet.modes.dynamic`, `colourSet.modeTips`,
`colourSet.sources.missing`.

**Tests:** shared `test/pictureSources.test.ts` and three-mode tests in
`colourSets.test.ts`; frontend `colourSets.test.tsx` (plugin source); e2e
`cov-colour-sets` switches a set to Dynamic.

**First user:** the Spotify plugin (separate repo `vspark_spotify`, local branch
`feature/theme-values`, not pushed) declares `spotify_song` ("Spotify: current song").

### Colour sets on the backend (WIP)

Status: **implemented** on `feature/backend-picture-colours`, merged into `dev` at `75193b04`: backend
picture decoding (2026-12-22, commit `dc91d2ce`); backend set resolution, the Colour Set
Colour and Smooth graph nodes, and light colour / intensity overrides (2026-12-22, commit
`e96d31b5`). Still **planned**: a "follow screen brightness" light behaviour (below). (The
heading keeps "WIP" because other docs link to its anchor.)

Decisions:

- **Decided (user, 2026-12-22):** colour sets are resolved on the backend too, so a
  future signal-graph node can read a colour from the default colour set (for lights).
- **Decided (user, 2026-12-22):** colour sets stay a 2D concept — no colour sets on 3D
  nodes. Lights get set colours through a behaviour / graph instead. (Reason given by the
  user: outside lights, sets have few and niche uses in 3D; a logic node can fetch a
  colour from the default set.)
- **Decided (user, 2026-12-22):** pictures are decoded with `sharp` on the backend,
  staged into releases like the hotkey addon.

**As built — `packages/backend/src/pictures/colours.ts`:**

- `pictureColoursOf(src)` — the picture colours for an address; cached by address (the
  latest 64, `CACHE_MAX`); `null` when the picture can't be read or decoded.
- `readPicture(src)` — `http(s)` (10 s timeout, 16 MB cap) or `data:` URLs; any other
  address gives `null`.
- `pictureColoursOfBytes(bytes)` — sharp resizes to `PICTURE_SAMPLE` (48) × 48 with
  `fit: 'fill'`, takes raw RGBA and passes it to the shared `pictureColors()`
  (`colorSchemes.ts`), the same sampler the frontend uses. Any format sharp reads,
  including SVG, WebP and AVIF.
- `loadSharp()` — guarded dynamic `import()`; a failure is logged once and pictures then
  give no colours, so sets use their fallbacks. `resetPictureColours()` is for tests.

**Dependency and bundling:** `sharp` ^0.35.6 is a backend dependency. It is a native
addon: `external` in `packages/backend/bundle.mjs` (next to `uiohook-napi`) and staged
into release zips by `packages/backend/scripts/stageSharp.mjs <releaseDir> <platform>`,
called in `.github/workflows/release.yml` after `stageKeyHook`. It copies sharp, its JS
dependencies, `@img/sharp-<platform>` and (Linux / macOS) `@img/sharp-libvips-<platform>`
into `<releaseDir>/node_modules`, resolving real pnpm store paths. pnpm installs only the
host's platform packages, so the script runs on a runner of the release's own platform
(the release matrix does). About 20 MB on linux-x64. Same pattern as the hotkey addon:
see [hotkeys.md § Bundling](hotkeys.md#bundling).

The backend declares `@types/node` ^22.15.0 as a devDependency so sharp's types do not
pull in `@types/node` 25, which clashed (`ChildProcess.on` type errors).

**Tests:** backend `test/pictureColours.test.ts`.

**As built — sets on the backend (commit `e96d31b5`):**

- **Plugin picture sources.** The backend `plugins/loader.ts` registers a plugin's
  `pictureSources` in the shared-contributions block (skipping ids already present);
  `unregisterCompositeContributions` removes them with the plugin's other contributions.
- **`packages/backend/src/pictures/setColours.ts`:**
  - `defaultSetColours(projectId)` — the colours of the project's **default** colour set.
    Reads the project's looks and themes from the mesh collections, picks the set with
    `themeColourSetId(themes, COLOURS_DEFAULT)` (the topmost theme naming one) and resolves
    it with the shared `resolveColourSet` (`@vspark/shared` `looks.ts`) — all modes and
    the fallback set, as in the frontend.
  - `projectFeedFields(projectId)` — the feed fields a plugin picture source computes its
    picture from: the global `''` scope, then `project:<id>`, from `dataFieldCollection()`.
  - Pictures come from `knownPictureColours` (sync lookup of already-decoded colours, new
    in `pictures/colours.ts`) / `pictureColoursOf` (starts a load). While a new picture
    loads, the last colours are kept per project + source. A set whose picture is an
    element's picture has none on the backend, so it uses its fallback.
  - `onSetColoursChange(fn)` — called on changes to the look, theme and `data_field`
    collections, the picture-source registry, and when a picture finishes loading.
  - This answers the earlier open question: the backend resolves only the project's
    default set, with the full chain of modes and fallbacks, and no element / scene chain.
- **Graph nodes** (see [signal-graph.md](signal-graph.md#processing--utility)):
  `colour_set_colour` ("Colour Set Colour", `nodes/colour_set.ts`) gives one colour of the
  default set by name, and `smooth` ("Smooth", `nodes/smooth.ts`) eases numbers and
  colours (OKLab).
- **Lights:** param paths `light.color` / `light.intensity` (scene nodes of kind `light`,
  runtime-only, see [paramPaths.md](paramPaths.md#entries)); the Viewport's `LightNode`
  applies them over the saved values. A graph colours a light with Set Object Property
  (`set_scene_node_param`).
- **Behaviour graphs get `_projectId`** in every node's config (`behaviorContextConfig` in
  `behaviors/storedGraph.ts`, looked up from the `scene_node` replica), as Logic graphs
  already did, so the colour node works in behaviour graphs too.
- **Help:** `logic.md` `{#colour-lights}` (en / de); the colour section of `lighting.md`
  links to it.
- **Tests:** backend `test/nodes.colourSet.test.ts`.

**Planned (not built):**

- A "follow screen brightness" light behaviour, fed by a screen capture measured where it
  runs.

### Derived colours (step 1, as built)

Commits 9c660c31, 2cf00e9e, 526207ab, bda4731e on `feature/colour-sources`.

**Engine — `packages/shared/src/colorFormula.ts`** (re-exported from
`@vspark/shared/looks`). A tokenizer + parser to a small tree, evaluated by vspark (not
the browser):

- Spaces: srgb, srgb-linear, hsl, hwb, lab (D50), lch, oklab, oklch, xyz-d50 / xyz-d65
  (CSS Color 4 matrices, Bradford adaptation).
- Functions: absolute and relative (`from`) `rgb`/`rgba`/`hsl`/`hsla`/`hwb`/`lab`/`lch`/
  `oklab`/`oklch`/`color(srgb|srgb-linear|xyz|xyz-d50|xyz-d65 …)`; channel keywords;
  `calc()` with `+ - * /`, brackets, `min`/`max`/`clamp`, `pi`/`e`;
  `color-mix(in <space> [shorter|longer|increasing|decreasing hue], a [p%], b [p%])` per
  spec (premultiplied alpha, percentage normalisation, alpha multiplier when the sum is
  under 100 %); `contrast-color()` → white or black by WCAG ratio (white on a tie);
  `var(--x[, fallback])` through a caller-supplied lookup, with loop detection; named
  colours and `transparent`.
- `readable(<colour>, <background>[, <ratio>])` — **not CSS**, a vspark function added at
  the user's request (2026-12-21; commit 16d4764e). Returns the colour unchanged when its
  WCAG contrast against the background (both taken as opaque) already reaches the ratio.
  Otherwise it moves the colour's OKLab lightness away from the background's lightness in
  0.02 steps (hue kept, chroma halved when lightness > 0.9 or < 0.15) until the ratio is
  met; if that direction runs out it tries the other one, and if nothing reaches the ratio
  it returns black or white (whichever lies away from the background). The colour's alpha
  is kept. Ratio default `READABLE_RATIO = 4.5` (WCAG AA normal text); allowed 1–21; a
  non-number or a `%` is a `syntax` error, out of range a `value` error.
- A percentage in a channel counts against that channel's reference range (oklch `l`
  100 % = 1, `c` 100 % = 0.4; lab `a`/`b` 125; lch `c` 150; rgb 255).
- Leniency: a signed number right after a value is added (`l -0.1`); `l-0.1` is an
  unknown name, as in CSS (which needs the spaces).
- Output `#rrggbb[aa]`; out-of-gamut colours are mapped with the CSS Color 4 OKLCH chroma
  binary search (JND 0.02).
- API: `isColorFormula` (true for `var(`, `color-mix(`, `contrast-color(`, `readable(`
  or `(from `),
  `parseColor`, `computeColor` → `{ value }` | `{ error: { code, detail } }` with `code`
  one of `syntax` | `unknown-name` | `loop` | `unknown-function` | `value`;
  `formulaNames`, `convert`, `luminance`, `contrastRatio`, `toHex`,
  `readableColor(f, b, min)` (the algorithm behind `readable()`), `READABLE_RATIO`.
- Adjust helper: `ColorAdjust { base, lightness (OKLCH l delta), saturation (chroma
  factor), hue (deg), opacity, mix?: { with, amount } }`, `adjustFormula` / `readAdjust`,
  `NO_ADJUST`. `readAdjust` round-trips only the one shape `adjustFormula` writes:
  `color-mix(in oklch, oklch(from <base> calc(l ± x) calc(c * k) calc(h ± d) / p%) q%, var(--other))`.

**Resolution — `looks.ts`.** `ResolvedVar` gains `formula` and `error`. `resolveLookVars`
chooses values as before, then computes colour formulas (`computeFormulas`; fast path
when there are none, plain values untouched):

- a value that came from a theme (`source` / `boundSource` `'theme'`) is computed in that
  theme's scope — `var(--x)` is that theme's `x` (`themeColor(theme, key)`, exported);
- look / element / default values are computed in the look's scope — `var(--x)` is the
  look's `x`; a look value that itself came from a theme is read as its computed colour;
- on error the value falls back to the declaration's plain default (or `null`) and
  carries `error`.

`resolveThemeVars(theme)` gives the theme editor rows with computed colours. A derived
row whose formula fails only because it names a base slot that has no formula and no
value in this theme (`unknown-name` on such a slot, `editorRowColor` in `shared/looks.ts`)
carries no error and no value: the editor shows a neutral swatch and says which colour it
waits for ("follows X, which has no colour yet"). Other errors stay. `themeColor` /
`themeDefines` are unchanged, so looks still fall back to their own defaults. **Open
question (to the user):** whether the base slots should get real default colours instead,
so a new theme has no empty rows.

**Editor — `components/looks/ColorFormulaField.tsx`.** A colour row shows the
`ColorPicker` plus a Σ button (`vs-look-var-fx`). In formula mode the value line has the
result swatch (`vs-look-var-result`, title = hex), the adjust button
(`vs-look-var-adjust`) and Σ to go back (keeps the shown colour as a plain value). A
full-width line under it holds the formula field (`vs-look-var-formula`, also
`vs-look-var-<key>`), the error (`vs-look-var-error`, text from
`looks:formula.error.<code>`) and the "waiting for" hint. Adjust (and Σ on a plain colour)
opens `FormulaWindow.tsx` (B21, LOOKS-10; plan decision 3): a shared `FloatingWindow`
(`vs-color-formula-window`, ✕ `vs-color-formula-close`, ? → `looks#derived-colours`)
portaled to `document.body`, holding `vs-color-adjust` with before/after swatches
(`-before`, `-after`, `-hex`; "after" is the draft computed over the scope with
`computeColor`), the editable formula (`-formula`, error `-error`; typing re-reads the
sliders with `readAdjust`), `-base` (+ `-base-swatch`), `-lightness`, `-saturation`, `-hue`,
`-opacity`, `-mix`, `-mix-amount`, `-reset`, `-cancel`, `-apply`. It previews live via
`onPreview`; Cancel / ✕ / Escape (focus inside) preview the value captured at open and
close; when the window unmounts without Apply/Cancel after previewing (its row went away)
the row restores that value too (`onAbandon`). A module-level slot keeps one formula window
open at a time (opening another cancels the first). Σ back to plain while it is open keeps
the previewed colour, as before. The row's formula line stays editable while the window
is open.
`LookVarsEditor` builds the scope list (the level's colour values, the edited one
excluded) and lays colour rows out through the field's `layout` (value line + full-width
line). `ThemeEditor` uses `resolveThemeVars`.

**i18n / help.** `looks.json` `formula.*` (en/de); help `looks.md`
`### Colours from other colours {#derived-colours}` (en) / `### Farben aus anderen Farben`
(de). The "How restyling works" diagram is `looks.md#restyling` (B21, LOOKS-11), checked
against `lookColourSetId` / `themeColourSetId` / `resolveColourSet`; the theme editor
links to it (`vs-theme-restyling-help`, `editor.restyling`) — **Decided (user, plan
decision 52):** a link only, the diagram lives in the help.

**Tests.** `shared/test/colorFormula.test.ts` (absolute colours against browser values,
relative + calc, color-mix, contrast-color, readable, var / fallback / loops / errors,
adjust round-trip); `shared/test/looks.test.ts` "derived colours in values" (theme scope, look
scope, element formula, broken → fallback + error, theme editor rows);
`frontend/test/colorFormulaField.test.tsx`; e2e `e2e/tests/cov-color-formulas.spec.ts`
(theme value via the adjust helper, bad formula, back to plain, element formula read back
over REST). Controls blessed.

Observed (not a decision): on Kiraya's mid green `#5e825e`, `contrast-color()` gives
black (WCAG 4.8 vs 4.4 for white). On Kiraya Fern the accent `#5e825e` on the panel
`#fcfff9` has a WCAG ratio of 4.31, below `readable()`'s default 4.5 — so a Kiraya look
that wraps it in `readable()` would need a ratio ≤ 4.31 (e.g. `4`) to look unchanged.

### Colour slots (step 2, as built)

Commit fb167ec8 on `feature/colour-sources`.

- `COLOR_SLOTS` in `packages/shared/src/looks.ts` — the colour keys every theme shares.
  Base slots (no default): `backdrop`, `surface`, `frame`, `text`, `accent`. Derived slots
  with a default formula:

  | Slot          | Default formula                                     |
  | ------------- | --------------------------------------------------- |
  | `row`         | `var(--surface)`                                    |
  | `frame-text`  | `contrast-color(var(--frame))`                      |
  | `line`        | `color-mix(in oklab, var(--text) 30%, transparent)` |
  | `muted`       | `color-mix(in oklab, var(--text) 65%, var(--surface))` |
  | `accent-text` | `contrast-color(var(--accent))`                     |
  | `track`       | `color-mix(in oklab, var(--text) 25%, transparent)` |

  A derived slot follows its formula until a theme sets a value for it.
- `themeRaw` / `themeColor` fall back to the slot formula when the theme has no value.
  `themeDefines(theme, key)` is true when the theme sets the key or the slot formula can
  be computed over the theme's values; `resolveLookVars` uses it to find which theme a
  `ref` comes from.
- `resolveThemeVars` lists every slot in the theme editor. Unset slots show with source
  `'default'` / `'fallback'` and are drawn paler; a derived slot the theme sets has
  `boundSource: 'default'`, and the theme editor's reset removes the value (back to the
  formula).
- Labels: `looks:colorSlot.<key>` (en/de) — `looks:slot.*` was already used by the
  frame default slots.
- Built-ins now ref the slots: built-in frames' `color` refs `frame` (was `border`), the
  widget panel border refs `line`, `--w-row` refs `row`, the banner text look's colour
  refs `accent-text`. Themes had not shipped in a release, so the `border` → `frame`
  rename has no migration.
- Help: `looks.md` `{#colour-slots}` (en/de).

### Sampling schemes (step 3, as built)

Commit 02039f8c on `feature/colour-sources`. Partly historical: on `feature/colour-sets`
`COLOR_SCHEMES`, `themePictureColors` and `PICTURE_THEME_ID` were removed (harmonies and
`harmonicColors` instead); `pictureColors` stays.

**`packages/shared/src/colorSchemes.ts`** (new; re-exported from `@vspark/shared/looks`):

- `pictureColors(px)` — the picture's colours: pixels counted in 4-bit boxes, converted to
  OKLab, merged when closer than ΔE 0.045, kept when their share is ≥ 0.3 %.
- Main colour: highest share × chroma. Accent: by chroma with lightness near 0.65;
  skin-like warm low-chroma colours count ×0.3; a hue ≥ 40° from the main colour is
  preferred.
- `COLOR_SCHEMES`: `two-colours` (default), `monochrome`, `high-contrast`, `vibrant`,
  `soft`.
- Per slot role (ink / accent / paint) a target gets hue and chroma from the picture and
  lightness from the theme; high contrast pushes text and backdrop / surface / row to the
  ends. Each target snaps to the nearest picture colour within a per-scheme OKLab ΔE.
  Surfaces that are apart in the theme stay apart. Slots the theme writes as formulas are
  computed over the new colours, then snapped. Readability is re-checked (text/surface,
  frame-text/frame, accent-text/accent, muted/surface, accent/surface) by moving
  lightness — through `readableColor` from `colorFormula.ts` since commit 16d4764e (the
  scheme's private `readable()` was removed; same algorithm), so picture colours and
  hand-written `readable()` formulas behave alike. The theme's alpha per slot is kept.

**`looks.ts`:**

- `themePictureColors(theme, pic, scheme)` — the slot set for one theme; base slots the
  theme lacks start from built-in defaults (`PICTURE_FALLBACK`).
- `themesWithColors(themes, Map<themeId, slots>)` — themes with their colour slots
  overridden; adds a stand-in theme `PICTURE_THEME_ID` (`'@picture'`) at the bottom so
  built-in looks are recoloured too. Non-colour theme values stored under a slot name are
  left alone.

**Frontend `lib/imageColors.ts`:** `loadPictureColors` / `knownPictureColors` (cached per
picture).

Observed (not a decision): checked by hand on 13 real covers in a light theme (Kiraya)
and a dark theme; the skin-tone accent problem of the older `ImageColors` palette does not
occur with these schemes.

### Colour sources (step 4, as built)

Commit 99f13f44 on `feature/colour-sources`. Historical: replaced by
[colour sets](#colour-sets--frontend-phase-3-as-built) on `feature/colour-sets`
(`look_settings` dropped in migration 067; `pictureColors.tsx` renamed to `colourSets.tsx`;
`ColorSourceSettings.tsx` removed). `CompositeTypeDef.picture` and the picture reporting
remain in use.

**Project-wide setting.** Per-project document `look_settings` (migration 065, id
`ls:<projectId>`): `colourSource` (element id or `null`) and `colourScheme`. Backend mesh
guard `guardLookSettings`, a sync resource, and a table in the project archive. Shared:
`LookSettingsDoc`, `lookSettingsId`, `defaultLookSettings`.

**Per element.** `config.colours = { follow: 'project' | 'theme' | 'own', scheme }`, read
with `elementColoursOf`.

**Where a picture comes from.** `CompositeTypeDef.picture?: (fields) => string | null`
(shared composites; also in the plugin SDK `index.d.ts` / README — the SDK README now also
lists the slot names usable with `themeVar`). Image layers report their image.

**Frontend — `components/looks/pictureColors.tsx`:**

- `ThemeColorsContext` (a Map of recoloured slots, or `null`); `useThemesWithColors` is
  used by `useEffectiveLook` (`LookView`), so every look below reads the recoloured
  themes.
- `ElementColors` — `FramedContent` wraps frame + content in it; the tree is the same for
  every setting, so the content does not remount when the setting changes.
- `ElementPictureContext` + `useReportPicture` — a `FeedLayer` reports its type's
  picture, image layers their image.
- `ProjectColors` at the top-level `ComposeLayerStack` (when `includeChain` is empty);
  included scenes inherit it.
- `useLayerPicture` — uses demo data in the editor.
- Changes blend over `BLEND_MS` = 1000 in OKLab, in 40 ms steps (`blendColors`).

**UI — `components/looks/ColorSourceSettings.tsx`:** `ProjectColorSource` at the top of
the Looks dock (`vs-looks-colour-source-element`, `vs-looks-colour-source-scheme`);
`ElementColorsSection` in element properties for frame-capable kinds
(`vs-layer-colours-follow`, `vs-layer-colours-scheme`). Help `looks.md`
`{#colour-sources}` (en/de).

**Plugins.** The Spotify plugin (separate repo, local branch `feature/theme-values`, not
pushed) declares `picture` = the cover on its song overlays. Pending: removing the
"Album colours" toggle from the user's local Kiraya theme's Spotify Code looks (see
[Image colours in looks](#image-colours-in-looks)).

**Tests (steps 2–4).** shared `test/colorSchemes.test.ts`, `test/looks.test.ts` (slots);
backend `test/look.settings.test.ts`; frontend `test/pictureColors.test.tsx`. e2e for the
new controls not yet written/run.

Observed (not a decision, 2026-12-21): the shared coverage gate (branches 90 %) fails at
about 85.9 %. It was already under 90 % before this branch (`models.ts` and
`clipPlayback.ts` at 0 % branches); `colorFormula.ts` is at about 72 % branches.

## Variables found in code (phase 5)

- `discoverVars(code)` finds CSS declarations `--x: v;` (optionally annotated
  `/* @type Label */`) and template uses `vars.x` / `vars["x"]`.
- `lookDecls(look)` merges discovered variables under the declared ones (declared
  wins). It takes the look's `kind`: for a widget kind (`COMPOSITE_TYPES[kind]`) any
  value without its own `label` / `labelKey` gets the `labelKey` of the widget setting
  it stands for (`widgetVarDecls(def)`, i.e. `composites:setting.*` /
  `plugin-*:setting.*`), as on the built-in widget looks — so theme widget looks no
  longer show raw keys like `w-size`. Callers pass `kind` for this to apply. (A first
  attempt that added duplicate `var.w-*` keys to `looks.json` was reverted in favour
  of this.) Test: `shared/test/discoverVars.test.ts`.
- `cssForResolved` strips the in-code declarations of variables that have a value, so
  the value set in the UI applies.
- The look editor lists "found in code" variables with a Declare button.
- `saveAsLook` keeps values set on code-discovered variables.

## Theme files (phase 6)

Format: a zip (`.vstheme`) with `theme.json` (`ThemeFile`, `format: 'vspark.theme.v1'`:
`sourceId`, `version`, `name`, `vars`, `defaults`, `looks` (each with its
`sourceId`), `presets`, `files`) and `files/<assetId>/<name>`. Preset files (non-embedded
preset assets) go under `files/presets/<sha256>` and are materialized on import, so
preset deserialize finds them by hash. Migration `062_theme_files` adds
`looks.source_id` and `themes.presets` (JSON).

- Backend `src/mesh/themeFileCommands.ts` — `theme_file` mailbox requests
  (same pattern as `project_archive`, see [mesh.md § Commands and messages](mesh.md#commands-and-messages-mailboxes)): `packTheme` /
  `unpackTheme` / `runThemeFileCommand`; files travel as mesh blobs. No REST route.
- Frontend `src/mesh/themeFiles.ts`:
  - `themeFileOf` — look ids → sourceIds, gathers image asset ids. Looks are listed
    in order; on import, `order` keys in older files are still honoured.
  - `planThemeImport` (pure) — matches an existing theme by `sourceId` (or the own
    theme by id) and looks by `sourceId`; removed keys are written as `null`; image
    values are remapped to the imported assets.
  - `exportTheme`, `importTheme` — asks for confirmation on update; dropped looks still
    in use go through the usual keep / switch chooser.
- UI: theme editor Version field + Export; Looks dock Import and "Theme from
  elements…" (`components/looks/ThemeFromElementsDialog.tsx` + `themeFromElements.ts`):
  customized elements graded `code` / `look` / `values`, identical ones share one look,
  and the elements are switched to the new looks; covers frame layers, element frames
  and widgets (2D and 3D). `saveAsLook` takes an optional `themeId`.
- Presets: the Preset library shows theme presets at the top, per theme; a "Theme"
  button copies a project preset into a theme.

## Storage and sync

- Migration `059_themes_looks` creates `themes` and `looks`; `060_frame_looks`
  converts existing frame layers.
- Mesh models `theme` (parent: project) and `look` (parent: theme) in
  `shared/src/models/looks.ts`; resources in `backend/src/sync/resources.ts`, stored classes
  (`@stored`) in `backend/src/looks/stored.ts` (a look needs its theme to exist). Both tables are in
  `backend/src/projectArchive/tables.ts`. Recipe: [mesh.md](mesh.md).

## Frontend

- `src/mesh/looks.ts` — `useThemes` / `useLooks` / `*Now`, create / move / remove,
  field writes and previews (`setThemeField`, `previewLookField`, …).
- `src/mesh/lookActions.ts` — `elementsUsingLooks` (scans `config.look` and
  `config.frame` of compose layers, incl. image layers' `config.look`), `detachUse` / `switchUse` / `removeLooksWithUses` (the removal
  choice), `saveAsLook`, `duplicateLook`.
- `components/looks/` — `LookView` (renders an element through a look: root with vars,
  CSS wrapped in `@scope`, template sees `vars`, `name`, `Content`; content is passed
  through a stable context component so it does not remount), `LookVarsEditor` (source
  icons), `LookPicker` (None / Custom / themes / built-in), `LookSection`,
  `LooksLibrary` (bottom dock "Looks" tab; looks are draggable as `DND_LOOK`; each
  theme's looks are listed one row per kind, labelled with the kind name like the
  built-in rows — see [Looks dock rows](#looks-dock-rows)),
  `LookEditorPanel` (shown in place of the Properties panel while
  `lookEditStore.lookEditing` is set). As built (UX bundle B19):
  `lookEditing` is `{ origin, trail }` — `origin` is the element whose
  `LookSection` "Edit look" opened it (`compose_layer` / `scene_node`, null from
  the dock), `trail` the themes / looks opened since, current last
  (`currentLookEntry`). Store actions: `editLook(sel, origin?)` (new trail /
  close), `pushLookEdit` ("Edit ›", `EditLink.tsx`; an entry already on the
  trail truncates back to it), `replaceLookEdit` (Duplicate), `lookEditBack`
  (← ; closes from the first entry), `lookEditTo`. The trail header's element
  crumb closes the editor and reselects the origin if the selection moved.
  Escape closes it through `useEscapeKey`, enabled only while focus is inside
  the panel (the panel takes focus when its opener unmounted); in a text field
  Escape first moves focus to the panel. Sections are `FoldSection`s; the theme
  editor splits standard colours (`COLOR_SLOTS` order, 9 shown, rest folded)
  from own values, passing the full list as `LookVarsEditor`'s `scopeFrom` so
  formulas still see every colour. `ThemeDefaults.tsx` exports `ThemeColours`
  (the theme's default and fallback sets, its own section) and folds Layers /
  Frames / Widgets groups.
- Frame layers: `components/editor/composeFrame.ts` — see
  [compose.md](compose.md#frame-layer).
- Frames on elements: `components/editor/elementFrame.ts` +
  `ElementFrameSection.tsx`. Default frame on create, Alt-drop = no frame, a dropped
  look chip sets the frame (tree and preview), context menu Frame ▸ / Remove frame, a
  tree marker. Frame-capable layers always render inside a `LookView`
  (`FramedContent` in `ComposeLayerStack.tsx`), so toggling the frame does not remount
  the content (a video would restart).
- i18n namespace `looks` (en/de; German: Look = "Design", Custom = "Eigenes"); help
  topic `looks.md` (anchors `looks`, `picking`, `sources`, `custom`, `dock`, `themes`,
  `editing`, `files`, `presets`, `from-elements`), `presets.md` `#themes`, and `compose.md` `#frames` / `#element-frames`. See
  [i18n-help.md](i18n-help.md).

## Extending

- **New widget look**: add a `TemplatePreset` to the composite type's template
  setting; it becomes a built-in look on registration. Map new CSS variables to the
  theme vocabulary in `WIDGET_THEME_VARS` (built-ins) or `SettingLink.themeVar`
  (plugins).
- **New look kind** (non-widget): add built-in `Look`s (stable
  `builtin:<kind>.<name>` ids) to `BUILTIN_LOOKS`, add the kind to `LOOK_KINDS`, render
  the element through `LookView` with a `LookRef` in its config, and make
  `elementsUsingLooks` see the field it is stored in (today `look` / `frame`), so
  removal and detach find it. en/de labels in the `looks` namespace.
- **New default slot**: add an entry to `DEFAULT_SLOTS` (`{ key, lookKind }`); keys are
  document paths, so no dots. Use `defaultLookFor(key, themes, fallback)` at creation.
  Widget slots are not added by hand: `registerWidgetLooks` generates `<type>` and
  (compose-layer widgets) `<type>_frame` with `widget: type`. The Theme panel lists
  slots by section in `ThemeDefaults.tsx`; a new non-widget slot needs a row there and
  an en/de `slot.<key>` label.
- **Look support for a plugin widget**: give the widget's template setting
  `TemplatePreset`s (they become built-in looks and create the type's look / frame
  slots), and link look values to theme values with `SettingLink.themeVar`. Author
  guide: `packages/plugin-sdk/README.md` ("Looks and themes for your widgets").
- **New frame-capable kind**: add it to `ELEMENT_FRAME_KINDS` (gives it a slot), wrap
  its content in `FramedContent`, and show `ElementFrameSection` in its properties.
  Which further kinds (included scenes, groups) is still open in the plan.

## Text looks (phase 7)

Kind `text`; built-ins `builtin:text.plain`, `.outline`, `.shadow`, `.pill`, `.banner`
(`BUILTIN_TEXT_LOOKS`, all with the same variables: groups `lettering` — open by
default —, `outline`, `shadow`, `panel`). Default slot `text`; `initialTextLook(themes)`
gives new text layers and 3D text the topmost theme's default, else plain (null when a
theme says none).

- 2D: `config.look` on `text` layers, own code in `config.template` / `config.css`.
  `textLookRef(config)` merges the own fields (`TEXT_FIELD_VARS`) into the ref's vars;
  `textLookPath` sends LookSection writes of those keys to the fields. `TextLayer`
  (ComposeLayerStack.tsx) wraps the text in `LookView` and leaves font / colour /
  weight to inheritance; no `config.look` renders exactly as before looks.
  Properties: `TextLookSection.tsx` (hides the colour / weight fields when a look is
  set).
- 3D: `components.text.look` on `text_troika` / `text_canvas`
  (`Text3dLookSection.tsx`); `useTextLook3d` (`textLook3d.ts`) resolves it to plain
  values for the renderers in Viewport.tsx.

## Image looks

Kind `image` for 2D `image` compose layers (rendering: [compose.md](compose.md#image-layer-looks)),
modelled on text looks. Built-ins (`BUILTIN_IMAGE_LOOKS`, ids in `IMAGE_LOOK_IDS`):

- `builtin:image.plain` — the image as-is; variable `radius` (rounds the corners).
- `builtin:image.mask` — the image's alpha cuts a colour; variable `color` (alpha,
  default `#ffffff`, `ref: 'accent'`, group `image`). Its CSS uses `var(--image)` as the
  mask at `var(--image-size)` and hides the `<img>`.

The element hands the look two CSS variables through `LookView`'s `style` prop:
`--image` (a CSS `url(...)` of the asset) and `--image-size` (`imageFitSize(objectFit)`:
`contain` → `contain`, `fill` → `100% 100%`, otherwise `cover`). They are not declared
look variables, so they do not appear in the variables editor.

- Config: `config.look` on `image` layers, read with `imageLookRef(config)`; no look
  renders the plain `<img>` exactly as before looks.
- Default slot `image` (`DEFAULT_SLOTS`). `initialImageLook(themes)` gives new image
  layers (`createKinds.ts`) the topmost theme's default for images, else `null` (no
  look).
- Properties: `ImageLookSection.tsx` (a `LookSection`, vsPrefix `vs-image`, help anchor
  `compose#image-looks`) below the asset / fit settings in `ComposeLayerProperties`.
- `themeFromElements.ts` includes image layers; the Look editor's Preview shows image
  looks on a sample SVG star (passed as `--image`).
- i18n: `looks.json` `builtin.image.{plain,mask}`, `kind.image`, `slot.image`;
  `compose.json` `properties.sectionImageLook` (en "Image look", de "Bilddesign"),
  `help.imageLook`. Help: `compose.md` `{#image-looks}` (en/de).

Motivation: theme presets can ship icon images (image layers, bundled into a
`.vstheme` via preset files) and recolour them with the theme accent. To support that,
SVG files count as image assets (`.svg` in the backend's `routes/shared.ts`
`SUBFOLDER_BY_EXT` / `MIME_BY_EXT`, frontend `assetKind.ts`, AssetManager image upload).

**Decided** (user, 2026-12-17): image-layer colouring / masking goes through looks, not
a direct layer → theme-variable reference, to keep a single theming mechanism.

Chosen by Claude during implementation (not user decisions; open to change): new image
layers start with no look unless a theme names a default; the plain look has a corner
radius variable; `--image` / `--image-size` are injected via `LookView`'s `style` prop
rather than declared as look variables; 3D image nodes are not covered.

## Theme assets

Implemented (merged into `dev` at ebddb74b); plan [../plans/theme-assets.md](../plans/theme-assets.md).
A theme owns project files (any asset kind, VRM/GLB and Live2D models included) and
presets. File-side detail (sections, copy, streaming helpers) is in
[asset-management.md](asset-management.md#theme-assets).

**Decided** (user, 2026-12-17):

- A file belongs to at most one theme, but can be copied (the copy is a separate file
  that can belong to another theme).
- Deleting a theme asks each time whether its owned files / presets stay in the project
  or are deleted with it.
- Moving a preset into a theme moves only the preset, not the files it uses.
- All asset kinds, models included, can be theme-owned.

Storing ownership in the theme doc and Ctrl-drop = copy are Claude's design choices (see
the plan), open to change.

**Ownership.** `Theme.assets?: Record<assetId, true | null>` in the theme mesh doc
(`shared/src/looks.ts`), persisted in column `themes.assets` (migration `063_theme_assets`),
alongside `Theme.presets`. If two themes claim the same file, the first in theme order
wins. A move is one `meshBatch` that clears the old owner and sets the new one, so it is a
theme-doc write and undoes like other edits.

**Frontend helpers** (`frontend/src/mesh/themeAssets.ts`): `assetOwners`, `sectionsOf`,
`moveAsset`, `copyAsset`, `placePreset`, `assetUses`, `themeContents`,
`releaseThemeContents`. `components/editor/ThemeSections.tsx` renders generic per-theme
sections plus a Project section, each a drop target: drop moves, Ctrl/⌘-drop copies. The
section of the theme being edited (`lookEditing`, the theme, or the look's theme) shows
even when empty. It is used by `AssetManager.tsx` and `PresetLibrary.tsx` (preset drag
type `DND_PRESET = application/x-vspark-preset`, JSON `PresetSource`).

`ThemeSections` also takes `onPlace(item, to, copy)` and `itemKey`: each item gets a
context menu with **Move to** / **Copy to** submenus listing the project and every theme
(Move to leaves out the item's current place). Section headers are collapsible (button
`vs-section-toggle`; a collapsed header shows its item count). Collapsed state is
`collapsedSections: string[]` (theme ids, or `__project`) with `toggleSectionCollapsed` in
`layoutStore`, persisted in localStorage key `vspark.collapsedSections` and shared by the
Assets dock and the preset library. `ContextMenu.tsx` carries `role="menu"` /
`role="menuitem"` (submenu items `aria-haspopup`).

File pickers elsewhere in the editor group files by theme through `AssetOptions` /
`AssetSuggestions` and `pickerGroups` — see
[asset-management.md](asset-management.md#file-pickers-grouped-by-theme).

**Deleting a theme.** `LookEditorPanel` uses `useReleaseChooser` (keep / delete); the
delete option lists files that are still in use, found by `assetUses`.

*Extension point:* a new document type that references assets has to be added to
`assetUses` in `themeAssets.ts`, otherwise theme deletion does not list its uses.

**Library commands.** Mailbox requests `library_command`
(`backend/src/mesh/libraryCommands.ts`; shared `LibraryCommand`,
`LibraryReply {ok, error?, message?, newId?, newIds?}`), own projects only:
`copy_asset {projectId, assetId}` duplicates a file or Live2D folder;
`copy_assets {projectId, copies: [{from, id}]}` copies several, with ids chosen by the tab
(so a redo recreates the same ids), all-or-nothing, replying `newIds`;
`delete_assets {projectId, assetIds}` deletes files (row, file or Live2D folder, cached
thumbnail; `deleteAssetFiles` in `assets/fileAssets.ts`);
`create_preset {projectId, name, description, rootKind, payload}` inserts a project preset.
`copyAsset` takes an optional id and fails with `FileAssetError` `id_taken` if it exists.
File copies are undoable: the frontend's `copyAsset` and `copyAssets` both go through
`copy_assets` and record a mesh undo step. Payload-created presets are not undoable
(like uploads) — see
[asset-management.md](asset-management.md#selecting-several-files).

**Theme files.** `theme.json` gains `assets: [ids]`; owned files are packed under
`files/`, Live2D models as folders `files/<id>/<dir>/…` with `manifest` on the files
entry. `packThemeFile` writes the zip to a temp file (fflate `Zip` / `ZipPassThrough`) and
sends it via `peer.blobs.putStream`; import unzips blob ranges into a staging dir
`UPLOADS_DIR/.theme-import-<uuid>`. The former 64 MB whole-file cap is gone (verified
with a 100 MB file). On import, an owned asset reuses an identical existing file only if
no theme owns it or its owner has the same `sourceId`; otherwise a separate copy is
written. `frontend/src/mesh/themeFiles.ts` carries owned ids in export / import plans.

**Export size warning.** `exportTheme(themeId, confirmLarge)` (`mesh/themeFiles.ts`)
checks the packed blob's size from the server reply before fetching the blob; above
`LARGE_THEME_BYTES` (50 MB) it calls `confirmLarge`, and declining returns error
`cancelled`. **Decided** (user, 2026-12-17): warn only when the file is large.

**Help.** `looks.md` `{#theme-assets}` (en/de), plus updates to `{#files}`, `{#presets}`,
the delete-theme section, `presets.md` `{#themes}` and the `assets.md` intro; i18n keys in
the `assets`, `presets` and `looks` namespaces.

## Elements using a look

`elementsUsingLooks` (`mesh/lookActions.ts`) finds frame layers (`config.look`),
text layers, image layers, element frames (`config.frame`), 3D text (`components.text.look`) and
widgets, 2D and 3D, through their composite marker (`slot: 'widget'`, the look at
`<prefix>.look` on the part `widgetLookSite` names; `LookUse.site` holds the document's
collection and prefix). An element whose look goes switches to the next default for its
kind, else the kind's first built-in look (an element frame: none).

## Selecting several looks

Multi-select step 9 (`cb8f9139`; model in
[frontend.md](frontend.md#multi-selection--storelistselectionts)). Selection kind
`look` in `LooksLibrary` (container `vs-looks-list`); a plain click keeps its old
meaning, Ctrl/Shift select. Themes are not selectable. A new chip context menu, acting
on all selected looks when the chip is selected:

- **Duplicate N** — each into its own look's theme, built-ins into the own theme; one
  batch.
- **Move to theme**.
- **Delete N** — a confirmation when no element uses them, else the keep/switch chooser
  once for all.

`removeLooksWithUses` (`mesh/lookActions.ts`) takes `{ lookIds }` and does the elements'
keep/switch changes and the removal in one `meshBatch` — also when removing a theme or
a single look, which previously took two undo steps. Help `looks.md`
`{#select-several}` (en/de). Tests: `lookActions.test.ts` (one question, one undo); e2e
`cov-looks-multiselect.spec.ts`.

## Looks dock rows

`lookGroups(looks, themeId)` (exported from `LooksLibrary.tsx`) returns a theme's
looks grouped by kind, kinds in `sortKinds` order (frame, text, image, then built-in
widgets by name, plugin widgets by plugin, unregistered kinds last); each group in the
theme's order. Since `feature/look-frames-idle-previews` the dock renders
one foldable `KindSection` of preview cards per group (see
[Looks dock (as built)](#looks-dock-as-built)). The
multi-select range order (`ordered`) is built from the same grouping, so a Shift-click
range follows what is shown. Help `looks.md` `{#dock}` (en/de) mentions the grouping.
Test: `frontend/test/lookGroups.test.ts`.

The user asked (2026-12-20) for a theme's looks to be "grouped or at least flagged by
type"; grouping into one row per kind was Claude's choice (it mirrors the built-in
rows), open to change.

## Tests

`shared/test/looks.test.ts`, `backend/test/looks.mesh.test.ts`, frontend
`test/composeFrame.test.tsx`, `lookActions.test.ts`, `elementFrame.test.ts`, `lookGroups.test.ts`; e2e
`cov-looks.spec.ts`, `cov-element-frames.spec.ts`, frame test in `cov-compose`.
Phases 4–6: backend `test/themeFile.test.ts`, frontend `test/themeFiles.test.ts`,
`test/themeFromElements.test.ts`, e2e `cov-theme-files.spec.ts` (plus the widget-look
and found-in-code e2e added with phases 4 and 5). Phase 7: shared
`test/textLooks.test.ts`, frontend `test/textLooks.test.ts`, e2e `cov-text-looks.spec.ts`. Image looks: shared `test/imageLooks.test.ts`, frontend
`test/imageLooks.test.ts`, e2e `cov-image-looks.spec.ts`. Theme assets: backend
`test/themeFile.test.ts`, `test/libraryCommands.test.ts`, `test/looks.mesh.test.ts`;
frontend `test/themeAssets.test.ts`, `test/AssetOptions.test.tsx`,
`test/ThemeSections.test.tsx`, `test/themeExportSize.test.ts`; e2e
`cov-theme-assets.spec.ts` (handles `vs-theme-section`, `vs-project-section`,
`vs-theme-preset-card`, `vs-preset-card`, `vs-section-toggle`; covers the context menu and
collapse).
Widget default frames: shared `test/widgetLooks.test.ts`, frontend
`test/widgetThemeDefaults.test.ts`, `test/kindLabel.test.tsx`; e2e
`cov-element-frames.spec.ts` (widget type frame default step).
Colour sources (steps 1–4): see [Derived colours](#derived-colours-step-1-as-built) and
[Colour sources](#colour-sources-step-4-as-built).
