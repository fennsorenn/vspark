import { describe, expect, it } from 'vitest';
import {
  COLOR_SCHEMES,
  pictureColors,
  type PictureColor,
} from '../src/colorSchemes';
import {
  contrastRatio,
  parseColor,
  convertColor,
  PICTURE_THEME_ID,
  themePictureColors,
  themesWithColors,
  resolveLookVars,
  BUILTIN_FRAME_LOOKS,
  type Theme,
} from '../src/looks';

/** RGBA pixels: `n` of each colour. */
const pixels = (parts: [number, [number, number, number]][]) => {
  const out: number[] = [];
  for (const [n, [r, g, b]] of parts)
    for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return out;
};

const color = (v: string) => {
  const r = parseColor(v);
  if (!('color' in r)) throw new Error(v);
  return r.color;
};
const hue = (v: string) => convertColor(color(v), 'oklch').c[2] ?? 0;
const chroma = (v: string) => convertColor(color(v), 'oklch').c[1] ?? 0;
const light = (v: string) => convertColor(color(v), 'oklch').c[0] ?? 0;

const theme = (vars: Record<string, string>): Theme => ({
  id: 't',
  projectId: 'p',
  name: 'T',
  sourceId: '',
  version: '',
  order: 'a',
  own: false,
  vars: Object.fromEntries(
    Object.entries(vars).map(([k, v]) => [
      k,
      { type: 'color', alpha: true, default: v },
    ])
  ),
  defaults: {},
});

const dark = theme({
  backdrop: '#0e0e12',
  surface: '#1c1c24',
  frame: '#34344a',
  text: '#f0f0f0',
  accent: '#9146ff',
});
const light_ = theme({
  backdrop: '#eef3ea',
  surface: '#fcfff9cc',
  frame: '#b2cda2',
  text: '#3f5c3f',
  accent: '#5e825e',
});

// A blue picture with a red spot.
const BLUE_RED = pictureColors(
  pixels([
    [700, [20, 60, 160]],
    [200, [10, 10, 10]],
    [100, [220, 30, 40]],
  ])
);

describe('pictureColors', () => {
  it('groups the pixels, largest first', () => {
    expect(BLUE_RED).toHaveLength(3);
    expect(BLUE_RED[0]!.share).toBeCloseTo(0.7);
    expect(BLUE_RED.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1);
  });

  it('skips see-through pixels', () => {
    expect(pictureColors([255, 0, 0, 0])).toEqual([]);
  });
});

describe('scheme colours (user decision 2026-12-21)', () => {
  it('two colours: surfaces take the main colour, the accent another', () => {
    const c = themePictureColors(dark, BLUE_RED, 'two-colours');
    expect(Math.abs(hue(c.surface!) - hue('#143ca0'))).toBeLessThan(25);
    expect(Math.abs(hue(c.accent!) - hue('#dc1e28'))).toBeLessThan(25);
    // The theme says how light each slot is: still a dark theme.
    expect(light(c.surface!)).toBeLessThan(0.35);
    expect(light(c.text!)).toBeGreaterThan(0.8);
  });

  it('monochrome: the accent is the main colour too', () => {
    const c = themePictureColors(dark, BLUE_RED, 'monochrome');
    expect(Math.abs(hue(c.accent!) - hue(c.surface!))).toBeLessThan(25);
  });

  it('a face is not the accent', () => {
    const pic = pictureColors(
      pixels([
        [500, [30, 20, 20]],
        [350, [200, 150, 120]], // skin
        [150, [200, 20, 30]], // a red light
      ])
    );
    const c = themePictureColors(dark, pic, 'two-colours');
    expect(Math.abs(hue(c.accent!) - hue('#c8141e'))).toBeLessThan(20);
  });

  it('every scheme keeps text readable and the theme’s opacity', () => {
    for (const t of [dark, light_])
      for (const s of COLOR_SCHEMES) {
        const c = themePictureColors(t, BLUE_RED, s);
        const need = s === 'high-contrast' ? 4.5 : 3;
        const opaque = { ...color(c.surface!), alpha: 1 };
        expect(contrastRatio(color(c.text!), opaque)).toBeGreaterThan(need);
        expect(
          contrastRatio(color(c['accent-text']!), color(c.accent!))
        ).toBeGreaterThan(3);
        if (t === light_) expect(c.surface!.slice(7)).toBe('cc');
      }
  });

  it('vibrant is more colourful than soft', () => {
    const v = themePictureColors(dark, BLUE_RED, 'vibrant');
    const s = themePictureColors(dark, BLUE_RED, 'soft');
    expect(chroma(v.accent!)).toBeGreaterThan(chroma(s.accent!));
  });

  it('a grey picture gives grey surfaces', () => {
    const pic: PictureColor[] = pictureColors(
      pixels([
        [600, [30, 30, 30]],
        [400, [220, 220, 220]],
      ])
    );
    const c = themePictureColors(dark, pic, 'two-colours');
    expect(chroma(c.surface!)).toBeLessThan(0.02);
  });

  it('a theme’s own formula runs over the new colours', () => {
    const t = theme({
      ...Object.fromEntries(
        Object.entries(dark.vars).map(([k, d]) => [k, String(d!.default)])
      ),
      row: 'oklch(from var(--surface) calc(l + 0.1) c h)',
    });
    const c = themePictureColors(t, BLUE_RED, 'two-colours');
    expect(light(c.row!)).toBeGreaterThan(light(c.surface!));
  });
});

describe('themesWithColors', () => {
  it('sets the slots, adds the stand-in theme, keeps other values', () => {
    const t: Theme = {
      ...dark,
      vars: {
        ...dark.vars,
        line: { type: 'length', default: '4px' },
      },
    };
    const colors = new Map([
      ['t', { surface: '#112233', line: '#ffffff' }],
      [PICTURE_THEME_ID, { frame: '#445566' }],
    ]);
    const [a, stand] = themesWithColors([t], colors);
    expect(a!.vars.surface!.default).toBe('#112233');
    expect(a!.vars.line).toEqual({ type: 'length', default: '4px' });
    expect(stand!.id).toBe(PICTURE_THEME_ID);
    // A built-in frame with no theme setting `frame` follows the stand-in.
    const solid = BUILTIN_FRAME_LOOKS[0]!;
    const r = resolveLookVars(solid, {}, themesWithColors([], colors));
    expect(r.find((x) => x.key === 'color')!.value).toBe('#445566');
  });
});
