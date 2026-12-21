/**
 * A theme's colours taken from a picture (colour-sources plan step 3, user
 * decision 2026-12-21): a few base colours are picked from the picture, the
 * theme's own colours say how light (and how colourful) each slot is, and
 * every target then snaps to a close colour that is really in the picture —
 * or stays the target when nothing is close. Slots the theme writes as a
 * formula run that formula over the new base colours. Readability (text on
 * its background) is checked again at the end.
 *
 * Pure: the picture comes in as pixels (`pictureColors`), the theme as two
 * lookups, so the browser's sampler and the tests share it.
 */
import {
  contrastRatio,
  convert,
  isColorFormula,
  parseColor,
  readableColor,
  toHex,
  type Color,
} from './colorFormula.js';

/** How the picture's colours are used (the "scheme"). */
export const COLOR_SCHEMES = [
  'two-colours',
  'monochrome',
  'high-contrast',
  'vibrant',
  'soft',
] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];
export const DEFAULT_SCHEME: ColorScheme = 'two-colours';

/** One colour of a picture: OKLab, and how much of the picture it covers. */
export interface PictureColor {
  lab: [number, number, number];
  share: number;
}

type Lch = [number, number, number];

const lchOf = (lab: readonly number[]): Lch => {
  const [l, a, b] = lab as [number, number, number];
  const c = Math.hypot(a, b);
  const h = c < 1e-4 ? 0 : (Math.atan2(b, a) * 180) / Math.PI;
  return [l, c, h < 0 ? h + 360 : h];
};
const labOf = ([l, c, h]: Lch): [number, number, number] => [
  l,
  c * Math.cos((h * Math.PI) / 180),
  c * Math.sin((h * Math.PI) / 180),
];
const dE = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

const fromLab = (lab: readonly number[], alpha = 1): Color => ({
  space: 'oklab',
  c: [lab[0]!, lab[1]!, lab[2]!],
  alpha,
});
const labFromHex = (v: string): { lab: Lch; alpha: number } | null => {
  const r = parseColor(v);
  if (!('color' in r)) return null;
  const c = convert(r.color, 'oklab').c.map((x) => x ?? 0) as Lch;
  return { lab: c, alpha: r.color.alpha };
};

/** The colours of a picture from its RGBA pixels (`ImageData.data`), largest
 *  first: pixels grouped into coarse boxes, then boxes that look alike
 *  merged. Empty when no pixel is visible. */
export function pictureColors(px: ArrayLike<number>): PictureColor[] {
  const boxes = new Map<
    number,
    { n: number; r: number; g: number; b: number }
  >();
  let total = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3]! < 128) continue;
    const [r, g, b] = [px[i]!, px[i + 1]!, px[i + 2]!];
    const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const box = boxes.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    box.n++;
    box.r += r;
    box.g += g;
    box.b += b;
    boxes.set(k, box);
    total++;
  }
  if (!total) return [];
  const list = [...boxes.values()]
    .map((x) => ({
      share: x.n / total,
      lab: convert(
        {
          space: 'srgb',
          c: [x.r / x.n / 255, x.g / x.n / 255, x.b / x.n / 255],
          alpha: 1,
        },
        'oklab'
      ).c.map((v) => v ?? 0) as [number, number, number],
    }))
    .sort((a, b) => b.share - a.share);
  const out: PictureColor[] = [];
  for (const c of list) {
    const near = out.find((o) => dE(o.lab, c.lab) < 0.045);
    if (near) {
      const n = near.share + c.share;
      near.lab = near.lab.map(
        (v, i) => (v * near.share + c.lab[i]! * c.share) / n
      ) as [number, number, number];
      near.share = n;
    } else out.push({ lab: [...c.lab], share: c.share });
  }
  return out.filter((c) => c.share >= 0.003).sort((a, b) => b.share - a.share);
}

/** Skin, wood and sand: warm colours of little chroma. A cover's face is
 *  rarely the colour it is about. */
const skinLike = ([l, c, h]: Lch) => h >= 25 && h <= 90 && c < 0.13 && l > 0.35;

