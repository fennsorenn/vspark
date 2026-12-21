# Plan: Colour sets

> **Status:** design-only — extra-hue placement decided 2026-12-21; fitting still open. Reshapes the colour-sources work of
> [colour-sources.md](./colour-sources.md) (steps 2–4), which is on the branch and not
> released.
> Branch: `feature/colour-sources` (or a follow-up branch from it)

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
  fill and content stay on `accent`. Where `accent-3` goes in Kiraya is still open.
- **[observed]** The backdrop and the window fill can be written as formulas of an accent
  that match Kiraya's current values under monochrome (`color-mix(in oklab, accent 9%,
  surface)` ≈ #eef3ea; `oklch(from accent 0.817 c calc(h - 11))` ≈ #b2cda2), if a later
  step wants them to follow a harmony.
- **[proposed]** (Claude, not yet confirmed) In a set with fixed colours, monochrome
  makes `accent-2` / `accent-3` equal to `accent`; other harmonies build them from the
  accent's hue. This is what keeps Kiraya unchanged under monochrome.
- **[observed]** The colour-sources code today: `packages/shared/src/colorSchemes.ts`
  (sampling, schemes, snapping), `looks.ts` (`COLOR_SLOTS`, `themesWithColors`,
  `themePictureColors`), frontend `components/looks/pictureColors.tsx`
  (`ProjectColors`, `ElementColors`, blending) and `ColorSourceSettings.tsx`.
- **[observed]** Per-kind default looks already exist (widget default frames); the
  theme's default colour set can follow that pattern.

## Open

- **Fitting:** the prototype anchors the template on the main colour and lets a range
  pick a colour close to one already chosen, so a picture with one hue family gives three
  near-identical hues (adjacent on a mostly-blue cover). Options: require a minimum
  difference between picked hues, or let the template rotate freely instead of anchoring
  on the main colour.
- **Angle setting:** only meaningful for a base-colour set (nothing to fit to).
- **Plugin SDK:** how a plugin declares a project-wide picture (next to the per-widget
  `picture`).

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
