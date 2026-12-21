/**
 * Looks and themes (plan: dev-notes/plans/themes.md).
 *
 * A **look** is a reusable design for one kind of element — a frame, later a
 * chat overlay, a widget, a text style: an htm template (may be empty), a
 * stylesheet scoped to the element, and typed **variables**. A **theme** is a
 * project's named, ordered set of looks plus theme variables (a palette) and
 * per-kind defaults.
 *
 * An element *refers* to a look (`LookRef`: the look's id and the element's
 * own values). Values resolve element → look → theme → fallback:
 *  - the element's value, when it set one;
 *  - else the look's variable: a reference to a theme variable (`ref`) when
 *    that theme defines it, else its `default`.
 * A theme's look reads its own theme; a built-in look reads the topmost theme
 * defining the variable (user decision 2026-12-16).
 *
 * The CSS sees every variable as a custom property `--<key>` on the look's
 * root, the template as `vars.<key>`; a `toggle` is also a `data-<key>`
 * attribute on the root, so CSS can switch on it (`:scope[data-fill]`).
 */
import {
  COMPOSITE_TYPES,
  matchTemplatePreset,
  onCompositeTypeChange,
  readCssVar,
  withPx,
  type CompositeSetting,
  type CompositeTypeDef,
  type TemplatePreset,
} from './composites.js';
import {
  computeColor,
  isColorFormula,
  type ColorError,
} from './colorFormula.js';
import {
  COLOR_SCHEMES,
  COLOUR_ROLES,
  DEFAULT_SCHEME,
  DEFAULT_SPREAD,
  HARMONIES,
  fitHarmony,
  harmonicColors,
  harmonyHues,
  intensityLevels,
  schemeColors,
  type ColorScheme,
  type FitHue,
  type Harmony,
  type PictureColor,
  type RoleLevels,
} from './colorSchemes.js';
export {
  COLOR_SCHEMES,
  COLOUR_ROLES,
  DEFAULT_SCHEME,
  DEFAULT_SPREAD,
  HARMONIES,
  INTENSITIES,
  MIN_HUE_GAP,
  fitHarmony,
  harmonicColors,
  harmonyHasSpread,
  harmonyHues,
  harmonyOffsets,
  intensityLevels,
  pictureColors,
  schemeColors,
  type ColorScheme,
  type ColourRole,
  type FitHue,
  type Harmony,
  type Intensity,
  type PictureColor,
  type RoleLevel,
  type RoleLevels,
} from './colorSchemes.js';
export {
  computeColor,
  contrastRatio,
  formulaNames,
  isColorFormula,
  parseColor,
  convert as convertColor,
  toHex,
  adjustFormula,
  readAdjust,
  NO_ADJUST,
  type ColorAdjust,
  type Color,
  type ColorError,
  type ColorSpace,
} from './colorFormula.js';

export type VarType =
  | 'color'
  | 'length'
  | 'number'
  | 'font'
  | 'text'
  | 'enum'
  | 'toggle'
  | 'image';

export type VarValue = string | number | boolean | null;

/** One variable of a look or a theme. */
export interface VarDecl {
  type: VarType;
  /** Shown name; built-in looks leave it out and use
   *  `looks:var.<key>` translations. */
  label?: string;
  /** Position in the editor (ascending). */
  order?: number;
  /** The value when nothing else gives one (a theme variable: its value). */
  default?: VarValue;
  /** Look variables: the theme variable this one follows (its key). */
  ref?: string;
  /** Look variables: the look's own value, overriding its theme (set in the
   *  look editor; `null` / absent: follow the theme, else `default`). */
  value?: VarValue;
  /** `enum`: the choices. */
  options?: string[];
  /** `color`: transparency allowed. */
  alpha?: boolean;
  min?: number;
  max?: number;
  step?: number;
  /** Editor group (`looks:group.<group>`): colours, text, spacing, … */
  group?: string;
  /** Shown name as a translation key (`composites:setting.textColor`) —
   *  a widget's built-in look labels its values as the widget's settings. */
  labelKey?: string;
}

/** Keyed by the variable's key; `null`: removed (a document cannot drop a
 *  key, so a removed variable stays as null). */
export type VarDecls = Record<string, VarDecl | null>;

/** What a look styles. Plugin kinds are `<plugin>:<type>`. */
export type LookKind = string;

export interface Look {
  id: string;
  /** null: built in. */
  themeId: string | null;
  kind: LookKind;
  name: string;
  /** htm body; empty: the element's content goes straight into the root. */
  template: string;
  /** Scoped to the look's root (`:scope` is the root). */
  css: string;
  vars: VarDecls;
  /** Order within its theme (fractional index). */
  order?: string;
  /** Built-in looks: the shown name as a translation key. */
  nameKey?: string;
  /** A look from a theme file: its id there (an update matches by it). */
  sourceId?: string;
  /** The frame the look is made for (not on frame looks). Absent or null:
   *  no preference; `look: null`: meant to have no frame. An element whose
   *  frame is "From look" wears it (user decision 2026-12-21). */
  frame?: LookFrame | null;
  /** The colour set the look uses (a colour-set look's id, or in a theme
   *  file its source id). Absent or '': the set it inherits — from a group
   *  or scene, else the theme's default set (user decision 2026-12-21). */
  colours?: string;
}

/** The frame a look names: a frame look (its id, or in a theme file its
 *  source id) and values for it, or `look: null` for none. */
export interface LookFrame {
  look: string | null;
  /** Values for the frame look's variables (null: removed). */
  vars?: Record<string, VarValue>;
}

/** A preset a theme carries (shown in the Preset library under the theme's
 *  name, gone with it). `payload` is a preset payload as the library keeps
 *  it. */
export interface ThemePreset {
  name: string;
  description?: string;
  rootKind: 'scene_node' | 'compose_layer';
  payload: unknown;
  order?: string;
}

export const THEME_FILE_FORMAT = 'vspark.theme.v1';
export const THEME_FILE_EXT = '.vstheme';

/** `theme.json` in a theme file (a zip, with the files the theme uses under
 *  `files/`). Look ids are the source ids; asset ids are the `files` ids. */
export interface ThemeFile {
  format: typeof THEME_FILE_FORMAT;
  sourceId: string;
  version: string;
  name: string;
  vars: VarDecls;
  defaults: Record<string, string | null>;
  looks: {
    sourceId: string;
    kind: LookKind;
    name: string;
    template: string;
    css: string;
    vars: VarDecls;
    order?: string;
    /** The look's frame; `look` is a source id here. */
    frame?: LookFrame | null;
    /** The look's colour set, as a source id. */
    colours?: string;
  }[];
  presets: Record<string, ThemePreset>;
  /** The files in the zip, by the id they had where the theme was exported.
   *  A Live2D model is a folder: `path` is the folder in the zip and
   *  `manifest` the model file's path inside it. */
  files: {
    id: string;
    name: string;
    mime: string;
    path: string;
    manifest?: string;
  }[];
  /** Ids (in `files`) of the files the theme owns. */
  assets?: string[];
}

export interface Theme {
  id: string;
  projectId: string;
  name: string;
  /** Identity of an imported theme across versions; the own theme's is ''. */
  sourceId: string;
  version: string;
  /** Position in the project's theme list (fractional index). */
  order: string;
  /** The project's own theme ("Save as look" lands there). */
  own: boolean;
  vars: VarDecls;
  /** Element kind → the look new elements of that kind start with; null:
   *  none; '' (or absent): no say, the next theme decides. */
  defaults: Record<string, string | null>;
  /** Presets the theme carries, keyed by id (null: removed). */
  presets?: Record<string, ThemePreset | null>;
  /** Project files the theme owns, keyed by asset id (null: removed). A file
   *  belongs to at most one theme (plan: dev-notes/plans/theme-assets.md). */
  assets?: Record<string, true | null>;
}

/** An element's look: which one, and the element's own values. `id: null`:
 *  Custom — the element's own template / css, with `vars` as its variables. */
export interface LookRef {
  id: string | null;
  vars?: Record<string, VarValue>;
  /** Custom only: the variables the element's own code declares. */
  decls?: VarDecls;
}

/** Where a value comes from: the element's own; the look's own (`value`);
 *  the theme (`ref`); the look's fallback (`default`); nothing. */
export type VarSource = 'element' | 'look' | 'theme' | 'default' | 'fallback';

export interface ResolvedVar {
  key: string;
  decl: VarDecl;
  value: VarValue;
  source: VarSource;
  /** `theme`: which theme and variable it came from. */
  theme?: { id: string; name: string; key: string };
  /** What the value would be without the element's own (for the tooltip and
   *  reset): the look's or theme's value. */
  bound: VarValue;
  boundSource: Exclude<VarSource, 'element'>;
  boundTheme?: { id: string; name: string; key: string };
  /** A colour written as a formula (CSS syntax): the formula; `value` is its
   *  result. */
  formula?: string;
  /** Why the formula gives no colour (`value` is then the declaration's
   *  plain default, or null). */
  error?: ColorError;
}

// ── Colour slots (colour-sources plan step 2) ───────────────────────────────
//
// The colour values every theme can have, so looks, frames and a picture's
// colours (step 3) speak one vocabulary. Base slots carry a theme's own
// colours; derived slots have a default formula over them, which a theme
// replaces by setting the value itself.

export interface ColorSlot {
  key: string;
  /** Derived slots: the value when the theme sets none (CSS syntax). */
  formula?: string;
}