/** The picture's main colour: much of it, and some colour to it (a black
 *  or white background counts for little). Null: the picture is grey. */
function mainColor(pic: readonly PictureColor[]): Lch | null {
  let best: Lch | null = null;
  let score = 0;
  for (const p of pic) {
    const lch = lchOf(p.lab);
    if (lch[1] < 0.025) continue;
    const s = p.share * Math.min(1, lch[1] / 0.08);
    if (s > score) {
      score = s;
      best = lch;
    }
  }
  return best;
}

/** The picture's accent: lively, not too dark or light, not skin — and,
 *  when `awayFrom` is given, of another hue when the picture has one. */
function accentColor(
  pic: readonly PictureColor[],
  awayFrom: Lch | null
): Lch | null {
  const ranked = pic
    .map((p) => {
      const lch = lchOf(p.lab);
      const s =
        lch[1] ** 1.2 *
        Math.sqrt(p.share) *
        Math.max(0.15, 1 - Math.abs(lch[0] - 0.65) * 1.4) *
        (skinLike(lch) ? 0.3 : 1);
      return { lch, s, ok: lch[1] >= 0.04 && p.share >= 0.004 };
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.s - a.s);
  if (!ranked.length) return null;
  if (awayFrom) {
    const other = ranked.find((x) => hueGap(x.lch[2], awayFrom[2]) >= 40);
    if (other && other.s >= ranked[0]!.s * 0.25) return other.lch;
  }
  return ranked[0]!.lch;
}

/** What a slot is, for the scheme: text on something, the accent, or a
 *  surface (everything else). */
type Role = 'ink' | 'accent' | 'paint';
const PUSHED = new Set(['backdrop', 'surface', 'row']);
const ROLE: Record<string, Role> = {
  text: 'ink',
  muted: 'ink',
  'frame-text': 'ink',
  'accent-text': 'ink',
  accent: 'accent',
};

/** Per scheme: the most chroma a surface and text get, how the accent's
 *  chroma changes, and how far a target may snap. */
const RULES: Record<
  ColorScheme,
  {
    paint: number;
    ink: number;
    accent: (c: number) => number;
    snap: number;
    contrast: number;
  }
> = {
  'two-colours': {
    paint: 0.07,
    ink: 0.03,
    accent: (c) => clamp(c, 0.06, 0.25),
    snap: 0.07,
    contrast: 4.5,
  },
  monochrome: {
    paint: 0.07,
    ink: 0.03,
    accent: (c) => clamp(c * 1.4, 0.08, 0.2),
    snap: 0.07,
    contrast: 4.5,
  },
  'high-contrast': {
    paint: 0.05,
    ink: 0.02,
    accent: (c) => clamp(c * 1.2, 0.1, 0.25),
    snap: 0.04,
    contrast: 7,
  },
  vibrant: {
    paint: 0.13,
    ink: 0.05,
    accent: (c) => clamp(c * 1.5, 0.16, 0.3),
    snap: 0.07,
    contrast: 4.5,
  },
  soft: {
    paint: 0.035,
    ink: 0.015,
    accent: (c) => clamp(c * 0.6, 0.03, 0.09),
    snap: 0.05,
    contrast: 4.5,
  },
};

/** The foreground / background pairs whose readability is checked after
 *  snapping, the contrast each needs (capped by the scheme's), and how far
 *  it may drop when the theme itself reads less well than that. */
const READ: [string, string, number, number][] = [
  ['text', 'surface', 99, 3],
  ['text', 'backdrop', 3, 2],
  ['muted', 'surface', 3, 2],
  ['frame-text', 'frame', 99, 3],
  ['accent-text', 'accent', 99, 3],
  ['accent', 'surface', 2, 1.3],
];

/** A theme as `schemeColors` reads it. */
export interface SchemeTheme {
  /** The slots to colour. */
  slots: readonly string[];
  /** A slot's value in the theme as it is (a colour or a formula); null:
   *  none. */
  raw: (key: string) => string | null;
  /** A slot's colour in the theme as it is (`#rrggbb[aa]`); null: none. */
  color: (key: string) => string | null;
}

/**
 * The theme's slots in the picture's colours, by `scheme`: `#rrggbb[aa]`
 * per slot the theme gives a value. A slot keeps the theme's opacity.
 */
export function schemeColors(
  pic: readonly PictureColor[],
  scheme: ColorScheme,
  theme: SchemeTheme
): Record<string, string> {
  const rule = RULES[scheme] ?? RULES[DEFAULT_SCHEME];
  const main = mainColor(pic);
  const accent =
    scheme === 'monochrome' ? main : (accentColor(pic, main) ?? main);
  const hc = scheme === 'high-contrast';

  const ref = new Map<string, { lch: Lch; alpha: number }>();
  for (const k of theme.slots) {
    const v = theme.color(k);
    const c = v ? labFromHex(v) : null;
    if (c) ref.set(k, { lch: lchOf(c.lab), alpha: c.alpha });
  }

  const target = (k: string): Lch | null => {
    const r = ref.get(k);
    if (!r) return null;
    const [L, C, H] = r.lch;
    const role = ROLE[k] ?? 'paint';
    if (role === 'accent') {
      const src = accent ?? [L, 0, H];
      return [L, rule.accent(src[1]), src[2]];
    }
    const hue = main ? main[2] : H;
    const cap = role === 'ink' ? rule.ink : rule.paint;
    const c = main ? Math.min(main[1], cap) : 0;
    let l = L;
    // High contrast pushes text and the surfaces it sits on to the ends;
    // frames and lines keep their lightness, so they still stand out.
    if (hc && role === 'ink') l = L < 0.5 ? 0.1 : 0.99;
    else if (hc && PUSHED.has(k))
      l = L < 0.5 ? Math.min(L, 0.18) : Math.max(L, 0.97);
    // A theme colour with no chroma (white, black) stays as grey as it was.
    return [l, C < 0.01 && role !== 'paint' ? 0 : c, hue];
  };

  const snap = (lch: Lch): Lch => {
    const lab = labOf(lch);
    let best: PictureColor | null = null;
    let d = rule.snap;
    for (const p of pic) {
      const e = dE(p.lab, lab);
      if (e < d) {
        d = e;
        best = p;
      }
    }
    return best ? lchOf(best.lab) : lch;
  };

  const plain = new Map<string, Lch>();
  const targets = new Map<string, Lch>();
  for (const k of theme.slots) {
    const raw = theme.raw(k);
    if (raw === null || isColorFormula(raw)) continue;
    const t = target(k);
    if (!t) continue;
    targets.set(k, t);
    plain.set(k, snap(t));
  }
  // Surfaces that were apart in the theme stay apart.
  const paints = [...plain.keys()].filter(
    (k) => (ROLE[k] ?? 'paint') === 'paint'
  );
  for (let i = 0; i < paints.length; i++)
    for (let j = 0; j < i; j++) {
      const [a, b] = [paints[i]!, paints[j]!];
      const was = dE(labOf(ref.get(a)!.lch), labOf(ref.get(b)!.lch));
      if (was > 0.03 && dE(labOf(plain.get(a)!), labOf(plain.get(b)!)) < 0.02)
        plain.set(a, targets.get(a)!);
    }

  const out = new Map<string, Color>();
  for (const [k, lch] of plain)
    out.set(k, fromLab(labOf(lch), ref.get(k)!.alpha));
  const hexOf = (k: string) => {
    const c = out.get(k);
    return c ? toHex(c) : undefined;
  };
  // Formulas run over the new colours.
  for (const k of theme.slots) {
    const raw = theme.raw(k);
    if (raw === null || !isColorFormula(raw)) continue;
    const r = parseColor(raw, (n) => hexOf(n) ?? theme.raw(n) ?? undefined);
    if (!('color' in r)) continue;
    const lab = convert(r.color, 'oklab').c.map((v) => v ?? 0) as Lch;
    const snapped = labOf(snap(lchOf(lab)));
    out.set(k, fromLab(snapped, r.color.alpha));
  }

  // Readable again: the foreground's lightness moves away from its
  // background (the other way when that way runs out) until the pair reads.
  for (const [fg, bg, need, floor] of READ) {
    const f = out.get(fg);
    const b = out.get(bg);
    const rf = ref.get(fg);
    const rb = ref.get(bg);
    if (!f || !b || b.alpha < 0.5) continue;
    const themeContrast =
      rf && rb
        ? contrastRatio(fromLab(labOf(rf.lch)), fromLab(labOf(rb.lch)))
        : need;
    const min = Math.min(need, rule.contrast, Math.max(themeContrast, floor));
    out.set(fg, readableColor(f, b, min));
  }

  const result: Record<string, string> = {};
  for (const [k, c] of out) result[k] = toHex(c);
  return result;
}

// ── Harmonies (colour-sets plan, user decisions 2026-12-21) ─────────────────
//
// A harmony is a template of hues. Without a picture it is set by hand (a
// base hue and a spread, like Paletton's wheel); with a picture it is fitted
// onto the colours the picture has: turned and widened until its ranges
// cover them best, each range then taking the picture's strongest colour in
// it. Hues stay sampled; a range the picture has nothing in (or nothing far
// enough from the hues already picked) gets a built colour at its ideal hue.

export const HARMONIES = [
  'mono',
  'two-adjacent',
  'two-opposite',
  'adjacent',
  'triad',
  'tetrad',
] as const;
export type Harmony = (typeof HARMONIES)[number];

/** The spread a harmony starts with (degrees). */
export const DEFAULT_SPREAD: Record<Harmony, number> = {
  mono: 0,
  'two-adjacent': 30,
  'two-opposite': 0,
  adjacent: 30,
  triad: 30,
  tetrad: 60,
};

/** Whether the spread means anything for a harmony. */
export const harmonyHasSpread = (h: Harmony): boolean =>
  h !== 'mono' && h !== 'two-opposite';

/** A harmony's hue offsets from the base hue, for spread `d` (`m` = -1
 *  mirrors it). The base is first. */
export function harmonyOffsets(h: Harmony, d: number, m = 1): number[] {
  switch (h) {
    case 'two-adjacent':
      return [0, m * d];
    case 'two-opposite':
      return [0, 180];
    case 'adjacent':
      return [0, m * d, -m * d];
    case 'triad':
      return [0, 180 - m * d, 180 + m * d];
    case 'tetrad':
      return [0, m * d, 180, 180 + m * d];
    default:
      return [0];
  }
}

const wrap = (h: number) => ((h % 360) + 360) % 360;

/** A harmony's hues for base hue `hue` and spread `spread`. */
export function harmonyHues(h: Harmony, hue: number, spread: number): number[] {
  return harmonyOffsets(h, spread).map((o) => wrap(hue + o));
}

/** One hue of a fitted harmony: the picture's colour (OKLCH), or a built one
 *  at the ideal hue. */
export interface FitHue {
  lch: Lch;
  built: boolean;
  ideal: number;
}

/** Half the width of a template's range (degrees). */
const SECTOR = 22;
/** How far apart picked hues must be (user decision 2026-12-21: one hue
 *  family must not give three near-identical hues). */
export const MIN_HUE_GAP = 25;
const SPREADS: Partial<Record<Harmony, [number, number]>> = {
  'two-adjacent': [MIN_HUE_GAP, 60],
  adjacent: [MIN_HUE_GAP, 50],
  triad: [15, 60],
  tetrad: [25, 80],
};

/** The harmony fitted onto a picture's colours (see above). Index 0 is the
 *  picture's main colour, then the template's other hues in order. Empty
 *  when the picture is grey. */
export function fitHarmony(
  pic: readonly PictureColor[],
  h: Harmony
): { hues: FitHue[]; hue: number; spread: number } | null {
  const main = mainColor(pic);
  if (!main) return null;
  const cands = pic
    .map((p) => ({ lch: lchOf(p.lab), share: p.share }))
    .filter((x) => x.lch[1] >= 0.035 && x.share >= 0.003)
    .map((x) => ({
      ...x,
      w:
        Math.sqrt(x.share) *
        Math.min(1, x.lch[1] / 0.1) *
        (skinLike(x.lch) ? 0.4 : 1),
    }));
  let best = { score: -1, th: main[2], d: DEFAULT_SPREAD[h], m: 1 };
  const range = SPREADS[h];
  const ds = range
    ? Array.from(
        { length: Math.floor((range[1] - range[0]) / 5) + 1 },
        (_, i) => range[0] + i * 5
      )
    : [DEFAULT_SPREAD[h]];
  if (h !== 'mono')
    for (let dt = -16; dt <= 16; dt += 2)
      for (const d of ds)
        for (const m of [1, -1]) {
          const th = main[2] + dt;
          let score = 0;
          for (const o of harmonyOffsets(h, d, m).slice(1)) {
            let bw = 0;
            for (const c of cands) {
              const g = hueGap(c.lch[2], th + o);
              if (g <= SECTOR) bw = Math.max(bw, c.w * (1 - g / (2 * SECTOR)));
            }
            score += bw;
          }
          score -=
            Math.abs(d - DEFAULT_SPREAD[h]) * 0.0004 + Math.abs(dt) * 0.0003;
          if (score > best.score) best = { score, th, d, m };
        }
  const picked: number[] = [main[2]];
  const hues = harmonyOffsets(h, best.d, best.m).map((o, i): FitHue => {
    const ideal = wrap(best.th + o);
    if (i === 0) return { lch: main, built: false, ideal };
    let pick: (typeof cands)[number] | null = null;
    for (const c of cands)
      if (
        hueGap(c.lch[2], ideal) <= SECTOR &&
        picked.every((p) => hueGap(p, c.lch[2]) >= MIN_HUE_GAP) &&
        (!pick || c.w > pick.w)
      )
        pick = c;
    if (pick) {
      picked.push(pick.lch[2]);
      return { lch: pick.lch, built: false, ideal };
    }
    // Built: at the ideal hue, turned on until it is far enough from the
    // hues already picked.
    let hue = ideal;
    const step = o >= 0 && o <= 180 ? 5 : -5;
    for (
      let k = 0;
      k < 72 && picked.some((p) => hueGap(p, hue) < MIN_HUE_GAP);
      k++
    )
      hue = wrap(hue + step);
    picked.push(hue);
    return {
      lch: [clamp(main[0], 0.45, 0.75), clamp(main[1], 0.08, 0.2), hue],
      built: true,
      ideal,
    };
  });
  return { hues, hue: wrap(best.th), spread: best.d * best.m };
}

/** The parts a harmonic colour set's sliders set. */
export const COLOUR_ROLES = ['background', 'frame', 'text', 'accent'] as const;
export type ColourRole = (typeof COLOUR_ROLES)[number];
/** How light (OKLCH L, 0–1) and how strong (chroma, 0–0.37) a role is. */
export interface RoleLevel {
  light: number;
  strength: number;
}
export type RoleLevels = Record<ColourRole, RoleLevel>;

/** The intensities, as presets that fill the sliders (user decision
 *  2026-12-21). A preset keeps light or dark as the background has it. */
export const INTENSITIES = [
  'balanced',
  'high-contrast',
  'vibrant',
  'soft',
] as const;
export type Intensity = (typeof INTENSITIES)[number];

const PRESET: Record<
  Intensity,
  Record<ColourRole, [lightL: number, darkL: number, strength: number]>
> = {
  balanced: {
    background: [0.96, 0.18, 0.02],
    frame: [0.82, 0.34, 0.07],
    text: [0.32, 0.93, 0.03],
    accent: [0.58, 0.72, 0.15],
  },
  'high-contrast': {
    background: [0.99, 0.1, 0.01],
    frame: [0.72, 0.4, 0.06],
    text: [0.14, 0.98, 0.02],
    accent: [0.52, 0.75, 0.2],
  },
  vibrant: {
    background: [0.93, 0.22, 0.06],
    frame: [0.75, 0.4, 0.16],
    text: [0.3, 0.94, 0.05],
    accent: [0.62, 0.72, 0.25],
  },
  soft: {
    background: [0.97, 0.2, 0.02],
    frame: [0.86, 0.32, 0.045],
    text: [0.4, 0.86, 0.025],
    accent: [0.66, 0.68, 0.08],
  },
};

/** The sliders an intensity preset gives, light or dark. */
export function intensityLevels(i: Intensity, dark = false): RoleLevels {
  const p = PRESET[i] ?? PRESET.balanced;
  const out = {} as RoleLevels;
  for (const r of COLOUR_ROLES) {
    const [l, d, s] = p[r];
    out[r] = { light: dark ? d : l, strength: s };
  }
  return out;
}

/** The slots a harmony with sliders colours, and the role each takes. */
const ROLE_SLOTS: [slot: string, role: ColourRole, hue: number][] = [
  ['backdrop', 'background', 0],
  ['surface', 'background', 0],
  ['frame', 'frame', 0],
  ['line', 'frame', 0],
  ['text', 'text', 0],
  ['accent', 'accent', 0],
  ['accent-2', 'accent', 1],
  ['accent-3', 'accent', 2],
];

/** The pairs a harmonic set keeps readable, and the contrast each needs. */
const HARMONIC_READ: [string, string, number][] = [
  ['text', 'surface', 4.5],
  ['text', 'backdrop', 3],
  ['line', 'surface', 1.5],
];

/**
 * A harmonic set's base colours (`#rrggbb` by slot): its hues — set by hand
 * (`hues`) or fitted onto a picture (`fit`, whose colours the targets then
 * snap to) — at the lightness and strength its sliders give. Slots it does
 * not list (`row`, `muted`, the text-on colours, …) are left to their
 * formulas.
 */
export function harmonicColors(
  levels: RoleLevels,
  hues: readonly number[],
  pic?: { colors: readonly PictureColor[]; fit: readonly FitHue[] }
): Record<string, string> {
  // The accents take the harmony's hues in order; `accent-2` / `accent-3`
  // repeat the last one when the harmony has fewer.
  const hueAt = (i: number) => hues[Math.min(i, hues.length - 1)] ?? 0;
  const fitAt = (i: number) =>
    pic ? pic.fit[Math.min(i, pic.fit.length - 1)] : undefined;
  const out = new Map<string, Color>();
  for (const [slot, role, idx] of ROLE_SLOTS) {
    const lv = levels[role];
    let light = lv.light;
    if (slot === 'surface')
      light = clamp(lv.light + (lv.light >= 0.5 ? 0.03 : 0.05), 0, 0.995);
    if (slot === 'line')
      light = lv.light + (levels.text.light - lv.light) * 0.45;
    const strength = slot === 'surface' ? lv.strength * 0.5 : lv.strength;
    let target: Lch;
    if (pic) {
      // From a picture: a surface takes the main colour's hue, no stronger
      // than the picture has it; an accent its range's colour.
      const f = role === 'accent' ? fitAt(idx) : fitAt(0);
      const src = f?.lch ?? [light, 0, 0];
      const c =
        role === 'accent'
          ? Math.min(strength, Math.max(src[1] * 1.4, 0.04))
          : Math.min(strength, src[1]);
      target = [light, c, src[2]];
      let near: PictureColor | null = null;
      let d = 0.07;
      for (const p of pic.colors) {
        const e = dE(p.lab, labOf(target));
        if (e < d) {
          d = e;
          near = p;
        }
      }
      if (near) target = lchOf(near.lab);
    } else
      target = [light, strength, role === 'accent' ? hueAt(idx) : hueAt(0)];
    out.set(slot, fromLab(labOf(target)));
  }
  for (const [fg, bg, min] of HARMONIC_READ) {
    const f = out.get(fg);
    const b = out.get(bg);
    if (f && b) out.set(fg, readableColor(f, b, min));
  }
  const result: Record<string, string> = {};
  for (const [k, c] of out) result[k] = toHex(c);
  return result;
}
