import { asDoc } from './helpers/docs.js';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_FRAME_LOOKS,
  FRAME_LOOK_IDS,
  compatible,
  cssValue,
  findLook,
  orderedVars,
  sortThemes,
  defaultLookFor,
  defaultFrameFor,
  canHaveFrame,
  frameSlotKey,
  DEFAULT_SLOTS,
  frameConfigWithLook,
  legacyFrameLook,
  lookRootProps,
  looksForPicker,
  resolveLookVars,
  resolveThemeVars,
  COLOR_SLOTS,
  BUILTIN_TEXT_LOOKS,
  TEXT_LOOK_IDS,
  themeDefines,
  type Look,
  type Theme,
  FROM_LOOK,
  fromLookFrame,
  findFrameLook,
  lookFrameOf,
  resolveElementFrame,
  type Look,
} from '../src/looks';

const theme = (
  id: string,
  order: string,
  vars: Theme['vars'] = {},
  defaults: Theme['defaults'] = {}
): Theme => ({
  id,
  name: id.toUpperCase(),
  sourceId: '',
  version: '',
  order,
  own: false,
  vars,
  defaults,
});

const look: Look = asDoc<Look>('look', {
  id: 'L',
  themeId: 'a',
  kind: 'frame',
  name: 'Window',
  template: '',
  css: '',
  vars: {
    color: { type: 'color', ref: 'accent', default: '#ffffff', order: 0 },
    title: { type: 'text', default: '{name}', order: 1 },
    size: { type: 'length', ref: 'size', order: 2 },
  },
});

describe('resolveLookVars — theme → look → element', () => {
  const a = theme('a', 'b', { accent: { type: 'color', default: '#ff8800' } });
  const b = theme('b', 'a', { accent: { type: 'color', default: '#00ff00' } });

  it('a theme look reads its own theme, not the topmost', () => {
    const [color] = resolveLookVars(look, {}, [b, a]);
    expect(color).toMatchObject({ value: '#ff8800', source: 'theme' });
    expect(color.theme).toEqual({ id: 'a', name: 'A', key: 'accent' });
  });

  it('a built-in look reads the topmost theme defining the variable', () => {
    const builtin = asDoc<Look>('look', { ...look, themeId: null });
    expect(resolveLookVars(builtin, {}, [b, a])[0].value).toBe('#00ff00');
  });

  it('the look’s own value beats the theme, the element beats both', () => {
    const own = {
      ...look,
      vars: { ...look.vars, color: { ...look.vars.color, value: '#123456' } },
    };
    expect(resolveLookVars(own, {}, [a])[0]).toMatchObject({
      value: '#123456',
      source: 'look',
    });
    const el = resolveLookVars(own, { color: '#abcdef' }, [a])[0];
    expect(el).toMatchObject({
      value: '#abcdef',
      source: 'element',
      bound: '#123456',
      boundSource: 'look',
    });
  });

  it('null on the element means unset (reset)', () => {
    expect(resolveLookVars(look, { color: null }, [a])[0].source).toBe('theme');
  });

  it('falls back to the default, then to nothing', () => {
    const r = resolveLookVars(look, {}, []);
    expect(r[0]).toMatchObject({ value: '#ffffff', source: 'default' });
    expect(r[2]).toMatchObject({ value: null, source: 'fallback' });
  });

  it('replaces {name} with the element’s name', () => {
    expect(resolveLookVars(look, {}, [], { name: 'Guest' })[1].value).toBe(
      'Guest'
    );
  });

  it('ignores a theme variable of an incompatible type', () => {
    const bad = theme('a', 'a', { accent: { type: 'length', default: '4px' } });
    expect(resolveLookVars(look, {}, [bad])[0].source).toBe('default');
  });
});

describe('CSS values', () => {
  const url = (id: string) =>
    id === 'img' ? '/uploads/p/images/a b.png' : null;
  it('formats each type', () => {
    expect(cssValue(4, 'length', url)).toBe('4px');
    expect(cssValue('4', 'length', url)).toBe('4px');
    expect(cssValue('1em', 'length', url)).toBe('1em');
    expect(cssValue('He said "hi"', 'text', url)).toBe('"He said \\"hi\\""');
    expect(cssValue('img', 'image', url)).toBe(
      'url("/uploads/p/images/a b.png")'
    );
    expect(cssValue('gone', 'image', url)).toBe('none');
    expect(cssValue(true, 'toggle', url)).toBe('1');
    expect(cssValue(null, 'color', url)).toBeNull();
  });

  it('root props: custom properties, toggle attributes, template values', () => {
    const r = resolveLookVars(
      {
        vars: {
          fill: { type: 'toggle', default: true },
          image: { type: 'image', default: 'img' },
        },
      },
      {},
      []
    );
    const p = lookRootProps(r, url);
    expect(p.style).toEqual({
      '--fill': '1',
      '--image': 'url("/uploads/p/images/a b.png")',
    });
    expect(p.data).toEqual({ 'data-fill': '' });
    expect(p.vars).toEqual({ fill: true, image: '/uploads/p/images/a b.png' });
  });
});

