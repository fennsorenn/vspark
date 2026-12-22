# Plan: Colour sets

> **Status:** in progress on `feature/colour-sets` (started 2026-12-21), branched from
> `feature/colour-sources`. Approach steps 1–3 and 5 implemented (2026-12-21, commits
> f5dcaeb0..1fe0904b; as built: [looks.md](../modules/looks.md#colour-sets--frontend-phase-3-as-built));
> step 4 (plugin SDK project-wide pictures, with the three set modes) implemented
> 2026-12-22 (commit ada05583; as built: [looks.md](../modules/looks.md#dynamic-sets-and-plugin-picture-sources-as-built));
> the Kiraya theme update still to do. Reshapes the colour-sources work of
> [colour-sources.md](./colour-sources.md) (steps 2–4), which is on the branch and not
> released.

## Goal

Colours become their own kind of look — a **colour set** — instead of values inside a
theme plus separate "follow a picture" settings. A theme's default colour set holds its
colours; looks and elements pick a set; everything about where colours come from
(fixed values, a base colour with a harmony, a picture) is a property of the set.

## Constraints

- **[decided]** (user, 2026-12-21) Colour sets are a kind of look, like frames and text
  looks.
- **[decided]** (user, 2026-12-21) A theme has a default colour set. It *replaces* the
  theme's colour values — not a second place to store them. Fonts, sizes and spacing stay
  theme values.
- **[decided]** (user, 2026-12-21) Looks declare a colour-set property, usually falling
  back to the theme's default set.
- **[decided]** (user, 2026-12-21) Elements can switch to another colour set and can
  override individual colours of it.
- **[decided]** (user, 2026-12-21) The picture source is a property of the colour set.
  Proposed by Claude and accepted: sources are kinds that work in any project — none
  (the set's own colours), this element's picture, a project-wide picture a plugin
  publishes (e.g. "Spotify: current cover", present without a widget), an image file in
  the theme, later screen capture. A specific element (by id) only as an element-level
  override, since ids do not survive a `.vstheme` export.
- **[decided]** (user, 2026-12-21) The scheme splits in two: **harmony** (mono, two
  colours, adjacent, triad, tetrad) and **intensity** (balanced, high contrast, vibrant,
  soft).
- **[decided]** (user, 2026-12-21) With a picture, colours stay sampled: a harmony is a
  template fitted onto the colours the picture has, not hues constructed at fixed
  angles. Built colours only where the picture has nothing near a part of the template.
  Harmonies also work without a picture, from a base colour.
- **[decided]** (user agreed to Claude's proposals, 2026-12-21):
  1. The theme's default set holds the standard slots plus any custom colour values;
     looks keep linking by name (`frame`, `accent`), resolved against the active set.
  2. A group's colour set flows into its children unless a child picks its own.
  3. Frame and content: with no set chosen on the element, each look uses its own
     declared set; a set chosen on the element applies to both.
  4. Overriding one colour (e.g. `accent`) on an element changes every look value
     linked to it inside that element, frame included. Overriding a single look value
     (e.g. `sp-color`) stays as it is.
  5. Text layers get the colour-set choice too.
- **[decided]** (user, 2026-12-21) Replaces the project "Theme colours follow" setting
  (`look_settings`, migration 065) and the element Colours section (`config.colours`).
  Nothing of it is released, so no user migration is needed.
- **[decided]** (user, 2026-12-21, after the example sheet) A harmony's 3rd and 4th
  colours go into new slots `accent-2` / `accent-3` (each with a readable text colour),
  not onto existing slots. The Kiraya Fern theme defaults to the monochrome harmony so it
  looks as it does now, but its looks link `accent-2` / `accent-3` where a second or
  third accent fits, so picking another harmony shows them.
- **[decided]** (user, 2026-12-21, after a sheet of six placements on the real Kiraya CSS)
  Kiraya links `accent-2` to its frame outlines and window buttons ("V1"); title, window
  fill and content stay on `accent`. 
- **[observed]** The backdrop and the window fill can be written as formulas of an accent
  that match Kiraya's current values under monochrome (`color-mix(in oklab, accent 9%,
  surface)` ≈ #eef3ea; `oklch(from accent 0.817 c calc(h - 11))` ≈ #b2cda2), if a later
  step wants them to follow a harmony.
- **[decided]** (user, 2026-12-21) Fitting: a picked hue must differ from the hues already
  picked by a minimum amount; where the picture has nothing far enough away, the colour
  is built.
- **[decided]** (user, 2026-12-21) `accent-2` / `accent-3` and harmonies are built as the
  first step of colour sets, not added to the colour-sources settings being replaced.
- **[decided]** (user, 2026-12-21) Kiraya puts `accent-3` on the cover rim and ♪, names in
  lists, row lines and desktop dots (dots as a light shade of `accent-3`); names use
  `readable(var(--accent-3), var(--surface), 4)` so they look unchanged under monochrome.
- **[decided]** (user, 2026-12-21) In a set with fixed colours, monochrome
  makes `accent-2` / `accent-3` equal to `accent`; other harmonies build them from the
  accent's hue. This is what keeps Kiraya unchanged under monochrome.
- **[observed]** The colour-sources code today: `packages/shared/src/colorSchemes.ts`
  (sampling, schemes, snapping), `looks.ts` (`COLOR_SLOTS`, `themesWithColors`,
  `themePictureColors`), frontend `components/looks/pictureColors.tsx`
  (`ProjectColors`, `ElementColors`, blending) and `ColorSourceSettings.tsx`.
- **[observed]** Per-kind default looks already exist (widget default frames); the
  theme's default colour set can follow that pattern.

## Open

- **Angle setting:** only meaningful for a base-colour set (nothing to fit to).
- **[decided]** (user, 2026-12-22) Plugin SDK, option B (chosen over "follow another
  element's picture"): `SharedPlugin` gains `pictureSources` — a project-wide picture
  computed from the project's feed fields, like a widget type's `picture` but without an
  element. A dynamic set can follow one (e.g. Spotify's current song); it falls back
  while the source gives no picture or the plugin is missing.
- **[decided]** (user, 2026-12-22) Three set modes: **explicit** (colours by hand),
  **harmonic** (hues by hand), **dynamic** (hues from a source: the element's picture or
  a plugin picture source; has the fallback). Replaces "dynamic = harmonic with a
  source".

- **[decided]** (user, 2026-12-21) Two more harmonies with two colours: main + adjacent
  and main + inverse (complementary); with these `accent-2` and `accent-3` are the same.
- **[decided]** (user, 2026-12-21) A set that samples a picture needs a fallback for when
  there is no picture (no song playing). Explicit or by order: open.
- **[decided]** (user, 2026-12-21) A scene's or a group's colour set replaces the default
  set for everything inside it; a look that names its own set keeps it, and an element's
  explicit choice wins over both. Scenes and groups are just more links in the chain:
  element's choice → look's own set → nearest group's set → … → scene's set → theme's
  default set.
- **[decided]** (user, 2026-12-21) A colour set has two modes: **explicit colours** (each
  colour picked by hand) or **harmonic** (a Paletton-style picker: harmony, hues, intensity
  generate the colours). Static sets can use either. A source (picture) drives the same
  harmonic picker automatically.
- **[decided]** (user, 2026-12-21) The harmonic mode has its own controls for how light and
  how strong the colours are (no template set, no fixed profiles only).
  **[proposed]** (Claude): per role — background (backdrop, surface, row), frame (frame,
  line), text (text, muted), accents — a lightness and a strength slider; the intensities
  (balanced, high contrast, vibrant, soft) become presets that fill these sliders. With a
  source the same sliders set the targets the picture's colours snap to.
- **[decided]** (user, 2026-12-21) Fallbacks: the theme names a **fallback set**, which
  must be static (no source). Each set may name an explicit fallback; while a set has no
  picture the walk follows those fallbacks and ends at the theme's fallback set (also on a
  loop or a missing set).
- **[decided]** (user, 2026-12-21) Scenes get a colour-set picker (e.g. a screen-capture
  set only on scenes that have a screen capture).

## Proposed data model (Claude, 2026-12-21, approved by the user with "go ahead" — as amended by the decisions above)

- A colour set is a `Look` with `kind: 'colours'`, no template or CSS. Its variables are
  the colour slots (`backdrop` … `accent-3`, custom colours too) plus its properties as
  ordinary variables: `source` (none / this element's picture / …), `harmony`,
  `intensity`. So the Looks dock, the look editor and element overrides work for it as
  for any look; an element can override `harmony` as well as `accent`.
- The theme's default set is `theme.defaults.colours` (the existing per-kind defaults).
  Theme colour values leave `theme.vars`; fonts, sizes and spacing stay.
- A look names its set like it names its frame: `look.colours?: string | null` (absent:
  the theme's default). An element's choice and colour overrides: `config.colours`, a
  `LookRef` (`{ id, vars }`), replacing today's `{ follow, scheme }`.
- Resolution of a look variable with a colour `ref`: element's set override → element's
  set → look's set → its theme's default set (built-in looks: topmost theme's default
  set) → `decl.default`. Non-colour refs still read `theme.vars`.
- Superseded (user, 2026-12-21): explicit / harmonic modes and the theme's static
  fallback set, see Constraints.
- Pictures are applied in the frontend (as today): a context maps set id → computed
  colours, which resolution reads instead of the set's stored values.
- Dev databases: a migration turns each theme's colour values into its default set and
  drops `look_settings`. (Themes are not in any release yet: v0.22.0 predates them.)

## Future idea (not planned)

- (user, 2026-12-21) 3D scene lights as another consumer of colour sets.

## Approach (outline, to refine once the open points are settled)

1. Shared: a colour-set look kind (vars = colour slots + source / harmony / intensity
   properties); resolution order element override → element's set → look's set → theme
   default set; harmony fitting in `colorSchemes.ts`.
2. Move theme colour values into each theme's default set (theme import / `.vstheme`
   included); drop `look_settings` and `config.colours`.
3. Frontend: colour-set picker on elements (with "(default)"), per-colour overrides,
   palette preview cards in the Looks dock, cascade through groups and included scenes.
4. Plugin SDK: project-wide pictures.
5. i18n (en + de), help, `vs-` handles + bless, unit + e2e tests.

## Acceptance / verification

- `pnpm lint`, Vitest (shared, frontend, backend) and the related e2e specs pass.
- A theme whose default set follows "Spotify: current cover" recolours on install in a
  fresh project; without the plugin it shows the set's own colours.

## Output

Merge into `dev` after the user approves.