export const COLOR_SLOTS: readonly ColorSlot[] = [
  { key: 'backdrop' },
  { key: 'surface' },
  { key: 'row', formula: 'var(--surface)' },
  { key: 'frame' },
  { key: 'frame-text', formula: 'contrast-color(var(--frame))' },
  { key: 'line', formula: 'color-mix(in oklab, var(--text) 30%, transparent)' },
  { key: 'text' },
  {
    key: 'muted',
    formula: 'color-mix(in oklab, var(--text) 65%, var(--surface))',
  },
  { key: 'accent' },
  { key: 'accent-text', formula: 'contrast-color(var(--accent))' },
  // A harmony's 2nd and 3rd accent hues (user decision 2026-12-21); without
  // a harmony they are the accent, so a look linking them looks the same.
  { key: 'accent-2', formula: 'var(--accent)' },
  { key: 'accent-2-text', formula: 'contrast-color(var(--accent-2))' },
  { key: 'accent-3', formula: 'var(--accent-2)' },
  { key: 'accent-3-text', formula: 'contrast-color(var(--accent-3))' },
  {
    key: 'track',
    formula: 'color-mix(in oklab, var(--text) 25%, transparent)',
  },
];

const SLOT_BY_KEY = new Map(COLOR_SLOTS.map((s) => [s.key, s]));

export function colorSlot(key: string): ColorSlot | undefined {
  return SLOT_BY_KEY.get(key);
}

/** The declaration a slot has in a theme that does not set it. */
function slotDecl(key: string): VarDecl | undefined {
  const s = SLOT_BY_KEY.get(key);
  return s?.formula
    ? { type: 'color', alpha: true, default: s.formula }
    : undefined;
}

/** A theme's raw value of `key`: its own, else the slot's default formula. */
function themeRaw(theme: Pick<Theme, 'vars'>, key: string): VarValue {
  const d = theme.vars?.[key];
  if (d) return d.default ?? null;
  return slotDecl(key)?.default ?? null;
}

/** A theme's colour `key` computed: a formula reads the theme's own values
 *  (`var(--x)` = that theme's `x`, a slot it leaves out its default). */
export function themeColor(
  theme: Pick<Theme, 'vars'>,
  key: string
): { value: VarValue; formula?: string; error?: ColorError } {
  const raw = themeRaw(theme, key);
  if (!isColorFormula(raw)) return { value: raw };
  const r = computeColor(raw, (k) => {
    const v = themeRaw(theme, k);
    return v === null || v === undefined ? undefined : String(v);
  });
  return 'value' in r
    ? { value: r.value, formula: raw }
    : { value: null, formula: raw, error: r.error };
}

/** Whether `theme` gives `key` a value: its own, or a slot's default
 *  formula that computes over the theme's values. */
export function themeDefines(theme: Pick<Theme, 'vars'>, key: string): boolean {
  if (theme.vars?.[key] != null) return true;
  return !!slotDecl(key) && !themeColor(theme, key).error;
}

/** A theme's own values as editor rows, colour formulas computed; then
 *  the colour slots it does not set (`source: 'default'` for a derived
 *  slot's formula, `'fallback'` for a base slot without a value). A slot
 *  the theme sets has the slot's default formula as its `bound`. */
export function resolveThemeVars(theme: Theme): ResolvedVar[] {
  const own = orderedVars(theme.vars).map(([key, decl]): ResolvedVar => {
    const c =
      decl.type === 'color'
        ? themeColor(theme, key)
        : { value: decl.default ?? null };
    const slot = slotDecl(key);
    const unset = { vars: { ...theme.vars, [key]: null } };
    return {
      key,
      decl,
      value: c.value,
      source: 'theme',
      bound: slot ? themeColor(unset, key).value : c.value,
      boundSource: slot ? 'default' : 'theme',
      boundTheme: { id: theme.id, name: theme.name, key },
      ...(c.formula ? { formula: c.formula } : {}),
      ...(c.error ? { error: c.error } : {}),
    };
  });
  const slots = COLOR_SLOTS.filter((s) => theme.vars?.[s.key] == null).map(
    (s, i): ResolvedVar => {
      const decl: VarDecl = {
        type: 'color',
        alpha: true,
        order: 1000 + i,
        group: 'colours',
        labelKey: `looks:colorSlot.${s.key}`,
        ...(s.formula ? { default: s.formula } : {}),
      };
      const c = s.formula ? themeColor(theme, s.key) : { value: null };
      return {
        key: s.key,
        decl,
        value: c.value,
        source: s.formula ? 'default' : 'fallback',
        bound: c.value,
        boundSource: s.formula ? 'default' : 'fallback',
        ...(s.formula ? { formula: s.formula } : {}),
        ...('error' in c && c.error ? { error: c.error } : {}),
      };
    }
  );
  // Right after the theme's own colours, under the same heading.
  let at = own.length;
  for (let i = own.length - 1; i >= 0; i--)
    if (own[i]!.decl.group === 'colours') {
      at = i + 1;
      break;
    }
  return [...own.slice(0, at), ...slots, ...own.slice(at)];
}

/** The colours a theme falls back to for a base slot it does not set,
 *  when a picture colours it: the built-in looks' own defaults. */
const PICTURE_FALLBACK: Record<string, string> = {
  backdrop: '#111111',
  surface: '#1e1e1e',
  frame: '#ffffff',
  text: '#ffffff',
  accent: '#9146ff',
};

/** Id of the stand-in theme a picture adds below the project's, for the
 *  built-in looks' slots no theme sets. */
export const PICTURE_THEME_ID = '@picture';

/** A theme's colour slots in a picture's colours (`#rrggbb[aa]` by slot),
 *  `scheme` deciding how (colorSchemes). A base slot the theme does not set
 *  starts from the built-in looks' default. */
export function themePictureColors(
  theme: Pick<Theme, 'vars'>,
  pic: readonly PictureColor[],
  scheme: ColorScheme
): Record<string, string> {
  const filled: Pick<Theme, 'vars'> = { vars: { ...theme.vars } };
  for (const [k, v] of Object.entries(PICTURE_FALLBACK))
    if (filled.vars[k] == null)
      filled.vars[k] = { type: 'color', alpha: true, default: v };
  const raw = (k: string) => {
    const v = themeRaw(filled, k);
    return v === null || v === undefined ? null : String(v);
  };
  return schemeColors(pic, scheme, {
    slots: COLOR_SLOTS.map((s) => s.key),
    raw,
    color: (k) => {
      const v = themeColor(filled, k).value;
      return typeof v === 'string' ? v : null;
    },
  });
}

/** `themes` with their colour slots set to `colors` (theme id → slot →
 *  colour; `PICTURE_THEME_ID` adds a stand-in theme at the bottom). What a
 *  colour source does to resolution: looks follow theme values by `ref`, so
 *  they need no change (user decision 2026-12-21). */
export function themesWithColors(
  themes: readonly Theme[],
  colors: ReadonlyMap<string, Record<string, string>>
): Theme[] {
  const withSlots = (t: Theme, c: Record<string, string>): Theme => {
    const vars: VarDecls = { ...t.vars };
    for (const [k, v] of Object.entries(c)) {
      // A value of another type under a slot's name is the theme's own.
      if (t.vars[k] && t.vars[k]!.type !== 'color') continue;
      vars[k] = {
        ...(t.vars[k]?.type === 'color'
          ? t.vars[k]!
          : { type: 'color' as const, alpha: true }),
        default: v,
      };
    }
    return { ...t, vars };
  };
  const out = themes.map((t) => {
    const c = colors.get(t.id);
    return c ? withSlots(t, c) : t;
  });
  const stand = colors.get(PICTURE_THEME_ID);
  if (stand)
    out.push(
      withSlots(
        {
          id: PICTURE_THEME_ID,
          projectId: '',
          name: '',
          sourceId: '',
          version: '',
          order: '\uffff',
          own: false,
          vars: {},
          defaults: {},
        },
        stand
      )
    );
  return out;
}

// ── Colour sets (plan dev-notes/plans/colour-sets.md) ────────────────────────
//
// User decisions 2026-12-21: colours are a kind of look, a colour set. A
// theme names a default set (any) and a fallback set (static); looks,
// groups, scenes and elements pick sets. A set either lists its colours
// (explicit) or makes them with a harmony and sliders (harmonic); a source
// (a picture) drives the harmony by itself. While a set's source has no
// picture, its fallback is used, then the theme's fallback set.

/** The look kind of a colour set. */
export const COLOUR_SET_KIND = 'colours';
/** `theme.defaults` keys: the theme's default set and its fallback set. */
export const COLOURS_DEFAULT = 'colours';
export const COLOURS_FALLBACK = 'colours_fallback';

export const COLOUR_SET_MODES = ['explicit', 'harmonic'] as const;
export type ColourSetMode = (typeof COLOUR_SET_MODES)[number];
/** Where a harmonic set's hues come from: set by hand, or the picture of the
 *  element wearing the look. (Project-wide pictures and screen capture
 *  later.) */
export const COLOUR_SET_SOURCES = ['none', 'picture'] as const;
export type ColourSetSource = (typeof COLOUR_SET_SOURCES)[number];

/** A colour set's settings, read from its variables. */
export interface ColourSetSettings {
  mode: ColourSetMode;
  source: ColourSetSource;
  harmony: Harmony;
  /** Base hue (degrees) and spread, when set by hand. */
  hue: number;
  spread: number;
  levels: RoleLevels;
  /** The set to use while the source has no picture (a set id); null: the
   *  theme's fallback set. */
  fallback: string | null;
}

/** The variables that hold a set's settings (the rest are its colours). */
export const COLOUR_SET_SETTINGS = [
  'mode',
  'source',
  'harmony',
  'hue',
  'spread',
  'fallback',
  ...COLOUR_ROLES.flatMap((r) => [`${r}-light`, `${r}-strength`]),
] as const;
const SETTING_SET = new Set<string>(COLOUR_SET_SETTINGS);
export const isColourSetSetting = (key: string): boolean =>
  SETTING_SET.has(key);