describe('defaults and the picker follow the theme order', () => {
  const top = theme('top', 'a', {}, { image: 'L1' });
  const mid = theme('mid', 'b', {}, { frame: null, image: 'L2' });
  it('the topmost theme naming a default wins, null is “none”', () => {
    expect(defaultLookFor('image', [mid, top], 'builtin')).toBe('L1');
    expect(defaultLookFor('frame', [mid, top], 'builtin')).toBeNull();
    expect(defaultLookFor('video', [mid, top], 'builtin')).toBe('builtin');
  });
  it('a framed kind starts with its theme default, else "From look"', () => {
    const t = theme(
      't',
      'a',
      {},
      {
        image_frame: 'F1',
        video_frame: '',
        feed_frame: null,
        cutout_frame: FROM_LOOK,
      }
    );
    expect(defaultFrameFor('image', [t])).toEqual({ id: 'F1', vars: {} });
    expect(defaultFrameFor('video', [t])).toEqual(fromLookFrame());
    expect(defaultFrameFor('feed', [t])).toBeNull();
    expect(defaultFrameFor('cutout', [t])).toEqual(fromLookFrame());
    expect(defaultFrameFor('text', [t])).toBeNull();
    expect(canHaveFrame('feed')).toBe(true);
    expect(canHaveFrame('frame')).toBe(false);
    expect(frameSlotKey('camera_view')).toBe('camera_view_frame');
    expect(DEFAULT_SLOTS.map((s) => s.key)).toContain('browser_frame');
  });
  it('lists theme looks in theme order, built-ins last', () => {
    const looks: Look[] = [
      asDoc<Look>('look', { ...look, id: 'x', themeId: 'mid' }),
      asDoc<Look>('look', { ...look, id: 'y', themeId: 'top' }),
    ];
    const groups = looksForPicker('frame', looks, [mid, top]);
    expect(groups.map((g) => g.theme?.id ?? 'builtin')).toEqual([
      'top',
      'mid',
      'builtin',
    ]);
    expect(groups[2].looks).toHaveLength(BUILTIN_FRAME_LOOKS.length);
  });
});

describe('frames from before looks', () => {
  it('a style becomes its built-in look, keeping only changed values', () => {
    expect(
      legacyFrameLook(
        { style: 'dashed', color: '#ff0000', thickness: 8, radius: 4 },
        null
      )
    ).toEqual({
      look: {
        id: FRAME_LOOK_IDS.dashed,
        vars: { color: '#ff0000', radius: '4px' },
      },
    });
    expect(legacyFrameLook({}, null).look).toEqual({
      id: FRAME_LOOK_IDS.solid,
      vars: {},
    });
  });
  it('gradient keeps its second colour', () => {
    expect(
      legacyFrameLook({ style: 'gradient', color2: '#222222' }, null).look.vars
    ).toEqual({ color2: '#222222' });
  });
  it('image mode takes the layer’s asset and 9-slice settings', () => {
    expect(
      legacyFrameLook(
        {
          mode: 'image',
          slice: [12, 30, 30, 30],
          width: 20,
          repeat: 'round',
          fill: true,
        },
        'asset1'
      ).look
    ).toEqual({
      id: FRAME_LOOK_IDS.image,
      vars: {
        image: 'asset1',
        slice: '12 30 30 30',
        width: '20px',
        repeat: 'round',
        fill: true,
      },
    });
  });
  it('custom declarations become the frame’s own code', () => {
    const r = legacyFrameLook(
      { style: 'custom', css: 'border: 3px solid blue' },
      null
    );
    expect(r.look.id).toBeNull();
    expect(r.css).toContain(':scope {');
    expect(r.css).toContain('border: 3px solid blue');
  });
  it('the whole config: old fields out, other fields kept, idempotent', () => {
    const next = frameConfigWithLook(
      { style: 'glow', color: '#00ff00', opacity: 0.5 },
      null
    )!;
    expect(next).toEqual({
      opacity: 0.5,
      look: { id: FRAME_LOOK_IDS.glow, vars: { color: '#00ff00' } },
    });
    expect(frameConfigWithLook(next, null)).toBeNull();
  });
});

