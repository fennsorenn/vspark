/**
 * Derived colours: colour values written in CSS syntax that vspark computes
 * itself (user decision 2026-12-21) — so a theme, look or element value can
 * be `oklch(from var(--accent) calc(l - 0.1) c h)`, `color-mix(in oklch,
 * var(--accent) 30%, var(--surface))` or `contrast-color(var(--surface))`
 * and the page only ever gets a plain `#rrggbb[aa]` (older browsers, e.g.
 * the one inside OBS, need not know the newer CSS; the editor can show the
 * result and check contrast).
 *
 * Supported (CSS Color 4/5): hex, named colours, `transparent`; `rgb()`,
 * `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`,
 * `oklch()`, `color(<space> …)` — absolute and relative (`from <color>`),
 * channel keywords and `calc()` / `min()` / `max()` / `clamp()` in them;
 * `color-mix(in <space> [<hue> hue], …)`; `contrast-color()` (white or
 * black); `var(--name[, fallback])`. Not CSS: `readable(<colour>, <background>
 * [, <ratio>])` — the colour with its lightness moved until it reads on the
 * background (user request 2026-12-21; vspark computes it, so the page never
 * sees it). Out-of-gamut results are mapped into
 * sRGB in OKLCH (CSS Color 4 gamut mapping).
 */

export type ColorSpace =
  | 'srgb'
  | 'srgb-linear'
  | 'hsl'
  | 'hwb'
  | 'lab'
  | 'lch'
  | 'oklab'
  | 'oklch'
  | 'xyz-d50'
  | 'xyz-d65';

/** Channels in the space's own units (srgb 0–1, hsl s/l 0–100, lab l 0–100,
 *  oklab l 0–1, hues in degrees); `null` = `none`. */
export interface Color {
  space: ColorSpace;
  c: [number | null, number | null, number | null];
  alpha: number;
}

/** Why a formula gives no colour. `detail`: the name or text concerned. */
export interface ColorError {
  code: 'syntax' | 'unknown-name' | 'loop' | 'unknown-function' | 'value';
  detail?: string;
}

class Fail extends Error {
  constructor(readonly err: ColorError) {
    super(err.code + (err.detail ? `: ${err.detail}` : ''));
  }
}
const fail = (code: ColorError['code'], detail?: string): never => {
  throw new Fail({ code, detail });
};

/** Whether `v` needs computing (uses another value, mixes, or derives); any
 *  other colour value is passed on as it is. */
export function isColorFormula(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    /\b(var|color-mix|contrast-color|readable)\s*\(|\(\s*from\s/i.test(v)
  );
}

// ── Tokens and syntax tree ───────────────────────────────────────────────────

type Node =
  | { k: 'num'; v: number; unit: string }
  | { k: 'ident'; v: string }
  | { k: 'hash'; v: string }
  | { k: 'fn'; name: string; args: Node[] }
  | { k: 'op'; v: ',' | '/' | '+' | '-' | '*' };

function tokenize(src: string): (Node | { k: '(' } | { k: ')' })[] {
  const out: (Node | { k: '(' } | { k: ')' })[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(%|[a-z]+)?/i))) {
      // A sign right after a value with no space before it (`l -0.1`) is
      // still a sign; `l - 0.1` gives an operator, then a number.
      out.push({
        k: 'num',
        v: parseFloat(m[0]),
        unit: (m[3] ?? '').toLowerCase(),
      });
      i += m[0].length;
    } else if ((m = rest.match(/^#([0-9a-f]+)/i))) {
      out.push({ k: 'hash', v: m[1]!.toLowerCase() });
      i += m[0].length;
    } else if ((m = rest.match(/^-{0,2}[a-z_][\w-]*/i))) {
      i += m[0].length;
      if (src[i] === '(') {
        out.push({ k: 'fn', name: m[0].toLowerCase(), args: [] });
        out.push({ k: '(' });
        i++;
      } else out.push({ k: 'ident', v: m[0] });
    } else if (ch === '(' || ch === ')') {
      out.push({ k: ch });
      i++;
    } else if (
      ch === ',' ||
      ch === '/' ||
      ch === '+' ||
      ch === '-' ||
      ch === '*'
    ) {
      out.push({ k: 'op', v: ch });
      i++;
    } else fail('syntax', ch);
  }
  return out;
}

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const seq = (): Node[] => {
    const items: Node[] = [];
    while (p < toks.length) {
      const t = toks[p]!;
      if (t.k === ')') break;
      p++;
      if (t.k === '(') {
        // A bare bracket (inside calc): a function without a name.
        const args = seq();
        if (toks[p++]?.k !== ')') fail('syntax', '(');
        items.push({ k: 'fn', name: '', args });
      } else if (t.k === 'fn') {
        p++; // its '('
        const args = seq();
        if (toks[p++]?.k !== ')') fail('syntax', t.name + '(');
        items.push({ k: 'fn', name: t.name, args });
      } else items.push(t as Node);
    }
    return items;
  };
  const all = seq();
  if (p < toks.length) fail('syntax', ')');
  if (all.length !== 1) fail('syntax', src.trim());
  return all[0]!;
}