/** The settings' declarations, for a new set (explicit, balanced, light). */
export function colourSetSettingDecls(): VarDecls {
  const lv = intensityLevels('balanced');
  const decls: VarDecls = {
    mode: {
      type: 'enum',
      options: [...COLOUR_SET_MODES],
      default: 'explicit',
      order: -100,
      group: 'set',
    },
    source: {
      type: 'enum',
      options: [...COLOUR_SET_SOURCES],
      default: 'none',
      order: -99,
      group: 'set',
    },
    harmony: {
      type: 'enum',
      options: [...HARMONIES],
      default: 'mono',
      order: -98,
      group: 'set',
    },
    hue: {
      type: 'number',
      min: 0,
      max: 360,
      step: 1,
      default: 140,
      order: -97,
      group: 'set',
    },
    spread: {
      type: 'number',
      min: 0,
      max: 120,
      step: 1,
      default: 30,
      order: -96,
      group: 'set',
    },
    fallback: { type: 'text', default: '', order: -95, group: 'set' },
  };
  COLOUR_ROLES.forEach((r, i) => {
    decls[`${r}-light`] = {
      type: 'number',
      min: 0,
      max: 1,
      step: 0.01,
      default: lv[r].light,
      order: -90 + i * 2,
      group: 'set',
    };
    decls[`${r}-strength`] = {
      type: 'number',
      min: 0,
      max: 0.37,
      step: 0.005,
      default: lv[r].strength,
      order: -89 + i * 2,
      group: 'set',
    };
  });
  return decls;
}

/** A variable's value in a set: the element's own, the set's own, its
 *  default. */
function setValue(
  vars: VarDecls,
  own: Record<string, VarValue> | undefined,
  key: string
): VarValue {
  if (own && isSet(own[key])) return own[key]!;
  const d = vars?.[key];
  if (!d) return null;
  return isSet(d.value) ? d.value! : (d.default ?? null);
}

const oneOf = <T extends string>(
  list: readonly T[],
  v: VarValue,
  dflt: T
): T => ((list as readonly VarValue[]).includes(v) ? (v as T) : dflt);
const setNum = (v: VarValue, dflt: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return v !== null && v !== '' && Number.isFinite(n) ? n : dflt;
};

/** A set's settings (`own`: an element's overrides). */
export function colourSetSettings(
  vars: VarDecls,
  own?: Record<string, VarValue>
): ColourSetSettings {
  const get = (k: string) => setValue(vars, own, k);
  const harmony = oneOf(HARMONIES, get('harmony'), 'mono');
  const base = intensityLevels('balanced');
  const levels = {} as RoleLevels;
  for (const r of COLOUR_ROLES)
    levels[r] = {
      light: setNum(get(`${r}-light`), base[r].light),
      strength: setNum(get(`${r}-strength`), base[r].strength),
    };
  const fb = get('fallback');
  return {
    mode: oneOf(COLOUR_SET_MODES, get('mode'), 'explicit'),
    source: oneOf(COLOUR_SET_SOURCES, get('source'), 'none'),
    harmony,
    hue: setNum(get('hue'), 140),
    spread: setNum(get('spread'), DEFAULT_SPREAD[harmony]),
    levels,
    fallback: typeof fb === 'string' && fb ? fb : null,
  };
}

/** Whether a set's colours come from a source (and so may be missing). */
export const isDynamicSet = (s: ColourSetSettings): boolean =>
  s.mode === 'harmonic' && s.source !== 'none';

/** A colour set's colours. */
export interface SetColours {
  /** `#rrggbb[aa]` by colour key: every slot plus the set's own colours. */
  colours: Record<string, string>;
  /** A harmonic set: the hues it used (fitted, when from a picture), for the
   *  picker to show. */
  hue?: number;
  spread?: number;
  fit?: FitHue[];
}

/**
 * A set's colours. `own`: an element's overrides (one colour changes every
 * value linked to it, user decision 2026-12-21). `picture`: the source's
 * picture. Null when the set follows a source that has no picture now;
 * `asStatic` ignores the source (a theme's fallback set must be static).
 */
export function colourSetColours(
  set: Pick<Look, 'vars'>,
  own: Record<string, VarValue> | undefined,
  picture: readonly PictureColor[] | null | undefined,
  opts: { asStatic?: boolean } = {}
): SetColours | null {
  const s = colourSetSettings(set.vars, own);
  const dynamic = isDynamicSet(s) && !opts.asStatic;
  if (dynamic && !picture?.length) return null;
  const vars: VarDecls = {};
  const extra: Omit<SetColours, 'colours'> = {};
  // The set's own colours; a harmonic set makes its base slots itself.
  for (const [k, d] of Object.entries(set.vars ?? {}))
    if (d && d.type === 'color' && !isColourSetSetting(k))
      vars[k] = { ...d, default: isSet(d.value) ? d.value : d.default };
  if (s.mode === 'harmonic') {
    let made: Record<string, string>;
    if (dynamic) {
      const fit = fitHarmony(picture!, s.harmony) ?? {
        hues: [{ lch: [0.5, 0, 0], built: true, ideal: 0 }] as FitHue[],
        hue: 0,
        spread: 0,
      };
      made = harmonicColors(
        s.levels,
        fit.hues.map((h) => h.ideal),
        {
          colors: picture!,
          fit: fit.hues,
        }
      );
      Object.assign(extra, { hue: fit.hue, spread: fit.spread, fit: fit.hues });
    } else {
      made = harmonicColors(s.levels, harmonyHues(s.harmony, s.hue, s.spread));
      Object.assign(extra, { hue: s.hue, spread: s.spread });
    }
    for (const [k, v] of Object.entries(made))
      vars[k] = { type: 'color', alpha: true, default: v };
  }
  for (const [k, v] of Object.entries(own ?? {}))
    if (isSet(v) && !isColourSetSetting(k))
      vars[k] = { type: 'color', alpha: true, default: v };
  const theme = { vars };
  const colours: Record<string, string> = {};
  const keys = new Set([
    ...COLOR_SLOTS.map((c) => c.key),
    ...Object.keys(vars),
  ]);
  for (const k of keys) {
    const v = themeColor(theme, k).value;
    if (typeof v === 'string' && v) colours[k] = v;
  }
  return { colours, ...extra };
}

/** The colour-set looks among `looks`. */
export const colourSets = (looks: readonly Look[]): Look[] =>
  looks.filter((l) => l.kind === COLOUR_SET_KIND);

/** The set a theme names for `slot` (`COLOURS_DEFAULT` /
 *  `COLOURS_FALLBACK`): `themeId`'s when it names one, else the topmost
 *  theme's that does. */
export function themeColourSetId(
  themes: readonly Theme[],
  slot: string,
  themeId?: string | null
): string | null {
  const own = themeId ? themes.find((t) => t.id === themeId) : undefined;
  const v = own?.defaults?.[slot];
  if (v) return v;
  for (const t of themes) if (t.defaults?.[slot]) return t.defaults[slot]!;
  return null;
}

/** The set a look uses in an element: the element's choice, the look's own,
 *  the inherited one (groups, scene), the theme's default — nearest first
 *  (user decision 2026-12-21). */
export function lookColourSetId(
  look: Pick<Look, 'themeId' | 'colours'>,
  chain: { element?: string | null; inherited?: string | null },
  themes: readonly Theme[]
): string | null {
  return (
    chain.element ||
    look.colours ||
    chain.inherited ||
    themeColourSetId(themes, COLOURS_DEFAULT, look.themeId)
  );
}

/**
 * The colours of set `id`, walking fallbacks while a set's source has no
 * picture: its own fallback, else the theme's fallback set; a set seen twice
 * or missing ends the walk at the theme's fallback set, which is taken as
 * static. `picture(set)`: the picture a set's source has now.
 */
export function resolveColourSet(
  id: string | null,
  own: Record<string, VarValue> | undefined,
  ctx: {
    looks: readonly Look[];
    themes: readonly Theme[];
    picture?: (set: Look) => readonly PictureColor[] | null | undefined;
  }
): SetColours & { set: Look | null } {
  const sets = new Map(colourSets(ctx.looks).map((l) => [l.id, l]));
  const first = id ? sets.get(id) : undefined;
  const fallbackId = themeColourSetId(
    ctx.themes,
    COLOURS_FALLBACK,
    first?.themeId
  );
  const seen = new Set<string>();
  let cur = first;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const r = colourSetColours(cur, own, ctx.picture?.(cur));
    if (r) return { set: cur, ...r };
    const next: string | null =
      colourSetSettings(cur.vars, own).fallback ?? fallbackId;
    cur = next ? sets.get(next) : undefined;
  }
  const fb = fallbackId ? sets.get(fallbackId) : undefined;
  if (fb)
    return { set: fb, ...colourSetColours(fb, own, null, { asStatic: true })! };
  return { set: null, ...colourSetColours({ vars: {} }, own, null)! };
}

/** The source id a theme's colours get when they move into a set (an
 *  older theme, a theme file from before colour sets). */
export const COLOURS_SOURCE_ID = 'colours';

/** A theme's colour values split off into a colour set (user decision
 *  2026-12-21: a theme's default set replaces its colour values). Null when
 *  the theme has no colour values. `vars`: the theme's values without them;
 *  `set`: the new set's variables (explicit, its colours as they were). */
export function themeColoursAsSet(
  vars: VarDecls
): { vars: VarDecls; set: VarDecls } | null {
  const rest: VarDecls = {};
  const colours: VarDecls = {};
  for (const [k, d] of Object.entries(vars ?? {})) {
    if (d && d.type === 'color') colours[k] = d;
    else rest[k] = d;
  }
  if (!Object.keys(colours).length) return null;
  return { vars: rest, set: { ...colourSetSettingDecls(), ...colours } };
}

/** A theme file from before colour sets: its colour values become a set,
 *  the theme's default and fallback. A newer file comes back as it is. */
export function upgradeThemeFile<
  F extends Pick<ThemeFile, 'vars' | 'defaults' | 'looks'>,
>(file: F, setName = 'Colours'): F {
  if (file.defaults?.[COLOURS_DEFAULT] || file.defaults?.[COLOURS_FALLBACK])
    return file;
  const split = themeColoursAsSet(file.vars);
  if (!split) return file;
  return {
    ...file,
    vars: split.vars,
    defaults: {
      ...file.defaults,
      [COLOURS_DEFAULT]: COLOURS_SOURCE_ID,
      [COLOURS_FALLBACK]: COLOURS_SOURCE_ID,
    },
    looks: [
      {
        sourceId: COLOURS_SOURCE_ID,
        kind: COLOUR_SET_KIND,
        name: setName,
        template: '',
        css: '',
        vars: split.set,
      },
      ...(file.looks ?? []),
    ],
  };
}

