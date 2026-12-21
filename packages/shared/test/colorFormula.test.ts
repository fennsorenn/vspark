/** Derived colours in CSS syntax, computed by vspark (user decision
 *  2026-12-21). Expected values are what browsers give for the same CSS. */
import { describe, expect, it } from 'vitest';
import {
  computeColor,
  formulaNames,
  isColorFormula,
  parseColor,
  convert,
  contrastRatio,
} from '../src/colorFormula';

const val = (src: string, vars: Record<string, string> = {}) => {
  const r = computeColor(src, (k) => vars[k]);
  if ('error' in r)
    throw new Error(`${src}: ${r.error.code} ${r.error.detail ?? ''}`);
  return r.value;
};
const err = (src: string, vars: Record<string, string> = {}) => {
  const r = computeColor(src, (k) => vars[k]);
  return 'error' in r ? r.error : null;
};
/** Hex colours equal within ±1 per channel. */
const near = (a: string, b: string) => {
  const ch = (h: string) =>
    [1, 3, 5, 7].map((i) => parseInt(h.slice(i, i + 2) || 'ff', 16));
  return ch(a).every((v, i) => Math.abs(v - ch(b)[i]!) <= 1);
};

describe('absolute colours', () => {
  it.each([
    ['#f00', '#ff0000'],
    ['#ff000080', '#ff000080'],
    ['rebeccapurple', '#663399'],
    ['transparent', '#00000000'],
    ['rgb(255 0 0 / 50%)', '#ff000080'],
    ['rgba(0, 0, 0, .7)', '#000000b3'],
    ['hsl(120 100% 50%)', '#00ff00'],
    ['hsla(120, 100%, 50%, .5)', '#00ff0080'],
    ['hwb(240 0% 0%)', '#0000ff'],
    ['oklch(0.62796 0.25768 29.2339)', '#ff0000'],
    ['lab(54.29 80.82 69.88)', '#ff0000'],
    ['lch(54.29 107.03 40.85)', '#ff0000'],
    ['oklab(0.452 -0.0325 -0.3115)', '#0000ff'],
    ['color(srgb 1 0.5 0)', '#ff8000'],
  ])('%s', (src, want) =>
    expect(near(val(src), want), `${src} → ${val(src)}`).toBe(true)
  );

  it('maps colours outside sRGB into it, keeping lightness and hue', () => {
    const out = val('oklch(0.7 0.4 150)');
    expect(out).toMatch(/^#[0-9a-f]{6}$/);
    const back = parseColor(out);
    const lch = convert(
      (back as { color: Parameters<typeof convert>[0] }).color,
      'oklch'
    ).c;
    expect(Math.abs(lch[0]! - 0.7)).toBeLessThan(0.02);
    expect(Math.abs(lch[2]! - 150)).toBeLessThan(5);
  });
});

describe('relative colours and calc()', () => {
  it.each([
    ['rgb(from #336699 r g b / 50%)', '#33669980'],
    ['hsl(from #ff0000 calc(h + 120) s l)', '#00ff00'],
    ['hsl(from red h s calc(l / 2))', '#800000'],
    ['oklch(from #ff0000 l c h)', '#ff0000'],
    ['rgb(from #102030 calc(r * 2) g b)', '#202030'],
    ['rgb(from red r g b / calc(alpha / 4))', '#ff000040'],
    ['hsl(from red h s min(l, 30))', '#990000'],
    ['hsl(from red h s clamp(10, l, 20))', '#660000'],
  ])('%s', (src, want) =>
    expect(near(val(src), want), `${src} → ${val(src)}`).toBe(true)
  );

  it('a percentage in calc() counts against the channel (oklch l: 100 % = 1)', () => {
    expect(val('oklch(from #808080 calc(l - 10%) c h)')).toBe(
      val('oklch(from #808080 calc(l - 0.1) c h)')
    );
  });

  it('darker is darker', () => {
    const l = (h: string) =>
      convert((parseColor(h) as any).color, 'oklch').c[0] as number;
    expect(l(val('oklch(from #5e825e calc(l - 0.1) c h)'))).toBeCloseTo(
      l('#5e825e') - 0.1,
      2
    );
  });
});

describe('readable() (not CSS: vspark computes it)', () => {
  const ratio = (a: string, b: string) =>
    contrastRatio((parseColor(a) as any).color, (parseColor(b) as any).color);
  const lch = (v: string) =>
    convert((parseColor(v) as any).color, 'oklch').c as number[];

  it('keeps a colour that already reads', () => {
    expect(val('readable(#3f5c3f, #fcfff9)')).toBe('#3f5c3f'); // 7.4
    expect(val('readable(#5e825e, #fcfff9, 4)')).toBe('#5e825e'); // 4.31
  });
  it('darkens on a light background until the ratio is met (4.5 by default)', () => {
    const out = val('readable(#5e825e, #fcfff9)');
    expect(out).not.toBe('#5e825e');
    expect(ratio(out, '#fcfff9')).toBeGreaterThanOrEqual(4.5);
    expect(lch(out)[0]!).toBeLessThan(lch('#5e825e')[0]!);
    expect(Math.abs(lch(out)[2]! - lch('#5e825e')[2]!)).toBeLessThan(2);
  });
  it('lightens on a dark background, with any ratio given', () => {
    const out = val('readable(#c2456a, #101014, 7)');
    expect(ratio(out, '#101014')).toBeGreaterThanOrEqual(7);
    expect(lch(out)[0]!).toBeGreaterThan(lch('#c2456a')[0]!);
  });
  it('turns the other way when one way runs out', () => {
    // Light grey on mid grey: white only reaches 3.5, a dark grey reaches 5.
    const out = val('readable(#bbbbbb, #888888, 5)');
    expect(ratio(out, '#888888')).toBeGreaterThanOrEqual(5);
    expect(lch(out)[0]!).toBeLessThan(lch('#888888')[0]!);
  });
  it('ends at black or white when no colour reaches the ratio', () => {
    // On #888888 nothing reaches 7 (black: 5.9); black is the closest.
    expect(val('readable(#bbbbbb, #888888, 7)')).toBe('#000000');
  });
  it('keeps the colour’s opacity and reads other values', () => {
    expect(
      val('readable(var(--a), var(--bg))', { a: '#5e825e80', bg: '#ffffff' })
    ).toMatch(/^#[0-9a-f]{6}80$/);
  });
  it('is a formula, and reports bad input', () => {
    expect(isColorFormula('readable(#000, #fff)')).toBe(true);
    expect(err('readable(#000)')?.code).toBe('syntax');
    expect(err('readable(#000, #fff, 30)')?.code).toBe('value');
    expect(err('readable(#000, #fff, 4%)')?.code).toBe('syntax');
  });
});

describe('color-mix() and contrast-color()', () => {
  it.each([
    ['color-mix(in srgb, #ff0000, #0000ff)', '#800080'],
    ['color-mix(in srgb, #ff0000 25%, #0000ff)', '#4000bf'],
    ['color-mix(in srgb, red 30%, blue 30%)', '#80008099'],
    ['color-mix(in srgb, red, transparent)', '#ff000080'],
    ['color-mix(in oklch, white, black)', '#636363'],
    ['contrast-color(#222)', '#ffffff'],
    ['contrast-color(#eeeeee)', '#000000'],
  ])('%s', (src, want) =>
    expect(near(val(src), want), `${src} → ${val(src)}`).toBe(true)
  );

  it('hue goes the shorter way round by default', () => {
    const h = (src: string) =>
      convert((parseColor(val(src)) as any).color, 'oklch').c[2] as number;
    const mixed = h(
      'color-mix(in oklch, oklch(0.6 0.15 350), oklch(0.6 0.15 30))'
    );
    expect(mixed < 20 || mixed > 340).toBe(true);
  });
});

describe('var()', () => {
  const theme = {
    accent: '#5e825e',
    line: 'oklch(from var(--accent) calc(l - 0.1) c h)',
    'accent-text': 'contrast-color(var(--accent))',
    a: 'var(--b)',
    b: 'var(--a)',
  };
  it('reads other values, through formulas', () => {
    expect(val('var(--accent)', theme)).toBe('#5e825e');
    expect(val('var(--accent-text)', theme)).toBe('#000000'); // WCAG: 4.8 vs 4.4
    expect(val('color-mix(in srgb, var(--line), white)', theme)).toMatch(
      /^#[0-9a-f]{6}$/
    );
  });
  it('uses the fallback when the name is not there', () => {
    expect(val('var(--nope, #123456)', theme)).toBe('#123456');
  });
  it('reports unknown names, loops and bad syntax', () => {
    expect(err('var(--nope)', theme)).toEqual({
      code: 'unknown-name',
      detail: 'nope',
    });
    expect(err('var(--a)', theme)?.code).toBe('loop');
    expect(err('oklch(from var(--accent) calc(l - ) c h)', theme)?.code).toBe(
      'syntax'
    );
    expect(err('glow(var(--accent))', theme)).toEqual({
      code: 'unknown-function',
      detail: 'glow',
    });
    expect(err('rgb(from red q g b)', theme)).toEqual({
      code: 'unknown-name',
      detail: 'q',
    });
  });
  it('knows a formula and its names', () => {
    expect(isColorFormula('#fff')).toBe(false);
    expect(isColorFormula('rgba(0,0,0,.5)')).toBe(false);
    expect(isColorFormula('var(--accent)')).toBe(true);
    expect(isColorFormula('oklch(from red l c h)')).toBe(true);
    expect(formulaNames(theme.line)).toEqual(['accent']);
  });
});

describe('the adjust helper’s formulas', () => {
  it('writes CSS and reads it back', async () => {
    const { adjustFormula, readAdjust, NO_ADJUST } =
      await import('../src/colorFormula');
    const a = {
      base: 'var(--accent)',
      lightness: -0.1,
      saturation: 1.2,
      hue: 30,
      opacity: 0.5,
      mix: { with: 'var(--surface)', amount: 0.3 },
    };
    const f = adjustFormula(a);
    expect(f).toBe(
      'color-mix(in oklch, oklch(from var(--accent) calc(l - 0.1) calc(c * 1.2) calc(h + 30) / 50%) 70%, var(--surface))'
    );
    expect(readAdjust(f)).toEqual(a);
    expect(adjustFormula({ base: 'var(--accent)', ...NO_ADJUST })).toBe(
      'var(--accent)'
    );
    expect(readAdjust('contrast-color(var(--x))')).toEqual({
      base: 'contrast-color(var(--x))',
      ...NO_ADJUST,
    });
    expect(val(f, { accent: '#336699', surface: '#ffffff' })).toMatch(
      /^#[0-9a-f]{8}$/
    );
  });
});
