# Plan: Themes and looks

> **Status:** phases 1–6 done (merged into `dev`: 4 `feature/themes-widget-looks`,
> 5 `feature/themes-var-discovery`, 6 `feature/themes-files`); phase 7 (text styles) in
> progress on `feature/themes-text-styles`. Module doc:
> [../modules/looks.md](../modules/looks.md).

> Branch: one `feature/themes-<phase>` branch per phase below, each merged into `dev`.
> This plan is the seed context for the implementing session. It is a starting point,
> not an airtight spec — the worker is interactive and may ask to refine it.

## Goal

Let a streamer give their overlays one consistent design and carry it between
projects and people. A **look** is a reusable design for one kind of element (a frame,
a chat overlay, a goal widget, later text styles). A **theme** is a named, ordered,
exportable set of looks, shared variables (palette, fonts, sizes), per-kind defaults
and optionally presets. Elements *refer* to a look and can override its variables, so
changing a look or a theme restyles everything using it.

Starting point: frames become looks, and an element (image, video, camera, …) can
carry a frame, so dropping an image into a scene can produce a framed image in one
step.

## Constraints

Decisions are the user's, 2026-12-16 (this design conversation) unless noted.

- **[decided]** Themes are **project-wide** (stored in the project, travel with the
  project archive), not installed app-wide. Reuse across projects = theme export /
  import.
- **[decided]** The project's themes form a **sortable list**. The order is the order
  of looks in every look picker, and decides defaults: for an element kind, the
  default look comes from the topmost theme that names one (a theme may name
  "None" to switch a kind off), then the built-in default.
- **[decided]** **Elements refer to a look** (look id + their own overrides); editing
  the look updates every element using it. Editing an element's code detaches it into
  "Custom" (copied code, as today).