/** `themes` with a set's colours as every theme's colour values: what
 *  resolution reads (looks follow colours by `ref`). */
export function themesWithSetColours(
  themes: readonly Theme[],
  colours: Record<string, string>
): Theme[] {
  if (!Object.keys(colours).length) return [...themes];
  return themesWithColors(themes, new Map(themes.map((t) => [t.id, colours])));
}

// ── Colour sources (colour-sources plan step 4) ─────────────────────────────

/** A project's look settings (the Looks dock): the theme's colours follow
 *  the picture of `colourSource` (an element; null: none), used as
 *  `colourScheme` says (user decision 2026-12-21). */
export interface LookSettingsDoc {
  /** `ls:<projectId>` */
  id: string;
  projectId: string;
  colourSource: string | null;
  colourScheme: ColorScheme;
}

export const lookSettingsId = (projectId: string): string => `ls:${projectId}`;

export function defaultLookSettings(projectId: string): LookSettingsDoc {
  return {
    id: lookSettingsId(projectId),
    projectId,
    colourSource: null,
    colourScheme: DEFAULT_SCHEME,
  };
}

/** Whose picture an element's colours follow: the project's colour source,
 *  none (the theme's own colours), or the element's own picture. */
export const COLOUR_FOLLOW = ['project', 'theme', 'own'] as const;
export type ColourFollow = (typeof COLOUR_FOLLOW)[number];

/** An element's colour setting (`config.colours`). */
export interface ElementColours {
  follow: ColourFollow;
  /** `own`: how its picture's colours are used. */
  scheme: ColorScheme;
}

/** An element's colour setting, filled in (absent: follow the project). */
export function elementColoursOf(
  config: Record<string, unknown> | undefined
): ElementColours {
  const c = config?.colours as Partial<ElementColours> | undefined;
  return {
    follow: (COLOUR_FOLLOW as readonly unknown[]).includes(c?.follow)
      ? c!.follow!
      : 'project',
    scheme: (COLOR_SCHEMES as readonly unknown[]).includes(c?.scheme)
      ? c!.scheme!
      : DEFAULT_SCHEME,
  };
}

const byOrder = <T extends { order?: string }>(a: T, b: T) =>
  (a.order ?? '') < (b.order ?? '')
    ? -1
    : (a.order ?? '') > (b.order ?? '')
      ? 1
      : 0;

/** Themes top first. */
export function sortThemes(themes: readonly Theme[]): Theme[] {
  return [...themes].sort(byOrder);
}

/** A look's variables in editor order. */
export function orderedVars(vars: VarDecls): [string, VarDecl][] {
  return (
    Object.entries(vars ?? {}).filter(([, d]) => d != null) as [
      string,
      VarDecl,
    ][]
  ).sort(
    ([ak, a], [bk, b]) =>
      (a.order ?? 0) - (b.order ?? 0) || ak.localeCompare(bk)
  );
}

/**
 * The variables of `look` for an element (`own`: the element's values),
 * given the project's themes top first. `ctx.name` replaces `{name}` in text
 * values.
 */
export function resolveLookVars(
  look: Pick<Look, 'themeId' | 'vars'>,
  own: Record<string, VarValue> | undefined,
  themes: readonly Theme[],
  ctx: { name?: string } = {}
): ResolvedVar[] {
  const out: ResolvedVar[] = [];
  /** Where each value came from: the theme (computed in its scope) or the
   *  look / element (computed in the look's scope, below). */
  const themeOf = new Map<string, Theme>();
  const owning = look.themeId
    ? themes.find((t) => t.id === look.themeId)
    : undefined;
  for (const [key, decl] of orderedVars(look.vars)) {
    let bound: VarValue = decl.default ?? null;
    let boundSource: ResolvedVar['boundSource'] =
      decl.default === undefined || decl.default === null
        ? 'fallback'
        : 'default';
    let boundTheme: ResolvedVar['boundTheme'];
    if (decl.ref) {
      const ref = decl.ref;
      const from = look.themeId
        ? owning && themeDefines(owning, ref)
          ? owning
          : undefined
        : themes.find((t) => themeDefines(t, ref));
      const tv = from ? (from.vars?.[ref] ?? slotDecl(ref)) : undefined;
      if (from && tv && isSet(tv.default) && compatible(tv.type, decl.type)) {
        bound = tv.default!;
        if (decl.type === 'color') themeOf.set(key, from);
        boundSource = 'theme';
        boundTheme = { id: from.id, name: from.name, key: decl.ref };
      }
    }
    if (isSet(decl.value)) {
      bound = decl.value!;
      boundSource = 'look';
      boundTheme = undefined;
    }
    const has = own != null && isSet(own[key]);
    const raw = has ? own![key] : bound;
    out.push({
      key,
      decl,
      value: withName(raw, decl, ctx),
      source: has ? 'element' : boundSource,
      theme: has ? undefined : boundTheme,
      bound: withName(bound, decl, ctx),
      boundSource,
      boundTheme,
    });
  }
  return computeFormulas(out, themeOf);
}

/** Colour formulas of a look's values computed: a value from a theme in
 *  that theme's scope, the look's and the element's own in the look's
 *  (`var(--x)` = the look's `x`) — user decision 2026-12-16: a look follows
 *  a theme value only through `ref`, never by name. */
function computeFormulas(
  out: ResolvedVar[],
  themeOf: Map<string, Theme>
): ResolvedVar[] {
  if (!out.some((r) => isColorFormula(r.value) || isColorFormula(r.bound)))
    return out;
  const byKey = new Map(out.map((r) => [r.key, r]));
  // In the look's scope a value from a theme is already a colour; the look's
  // own formulas are read raw, so a loop among them is found.
  const lookScope = (k: string): string | undefined => {
    const r = byKey.get(k);
    if (!r || r.value === null || r.value === undefined) return undefined;
    const t = themeOf.get(k);
    if (t && r.source === 'theme' && r.theme)
      return String(themeColor(t, r.theme.key).value ?? '');
    return String(r.value);
  };
  const compute = (r: ResolvedVar, v: VarValue, fromTheme: boolean) => {
    if (r.decl.type !== 'color' || !isColorFormula(v)) return { value: v };
    if (fromTheme) {
      const t = themeOf.get(r.key)!;
      return themeColor(t, r.boundTheme!.key);
    }
    const c = computeColor(v, lookScope);
    return 'value' in c
      ? { value: c.value as VarValue, formula: v }
      : { value: null, formula: v, error: c.error };
  };
  const plainDefault = (r: ResolvedVar) =>
    isColorFormula(r.decl.default) ? null : (r.decl.default ?? null);
  return out.map((r) => {
    const value = compute(
      r,
      r.value,
      r.source === 'theme' && themeOf.has(r.key)
    );
    const bound = compute(
      r,
      r.bound,
      r.boundSource === 'theme' && themeOf.has(r.key)
    );
    if (!('formula' in value) && !('formula' in bound)) return r;
    return {
      ...r,
      value: value.error ? plainDefault(r) : value.value,
      bound: bound.error ? plainDefault(r) : bound.value,
      ...(value.formula ? { formula: value.formula } : {}),
      ...(value.error ? { error: value.error } : {}),
    };
  });
}

const isSet = (v: VarValue | undefined): boolean =>
  v !== undefined && v !== null;

/** Whether a theme variable of type `from` can feed a look variable of type
 *  `to` (fonts and text are both strings, a number can be a length). */
export function compatible(from: VarType, to: VarType): boolean {
  if (from === to) return true;
  if (to === 'length' && from === 'number') return true;
  if (to === 'text' && (from === 'font' || from === 'enum')) return true;
  return false;
}

function withName(
  v: VarValue,
  decl: VarDecl,
  ctx: { name?: string }
): VarValue {
  if (decl.type === 'text' && typeof v === 'string' && v.includes('{name}'))
    return v.split('{name}').join(ctx.name ?? '');
  return v;
}

const cssString = (s: string) =>
  `"${s.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ')}"`;

/** A variable's value as CSS. `assetUrl` turns an image's asset id into its
 *  URL (null: no such file). */
export function cssValue(
  v: VarValue,
  type: VarType,
  assetUrl: (id: string) => string | null
): string | null {
  if (v === null || v === undefined || v === '') {
    if (type === 'image') return 'none';
    if (type === 'toggle') return '0';
    return null;
  }
  switch (type) {
    case 'length':
      return typeof v === 'number' ? `${v}px` : withPx(String(v));
    case 'toggle':
      return v ? '1' : '0';
    case 'image': {
      const url = assetUrl(String(v));
      return url ? `url(${cssString(url)})` : 'none';
    }
    case 'text':
      return cssString(String(v));
    default:
      return String(v);
  }
}

/** The root's style (custom properties) and data attributes (toggles), and
 *  the values the template sees (`vars`; an image is its URL). */
export function lookRootProps(
  resolved: readonly ResolvedVar[],
  assetUrl: (id: string) => string | null
): {
  style: Record<string, string>;
  data: Record<string, string>;
  vars: Record<string, VarValue>;
} {
  const style: Record<string, string> = {};
  const data: Record<string, string> = {};
  const vars: Record<string, VarValue> = {};
  for (const r of resolved) {
    const css = cssValue(r.value, r.decl.type, assetUrl);
    if (css !== null) style[`--${r.key}`] = css;
    if (r.decl.type === 'toggle' && r.value) data[`data-${r.key}`] = '';
    vars[r.key] =
      r.decl.type === 'image' && typeof r.value === 'string' && r.value
        ? assetUrl(r.value)
        : r.decl.type === 'toggle'
          ? !!r.value
          : r.value;
  }
  return { style, data, vars };
}

// ── Variables found in code (themes plan phase 5) ───────────────────────────

const VAR_TYPES_ANNOTATED: VarType[] = [
  'color',
  'length',
  'number',
  'font',
  'text',
  'toggle',
  'image',
];

