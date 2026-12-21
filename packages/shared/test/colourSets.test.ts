/** Colour sets (plan dev-notes/plans/colour-sets.md, user decisions
 *  2026-12-21): explicit and harmonic sets, pictures, fallbacks. */
import { describe, expect, it } from 'vitest';
import {
  COLOUR_SET_KIND,
  COLOURS_DEFAULT,
  COLOURS_FALLBACK,
  MIN_HUE_GAP,
  colourSetColours,
  colourSetSettingDecls,
  convertColor,
  contrastRatio,
  fitHarmony,
  harmonyHues,
  lookColourSetId,
  colourSetSettings,
  isDynamicSet,
  parseColor,
  resolveColourSet,
  resolveLookVars,
  themesWithSetColours,
  type Look,
  type PictureColor,
  type Theme,
  type VarDecls,
  type VarValue,
} from '../src/looks';

const lch = (hex: string) =>
  convertColor((parseColor(hex) as any).color, 'oklch').c as number[];
const gap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const pc = (l: number, c: number, h: number, share: number): PictureColor => ({
  lab: [
    l,
    c * Math.cos((h * Math.PI) / 180),
    c * Math.sin((h * Math.PI) / 180),
  ],
  share,
});

function set(
  id: string,
  settings: Record<string, VarValue>,
  colours: Record<string, string> = {},
  themeId: string | null = 't'
): Look {
  const vars: VarDecls = colourSetSettingDecls();
  for (const [k, v] of Object.entries(settings))
    vars[k] = { ...vars[k]!, value: v };
  for (const [k, v] of Object.entries(colours))
    vars[k] = { type: 'color', alpha: true, value: v };
  return {
    id,
    themeId,
    kind: COLOUR_SET_KIND,
    name: id,
    template: '',
    css: '',
    vars,
  };
}
const theme = (defaults: Record<string, string | null>, id = 't'): Theme => ({
  id,
  projectId: 'p',
  name: id,
  sourceId: '',
  version: '',
  order: 'a',
  own: false,
  vars: { font: { type: 'font', default: 'serif' } },
  defaults,
});

const KIRAYA = {
  backdrop: '#eef3ea',
  surface: '#fcfff9',
  frame: '#b2cda2',
  text: '#3f5c3f',
  accent: '#5e825e',
};