- **[decided]** **Variable values are stored separately from the code** (no longer
  written into the element's CSS text). Existing widgets are migrated once.
- **[decided]** Variables are set on **three levels: theme → look → element**, each
  overriding the one before. Look variables don't have to exist on the theme level.
  A look variable's default is a literal or an **explicit reference** to a theme
  variable (`theme.accent`), type-checked; no implicit matching by name.
- **[decided]** A theme's look reads theme variables from **its own theme**.
  **Built-in looks** read from the **topmost theme that defines the variable**, so a
  theme on top restyles the built-in widgets too (consequence: for built-in looks,
  reordering themes changes placed elements).
- **[decided]** Variables can be used in **both the CSS and the HTML** of a look
  (e.g. a window-styled frame showing a title bar text). Values may refer to the
  element: `{name}` = the element's name.
- **[decided]** Override UI: each value shows an **icon for its source** (theme,
  look or element). The tooltip says what it is bound to ("From theme Cozy: accent =
  #ff8800"). The icon is clickable — resetting to the bound value — only when the
  value is set on the level being edited (element icon in an element's properties,
  look icon in the look editor). Live preview while dragging works on every level
  (mesh preview channel).
- **[decided]** Removing a theme or a look that elements use opens a dialog where the
  **user picks**: keep as custom (code and fully resolved values baked into each
  element, nothing changes on stream), switch to the next default, or cancel.
- **[decided]** Theme files carry a **stable theme id and a version**; importing a
  newer version of an installed theme replaces it in place, element references and
  overrides survive, overrides of variables that no longer exist are dropped. The
  update UI may come later; the format has it from the start.
- **[decided]** Frames attach to elements as part of the element (not a separate
  layer): the frame is drawn **inside** the element's box (content shrinks by the
  frame), rounded corners clip the content. Default frames are **configurable per
  element kind** (images and videos can get different frames). The `frame` layer kind
  stays for free-standing frames.
- **[decided]** UI placement: themes and looks are **listed** in a bottom-dock
  drawer ("Looks", next to Assets / Presets); **editing** a theme or look happens in
  the right-hand side. *Interpretation (Claude, to confirm):* selecting a theme or
  look in the dock shows its editor in the right-hand Properties panel, as selecting
  a layer does.
- **[decided]** Themes may include **custom presets** (shown in the Preset library
  under the theme's name, removed with the theme).
- **[decided]** Built-in looks get much richer variables: colours, spacing, sizes,
  borders for basically everything (shared vocabulary below).
- **[decided]** Theme creation lists customized objects to pick from, filterable by
  how far they were customized.
- **[decided]** Deferred: **frames as slots** (a placed frame as a drop target that an
  image fills).
- **[observed]** Today a widget's look is copied into the element: `TemplatePreset
  { id, template, css }` (`shared/src/composites.ts`, built-ins in
  `shared/src/compositeLooks.ts`), look settings are CSS custom properties written into
  `config.css` (`writeCssVar`), and `matchTemplatePreset` recognises a look by comparing
  code with the variable values stripped. Plugins add looks the same way (Spotify).
- **[observed]** Frames today: `frame` compose layer, `FrameConfig` in
  `frontend/src/components/editor/composeFrame.ts` — `mode: css | image`, five CSS
  styles plus `custom` (inline declarations only, via `parseCssDeclarations`),
  `color` / `color2` / `thickness` / `radius`, image mode as 9-slice `border-image`.
- **[observed]** Text layers have size (px / %), colour, align, weight, allowHtml; no
  outline, shadow or background.
- **[observed]** The Preset library (`backend/src/presets/`) serialises subtrees with
  optional embedded files (`presets/assets.ts`: base64 or hash match) — reuse for theme
  files and theme presets.
- **[observed]** New synced document types follow the recipe in
  [mesh.md](../modules/mesh.md) (model in `shared/src/models.ts`, `defineResource`,
  `BINDINGS`, migration); the mesh is the only client↔server channel.

## Model (proposal — refine in phase 1)

- **`theme`** document (parent: project), persisted:
  `{ id, projectId, name, sourceId, version, order (fractional index), own: boolean,
  vars: VarDecl[], defaults: Record<ElementKind, lookId | null> }`.
  `own`: the project's own theme, created on demand ("Save as look" lands there).
  `sourceId` + `version`: identity of an imported theme for updates.
- **`look`** document (parent: theme), persisted:
  `{ id, themeId, kind, name, template, css, vars: VarDecl[] }`.
  `kind`: what it styles — `frame`, `chat`, `goal`, `countdown`, …, later `text`;
  plugin kinds qualified `<plugin>:<type>`.
- **`VarDecl`**: `{ key, type, label?, default: literal | { ref: 'theme.<key>' } }`,
  types: `color`, `length`, `number`, `font`, `text`, `enum(options)`, `image`
  (an asset id, resolved to its URL — keeps file references out of CSS text, so
  export and import only remap ids).
- **Built-in looks**: in code, stable ids (`builtin:frame.solid`,
  `builtin:chat.bubbles`), same shape, not stored.
- **On an element**: `look: { id: string | null, vars: Record<key, value> }` next to
  the existing template / css fields (`config.look` on layers,
  `components.feed.look` on 3D feed nodes, `config.frame` for an element's frame).
  `id: null` = Custom: the element's own template / css are used, as today.
- **Rendering**: resolve vars element → look → theme → fallback; CSS gets them as
  custom properties `--<key>` on the look's root, the template as `vars.<key>`; `{name}`
  in text values is replaced with the element's name. A frame look's template
  places the framed content with a slot component (`<${Content} />`).

### Shared variable vocabulary (built-in looks)

Colours: text, accent, surface (background), track, border, shadow, name (chat).
Text: font, size, weight, line height, letter spacing, uppercase.
Box: padding, gap, radius, border width, shadow.
Motion: entry animation (none / fade / slide / pop), duration.
Settings UI groups them (Colours / Text / Spacing / Border / Motion), collapsible;
variables a look does not use are hidden for that look (the current rule "every look
of a widget declares the same CSS variables" is replaced by per-look declarations).

## Phases

1. **[implemented]** **Look model + frame looks.** `theme` / `look` docs and tables; `VarDecl` and
   resolution; built-in frame looks (the five styles + image 9-slice as looks with an
   `image` variable); `frame` layer refers to a look; custom = scoped stylesheet +
   optional HTML (not inline declarations only); migrate existing frame layers
   (style → built-in look id, color / color2 / thickness / radius → vars).
2. **[implemented]** **Looks dock + editor + cascade UI.** Bottom drawer listing themes (drag to sort)
   and their looks by kind, plus Built-in; editor in the right-hand Properties panel
   for a theme (vars, defaults per kind) and a look (code, vars); source icons with
   reset and tooltip; "Save as look" (into the own theme) and "Edit look" from an
   element.
3. **[implemented]** **Frames on elements.** A Frame section on image, video, camera view, browser and
   feed layers; frame drawn inside the box, clipping corners; per-kind defaults from
   theme order on create / drop; Alt-drop places without a frame; context menu
   Frame ▸ / Remove frame; dropping a frame look from the dock onto an element; a
   frame marker in the tree. Which further kinds (included scenes, groups) is open —
   groups need bounds, unchecked.
4. **[implemented]** **Widgets onto the model + richer built-ins.** Chat and stream widgets (and plugin
   looks via the SDK) refer to looks; one-time migration pulls values out of existing
   `config.css` into `look.vars` and sets `look.id` where the code matches a built-in;
   built-in looks rewritten on the shared vocabulary. Plugin SDK: looks declare vars
   (minor SDK bump).
5. **[implemented]** **Variable discovery for custom code.** Custom (detached) code: variables found in
   CSS (`--x:`) and HTML (`vars.x`), type guessed from the value (colour, length,
   number, font, else text), optional annotation comment for type and label
   (`--glow: #f0f; /* @color Glow */`); shown as "Template variables".
6. **[implemented]** **Theme files.** Create theme: list of customized objects grouped by degree (code
   edited / other built-in look / settings only), pick, name looks; presets can be
   added; export as a file with embedded assets (reuse `presets/assets.ts`); import
   (new theme, or update in place by `sourceId` + version); removal dialog.
7. **[WIP]** **Text styles.** Text layers (incl. alert captions) and, where the renderer allows,
   3D text get text looks: font, size, colour, weight, outline, shadow, background,
   padding.

Implemented phases 4–6 differ from the sketch above in places (e.g. widget looks keep
their existing CSS variable names; the theme file is `.vstheme` with format
`vspark.theme.v1`); the module doc [../modules/looks.md](../modules/looks.md)
describes what was built.

Each phase: i18n (en + de), help pages and `HelpButton`s (new `looks` / `themes`
topics), `vs-` handles + `controls.mjs bless`, Vitest + e2e per the testing table in
`CLAUDE.md`.

## Out of scope

- Frames as slots (deferred, see above).
- Alert *layouts* as looks — an alert's arrangement travels as a preset in a theme.
- App-wide theme installation.
- A theme marketplace / browsing themes online.

## Open questions

- Confirm the right-side interpretation (editor in the Properties panel).
- Further element kinds for frames (included scenes, groups).
- ~~Exact file format (zip vs JSON with base64)~~ **Decided** (user, 2026-12-16): a zip
  holding `theme.json` + `files/`, like the `.vspark` project archive.

## Acceptance / verification

- Per phase: `pnpm lint`, Vitest (shared resolution / migration tests, backend
  resource and archive tests, frontend hooks), e2e for the dock, editor, frame on
  drop, import / export.
- Existing projects open unchanged after each migration (frames and widgets look the
  same, placed widgets still show their look, not Custom).

## Output

Merge each phase into `dev`; releases only with the user's approval.