/** The type a CSS value looks like. Unclear values are `length` — passed to
 *  CSS as they are (a plain number gets px). */
export function guessVarType(value: string): VarType {
  const v = value.trim();
  if (
    /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ||
    /^(?:rgba?|hsla?|oklch|oklab|color-mix)\(/i.test(v) ||
    /^(?:transparent|currentcolor)$/i.test(v)
  )
    return 'color';
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(v)) return 'number';
  if (
    /^-?(?:\d+\.?\d*|\.\d+)(?:px|em|rem|%|vh|vw|vmin|vmax|pt|ch|ex)$/i.test(v)
  )
    return 'length';
  if (
    /,/.test(v) ||
    /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui)$/i.test(v) ||
    /^["'].*["']$/.test(v)
  )
    return /,|serif|monospace|system-ui|cursive|fantasy/i.test(v)
      ? 'font'
      : 'text';
  return 'length';
}

/** The variables a piece of code uses: CSS custom properties it declares
 *  (`--glow: #f0f;` — the value its default, an optional `/* @color Glow *\/`
 *  right after it naming the type and label) and `vars.<key>` in the
 *  template (text). In order of appearance; keys without `--`. */
export function discoverVars(code: {
  template?: string;
  css?: string;
}): Record<string, VarDecl> {
  const out: Record<string, VarDecl> = {};
  let order = 0;
  const css = code.css ?? '';
  const declRe =
    /(--[\w-]+)\s*:\s*([^;}]*?)\s*(?:;|(?=\}))(?:\s*\/\*\s*@(\w+)\s*([^*]*?)\s*\*\/)?/g;
  for (const m of css.matchAll(declRe)) {
    const key = m[1].slice(2);
    if (out[key]) continue;
    const value = m[2].trim();
    const annotated = m[3] as VarType | undefined;
    const type =
      annotated && VAR_TYPES_ANNOTATED.includes(annotated)
        ? annotated
        : guessVarType(value);
    const def: VarValue =
      type === 'number'
        ? Number(value)
        : type === 'toggle'
          ? value !== '0' && value !== '' && value !== 'false'
          : type === 'text'
            ? value.replace(/^["']|["']$/g, '')
            : value;
    out[key] = {
      type,
      default: def,
      order: order++,
      ...(type === 'color' ? { alpha: true } : {}),
      ...(m[4] ? { label: m[4] } : {}),
    };
  }
  const tpl = code.template ?? '';
  for (const m of tpl.matchAll(
    /\bvars\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*["']([^"']+)["']\s*\])/g
  )) {
    const key = m[1] ?? m[2];
    if (!out[key]) out[key] = { type: 'text', default: '', order: order++ };
  }
  return out;
}

/** The variables a look's code may be set through: its declarations, over
 *  what its code uses (a built-in look's are all declared). A declaration
 *  removed (null) hides a found one. */
export function lookDecls(look: {
  themeId: string | null;
  vars: VarDecls;
  template?: string;
  css?: string;
  id?: string;
  kind?: LookKind;
}): VarDecls {
  if (look.id?.startsWith('builtin:')) return look.vars;
  const found = discoverVars(look);
  const base = Object.keys(look.vars ?? {}).length;
  const merged: VarDecls = {};
  for (const [k, d] of Object.entries(found))
    merged[k] = { ...d, order: base + (d.order ?? 0) };
  const out: VarDecls = { ...merged, ...(look.vars ?? {}) };
  // A widget look's values without a label of their own are named like the
  // widget's settings they stand for (as on the built-in looks).
  const def = look.kind ? COMPOSITE_TYPES[look.kind] : undefined;
  if (def)
    for (const [k, w] of Object.entries(widgetVarDecls(def)))
      if (out[k] && !out[k].label && !out[k].labelKey)
        out[k] = { ...out[k], labelKey: w.labelKey };
  return out;
}

/** `css` for rendering: the declarations of variables that resolve to a
 *  value dropped, so the value set on the look's root reaches the code. */
export function cssForResolved(
  css: string,
  resolved: readonly ResolvedVar[]
): string {
  const keys = resolved
    .filter((r) => r.value !== null && r.value !== undefined && r.value !== '')
    .map((r) => r.key);
  return keys.length ? stripCssVars(css, keys) : css;
}

/** The element's look, or the built-in default for its kind. */
export function findLook(
  id: string | null | undefined,
  looks: readonly Look[]
): Look | undefined {
  if (!id) return undefined;
  return (
    looks.find((l) => l.id === id) ?? BUILTIN_LOOKS.find((l) => l.id === id)
  );
}

/** The look new elements of `kind` start with: the topmost theme naming a
 *  default for it (a theme may name none: `null`), else the built-in default
 *  (`fallback`). */
export function defaultLookFor(
  kind: string,
  themes: readonly Theme[],
  fallback: string | null
): string | null {
  for (const t of sortThemes(themes)) {
    const v = t.defaults?.[kind];
    // '' / absent: this theme has no say (documents cannot drop a key, so
    // "no default" is stored as ''); null: none.
    if (v === undefined || v === '') continue;
    return v;
  }
  return fallback;
}

/** The looks of `kind` in picker order: each theme's (themes top first, looks
 *  in their order), then the built-in ones. */
export function looksForPicker(
  kind: string,
  looks: readonly Look[],
  themes: readonly Theme[]
): { theme: Theme | null; looks: Look[] }[] {
  const out: { theme: Theme | null; looks: Look[] }[] = [];
  for (const t of sortThemes(themes)) {
    const of = looks
      .filter((l) => l.themeId === t.id && l.kind === kind)
      .sort(byOrder);
    if (of.length) out.push({ theme: t, looks: of });
  }
  out.push({
    theme: null,
    looks: BUILTIN_LOOKS.filter((l) => l.kind === kind),
  });
  return out;
}

// ── Built-in frame looks ────────────────────────────────────────────────────

const FRAME_COLOR: VarDecl = {
  type: 'color',
  alpha: true,
  default: '#ffffff',
  ref: 'frame',
  order: 0,
  group: 'colours',
};
const FRAME_THICKNESS: VarDecl = {
  type: 'length',
  default: '8px',
  order: 10,
  group: 'border',
};
const FRAME_RADIUS: VarDecl = {
  type: 'length',
  default: '0px',
  ref: 'radius',
  order: 11,
  group: 'border',
};

/** Every frame look's root fills the element; content sits inside the frame
 *  (the frame takes its space) and is clipped by its corners. */
const FRAME_BASE =
  'box-sizing:border-box; width:100%; height:100%; overflow:hidden;';

export const FRAME_LOOK_IDS = {
  solid: 'builtin:frame.solid',
  dashed: 'builtin:frame.dashed',
  double: 'builtin:frame.double',
  glow: 'builtin:frame.glow',
  gradient: 'builtin:frame.gradient',
  image: 'builtin:frame.image',
} as const;

export const FRAME_REPEATS = ['stretch', 'repeat', 'round', 'space'] as const;

export const BUILTIN_FRAME_LOOKS: Look[] = [
  {
    id: FRAME_LOOK_IDS.solid,
    themeId: null,
    kind: 'frame',
    name: 'solid',
    template: '',
    css: `:scope { ${FRAME_BASE} border: var(--thickness) solid var(--color); border-radius: var(--radius); }`,
    vars: {
      color: FRAME_COLOR,
      thickness: FRAME_THICKNESS,
      radius: FRAME_RADIUS,
    },
  },
  {
    id: FRAME_LOOK_IDS.dashed,
    themeId: null,
    kind: 'frame',
    name: 'dashed',
    template: '',
    css: `:scope { ${FRAME_BASE} border: var(--thickness) dashed var(--color); border-radius: var(--radius); }`,
    vars: {
      color: FRAME_COLOR,
      thickness: FRAME_THICKNESS,
      radius: FRAME_RADIUS,
    },
  },
  {
    id: FRAME_LOOK_IDS.double,
    themeId: null,
    kind: 'frame',
    name: 'double',
    template: '',
    // A double border needs at least 3 px to show both lines.
    css: `:scope { ${FRAME_BASE} border: max(3px, var(--thickness)) double var(--color); border-radius: var(--radius); }`,
    vars: {
      color: FRAME_COLOR,
      thickness: FRAME_THICKNESS,
      radius: FRAME_RADIUS,
    },
  },
  {
    id: FRAME_LOOK_IDS.glow,
    themeId: null,
    kind: 'frame',
    name: 'glow',
    template: '',
    css: `:scope { ${FRAME_BASE} overflow:visible; border: var(--thickness) solid var(--color); border-radius: var(--radius); box-shadow: 0 0 calc(var(--thickness) * 2) var(--color), inset 0 0 calc(var(--thickness) * 2) var(--color); }
:scope > * { border-radius: inherit; overflow:hidden; }`,
    vars: {
      color: FRAME_COLOR,
      thickness: FRAME_THICKNESS,
      radius: FRAME_RADIUS,
    },
  },
  {
    id: FRAME_LOOK_IDS.gradient,
    themeId: null,
    kind: 'frame',
    name: 'gradient',
    template: '',
    // border-image draws the gradient with a see-through middle; it ignores
    // border-radius, so this look has square corners.
    css: `:scope { ${FRAME_BASE} border: var(--thickness) solid; border-image: linear-gradient(135deg, var(--color), var(--color2)) 1; }`,
    vars: {
      color: FRAME_COLOR,
      color2: {
        type: 'color',
        alpha: true,
        default: '#9146ff',
        ref: 'accent',
        order: 1,
        group: 'colours',
      },
      thickness: FRAME_THICKNESS,
    },
  },
  {
    id: FRAME_LOOK_IDS.image,
    themeId: null,
    kind: 'frame',
    name: 'image',
    template: '',
    // A 9-slice image: `slice` px of each edge (top right bottom left) form
    // the corners and sides, drawn `width` wide.
    css: `:scope { ${FRAME_BASE} border-style: solid; border-color: transparent; border-width: var(--width); border-image-source: var(--image); border-image-slice: var(--slice); border-image-width: var(--width); border-image-repeat: var(--repeat); }
:scope[data-fill] { border-image-slice: var(--slice) fill; }`,
    vars: {
      image: { type: 'image', order: 0, group: 'image' },
      slice: { type: 'text', default: '30 30 30 30', order: 1, group: 'image' },
      width: { type: 'length', default: '30px', order: 2, group: 'image' },
      repeat: {
        type: 'enum',
        options: [...FRAME_REPEATS],
        default: 'stretch',
        order: 3,
        group: 'image',
      },
      fill: { type: 'toggle', default: false, order: 4, group: 'image' },
    },
  },
];