describe('edges', () => {
  const none = () => null;
  it('plain values, empty values, unknown files', () => {
    expect(cssValue('#fff', 'color', none)).toBe('#fff');
    expect(cssValue(2, 'number', none)).toBe('2');
    expect(cssValue('', 'image', none)).toBe('none');
    expect(cssValue(null, 'toggle', none)).toBe('0');
    expect(cssValue(false, 'toggle', none)).toBe('0');
    expect(cssValue('a\nb', 'text', none)).toBe('"a\\a b"');
  });
  it('finds project looks first, then built-ins', () => {
    expect(findLook(null, [])).toBeUndefined();
    expect(findLook('L', [look])).toBe(look);
    expect(findLook(FRAME_LOOK_IDS.glow, [])?.name).toBe('glow');
    expect(findLook('gone', [look])).toBeUndefined();
  });
  it('type compatibility of theme variables', () => {
    expect(compatible('number', 'length')).toBe(true);
    expect(compatible('font', 'text')).toBe(true);
    expect(compatible('enum', 'text')).toBe(true);
    expect(compatible('color', 'text')).toBe(false);
  });
  it('variables without order sort by key; themes by order', () => {
    expect(
      orderedVars({ b: { type: 'text' }, a: { type: 'text' } }).map(([k]) => k)
    ).toEqual(['a', 'b']);
    expect(
      sortThemes([theme('x', 'b'), theme('y', 'a'), theme('z', 'b')]).map(
        (t) => t.id
      )
    ).toEqual(['y', 'x', 'z']);
  });
  it('a theme look whose theme lacks the variable uses its default', () => {
    expect(resolveLookVars(look, {}, [theme('a', 'a')])[0].source).toBe(
      'default'
    );
    expect(resolveLookVars(look, {}, [])[0].source).toBe('default');
  });
  it('old frames with odd values', () => {
    expect(
      legacyFrameLook({ style: 'nope', thickness: -3 }, null).look
    ).toEqual({
      id: FRAME_LOOK_IDS.solid,
      vars: { thickness: '0px' },
    });
    expect(
      legacyFrameLook(
        { mode: 'image', repeat: 'sideways', slice: [1, 2] },
        null
      ).look
    ).toEqual({
      id: FRAME_LOOK_IDS.image,
      vars: {},
    });
    expect(legacyFrameLook({ style: 'custom' }, null).css).toContain(
      ':scope {'
    );
    expect(frameConfigWithLook({ mode: 'image' }, 'a')!.look).toEqual({
      id: FRAME_LOOK_IDS.image,
      vars: { image: 'a' },
    });
    expect(
      frameConfigWithLook({ style: 'custom', css: 'x: y' }, null)
    ).toMatchObject({ template: '' });
  });
  it('lookRootProps: no image, toggle off', () => {
    const r = resolveLookVars(
      {
        vars: {
          fill: { type: 'toggle' },
          image: { type: 'image' },
          n: { type: 'number' },
        },
      },
      {},
      []
    );
    const p = lookRootProps(r, none);
    expect(p.data).toEqual({});
    expect(p.vars).toEqual({ fill: false, image: null, n: null });
    expect(p.style).toEqual({ '--fill': '0', '--image': 'none' });
  });
});

