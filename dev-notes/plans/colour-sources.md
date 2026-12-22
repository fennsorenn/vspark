# Plan: Derived colours, colour slots and colour sources

> **Status:** steps 1–4 implemented on the branch, not merged — step 1 (derived colours:
> 9c660c31, 2cf00e9e, 526207ab, bda4731e), step 2 (colour slots: fb167ec8), step 3
> (sampling schemes: 02039f8c), step 4 (colour sources: 99f13f44). Still open: e2e for
> the new step 2–4 controls (being run next); removing the "Album colours" toggle from
> the user's local Kiraya theme. As built: [looks.md](../modules/looks.md#derived-colours-and-colour-sources-planned--wip).
> Note (as built): schemes / targets / snapping ended up in `packages/shared/src/colorSchemes.ts`;
> `lib/imageColors.ts` only loads and caches a picture's colours.
> Branch: `feature/colour-sources` (from `feature/image-colors`)

## Goal

A theme's colours can be recoloured from a picture — a song's cover now,
other sources (screen capture) later — for one element or the whole project,
frames included, without changing the looks. To get there, colour values can
be derived from other colours (CSS syntax), themes share a standard set of
colour slots, and a sampler turns a picture into a full set of slot colours.

## Constraints

- **[decided]** (user, 2026-12-21) Recolouring overrides the theme values a
  look follows (by `ref`); looks need no changes. Colours a look hardcodes stay.
- **[decided]** (user, 2026-12-21) Frames take the picked colours too; the
  base set of colour slots is large enough to colour a frame fully.
- **[decided]** (user, 2026-12-21) Every element can use it; there is also a
  project-wide switch so the whole theme follows a colour source. Sources are
  open-ended: a widget's picture now (Spotify cover), screen capture later.
- **[decided]** (user, 2026-12-21) Derived colours: theme, look and element
  values can be formulas of other values, written in CSS syntax (relative
  colours `oklch(from var(--accent) calc(l - 0.1) c h)`, `color-mix()`,
  `contrast-color()`), computed by vspark itself (not left to the browser).
  A formula can live in its own value or directly in a setting.
- **[decided]** (user, 2026-12-21) Sampling: from a few base colours, the
  targets for the other slots come from lightness (etc.) adjustments; each
  target snaps to a close colour actually in the picture, else stays the
  target. Several schemes to pick from (monochrome, two colours, high
  contrast, …).
- **[decided]** (user, 2026-12-16) A look follows a theme value only through
  an explicit `ref`, never by name. So `var(--x)` in a theme value means that
  theme's `x`; in a look or element value it means the look's own `x`.
- **[observed]** `resolveLookVars` (`packages/shared/src/looks.ts`) is the one
  place values are resolved (element → look → theme via `ref` → default);
  `lookRootProps` turns them into custom properties. The theme editor builds
  its rows from the theme's raw values.
- **[observed]** Built-in widgets link their look values to shared theme value
  names (`WIDGET_THEME_VARS`: font, text, accent, surface, track, radius,
  shadow, gap, padding); plugins name theirs with `SettingLink.themeVar`.
- **[observed]** `ImageColors` (`lib/imageColors.ts`, `feature/image-colors`)
  samples a picture in the browser (48×48 canvas, CORS).

## Files in scope

- `packages/shared/src/colorFormula.ts` (new) — parse and compute CSS colour
  formulas; colour spaces, `calc()`, gamut mapping.
- `packages/shared/src/looks.ts` — resolve formulas in theme / look / element
  values; standard colour slots and their default formulas; overrides.
- `packages/frontend/src/components/looks/LookVarsEditor.tsx` (+ a colour
  formula control) — formula mode with swatch, errors, an "adjust" helper.
- `packages/frontend/src/lib/imageColors.ts` — schemes, targets, snapping.
- Colour sources: project setting (Looks dock), element setting, the widget
  type's `picture` (shared composites + plugin SDK), `LookView` overrides.
- i18n `looks` / `compose` (en, de), help `looks.md` / `compose.md`, tests.
- Local Kiraya Fern theme (not committed): slot renames, default formulas.

## Out of scope

- Screen capture as a source (later; the source model must allow it).
- Colours a look hardcodes in its CSS.
- Changing the theme → look → element order of values.

## Approach

1. **Derived colours.** `colorFormula.ts`: `rgb/hsl/hwb/lab/lch/oklab/oklch`
   with `from` (relative colours) and `calc()` over the channel keywords,
   `color-mix(in <space>, …)`, `contrast-color()`, `var(--x[, fallback])`,
   hex / named / absolute colours. Output a plain `#rrggbb[aa]` (gamut-mapped
   in OKLCH). A value is a formula when it uses `var(`, `color-mix(`,
   `contrast-color(` or `from`; other values pass through as before.
   `resolveLookVars` computes formulas: a theme value in its theme's scope, a
   look / element value in the look's scope; loops and unknown names give an
   error on the value (shown in the editor) and its fallback. `ResolvedVar`
   gains `formula` and `error`. Editor: the colour field switches to a formula
   field with a swatch of the result; an "adjust" helper writes the formula
   (base value, lightness / saturation / hue / transparency sliders, mix).
2. **Colour slots.** Shared colour slots `backdrop, surface, row, frame,
   frame-text, line, text, muted, accent, accent-text, track` with default
   formulas for the derived ones (`accent-text = contrast-color(accent)`,
   `track`, `muted`, `line`, …) that a theme can replace; built-in looks and
   frames reference them; Kiraya renames `window → frame`, `border → line`,
   `desktop → backdrop`.
3. **Schemes, targets, snapping.** Base colours by scheme (monochrome, two
   colours, high contrast, vibrant, soft); the theme's own formulas run on
   them for the targets; each target snaps to the nearest picture colour
   within a threshold (OKLab ΔE), readability re-checked, slots kept apart.
   First shown as a sheet over 13 real covers, one column per scheme.
4. **Colour sources.** A source yields a slot set over time ("a widget's
   picture" first; types declare `picture(fields)`; image layers use their
   image). Project-wide: "Theme colours follow: none / <source>" (+ scheme);
   per element: follow the project / keep theme colours / its own picture.
   Overrides apply in resolution (theme values by slot, keeping the theme's
   alpha); content and frame. Colour changes blend (~1 s).

Screenshots after every step.

## Acceptance / verification

- `pnpm lint`, Vitest (shared formula tests against known CSS results;
  resolution scopes, loops, errors; frontend editor and override tests).
- e2e for the new controls (`vs-` handles blessed); screenshots per step.
- Help (en/de) for formulas, slots, sources.

## Output

Merged into `dev` only with the user's approval.