/** Every built-in look (more kinds join in later phases). */
// ── Text looks (themes plan phase 7) ─────────────────────────────────────
//
// A text look styles a text element (a text layer, an alert's caption): the
// root fills the element's box and sets the text's font, colour, outline,
// shadow and panel; the text inherits them. The element's own font, colour
// and weight fields are its values of `font`, `color` and `weight`
// (`TEXT_FIELD_VARS`), so the settings that already write them — an alert's
// caption settings included — set element values.

export const TEXT_LOOK_IDS = {
  plain: 'builtin:text.plain',
  outline: 'builtin:text.outline',
  shadow: 'builtin:text.shadow',
  pill: 'builtin:text.pill',
  banner: 'builtin:text.banner',
} as const;

const TEXT_WEIGHTS = [
  'normal',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
];

/** The variables every built-in text look has; a look changes defaults. */
const TEXT_VARS: Record<string, VarDecl> = {
  font: { type: 'font', default: 'inherit', ref: 'font', group: 'lettering' },
  color: {
    type: 'color',
    alpha: true,
    default: '#ffffff',
    ref: 'text',
    group: 'lettering',
  },
  weight: {
    type: 'enum',
    options: TEXT_WEIGHTS,
    default: 'normal',
    group: 'lettering',
  },
  'letter-spacing': { type: 'length', default: 'normal', group: 'lettering' },
  'line-height': { type: 'length', default: 'normal', group: 'lettering' },
  uppercase: { type: 'toggle', default: false, group: 'lettering' },
  'outline-width': { type: 'length', default: '0px', group: 'outline' },
  'outline-color': {
    type: 'color',
    alpha: true,
    default: '#000000',
    group: 'outline',
  },
  'shadow-x': { type: 'length', default: '0px', group: 'shadow' },
  'shadow-y': { type: 'length', default: '0px', group: 'shadow' },
  'shadow-blur': { type: 'length', default: '0px', group: 'shadow' },
  'shadow-color': {
    type: 'color',
    alpha: true,
    default: '#00000000',
    group: 'shadow',
  },
  background: {
    type: 'color',
    alpha: true,
    default: '#00000000',
    group: 'panel',
  },
  padding: { type: 'length', default: '0px', group: 'panel' },
  radius: { type: 'length', default: '0px', group: 'panel' },
};

/** The outline is drawn behind the fill (`paint-order`), so half of the
 *  stroke shows: twice the width gives the outline the width set. */
const TEXT_CSS = `:scope { box-sizing: border-box; width: 100%; height: 100%; font-family: var(--font); color: var(--color); font-weight: var(--weight); letter-spacing: var(--letter-spacing); line-height: var(--line-height); background: var(--background); padding: var(--padding); border-radius: var(--radius); -webkit-text-stroke: calc(var(--outline-width) * 2) var(--outline-color); paint-order: stroke fill; text-shadow: var(--shadow-x) var(--shadow-y) var(--shadow-blur) var(--shadow-color); }
:scope[data-uppercase] { text-transform: uppercase; }`;

function textLook(
  name: keyof typeof TEXT_LOOK_IDS,
  changes: Record<string, Partial<VarDecl>> = {}
): Look {
  const vars: VarDecls = {};
  Object.entries(TEXT_VARS).forEach(([k, d], i) => {
    vars[k] = { ...d, ...changes[k], order: i };
  });
  return {
    id: TEXT_LOOK_IDS[name],
    themeId: null,
    kind: 'text',
    name,
    template: '',
    css: TEXT_CSS,
    vars,
  };
}

export const BUILTIN_TEXT_LOOKS: Look[] = [
  textLook('plain'),
  textLook('outline', { 'outline-width': { default: '2px' } }),
  textLook('shadow', {
    'shadow-y': { default: '2px' },
    'shadow-blur': { default: '6px' },
    'shadow-color': { default: '#000000cc' },
  }),
  textLook('pill', {
    background: { default: '#000000aa', ref: 'surface' },
    padding: { default: '4px 14px' },
    radius: { default: '999px' },
  }),
  textLook('banner', {
    weight: { default: '700' },
    uppercase: { default: true },
    'letter-spacing': { default: '1px' },
    color: { ref: 'accent-text' },
    background: { default: '#9146ff', ref: 'accent' },
    padding: { default: '6px 16px' },
  }),
];

/** A text element's own fields that are its values of the look's
 *  variables. */
export const TEXT_FIELD_VARS: Record<string, string> = {
  font: 'fontFamily',
  color: 'color',
  weight: 'weight',
};

/** A text element's look with its own font / colour / weight fields as its
 *  values; undefined: the element has no look (drawn as before looks). */
export function textLookRef(
  config: Record<string, unknown> | undefined
): LookRef | undefined {
  const look = config?.look;
  if (!look || typeof look !== 'object') return undefined;
  const ref = look as LookRef;
  const vars: Record<string, VarValue> = { ...(ref.vars ?? {}) };
  for (const [key, field] of Object.entries(TEXT_FIELD_VARS)) {
    const v = config?.[field];
    if (v !== undefined && v !== null && v !== '')
      vars[key] = typeof v === 'number' ? String(v) : (v as VarValue);
  }
  return { ...ref, vars };
}

/** Where a look write of a text element goes (`look.vars.color` → its own
 *  `color` field); other paths stay. */
export function textLookPath(path: string): string {
  const m = /^look\.vars\.([^.]+)$/.exec(path);
  return (m && TEXT_FIELD_VARS[m[1]]) || path;
}

/** The look a new text layer starts with: the topmost theme's default for
 *  text, else the built-in plain look; null: a theme says none. */
export function initialTextLook(themes: readonly Theme[]): LookRef | null {
  const id = defaultLookFor('text', themes, TEXT_LOOK_IDS.plain);
  return id ? { id, vars: {} } : null;
}

// ── Image looks ─────────────────────────────────────────────────────────────
//
// An image look styles a 2D image layer. The element draws its image inside
// the look's root and hands the look the image as `--image` (a CSS url) and
// its fit as `--image-size` (a mask/background size), so a look's CSS can use
// the image itself — as a mask that a theme colour fills, for one.

export const IMAGE_LOOK_IDS = {
  plain: 'builtin:image.plain',
  mask: 'builtin:image.mask',
} as const;

export const BUILTIN_IMAGE_LOOKS: Look[] = [
  {
    id: IMAGE_LOOK_IDS.plain,
    themeId: null,
    kind: 'image',
    name: 'plain',
    template: '',
    css: ':scope { border-radius: var(--radius); overflow: hidden; }',
    vars: {
      radius: { type: 'length', default: '0px', group: 'image', order: 0 },
    },
  },
  {
    id: IMAGE_LOOK_IDS.mask,
    themeId: null,
    kind: 'image',
    name: 'mask',
    template: '',
    // The image's alpha cuts the colour; the image itself is not shown.
    css: `:scope { background: var(--color); -webkit-mask: var(--image) center / var(--image-size) no-repeat; mask: var(--image) center / var(--image-size) no-repeat; }
:scope img { visibility: hidden; }`,
    vars: {
      color: {
        type: 'color',
        alpha: true,
        default: '#ffffff',
        ref: 'accent',
        group: 'image',
        order: 0,
      },
    },
  },
];

/** An image element's look; undefined: none (drawn as before looks). */
export function imageLookRef(
  config: Record<string, unknown> | undefined
): LookRef | undefined {
  const look = config?.look;
  return look && typeof look === 'object' ? (look as LookRef) : undefined;
}

/** The CSS size an image's fit (`objectFit`) gives `--image-size`. */
export function imageFitSize(fit: unknown): string {
  return fit === 'contain' ? 'contain' : fit === 'fill' ? '100% 100%' : 'cover';
}

/** The look a new image layer starts with: the topmost theme's default for
 *  images; null (none) when no theme names one. */
export function initialImageLook(themes: readonly Theme[]): LookRef | null {
  const id = defaultLookFor('image', themes, null);
  return id ? { id, vars: {} } : null;
}

export const BUILTIN_LOOKS: Look[] = [
  ...BUILTIN_FRAME_LOOKS,
  ...BUILTIN_TEXT_LOOKS,
  ...BUILTIN_IMAGE_LOOKS,
];

/** The CSS a `text` variable needs to be shown with `content:` — a text
 *  variable is a quoted CSS string, so `content: var(--title)` works. */
export const TEXT_VAR_NOTE = 'content: var(--<key>)';

// ── Frame layers from before looks ──────────────────────────────────────────

/** A frame layer's config from before looks (`mode`, `style`, `color`, …). */
export interface LegacyFrameConfig {
  mode?: string;
  style?: string;
  color?: string;
  color2?: string;
  thickness?: number;
  radius?: number;
  css?: string;
  slice?: number[];
  width?: number;
  repeat?: string;
  fill?: boolean;
}

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : undefined;

/** The look a frame from before looks becomes, and what replaces its custom
 *  declarations (`custom`: the element's own code). `assetId`: its 9-slice
 *  image (the layer's asset). Values equal to the look's defaults are left
 *  out, so the frame follows the look. */