describe('explicit sets', () => {
  it('lists its colours; accent-2 / accent-3 are the accent unless set', () => {
    const r = colourSetColours(set('k', {}, KIRAYA), undefined, null)!;
    expect(r.colours.accent).toBe('#5e825e');
    expect(r.colours['accent-2']).toBe('#5e825e');
    expect(r.colours['accent-3']).toBe('#5e825e');
    expect(r.colours['frame-text']).toMatch(/^#(000000|ffffff)$/);
    expect(r.colours.row).toBe('#fcfff9');
  });
  it('accent-3 follows accent-2 (two colours)', () => {
    const r = colourSetColours(
      set('k', {}, { ...KIRAYA, 'accent-2': '#c2456a' }),
      undefined,
      null
    )!;
    expect(r.colours['accent-3']).toBe('#c2456a');
  });
  it('an element overriding one colour changes what is linked to it', () => {
    const r = colourSetColours(
      set('k', {}, KIRAYA),
      { accent: '#3355cc' },
      null
    )!;
    expect(r.colours.accent).toBe('#3355cc');
    expect(r.colours['accent-2']).toBe('#3355cc');
  });
  it('keeps the set’s custom colours', () => {
    const r = colourSetColours(
      set('k', {}, { ...KIRAYA, glow: '#ff00ff' }),
      undefined,
      null
    )!;
    expect(r.colours.glow).toBe('#ff00ff');
  });
});

describe('harmonies', () => {
  it('give one hue per template part', () => {
    expect(harmonyHues('mono', 100, 30)).toEqual([100]);
    expect(harmonyHues('two-adjacent', 100, 30)).toEqual([100, 130]);
    expect(harmonyHues('two-opposite', 100, 30)).toEqual([100, 280]);
    expect(harmonyHues('adjacent', 100, 30)).toEqual([100, 130, 70]);
    expect(harmonyHues('triad', 100, 30)).toEqual([100, 250, 310]);
    expect(harmonyHues('tetrad', 350, 60)).toEqual([350, 50, 170, 230]);
  });

  const hues = (harmony: string, hue = 140, spread = 30) => {
    const r = colourSetColours(
      set('h', { mode: 'harmonic', harmony, hue, spread }),
      undefined,
      null
    )!.colours;
    return ['accent', 'accent-2', 'accent-3'].map((k) => lch(r[k]!)[2]!);
  };
  it('a harmonic set colours its accents with the harmony’s hues', () => {
    const [a, b, c] = hues('triad');
    expect(gap(a, 140)).toBeLessThan(4);
    expect(gap(b, 290)).toBeLessThan(4);
    expect(gap(c, 350)).toBeLessThan(4);
  });
  it('mono: all accents one hue; two colours: accent-2 = accent-3', () => {
    const [a, b, c] = hues('mono');
    expect(gap(a, b)).toBeLessThan(1);
    expect(gap(a, c)).toBeLessThan(1);
    const [, b2, c2] = hues('two-opposite');
    expect(gap(b2, 320)).toBeLessThan(4);
    expect(gap(b2, c2)).toBeLessThan(1);
  });
  it('the sliders set lightness and strength; text stays readable', () => {
    const dark = colourSetColours(
      set('h', {
        mode: 'harmonic',
        'background-light': 0.15,
        'text-light': 0.2,
      }),
      undefined,
      null
    )!.colours;
    expect(lch(dark.backdrop!)[0]!).toBeLessThan(0.2);
    const ratio = contrastRatio(
      (parseColor(dark.text!) as any).color,
      (parseColor(dark.surface!) as any).color
    );
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

describe('fitting a harmony onto a picture', () => {
  // A mostly-blue cover: one hue family, a little orange.
  const blue = [
    pc(0.45, 0.12, 255, 0.4),
    pc(0.6, 0.1, 262, 0.3),
    pc(0.75, 0.08, 248, 0.2),
    pc(0.7, 0.15, 60, 0.05),
  ];
  it('keeps picked hues apart (no three near-identical blues)', () => {
    const fit = fitHarmony(blue, 'adjacent')!;
    const hs = fit.hues.map((h) => h.lch[2]);
    for (let i = 0; i < hs.length; i++)
      for (let j = 0; j < i; j++)
        expect(gap(hs[i]!, hs[j]!)).toBeGreaterThanOrEqual(MIN_HUE_GAP - 0.5);
    expect(fit.hues.some((h) => h.built)).toBe(true);
  });
  it('takes the picture’s colour when a range has one', () => {
    const fit = fitHarmony(blue, 'two-opposite')!;
    expect(fit.hues[1]!.built).toBe(false);
    expect(gap(fit.hues[1]!.lch[2], 60)).toBeLessThan(1);
  });
  it('a grey picture has no harmony', () => {
    expect(fitHarmony([pc(0.5, 0, 0, 1)], 'triad')).toBeNull();
  });
});

describe('sources and fallbacks', () => {
  const pic = [pc(0.5, 0.15, 30, 0.6), pc(0.8, 0.1, 210, 0.3)];
  const dyn = (id: string, fallback = '') =>
    set(id, {
      mode: 'dynamic',
      source: 'picture',
      harmony: 'two-opposite',
      fallback,
    });
  const fixed = set('fixed', {}, KIRAYA);
  const other = set('other', {}, { ...KIRAYA, accent: '#c2456a' });
  const themes = [
    theme({ [COLOURS_DEFAULT]: 'cover', [COLOURS_FALLBACK]: 'fixed' }),
  ];

  it('a set with a picture takes its colours from it', () => {
    const r = resolveColourSet('cover', undefined, {
      looks: [dyn('cover'), fixed],
      themes,
      picture: () => pic,
    });
    expect(r.set?.id).toBe('cover');
    expect(r.fit?.length).toBe(2);
  });
  it('without a picture: its own fallback, else the theme’s fallback set', () => {
    const looks = [dyn('cover', 'other'), dyn('screen'), fixed, other];
    const ctx = { looks, themes, picture: () => null };
    expect(resolveColourSet('cover', undefined, ctx).set?.id).toBe('other');
    expect(resolveColourSet('screen', undefined, ctx).set?.id).toBe('fixed');
    expect(resolveColourSet('screen', undefined, ctx).colours.accent).toBe(
      '#5e825e'
    );
  });
  it('walks through dynamic fallbacks, ends at the theme’s on a loop', () => {
    const looks = [dyn('a', 'b'), dyn('b', 'a'), fixed];
    const ctx = {
      looks,
      themes,
      picture: (s: Look) => (s.id === 'b' ? pic : null),
    };
    expect(resolveColourSet('a', undefined, ctx).set?.id).toBe('b');
    const none = { ...ctx, picture: () => null };
    expect(resolveColourSet('a', undefined, none).set?.id).toBe('fixed');
    expect(resolveColourSet('missing', undefined, none).set?.id).toBe('fixed');
  });
  it('the theme’s fallback set counts as static', () => {
    const t = [
      theme({ [COLOURS_DEFAULT]: 'cover', [COLOURS_FALLBACK]: 'cover' }),
    ];
    const r = resolveColourSet('cover', undefined, {
      looks: [dyn('cover')],
      themes: t,
      picture: () => null,
    });
    expect(r.set?.id).toBe('cover');
    expect(r.colours.accent).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('three modes (user decision 2026-12-22)', () => {
  it('harmonic is by hand, dynamic follows its source', () => {
    expect(
      isDynamicSet(colourSetSettings(set('h', { mode: 'harmonic' }).vars))
    ).toBe(false);
    const d = colourSetSettings(
      set('d', { mode: 'dynamic', source: 'spotify_song' }).vars
    );
    expect(isDynamicSet(d)).toBe(true);
    expect(d.source).toBe('spotify_song');
    expect(colourSetSettings(set('d', { mode: 'dynamic' }).vars).source).toBe(
      'picture'
    );
  });
  it('a set from before: harmonic with a source is dynamic', () => {
    const vars: VarDecls = {
      mode: {
        type: 'enum',
        options: ['explicit', 'harmonic'],
        default: 'harmonic',
      },
      source: {
        type: 'enum',
        options: ['none', 'picture'],
        default: 'picture',
      },
    };
    expect(colourSetSettings(vars).mode).toBe('dynamic');
    vars.source = { ...vars.source!, default: 'none' };
    expect(colourSetSettings(vars).mode).toBe('harmonic');
  });
});

describe('which set a look uses', () => {
  const themes = [theme({ [COLOURS_DEFAULT]: 'dflt' })];
  const look = { themeId: 't', colours: 'own' };
  it('element → look → inherited → theme default', () => {
    expect(
      lookColourSetId(look, { element: 'el', inherited: 'grp' }, themes)
    ).toBe('el');
    expect(lookColourSetId(look, { inherited: 'grp' }, themes)).toBe('own');
    expect(
      lookColourSetId({ themeId: 't' }, { inherited: 'grp' }, themes)
    ).toBe('grp');
    expect(lookColourSetId({ themeId: null }, {}, themes)).toBe('dflt');
  });
  it('looks read the set’s colours through ref', () => {
    const look: Pick<Look, 'themeId' | 'vars'> = {
      themeId: null,
      vars: {
        c: { type: 'color', ref: 'accent-2', default: '#000000' },
        f: { type: 'font', ref: 'font', default: 'sans' },
      },
    };
    const colours = colourSetColours(
      set('k', {}, { ...KIRAYA, 'accent-2': '#c2456a' }),
      undefined,
      null
    )!.colours;
    const r = resolveLookVars(
      look,
      undefined,
      themesWithSetColours(themes, colours)
    );
    expect(r.find((v) => v.key === 'c')!.value).toBe('#c2456a');
    expect(r.find((v) => v.key === 'f')!.value).toBe('serif');
  });
});