describe('a look names its frame (user decision 2026-12-21)', () => {
  const frame = (id: string, themeId: string | null, sourceId?: string): Look =>
    asDoc('look', {
      id,
      themeId,
      kind: 'frame',
      name: id,
      template: '',
      css: '',
      vars: { title: { type: 'text', default: 'window.exe' } },
      ...(sourceId ? { sourceId } : {}),
    });
  const content = (id: string, f: Look['frame'], themeId = 'T'): Look =>
    asDoc('look', {
      id,
      themeId,
      kind: 'feed',
      name: id,
      template: '',
      css: '',
      vars: {},
      frame: f,
    });
  const panel = frame('P', 'T', 'kf-panel');
  const other = frame('P2', 'U', 'kf-panel');
  const looks = [
    panel,
    other,
    content('withPanel', { look: 'P', vars: { title: 'Now playing' } }),
    content('bySource', { look: 'kf-panel' }),
    content('bare', { look: null }),
    content('noPref', null),
    content('gone', { look: 'missing' }),
  ];

  it('finds the frame by id, else by source id (its own theme first)', () => {
    expect(findFrameLook('P', looks)?.id).toBe('P');
    expect(findFrameLook('kf-panel', looks, 'U')?.id).toBe('P2');
    expect(findFrameLook('kf-panel', looks, 'T')?.id).toBe('P');
    expect(findFrameLook('withPanel', looks)).toBeUndefined();
  });

  it("carries the look's values for the frame as the frame's own", () => {
    const f = lookFrameOf(looks[2], looks)!;
    expect(f.id).toBe('P');
    expect(f.vars.title?.value).toBe('Now playing');
    expect(lookFrameOf(looks[4], looks)).toBeNull();
    expect(lookFrameOf(looks[5], looks)).toBeNull();
    expect(lookFrameOf(looks[6], looks)).toBeNull();
  });

  it('a "From look" frame follows the element\'s look; others stay', () => {
    const r = resolveElementFrame(
      { ...fromLookFrame(), vars: { title: 'Mine' } },
      { id: 'withPanel' },
      looks
    )!;
    expect(r.frame).toEqual({ id: 'P', vars: { title: 'Mine' } });
    expect(r.look?.vars.title?.value).toBe('Now playing');
    expect(
      resolveElementFrame(fromLookFrame(), { id: 'bare' }, looks)
    ).toBeNull();
    expect(resolveElementFrame(fromLookFrame(), undefined, looks)).toBeNull();
    expect(
      resolveElementFrame(fromLookFrame(), { id: 'bySource' }, looks)?.frame.id
    ).toBe('P');
    const own = { id: 'P2', vars: {} };
    expect(resolveElementFrame(own, { id: 'withPanel' }, looks)?.frame).toBe(
      own
    );
    expect(resolveElementFrame(null, { id: 'withPanel' }, looks)).toBeNull();
  });
});