export function legacyFrameLook(
  c: LegacyFrameConfig,
  assetId: string | null
): { look: LookRef; css?: string; template?: string } {
  const vars: Record<string, VarValue> = {};
  const put = (k: string, v: VarValue | undefined, d: VarValue | undefined) => {
    if (v !== undefined && v !== d) vars[k] = v;
  };
  if (c.mode === 'image') {
    const look = BUILTIN_FRAME_LOOKS.find(
      (l) => l.id === FRAME_LOOK_IDS.image
    )!;
    if (assetId) vars.image = assetId;
    if (Array.isArray(c.slice) && c.slice.length === 4)
      put(
        'slice',
        c.slice.map((v) => num(v) ?? 30).join(' '),
        look.vars.slice?.default
      );
    const w = num(c.width);
    put(
      'width',
      w === undefined ? undefined : `${w}px`,
      look.vars.width?.default
    );
    if (c.repeat && (FRAME_REPEATS as readonly string[]).includes(c.repeat))
      put('repeat', c.repeat, look.vars.repeat?.default);
    if (c.fill) vars.fill = true;
    return { look: { id: look.id, vars } };
  }
  if (c.style === 'custom') {
    const decls = (c.css ?? '').replace(/[{}<>]/g, '');
    return {
      look: { id: null, vars: {} },
      template: '',
      css: `:scope { ${FRAME_BASE} ${decls} }`,
    };
  }
  const id =
    FRAME_LOOK_IDS[(c.style ?? 'solid') as keyof typeof FRAME_LOOK_IDS] ??
    FRAME_LOOK_IDS.solid;
  const look = BUILTIN_FRAME_LOOKS.find((l) => l.id === id)!;
  put('color', c.color || undefined, look.vars.color?.default);
  if (look.vars.color2)
    put('color2', c.color2 || undefined, look.vars.color2?.default);
  const t = num(c.thickness);
  put(
    'thickness',
    t === undefined ? undefined : `${t}px`,
    look.vars.thickness?.default
  );
  if (look.vars.radius) {
    const r = num(c.radius);
    put(
      'radius',
      r === undefined ? undefined : `${r}px`,
      look.vars.radius?.default
    );
  }
  return { look: { id, vars } };
}

const LEGACY_FRAME_KEYS = [
  'mode',
  'style',
  'color',
  'color2',
  'thickness',
  'radius',
  'css',
  'slice',
  'width',
  'repeat',
  'fill',
];

/** A frame layer's config from before looks, with `look` instead of the old
 *  fields (and, for custom declarations, its own `css`); null when it already
 *  has a look. Used by the migration (060) and for configs that arrive in the
 *  old shape (an old preset, a layer made through the REST API). */
export function frameConfigWithLook(
  config: Record<string, unknown>,
  assetId: string | null
): Record<string, unknown> | null {
  if (config.look && typeof config.look === 'object') return null;
  const { look, css, template } = legacyFrameLook(
    config as LegacyFrameConfig,
    config.mode === 'image' ? assetId : null
  );
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config))
    if (!LEGACY_FRAME_KEYS.includes(k)) next[k] = v;
  next.look = look;
  if (css !== undefined) next.css = css;
  if (template !== undefined) next.template = template;
  return next;
}

/** The element kinds that can carry a frame (`config.frame`, drawn inside
 *  the element's box; plan: dev-notes/plans/themes.md, phase 3). */
export const ELEMENT_FRAME_KINDS = [
  'image',
  'video',
  'camera_view',
  'browser',
  'feed',
  'cutout',
] as const;

export function canHaveFrame(kind: string): boolean {
  return (ELEMENT_FRAME_KINDS as readonly string[]).includes(kind);
}

/** The frame an element carries: a frame look, or (Custom, `id` null) its
 *  own code, or (`fromLook`) the frame its look names. Stored at
 *  `config.frame`; null: no frame. */
export interface ElementFrame extends LookRef {
  template?: string;
  css?: string;
  /** Wear the frame the element's look names (`Look.frame`), with `vars` as
   *  the element's own values over the look's (user decision 2026-12-21).
   *  `id` is null and means nothing then. */
  fromLook?: boolean;
}

/** A frame default slot's value for "From look": new elements wear the
 *  frame their look names. */
export const FROM_LOOK = '@look';

/** An element frame that follows the element's look. */
export function fromLookFrame(): ElementFrame {
  return { id: null, fromLook: true, vars: {} };
}

/** The frame look `ref` points at: by id, else by source id (a look's
 *  `frame` read from a theme file), the same theme's first. */
export function findFrameLook(
  ref: string | null | undefined,
  looks: readonly Look[],
  themeId?: string | null
): Look | undefined {
  if (!ref) return undefined;
  const byId = findLook(ref, looks);
  if (byId) return byId.kind === 'frame' ? byId : undefined;
  const bySource = looks.filter(
    (l) => l.kind === 'frame' && l.sourceId === ref
  );
  return bySource.find((l) => l.themeId === themeId) ?? bySource[0];
}

/** The frame a look names, resolved: the frame look (with the look's values
 *  for it as its own, so they show as the look's), or null for none (also
 *  when the look names no frame, or one that is gone). */
export function lookFrameOf(
  look: Look | undefined,
  looks: readonly Look[]
): Look | null {
  const lf = look?.frame;
  if (!lf || !lf.look) return null;
  const frame = findFrameLook(lf.look, looks, look!.themeId);
  if (!frame) return null;
  const set = Object.entries(lf.vars ?? {}).filter(
    ([k, v]) => v !== null && v !== undefined && frame.vars[k]
  );
  if (!set.length) return frame;
  const vars: VarDecls = { ...frame.vars };
  for (const [k, v] of set) vars[k] = { ...vars[k]!, value: v };
  return { ...frame, vars };
}

/** What an element's frame draws: a "From look" frame resolved through the
 *  element's look (`contentLook`, its `config.look`), others as they are.
 *  `look` is the frame look to draw with (carrying the content look's
 *  values for it), undefined for Custom; null overall: no frame. */
export function resolveElementFrame(
  frame: ElementFrame | null,
  contentLook: LookRef | undefined,
  looks: readonly Look[]
): { frame: ElementFrame; look: Look | undefined } | null {
  if (!frame) return null;
  if (!frame.fromLook) return { frame, look: findLook(frame.id, looks) };
  const look = lookFrameOf(findLook(contentLook?.id, looks), looks);
  if (!look) return null;
  return { frame: { id: look.id, vars: frame.vars ?? {} }, look };
}

/** The theme-defaults key of an element kind's frame (`image_frame`). Keys
 *  are document paths, so no dots. */
export function frameSlotKey(kind: string): string {
  return `${kind}_frame`;
}

/** The element kinds a theme can name a default look for, and the kind of
 *  look each takes: frame layers, and the frame each framed kind starts with
 *  (user decision 2026-12-16: configurable per kind). */
export const DEFAULT_SLOTS: {
  key: string;
  lookKind: LookKind;
  /** The widget type a widget slot belongs to (its look, or with
   *  `lookKind: 'frame'` its frame). */
  widget?: string;
}[] = [
  { key: 'frame', lookKind: 'frame' },
  { key: 'text', lookKind: 'text' },
  { key: 'image', lookKind: 'image' },
  ...ELEMENT_FRAME_KINDS.map((k) => ({
    key: frameSlotKey(k),
    lookKind: 'frame',
  })),
];

/** The frame a new element of `kind` starts with: the topmost theme's
 *  default for it, else none. */
export function defaultFrameFor(
  kind: string,
  themes: readonly Theme[]
): ElementFrame | null {
  if (!canHaveFrame(kind)) return null;
  return slotFrame(defaultLookFor(frameSlotKey(kind), themes, FROM_LOOK));
}

/** A frame default slot's value as the frame a new element starts with. */
function slotFrame(id: string | null): ElementFrame | null {
  if (id === FROM_LOOK) return fromLookFrame();
  return id ? { id, vars: {} } : null;
}

/** The kinds of look a theme can hold (the Looks dock's "+ Look"); widget
 *  kinds join when their type is registered. */
export const LOOK_KINDS: LookKind[] = ['frame', 'text', 'image'];

// ── Widget looks (themes plan phase 4) ──────────────────────────────────────
//
// A widget's look (a composite type with a Template setting) was code copied
// into its feed part, the look settings CSS custom properties declared in
// that code. As looks, the type's presets become built-in looks of kind
// `<type>`: the code without the declarations, a variable per custom
// property the type's settings link (key: the property without `--`, so the
// code keeps using `var(--chat-font)`), its default the preset's value. A
// placed widget keeps `<prefix>.look` next to its template / css (own code
// for Custom), `<prefix>` being where its Template setting points.

/** The theme value each built-in widget property follows (the shared
 *  vocabulary: the colour slots, and font, radius, shadow, gap,
 *  padding). Plugins name theirs with `SettingLink.themeVar`. */
const WIDGET_THEME_VARS: Record<string, string> = {
  '--chat-font': 'font',
  '--chat-color': 'text',
  '--chat-bubble': 'surface',
  '--w-font': 'font',
  '--w-color': 'text',
  '--w-accent': 'accent',
  '--w-track': 'track',
  '--w-row': 'row',
  '--w-radius': 'radius',
  '--w-shadow': 'shadow',
  '--w-gap': 'gap',
  '--w-pad': 'padding',
};

/** Where a widget type keeps its look: the Template setting and the part /
 *  paths it points at. Undefined: the type has no look. */
export function widgetLookSite(def: CompositeTypeDef):
  | {
      setting: CompositeSetting;
      part: string;
      templatePath: string;
      cssPath: string;
      /** `<prefix>.look`. */
      lookPath: string;
      prefix: string;
    }
  | undefined {
  const setting = def.settings.find((s) => s.control === 'template');
  const [tl, cl] = setting?.links ?? [];
  if (!setting || !tl || !cl || tl.part !== cl.part) return undefined;
  const prefix = tl.path.replace(/\.template$/, '');
  return {
    setting,
    part: tl.part,
    templatePath: tl.path,
    cssPath: cl.path,
    lookPath: `${prefix}.look`,
    prefix,
  };
}

/** The settings of `def` that are look values: CSS custom property links
 *  into the look's CSS. */
