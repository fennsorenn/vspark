# Themes and looks

Status: phases 1–3 of [../plans/themes.md](../plans/themes.md) **implemented** (in `dev`):
look model + frame looks, Looks dock + editor, frames on elements. Phases 4–7 (widgets
onto the model, variable discovery for custom code, theme files, text styles) are
**planned** — see the plan.

A **look** is a reusable design for one kind of element (today only `frame`). A
**theme** is a project-wide, ordered set of looks plus theme variables and per-slot
defaults. Elements *refer* to a look and may set their own values.

## Decisions (user, 2026-12-16)

**Decided** — reversing these needs the user's agreement:

- Themes are project-wide (stored in the project, travel with the archive); reuse
  across projects is export / import.
- The theme list order is the order of looks in every picker and decides defaults
  (topmost theme that names one wins).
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
- Theme files (phase 6) will be a zip (`theme.json` + `files/`), like the `.vspark`
  project archive.

Still to confirm with the user (Claude's interpretation): "right drawer" = the
right-hand Properties panel, which is where the look/theme editor is shown today.

## Model — `@vspark/shared/looks` (`packages/shared/src/looks.ts`)

- `VarDecl` — one variable: `type` (`color | length | number | font | text | enum |
  toggle | image`), `label?`, `order?`, `default?`, `ref?` (theme variable key),
  `value?` (the look's own value), `options` / `alpha` / `min` / `max` / `step`,
  `group?`. `VarDecls` is keyed by variable key; a removed key is stored as `null`
  (mesh documents cannot drop a key).
- `Look` — `{ id, themeId (null = built-in), kind, name, template, css, vars, order? }`.
- `Theme` — `{ id, projectId, name, sourceId, version, order, own, vars, defaults }`.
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
URLs). Other helpers: `sortThemes`, `findLook` (project looks, then built-ins),
`defaultLookFor(slot, themes, fallback)`, `looksForPicker(kind, looks, themes)`.

### Built-in looks and slots

- `BUILTIN_FRAME_LOOKS` (`FRAME_LOOK_IDS`: `builtin:frame.solid | dashed | double |
  glow | gradient | image`), collected in `BUILTIN_LOOKS`. In code, not stored.
- `ELEMENT_FRAME_KINDS` = `image, video, camera_view, browser, feed`; `canHaveFrame`.
- `DEFAULT_SLOTS` — the keys a theme can name a default for: `frame` (frame layers) and
  `<kind>_frame` per frame-capable kind (`frameSlotKey`). `defaultFrameFor(kind,
  themes)` gives a new element's frame (none when no theme names one).
- `LOOK_KINDS` — kinds a theme can hold (the dock's "+ Look"); today `['frame']`.
- Legacy frames: `legacyFrameLook` / `frameConfigWithLook` convert the pre-look frame
  config (`mode` / `style` / `color` / …) into `config.look` (+ own `css` for old custom
  declarations). Used by migration 060 and when an old-shape config arrives (old
  preset, REST-created layer).

## Storage and sync

- Migration `059_themes_looks` creates `themes` and `looks`; `060_frame_looks`
  converts existing frame layers.
- Mesh models `theme` (parent: project) and `look` (parent: theme) in
  `shared/src/models.ts`; resources + `BINDINGS` in `backend/src/sync/resources.ts` and
  `backend/src/mesh/index.ts` (a look needs its theme to exist). Both tables are in
  `backend/src/projectArchive/tables.ts`. Recipe: [mesh.md](mesh.md).

## Frontend

- `src/mesh/looks.ts` — `useThemes` / `useLooks` / `*Now`, create / move / remove,
  field writes and previews (`setThemeField`, `previewLookField`, …).
- `src/mesh/lookActions.ts` — `elementsUsingLooks` (scans `config.look` and
  `config.frame`), `detachUse` / `switchUse` / `removeLooksWithUses` (the removal
  choice), `saveAsLook`, `duplicateLook`.
- `components/looks/` — `LookView` (renders an element through a look: root with vars,
  CSS wrapped in `@scope`, template sees `vars`, `name`, `Content`; content is passed
  through a stable context component so it does not remount), `LookVarsEditor` (source
  icons), `LookPicker` (None / Custom / themes / built-in), `LookSection`,
  `LooksLibrary` (bottom dock "Looks" tab; looks are draggable as `DND_LOOK`),
  `LookEditorPanel` (shown in place of the Properties panel while
  `editorStore.lookEditing` is set).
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
  `editing`) and `compose.md` `#frames` / `#element-frames`. See
  [i18n-help.md](i18n-help.md).

## Extending

- **New look kind** (e.g. a widget, phase 4): add built-in `Look`s (stable
  `builtin:<kind>.<name>` ids) to `BUILTIN_LOOKS`, add the kind to `LOOK_KINDS`, render
  the element through `LookView` with a `LookRef` in its config, and make
  `elementsUsingLooks` see the field it is stored in (today `look` / `frame`), so
  removal and detach find it. en/de labels in the `looks` namespace.
- **New default slot**: add an entry to `DEFAULT_SLOTS` (`{ key, lookKind }`); keys are
  document paths, so no dots. Use `defaultLookFor(key, themes, fallback)` at creation.
- **New frame-capable kind**: add it to `ELEMENT_FRAME_KINDS` (gives it a slot), wrap
  its content in `FramedContent`, and show `ElementFrameSection` in its properties.
  Which further kinds (included scenes, groups) is still open in the plan.

## Tests

`shared/test/looks.test.ts`, `backend/test/looks.mesh.test.ts`, frontend
`test/composeFrame.test.tsx`, `lookActions.test.ts`, `elementFrame.test.ts`; e2e
`cov-looks.spec.ts`, `cov-element-frames.spec.ts`, frame test in `cov-compose`.