// ── Colour spaces ───────────────────────────────────────────────────────────

type M3 = number[][];
const mul = (m: M3, v: number[]) =>
  m.map((r) => r[0]! * v[0]! + r[1]! * v[1]! + r[2]! * v[2]!);

const LIN_SRGB_TO_XYZ: M3 = [
  [506752 / 1228815, 87881 / 245763, 12673 / 70218],
  [87098 / 409605, 175762 / 245763, 12673 / 175545],
  [7918 / 409605, 87881 / 737289, 1001167 / 1053270],
];
const XYZ_TO_LIN_SRGB: M3 = [
  [12831 / 3959, -329 / 214, -1974 / 3959],
  [-851781 / 878810, 1648619 / 878810, 36519 / 878810],
  [705 / 12673, -2585 / 12673, 705 / 667],
];
const D65_TO_D50: M3 = [
  [1.0479297925449969, 0.022946870601609652, -0.05019226628920524],
  [0.02962780877005599, 0.9904344267538799, -0.017073799063418826],
  [-0.009243040646204504, 0.015055191490298152, 0.7518742814281371],
];
const D50_TO_D65: M3 = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
];
const XYZ_TO_LMS: M3 = [
  [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
  [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
  [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];
const LMS_TO_OKLAB: M3 = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.42859224204858, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];
const OKLAB_TO_LMS: M3 = [
  [1, 0.3963377773761749, 0.2158037573099136],
  [1, -0.1055613458156586, -0.0638541728258133],
  [1, -0.0894841775298119, -1.2914855480194092],
];
const LMS_TO_XYZ: M3 = [
  [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
  [-0.0405757452148008, 1.112286803280317, -0.0717110580655164],
  [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
];
const D50_WHITE = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

const toLinear = (c: number) => {
  const a = Math.abs(c);
  return (
    Math.sign(c) * (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4)
  );
};
const fromLinear = (c: number) => {
  const a = Math.abs(c);
  return (
    Math.sign(c) * (a > 0.0031308 ? 1.055 * a ** (1 / 2.4) - 0.055 : 12.92 * a)
  );
};

function hslToSrgb([h, s, l]: number[]): number[] {
  s! /= 100;
  l! /= 100;
  const f = (n: number) => {
    const k = (n + h! / 30) % 12;
    const a = s! * Math.min(l!, 1 - l!);
    return l! - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
function srgbToHsl([r, g, b]: number[]): number[] {
  const max = Math.max(r!, g!, b!);
  const min = Math.min(r!, g!, b!);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = l === 0 || l === 1 ? 0 : (max - l) / Math.min(l, 1 - l);
    h =
      max === r
        ? (g! - b!) / d + (g! < b! ? 6 : 0)
        : max === g
          ? (b! - r!) / d + 2
          : (r! - g!) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
}
function hwbToSrgb([h, w, b]: number[]): number[] {
  w! /= 100;
  b! /= 100;
  if (w! + b! >= 1) {
    const g = w! / (w! + b!);
    return [g, g, g];
  }
  return hslToSrgb([h!, 100, 50]).map((c) => c * (1 - w! - b!) + w!);
}
function srgbToHwb(rgb: number[]): number[] {
  const [h] = srgbToHsl(rgb);
  const w = Math.min(...rgb);
  const b = 1 - Math.max(...rgb);
  return [h!, w * 100, b * 100];
}
function labToXyz50([L, a, b]: number[]): number[] {
  const f1 = (L! + 16) / 116;
  const f0 = a! / 500 + f1;
  const f2 = f1 - b! / 200;
  const x = f0 ** 3 > EPS ? f0 ** 3 : (116 * f0 - 16) / KAPPA;
  const y = L! > KAPPA * EPS ? ((L! + 16) / 116) ** 3 : L! / KAPPA;
  const z = f2 ** 3 > EPS ? f2 ** 3 : (116 * f2 - 16) / KAPPA;
  return [x * D50_WHITE[0]!, y, z * D50_WHITE[2]!];
}
function xyz50ToLab(xyz: number[]): number[] {
  const f = xyz.map((v, i) => {
    const x = v / D50_WHITE[i]!;
    return x > EPS ? Math.cbrt(x) : (KAPPA * x + 16) / 116;
  });
  return [116 * f[1]! - 16, 500 * (f[0]! - f[1]!), 200 * (f[1]! - f[2]!)];
}
const toPolar = ([l, a, b]: number[]): number[] => {
  const c = Math.hypot(a!, b!);
  const h = ((Math.atan2(b!, a!) * 180) / Math.PI + 360) % 360;
  return [l!, c, h];
};
const fromPolar = ([l, c, h]: number[]): number[] => [
  l!,
  c! * Math.cos((h! * Math.PI) / 180),
  c! * Math.sin((h! * Math.PI) / 180),
];

function toXyz65(space: ColorSpace, c: number[]): number[] {
  switch (space) {
    case 'srgb':
      return mul(LIN_SRGB_TO_XYZ, c.map(toLinear));
    case 'srgb-linear':
      return mul(LIN_SRGB_TO_XYZ, c);
    case 'hsl':
      return toXyz65('srgb', hslToSrgb(c));
    case 'hwb':
      return toXyz65('srgb', hwbToSrgb(c));
    case 'lab':
      return mul(D50_TO_D65, labToXyz50(c));
    case 'lch':
      return toXyz65('lab', fromPolar(c));
    case 'oklab':
      return mul(
        LMS_TO_XYZ,
        mul(OKLAB_TO_LMS, c).map((v) => v ** 3)
      );
    case 'oklch':
      return toXyz65('oklab', fromPolar(c));
    case 'xyz-d50':
      return mul(D50_TO_D65, c);
    case 'xyz-d65':
      return c;
  }
}
function fromXyz65(space: ColorSpace, xyz: number[]): number[] {
  switch (space) {
    case 'srgb':
      return mul(XYZ_TO_LIN_SRGB, xyz).map(fromLinear);
    case 'srgb-linear':
      return mul(XYZ_TO_LIN_SRGB, xyz);
    case 'hsl':
      return srgbToHsl(fromXyz65('srgb', xyz));
    case 'hwb':
      return srgbToHwb(fromXyz65('srgb', xyz));
    case 'lab':
      return xyz50ToLab(mul(D65_TO_D50, xyz));
    case 'lch':
      return toPolar(fromXyz65('lab', xyz));
    case 'oklab':
      return mul(LMS_TO_OKLAB, mul(XYZ_TO_LMS, xyz).map(Math.cbrt));
    case 'oklch':
      return toPolar(fromXyz65('oklab', xyz));
    case 'xyz-d50':
      return mul(D65_TO_D50, xyz);
    case 'xyz-d65':
      return xyz;
  }
}

const HUE_INDEX: Partial<Record<ColorSpace, number>> = {
  hsl: 0,
  hwb: 0,
  lch: 2,
  oklch: 2,
};

/** `color` in `space` (missing channels count as 0, except an achromatic
 *  hue, which stays missing). */
export function convert(color: Color, space: ColorSpace): Color {
  if (color.space === space) return color;
  const xyz = toXyz65(
    color.space,
    color.c.map((v) => v ?? 0)
  );
  const c = fromXyz65(space, xyz) as Color['c'];
  const hi = HUE_INDEX[space];
  if (hi !== undefined) {
    const chroma = space === 'hsl' || space === 'hwb' ? null : c[1];
    const grey =
      chroma !== null
        ? Math.abs(chroma!) < (space === 'oklch' ? 1e-6 : 1e-4)
        : (() => {
            const rgb = fromXyz65('srgb', xyz);
            return Math.max(...rgb) - Math.min(...rgb) < 1e-6;
          })();
    if (grey) c[hi] = null;
  }
  return { space, c, alpha: color.alpha };
}

// ── Named colours ───────────────────────────────────────────────────────────

const NAMED: Record<string, string> = Object.fromEntries(
  (
    'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 ' +
    'blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 ' +
    'chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b ' +
    'darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b ' +
    'darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f ' +
    'darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 ' +
    'deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 ' +
    'fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f ' +
    'grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa ' +
    'lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff ' +
    'lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a ' +
    'lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de ' +
    'lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa ' +
    'mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee ' +
    'mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa ' +
    'mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 ' +
    'orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee ' +
    'palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 ' +
    'purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 ' +
    'sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd ' +
    'slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 ' +
    'thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 ' +
    'yellow ffff00 yellowgreen 9acd32 transparent 00000000'
  )
    .split(' ')
    .reduce<[string, string][]>(
      (acc, w, i, all) => (i % 2 ? acc : [...acc, [w, all[i + 1]!]]),
      []
    )
);

function hexColor(h: string): Color {
  if (![3, 4, 6, 8].includes(h.length)) fail('value', '#' + h);
  const full = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
  const n = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
  return {
    space: 'srgb',
    c: [n(0), n(2), n(4)],
    alpha: full.length === 8 ? n(6) : 1,
  };
}

// ── Functions ───────────────────────────────────────────────────────────────

interface FnSpec {
  space: ColorSpace;
  keys: [string, string, string];
  /** What 100 % of a channel is, in the function's units. */
  refs: [number, number, number];
  /** Function units per internal unit (rgb(): 255 per 1). */
  factor: number;
  hue: number;
}
const FNS: Record<string, FnSpec> = {
  rgb: {
    space: 'srgb',
    keys: ['r', 'g', 'b'],
    refs: [255, 255, 255],
    factor: 255,
    hue: -1,
  },
  hsl: {
    space: 'hsl',
    keys: ['h', 's', 'l'],
    refs: [360, 100, 100],
    factor: 1,
    hue: 0,
  },
  hwb: {
    space: 'hwb',
    keys: ['h', 'w', 'b'],
    refs: [360, 100, 100],
    factor: 1,
    hue: 0,
  },
  lab: {
    space: 'lab',
    keys: ['l', 'a', 'b'],
    refs: [100, 125, 125],
    factor: 1,
    hue: -1,
  },
  lch: {
    space: 'lch',
    keys: ['l', 'c', 'h'],
    refs: [100, 150, 360],
    factor: 1,
    hue: 2,
  },
  oklab: {
    space: 'oklab',
    keys: ['l', 'a', 'b'],
    refs: [1, 0.4, 0.4],
    factor: 1,
    hue: -1,
  },
  oklch: {
    space: 'oklch',
    keys: ['l', 'c', 'h'],
    refs: [1, 0.4, 360],
    factor: 1,
    hue: 2,
  },
};
FNS.rgba = FNS.rgb!;
FNS.hsla = FNS.hsl!;
const COLOR_FN_SPACES: Record<string, ColorSpace> = {
  srgb: 'srgb',
  'srgb-linear': 'srgb-linear',
  xyz: 'xyz-d65',
  'xyz-d65': 'xyz-d65',
  'xyz-d50': 'xyz-d50',
};
const MIX_SPACES: Record<string, ColorSpace> = {
  ...COLOR_FN_SPACES,
  hsl: 'hsl',
  hwb: 'hwb',
  lab: 'lab',
  lch: 'lch',
  oklab: 'oklab',
  oklch: 'oklch',
};

const HUE_UNITS: Record<string, number> = {
  '': 1,
  deg: 1,
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360,
};

interface Ctx {
  lookup: (name: string) => string | undefined;
  stack: string[];
}

/** A number in a channel: percentages against `ref`, hue units in degrees,
 *  channel keywords from `kw`, `calc()` and friends. */
function evalNumber(
  n: Node,
  kw: Record<string, number | null>,
  ref: number,
  hue: boolean
): number | null {
  switch (n.k) {
    case 'num':
      if (n.unit === '%') return (n.v / 100) * ref;
      if (hue && n.unit in HUE_UNITS) return n.v * HUE_UNITS[n.unit]!;
      if (n.unit) fail('value', `${n.v}${n.unit}`);
      return n.v;
    case 'ident': {
      const id = n.v.toLowerCase();
      if (id === 'none') return null;
      if (id in kw) return kw[id]!;
      if (id === 'pi') return Math.PI;
      if (id === 'e') return Math.E;
      return fail('unknown-name', n.v);
    }
    case 'fn': {
      const name = n.name;
      if (name === 'calc' || name === '') return calc(n.args, kw, ref, hue);
      const parts = splitCommas(n.args).map((p) => calc(p, kw, ref, hue));
      if (name === 'min') return Math.min(...parts);
      if (name === 'max') return Math.max(...parts);
      if (name === 'clamp' && parts.length === 3)
        return Math.min(Math.max(parts[1]!, parts[0]!), parts[2]!);
      return fail('unknown-function', name);
    }
    default:
      return fail('syntax', n.k === 'op' ? n.v : '#' + (n as { v: string }).v);
  }
}

function splitCommas(args: Node[]): Node[][] {
  const out: Node[][] = [[]];
  for (const a of args) {
    if (a.k === 'op' && a.v === ',') out.push([]);
    else out[out.length - 1]!.push(a);
  }
  return out;
}

/** `a + b * c …` (CSS wants spaces around + and -; a signed number right
 *  after a value is read as adding it). */
function calc(
  nodes: Node[],
  kw: Record<string, number | null>,
  ref: number,
  hue: boolean
): number {
  let i = 0;
  const atom = (): number => {
    const n = nodes[i++];
    if (!n) return fail('syntax', 'calc');
    if (n.k === 'op' && (n.v === '-' || n.v === '+')) {
      const v = atom();
      return n.v === '-' ? -v : v;
    }
    return evalNumber(n, kw, ref, hue) ?? 0;
  };
  const product = (): number => {
    let v = atom();
    while (
      nodes[i]?.k === 'op' &&
      (nodes[i] as { v: string }).v.match(/[*/]/)
    ) {
      const op = (nodes[i++] as { v: string }).v;
      const r = atom();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  let v = product();
  while (i < nodes.length) {
    const n = nodes[i]!;
    if (n.k === 'op' && (n.v === '+' || n.v === '-')) {
      i++;
      const r = product();
      v = n.v === '+' ? v + r : v - r;
    } else if (n.k === 'num' && /^[+-]/.test(String(n.v)) && n.v < 0) {
      v += product();
    } else return fail('syntax', 'calc');
  }
  return v;
}

/** The channels of a colour function: three values and an optional alpha
 *  (after `/`, or a 4th comma-separated value in the legacy syntax). */
function channelNodes(args: Node[]): { ch: Node[]; alpha?: Node } {
  const slash = args.findIndex((a) => a.k === 'op' && a.v === '/');
  const main = (slash >= 0 ? args.slice(0, slash) : args).filter(
    (a) => !(a.k === 'op' && a.v === ',')
  );
  const alpha = slash >= 0 ? args.slice(slash + 1) : [];
  if (slash < 0 && main.length === 4)
    return { ch: main.slice(0, 3), alpha: main[3] };
  if (main.length !== 3 || alpha.length > 1) fail('syntax', 'channels');
  return { ch: main, alpha: alpha[0] };
}

function colorFn(name: string, args: Node[], ctx: Ctx): Color {
  let spec = FNS[name];
  let rest = args;
  if (name === 'color') {
    let from: Color | undefined;
    if (rest[0]?.k === 'ident' && rest[0].v.toLowerCase() === 'from') {
      from = evalColor(rest[1]!, ctx);
      rest = rest.slice(2);
    }
    const sp =
      rest[0]?.k === 'ident'
        ? COLOR_FN_SPACES[rest[0].v.toLowerCase()]
        : undefined;
    if (!sp) return fail('value', 'color()');
    const xyz = sp.startsWith('xyz');
    spec = {
      space: sp,
      keys: xyz ? ['x', 'y', 'z'] : ['r', 'g', 'b'],
      refs: [1, 1, 1],
      factor: 1,
      hue: -1,
    };
    return channels(spec, from, rest.slice(1), ctx);
  }
  if (!spec) return fail('unknown-function', name);
  let from: Color | undefined;
  if (rest[0]?.k === 'ident' && rest[0].v.toLowerCase() === 'from') {
    if (!rest[1]) fail('syntax', 'from');
    from = evalColor(rest[1]!, ctx);
    rest = rest.slice(2);
  }
  return channels(spec, from, rest, ctx);
}

function channels(
  spec: FnSpec,
  from: Color | undefined,
  rest: Node[],
  ctx: Ctx
): Color {
  void ctx;
  const kw: Record<string, number | null> = {};
  if (from) {
    const o = convert(from, spec.space);
    spec.keys.forEach((k, i) => {
      const v = o.c[i];
      kw[k] = v === null ? (i === spec.hue ? 0 : 0) : v * spec.factor;
    });
    kw.alpha = o.alpha;
  }
  const { ch, alpha } = channelNodes(rest);
  const c = ch.map((n, i) => {
    const v = evalNumber(n, kw, spec.refs[i]!, i === spec.hue);
    return v === null ? null : v / spec.factor;
  }) as Color['c'];
  if (spec.hue >= 0 && c[spec.hue] !== null)
    c[spec.hue] = ((c[spec.hue]! % 360) + 360) % 360;
  let a = alpha ? evalNumber(alpha, kw, 1, false) : from ? from.alpha : 1;
  if (a === null) a = 0;
  return { space: spec.space, c, alpha: Math.min(1, Math.max(0, a)) };
}

function mixFn(args: Node[], ctx: Ctx): Color {
  const parts = splitCommas(args);
  if (parts.length !== 3) return fail('syntax', 'color-mix');
  const how = parts[0]!;
  if (
    how[0]?.k !== 'ident' ||
    how[0].v.toLowerCase() !== 'in' ||
    how[1]?.k !== 'ident'
  )
    return fail('syntax', 'color-mix');
  const space = MIX_SPACES[how[1].v.toLowerCase()];
  if (!space) return fail('value', how[1].v);
  const method = how[2]?.k === 'ident' ? how[2].v.toLowerCase() : 'shorter';
  const side = (p: Node[]) => {
    const pct = p.find((n) => n.k === 'num' && n.unit === '%') as
      | { v: number }
      | undefined;
    const col = p.filter((n) => !(n.k === 'num' && n.unit === '%'));
    if (col.length !== 1) fail('syntax', 'color-mix');
    return {
      color: convert(evalColor(col[0]!, ctx), space),
      p: pct ? pct.v / 100 : undefined,
    };
  };
  const a = side(parts[1]!);
  const b = side(parts[2]!);
  let p1 = a.p ?? (b.p !== undefined ? 1 - b.p : 0.5);
  let p2 = b.p ?? 1 - p1;
  const sum = p1 + p2;
  if (sum <= 0) return fail('value', 'color-mix 0%');
  p1 /= sum;
  p2 /= sum;
  const mult = Math.min(sum, 1);
  const hue = HUE_INDEX[space] ?? -1;
  const alpha = a.color.alpha * p1 + b.color.alpha * p2;
  const c = [0, 1, 2].map((i) => {
    let x = a.color.c[i] ?? null;
    let y = b.color.c[i] ?? null;
    if (x === null && y === null) return null;
    if (x === null) x = y;
    if (y === null) y = x;
    if (i === hue) {
      let d = y! - x!;
      if (method === 'shorter') d = d > 180 ? d - 360 : d < -180 ? d + 360 : d;
      else if (method === 'longer')
        d = d > 0 && d < 180 ? d - 360 : d < 0 && d > -180 ? d + 360 : d;
      else if (method === 'increasing') d = d < 0 ? d + 360 : d;
      else if (method === 'decreasing') d = d > 0 ? d - 360 : d;
      return (((x! + d * p2) % 360) + 360) % 360;
    }
    // Premultiplied by alpha.
    const v = x! * a.color.alpha * p1 + y! * b.color.alpha * p2;
    return alpha === 0 ? v : v / alpha;
  }) as Color['c'];
  return { space, c, alpha: alpha * mult };
}

/** WCAG relative luminance of an sRGB colour (0–1 channels). */
export function luminance(c: Color): number {
  const [r, g, b] = convert(c, 'srgb-linear').c.map((v) =>
    Math.min(1, Math.max(0, v ?? 0))
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
/** WCAG contrast ratio of two colours (1–21). */
export function contrastRatio(a: Color, b: Color): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [
    number,
    number,
  ];
  return (x + 0.05) / (y + 0.05);
}

/** The ratio `readable()` aims for when none is given: WCAG AA for
 *  normal-size text. */
export const READABLE_RATIO = 4.5;

/** `f` with its OKLCH lightness moved away from `b` until the two contrast by
 *  `min` (WCAG ratio, both taken as opaque); the other way when that one runs
 *  out. Hue kept; chroma halved near black and white. `f` itself when it
 *  already contrasts enough. */
export function readableColor(f: Color, b: Color, min: number): Color {
  const flat: Color = { ...b, alpha: 1 };
  if (contrastRatio({ ...f, alpha: 1 }, flat) >= min) return f;
  const [l0, a0, b0] = convert(f, 'oklab').c.map((v) => v ?? 0) as [
    number,
    number,
    number,
  ];
  const c0 = Math.hypot(a0, b0);
  const h = Math.atan2(b0, a0);
  const bl = convert(b, 'oklab').c[0] ?? 0;
  const at = (l: number): Color => {
    const c = l > 0.9 || l < 0.15 ? c0 * 0.5 : c0;
    return {
      space: 'oklab',
      c: [l, c * Math.cos(h), c * Math.sin(h)],
      alpha: f.alpha,
    };
  };
  for (const dir of l0 >= bl ? [1, -1] : [-1, 1])
    for (let l = l0; l >= 0 && l <= 1; l += dir * 0.02) {
      const c = at(l);
      if (contrastRatio({ ...c, alpha: 1 }, flat) >= min) return c;
    }
  return at(bl > 0.6 ? 0 : 1);
}

function readableFn(args: Node[], ctx: Ctx): Color {
  const parts = splitCommas(args);
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => p.length !== 1))
    return fail('syntax', 'readable');
  let min = READABLE_RATIO;
  if (parts[2]) {
    const r = parts[2][0]!;
    if (r.k !== 'num' || r.unit !== '') return fail('syntax', 'readable');
    if (r.v < 1 || r.v > 21) return fail('value', String(r.v));
    min = r.v;
  }
  return readableColor(
    evalColor(parts[0]![0]!, ctx),
    evalColor(parts[1]![0]!, ctx),
    min
  );
}

const WHITE: Color = { space: 'srgb', c: [1, 1, 1], alpha: 1 };
const BLACK: Color = { space: 'srgb', c: [0, 0, 0], alpha: 1 };

function evalColor(n: Node, ctx: Ctx): Color {
  switch (n.k) {
    case 'hash':
      return hexColor(n.v);
    case 'ident': {
      const hex = NAMED[n.v.toLowerCase()];
      return hex ? hexColor(hex) : fail('unknown-name', n.v);
    }
    case 'fn': {
      if (n.name === 'var') return varFn(n.args, ctx);
      if (n.name === 'color-mix') return mixFn(n.args, ctx);
      if (n.name === 'readable') return readableFn(n.args, ctx);
      if (n.name === 'contrast-color') {
        if (n.args.length !== 1) fail('syntax', 'contrast-color');
        const c = evalColor(n.args[0]!, ctx);
        return contrastRatio(WHITE, c) >= contrastRatio(BLACK, c)
          ? WHITE
          : BLACK;
      }
      return colorFn(n.name, n.args, ctx);
    }
    default:
      return fail('syntax', n.k === 'num' ? String(n.v) + n.unit : n.v);
  }
}

function varFn(args: Node[], ctx: Ctx): Color {
  const name = args[0];
  if (name?.k !== 'ident' || !name.v.startsWith('--'))
    return fail('syntax', 'var');
  const key = name.v.slice(2);
  const raw = ctx.stack.includes(key) ? fail('loop', key) : ctx.lookup(key);
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    return evalColor(parse(String(raw)), {
      ...ctx,
      stack: [...ctx.stack, key],
    });
  }
  const rest = args.slice(1);
  if (rest[0]?.k === 'op' && rest[0].v === ',' && rest.length === 2)
    return evalColor(rest[1]!, ctx);
  return fail('unknown-name', key);
}

// ── Output ──────────────────────────────────────────────────────────────────

const inGamut = (c: number[]) => c.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
const clip = (c: number[]) => c.map((v) => Math.min(1, Math.max(0, v)));

/** CSS Color 4 gamut mapping into sRGB: lower the OKLCH chroma until the
 *  clipped colour is within a just-noticeable difference. */
export function toSrgb(color: Color): number[] {
  const rgb = convert(color, 'srgb').c.map((v) => v ?? 0);
  if (inGamut(rgb)) return clip(rgb);
  const [L, C, H] = convert(color, 'oklch').c.map((v) => v ?? 0) as [
    number,
    number,
    number,
  ];
  if (L >= 1) return [1, 1, 1];
  if (L <= 0) return [0, 0, 0];
  const at = (c: number) =>
    convert({ space: 'oklch', c: [L, c, H], alpha: 1 }, 'srgb').c.map(
      (v) => v ?? 0
    );
  const dE = (a: number[], b: number[]) => {
    const x = convert(
      { space: 'srgb', c: a as Color['c'], alpha: 1 },
      'oklab'
    ).c;
    const y = convert(
      { space: 'srgb', c: b as Color['c'], alpha: 1 },
      'oklab'
    ).c;
    return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
  };
  let lo = 0;
  let hi = C;
  let clipped = clip(at(C));
  while (hi - lo > 1e-4) {
    const mid = (lo + hi) / 2;
    const cand = at(mid);
    if (inGamut(cand)) {
      lo = mid;
      continue;
    }
    clipped = clip(cand);
    const e = dE(clipped, cand);
    if (e < 0.02) {
      if (0.02 - e < 1e-4) return clipped;
      lo = mid;
    } else hi = mid;
  }
  return clip(at(lo));
}

export function toHex(color: Color): string {
  const rgb = toSrgb(color);
  const h = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  const a = Math.round(color.alpha * 255);
  return (
    '#' + rgb.map(h).join('') + (a < 255 ? a.toString(16).padStart(2, '0') : '')
  );
}

/** Parses a colour (any of the supported syntax). `lookup` gives the raw
 *  value of `var(--name)` (undefined: no such value). Throws nothing. */
export function parseColor(
  src: string,
  lookup: (name: string) => string | undefined = () => undefined
): { color: Color } | { error: ColorError } {
  try {
    return { color: evalColor(parse(src), { lookup, stack: [] }) };
  } catch (e) {
    if (e instanceof Fail) return { error: e.err };
    throw e;
  }
}

/** Computes a colour value to `#rrggbb[aa]`. */
export function computeColor(
  src: string,
  lookup: (name: string) => string | undefined = () => undefined
): { value: string } | { error: ColorError } {
  const r = parseColor(src, lookup);
  return 'color' in r ? { value: toHex(r.color) } : r;
}

/** The `var(--name)` names a formula uses (for the editor's "from" list and
 *  dependency hints). */
export function formulaNames(src: string): string[] {
  return [
    ...new Set([...src.matchAll(/var\(\s*--([\w-]+)/g)].map((m) => m[1]!)),
  ];
}

// ── The editor's "adjust" helper ────────────────────────────────────────────

/** What the editor's adjust helper sets; it writes (and reads back) a
 *  formula of one shape: `oklch(from <base> …)`, mixed with another value. */
export interface ColorAdjust {
  /** `var(--key)`, or any colour / formula. */
  base: string;
  /** OKLCH lightness change, −1…1 (0.1 = 10 points lighter). */
  lightness: number;
  /** Chroma factor (1 = unchanged, 0 = grey). */
  saturation: number;
  /** Hue turn in degrees. */
  hue: number;
  /** Opacity 0…1 (1 = the base's own). */
  opacity: number;
  /** A value to mix in (`var(--key)`), and how much of it (0…1). */
  mix?: { with: string; amount: number };
}

export const NO_ADJUST: Omit<ColorAdjust, 'base'> = {
  lightness: 0,
  saturation: 1,
  hue: 0,
  opacity: 1,
};

const num = (v: number) => String(Math.round(v * 1000) / 1000);

export function adjustFormula(a: ColorAdjust): string {
  const l = a.lightness
    ? `calc(l ${a.lightness > 0 ? '+' : '-'} ${num(Math.abs(a.lightness))})`
    : 'l';
  const c = a.saturation !== 1 ? `calc(c * ${num(a.saturation)})` : 'c';
  const h = a.hue
    ? `calc(h ${a.hue > 0 ? '+' : '-'} ${num(Math.abs(a.hue))})`
    : 'h';
  const alpha = a.opacity < 1 ? ` / ${num(a.opacity * 100)}%` : '';
  const rel =
    l === 'l' && c === 'c' && h === 'h' && !alpha
      ? a.base
      : `oklch(from ${a.base} ${l} ${c} ${h}${alpha})`;
  if (!a.mix || a.mix.amount <= 0) return rel;
  return `color-mix(in oklch, ${rel} ${num((1 - a.mix.amount) * 100)}%, ${a.mix.with})`;
}

/** The helper's settings back from a formula it wrote; for any other
 *  formula, that formula as the base with nothing changed. */
export function readAdjust(f: string): ColorAdjust {
  let src = f.trim();
  let mix: ColorAdjust['mix'];
  const m = src.match(
    /^color-mix\(in oklch, (.+) ([\d.]+)%, (var\(--[\w-]+\))\)$/
  );
  if (m) {
    src = m[1]!;
    mix = { with: m[3]!, amount: Math.round((100 - Number(m[2])) * 10) / 1000 };
  }
  const r = src.match(
    /^oklch\(from (.+?) (l|calc\(l ([+-]) ([\d.]+)\)) (c|calc\(c \* ([\d.]+)\)) (h|calc\(h ([+-]) ([\d.]+)\))(?: \/ ([\d.]+)%)?\)$/
  );
  if (!r)
    return mix ? { base: src, ...NO_ADJUST, mix } : { base: src, ...NO_ADJUST };
  return {
    base: r[1]!,
    lightness: r[3] ? (r[3] === '-' ? -1 : 1) * Number(r[4]) : 0,
    saturation: r[6] ? Number(r[6]) : 1,
    hue: r[8] ? (r[8] === '-' ? -1 : 1) * Number(r[9]) : 0,
    opacity: r[10] ? Number(r[10]) / 100 : 1,
    ...(mix ? { mix } : {}),
  };
}