export function widgetLookSettings(def: CompositeTypeDef): CompositeSetting[] {
  const site = widgetLookSite(def);
  if (!site) return [];
  return def.settings.filter((s) =>
    s.links?.some(
      (l) => l.cssVar && l.part === site.part && l.path === site.cssPath
    )
  );
}

function settingVarType(s: CompositeSetting): VarDecl {
  switch (s.control) {
    case 'color':
      return { type: 'color', alpha: s.alpha ?? true };
    case 'select':
      return { type: 'enum', options: s.options ?? [] };
    case 'slider':
    case 'number':
      return { type: 'number', min: s.min, max: s.max, step: s.step };
    case 'toggle':
      return { type: 'toggle' };
    default:
      // A text setting holds CSS (a size, a padding, a radius): unquoted,
      // plain numbers get px.
      return { type: s.suggest === 'font' ? 'font' : 'length' };
  }
}

/** A widget type's look variables (without defaults): one per look
 *  setting, keyed by its custom property without `--`. */
export function widgetVarDecls(def: CompositeTypeDef): Record<string, VarDecl> {
  const site = widgetLookSite(def);
  const out: Record<string, VarDecl> = {};
  if (!site) return out;
  widgetLookSettings(def).forEach((s, i) => {
    const link = s.links!.find((l) => l.cssVar && l.path === site.cssPath)!;
    const key = link.cssVar!.replace(/^--/, '');
    const ref = link.themeVar ?? WIDGET_THEME_VARS[link.cssVar!];
    const label = def.plugin
      ? `plugin-${def.plugin}:setting.${s.key}`
      : `composites:setting.${s.key}`;
    out[key] = {
      ...settingVarType(s),
      order: i,
      labelKey: label,
      ...(ref ? { ref } : {}),
      ...(link.cssDefault !== undefined ? { default: link.cssDefault } : {}),
    };
  });
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

/** `css` without the declarations of the custom properties `keys` (they
 *  come from the look's variables now, set on its root). */
export function stripCssVars(css: string, keys: readonly string[]): string {
  let out = css;
  for (const k of keys)
    out = out.replace(new RegExp(`--${escapeRe(k)}\\s*:[^;}]*;?\\s*`, 'g'), '');
  return out;
}

/** Values every built-in widget look has besides its type's own (user
 *  request 2026-12-16: built-in looks much more expressive): text spacing and
 *  case, and a panel around the whole widget. Their defaults change nothing,
 *  so a widget looks as before until one is set. Look-only — the presets'
 *  code (which old widgets are matched against) stays as it is. */
const WIDGET_EXTRA_VARS: Record<string, VarDecl> = {
  'letter-spacing': { type: 'length', default: 'normal', group: 'text' },
  'line-height': { type: 'length', default: 'normal', group: 'text' },
  weight: {
    type: 'enum',
    options: ['normal', '300', '400', '500', '600', '700', '800', '900'],
    default: 'normal',
    group: 'text',
  },
  uppercase: { type: 'toggle', default: false, group: 'text' },
  panel: {
    type: 'color',
    alpha: true,
    default: '#00000000',
    group: 'panel',
  },
  'panel-pad': { type: 'length', default: '0px', group: 'panel' },
  'panel-radius': {
    type: 'length',
    default: '0px',
    ref: 'radius',
    group: 'panel',
  },
  'border-width': { type: 'length', default: '0px', group: 'panel' },
  border: {
    type: 'color',
    alpha: true,
    default: '#00000000',
    ref: 'line',
    group: 'panel',
  },
  'panel-shadow': {
    type: 'color',
    alpha: true,
    default: '#00000000',
    ref: 'shadow',
    group: 'panel',
  },
};

/** The CSS of the extra values, on the widget's root (inherited text
 *  properties reach the widget's own elements unless they set them). */
const WIDGET_EXTRA_CSS = `
:scope { box-sizing: border-box; letter-spacing: var(--letter-spacing); line-height: var(--line-height); font-weight: var(--weight); background: var(--panel); padding: var(--panel-pad); border-radius: var(--panel-radius); border: var(--border-width) solid var(--border); box-shadow: 0 2px 12px var(--panel-shadow); }
:scope[data-uppercase] { text-transform: uppercase; }`;

/** A preset of a widget type as a built-in look. */
export function presetLook(
  def: CompositeTypeDef,
  preset: TemplatePreset
): Look {
  const decls = widgetVarDecls(def);
  const vars: VarDecls = {};
  for (const [k, d] of Object.entries(decls)) {
    const v = readCssVar(preset.css, `--${k}`);
    vars[k] = v !== undefined ? { ...d, default: v } : d;
  }
  const base = Object.keys(decls).length;
  Object.entries(WIDGET_EXTRA_VARS).forEach(([k, d], i) => {
    if (!vars[k]) vars[k] = { ...d, order: base + i };
  });
  const site = widgetLookSite(def)!;
  const nameKey = def.plugin
    ? `plugin-${def.plugin}:option.${site.setting.key}.${preset.id}`
    : `composites:option.${site.setting.key}.${preset.id}`;
  return {
    id: `builtin:${def.type}.${preset.id}`,
    themeId: null,
    kind: def.type,
    name: preset.id,
    nameKey,
    template: preset.template,
    css: stripCssVars(preset.css, Object.keys(decls)) + WIDGET_EXTRA_CSS,
    vars,
  };
}

/** Add a widget type's presets as built-in looks (and its kind to the
 *  look kinds and default slots). Called for the built-in types below, and
 *  by the plugin loaders after `registerCompositeType`. */
export function registerWidgetLooks(def: CompositeTypeDef): void {
  const site = widgetLookSite(def);
  if (!site?.setting.presets?.length) return;
  unregisterWidgetLooks(def.type);
  BUILTIN_LOOKS.push(...site.setting.presets.map((p) => presetLook(def, p)));
  LOOK_KINDS.push(def.type);
  DEFAULT_SLOTS.push({ key: def.type, lookKind: def.type, widget: def.type });
  if (widgetTakesFrame(def))
    DEFAULT_SLOTS.push({
      key: frameSlotKey(def.type),
      lookKind: 'frame',
      widget: def.type,
    });
}

/** Whether a widget can carry a frame: its look sits on a compose layer
 *  (a 3D widget's look is on a scene node, which has no frame). */
export function widgetTakesFrame(def: CompositeTypeDef): boolean {
  const site = widgetLookSite(def);
  return !!site && def.parts[site.part] === 'compose_layer';
}

/** The frame a widget of `type` starts with when placed: the topmost
 *  theme's default for it (`<type>_frame`), else none. Widgets do not take
 *  the `feed_frame` default: that one is for plain feed layers. */
export function defaultWidgetFrameFor(
  type: string,
  themes: readonly Theme[]
): ElementFrame | null {
  const def = COMPOSITE_TYPES[type];
  if (!def || !widgetTakesFrame(def)) return null;
  return slotFrame(defaultLookFor(frameSlotKey(type), themes, FROM_LOOK));
}

export function unregisterWidgetLooks(type: string): void {
  for (let i = BUILTIN_LOOKS.length - 1; i >= 0; i--)
    if (BUILTIN_LOOKS[i].kind === type) BUILTIN_LOOKS.splice(i, 1);
  const k = LOOK_KINDS.indexOf(type);
  if (k >= 0) LOOK_KINDS.splice(k, 1);
  for (let i = DEFAULT_SLOTS.length - 1; i >= 0; i--)
    if (DEFAULT_SLOTS[i].widget === type) DEFAULT_SLOTS.splice(i, 1);
}

/** A widget's look config from its code (a widget from before looks): the
 *  built-in look the code is (values that differ from the look's defaults
 *  become the widget's own), else Custom — its code without the look
 *  properties' declarations, their values the widget's own. */
export function widgetLookFromCode(
  def: CompositeTypeDef,
  code: { template: string; css: string }
): { look: LookRef; template?: string; css?: string } {
  const site = widgetLookSite(def);
  const decls = widgetVarDecls(def);
  const declared: Record<string, string> = {};
  for (const k of Object.keys(decls)) {
    const v = readCssVar(code.css, `--${k}`);
    if (v !== undefined) declared[k] = v;
  }
  const preset = site?.setting.presets
    ? matchTemplatePreset(site.setting.presets, code)
    : null;
  if (preset) {
    const look = presetLook(def, preset);
    const vars: Record<string, VarValue> = {};
    for (const [k, v] of Object.entries(declared))
      if (String(look.vars[k]?.default ?? '').trim() !== v.trim()) vars[k] = v;
    return { look: { id: look.id, vars } };
  }
  const own: VarDecls = {};
  for (const k of Object.keys(declared)) {
    const { ref: _ref, ...rest } = decls[k];
    own[k] = rest;
  }
  return {
    look: { id: null, vars: declared, decls: own },
    template: code.template,
    css: stripCssVars(code.css, Object.keys(declared)),
  };
}

/** Give a widget part from before looks its look, in place: `doc` is the
 *  part document (a layer's `{ config }`, a node's `{ components }`).
 *  Returns whether it changed (no look site, a look already, no code: no). */
export function convertWidgetPart(
  def: CompositeTypeDef,
  doc: Record<string, unknown>
): boolean {
  const site = widgetLookSite(def);
  if (!site) return false;
  const keys = site.prefix.split('.');
  let at: Record<string, unknown> | undefined = doc;
  for (const k of keys) {
    const next: unknown = at?.[k];
    at =
      next && typeof next === 'object'
        ? (next as Record<string, unknown>)
        : undefined;
  }
  if (!at || at.look || typeof at.template !== 'string') return false;
  const r = widgetLookFromCode(def, {
    template: at.template,
    css: typeof at.css === 'string' ? at.css : '',
  });
  at.look = r.look;
  at.template = r.template ?? '';
  at.css = r.css ?? '';
  return true;
}

for (const def of Object.values(COMPOSITE_TYPES)) registerWidgetLooks(def);
onCompositeTypeChange((change, def) =>
  change === 'add' ? registerWidgetLooks(def) : unregisterWidgetLooks(def.type)
);