describe('derived colours in values (user decision 2026-12-21)', () => {
  const t = theme('a', 'a', {
    accent: { type: 'color', default: '#336699' },
    line: {
      type: 'color',
      default: 'oklch(from var(--accent) calc(l - 0.1) c h)',
    },
    broken: { type: 'color', default: 'var(--nothing)' },
  });
  const lk: Look = asDoc<Look>('look', {
    ...look,
    themeId: 'a',
    vars: {
      accent: { type: 'color', ref: 'accent', order: 0 },
      // The look's `line` follows the theme's line (a theme formula).
      edge: { type: 'color', ref: 'line', order: 1 },
      // The look's own formula reads the look's `accent`, not the theme's.
      glow: {
        type: 'color',
        value: 'color-mix(in srgb, var(--accent) 50%, white)',
        order: 2,
      },
      text: { type: 'color', default: 'contrast-color(var(--glow))', order: 3 },
      bad: { type: 'color', ref: 'broken', default: '#ff0000', order: 4 },
    },
  });
  const by = (rs: ReturnType<typeof resolveLookVars>) =>
    Object.fromEntries(rs.map((r) => [r.key, r]));

  it('a theme value is computed in the theme', () => {
    const r = by(resolveLookVars(lk, {}, [t]));
    expect(r.edge!.value).toMatch(/^#[0-9a-f]{6}$/);
    expect(r.edge!.value).not.toBe('#336699');
    expect(r.edge!.source).toBe('theme');
  });

  it('a look value is computed in the look: var(--accent) is the look’s accent', () => {
    const plain = by(resolveLookVars(lk, {}, [t]));
    expect(plain.glow).toMatchObject({
      value: '#99b3cc',
      formula: lk.vars.glow!.value,
    });
    const el = by(resolveLookVars(lk, { accent: '#000000' }, [t]));
    expect(el.glow!.value).toBe('#808080');
    expect(el.text!.value).toBe('#000000');
  });

  it('an element value can be a formula over the look’s values', () => {
    const r = by(
      resolveLookVars(lk, { edge: 'rgb(from var(--accent) r g b / 50%)' }, [t])
    );
    expect(r.edge).toMatchObject({ value: '#33669980', source: 'element' });
    expect(r.edge!.bound).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('a broken formula reports why and falls back to the plain default', () => {
    const r = by(resolveLookVars(lk, {}, [t]));
    expect(r.bad).toMatchObject({
      value: '#ff0000',
      error: { code: 'unknown-name', detail: 'nothing' },
    });
    const loop = by(resolveLookVars(lk, { accent: 'var(--glow)' }, [t]));
    expect(loop.glow!.error?.code).toBe('loop');
  });

  it('the theme editor rows show results too', () => {
    const rows = Object.fromEntries(resolveThemeVars(t).map((r) => [r.key, r]));
    expect(rows.line).toMatchObject({ formula: t.vars.line!.default });
    expect(rows.line!.value).toMatch(/^#/);
    expect(rows.broken!.error?.code).toBe('unknown-name');
  });
});

describe('colour slots (colour-sources step 2)', () => {
  const base = theme('a', 'a', {
    accent: { type: 'color', default: '#ffcc00' },
    text: { type: 'color', default: '#ffffff' },
    surface: { type: 'color', default: '#202020' },
  });
  const by = (rs: ReturnType<typeof resolveLookVars>) =>
    Object.fromEntries(rs.map((r) => [r.key, r]));

  it('a derived slot the theme leaves out comes from its default formula', () => {
    expect(themeDefines(base, 'accent-text')).toBe(true);
    // `frame` is a base slot: not set, so frame-text cannot be computed.
    expect(themeDefines(base, 'frame-text')).toBe(false);
    const lk: Look = asDoc<Look>('look', {
      ...look,
      themeId: null,
      vars: {
        on: { type: 'color', ref: 'accent-text', default: '#ff0000' },
        row: { type: 'color', ref: 'row', default: '#ff0000' },
        edge: { type: 'color', ref: 'frame-text', default: '#ff0000' },
      },
    });
    const r = by(resolveLookVars(lk, {}, [base]));
    expect(r.on).toMatchObject({ value: '#000000', source: 'theme' });
    expect(r.row).toMatchObject({ value: '#202020', source: 'theme' });
    // Not computable in any theme: the look's own default.
    expect(r.edge).toMatchObject({ value: '#ff0000', source: 'default' });
  });

  it('a theme replaces a slot formula by setting the value', () => {
    const t = theme('a', 'a', {
      ...base.vars,
      'accent-text': { type: 'color', default: '#123456' },
    });
    const lk: Look = asDoc<Look>('look', {
      ...look,
      themeId: null,
      vars: { on: { type: 'color', ref: 'accent-text' } },
    });
    expect(by(resolveLookVars(lk, {}, [t])).on!.value).toBe('#123456');
    const rows = Object.fromEntries(resolveThemeVars(t).map((x) => [x.key, x]));
    // Its slot default is what a reset brings back.
    expect(rows['accent-text']).toMatchObject({
      source: 'theme',
      boundSource: 'default',
      bound: '#000000',
    });
  });

  it('the theme editor lists every slot, unset ones paler', () => {
    const rows = Object.fromEntries(
      resolveThemeVars(base).map((x) => [x.key, x])
    );
    for (const s of COLOR_SLOTS) expect(rows[s.key]).toBeDefined();
    expect(rows.frame).toMatchObject({ source: 'fallback', value: null });
    expect(rows.muted).toMatchObject({ source: 'default' });
    expect(rows.muted!.formula).toContain('var(--text)');
    // frame-text waits for the unset frame colour: no error, no value (U201).
    expect(rows['frame-text']!.error).toBeUndefined();
    expect(rows['frame-text']!.value).toBeNull();
  });

  it('a brand-new theme shows no formula errors (U201)', () => {
    const fresh = theme('n', 'n', {});
    const rows = resolveThemeVars(fresh);
    expect(rows.filter((r) => r.error)).toEqual([]);
  });

  it('a formula naming a value that is no slot stays an error', () => {
    const t = theme('a', 'a', {
      ...base.vars,
      line: { type: 'color', default: 'var(--nowhere)' },
    });
    const rows = Object.fromEntries(resolveThemeVars(t).map((x) => [x.key, x]));
    expect(rows.line!.error).toMatchObject({
      code: 'unknown-name',
      detail: 'nowhere',
    });
  });

  it('built-in looks follow the slots', () => {
    expect(BUILTIN_FRAME_LOOKS[0]!.vars.color).toMatchObject({ ref: 'frame' });
    const banner = BUILTIN_TEXT_LOOKS.find(
      (l) => l.id === TEXT_LOOK_IDS.banner
    )!;
    const r = by(resolveLookVars(banner, {}, [base]));
    expect(r.color!.value).toBe('#000000');
    expect(r.background!.value).toBe('#ffcc00');
  });
});

describe('theme editor rows', () => {
  it('lists the unset colour slots after the theme’s own colours', () => {
    const t = theme('a', 'a', {
      accent: { type: 'color', default: '#ffcc00', group: 'colours', order: 0 },
      gap: { type: 'length', default: '4px', group: 'spacing', order: 1 },
    });
    const keys = resolveThemeVars(t).map((r) => r.key);
    expect(keys[0]).toBe('accent');
    expect(keys.at(-1)).toBe('gap');
    expect(resolveThemeVars(t).find((r) => r.key === 'muted')!.decl.group).toBe(
      'colours'
    );
  });
});
