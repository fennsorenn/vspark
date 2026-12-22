/**
 * Text looks (themes plan phase 7): built-in text looks, a text element's own
 * font / colour / weight fields as its values, and the look a new text
 * element starts with.
 */
import { describe, it, expect } from 'vitest';
import {
  BUILTIN_LOOKS,
  DEFAULT_SLOTS,
  LOOK_KINDS,
  TEXT_LOOK_IDS,
  initialTextLook,
  lookRootProps,
  resolveLookVars,
  textLookPath,
  textLookRef,
  type Theme,
} from '../src/looks.js';

const theme = (defaults: Record<string, string | null>, vars = {}): Theme => ({
  id: 't',
  projectId: 'p',
  name: 'T',
  sourceId: '',
  version: '',
  order: 'a',
  own: false,
  vars,
  defaults,
});

describe('text looks', () => {
  it('are built in, a look kind and a default slot', () => {
    const text = BUILTIN_LOOKS.filter((l) => l.kind === 'text');
    expect(text.map((l) => l.id)).toEqual(Object.values(TEXT_LOOK_IDS));
    expect(LOOK_KINDS).toContain('text');
    expect(DEFAULT_SLOTS.some((s) => s.key === 'text')).toBe(true);
    for (const l of text)
      expect(Object.keys(l.vars)).toContain('outline-width');
  });

  it('the own fields are the element’s values', () => {
    expect(textLookRef({ color: '#fff' })).toBeUndefined();
    expect(
      textLookRef({
        look: { id: TEXT_LOOK_IDS.plain, vars: { padding: '2px' } },
        color: '#ff0000',
        weight: 700,
        fontFamily: '',
      })
    ).toEqual({
      id: TEXT_LOOK_IDS.plain,
      vars: { padding: '2px', color: '#ff0000', weight: '700' },
    });
    expect(textLookPath('look.vars.color')).toBe('color');
    expect(textLookPath('look.vars.font')).toBe('fontFamily');
    expect(textLookPath('look.vars.padding')).toBe('look.vars.padding');
    expect(textLookPath('css')).toBe('css');
  });

  it('a theme’s colours reach the text; a toggle is a data attribute', () => {
    const banner = BUILTIN_LOOKS.find((l) => l.id === TEXT_LOOK_IDS.banner)!;
    const resolved = resolveLookVars(banner, {}, [
      theme({}, { accent: { type: 'color', default: '#00ff00' } }),
    ]);
    const root = lookRootProps(resolved, () => null);
    expect(root.style['--background']).toBe('#00ff00');
    expect(root.data).toHaveProperty('data-uppercase');
  });

  it('a new text element: the theme’s default, else plain, none when a theme says so', () => {
    expect(initialTextLook([])).toEqual({ id: TEXT_LOOK_IDS.plain, vars: {} });
    expect(initialTextLook([theme({ text: TEXT_LOOK_IDS.pill })])?.id).toBe(
      TEXT_LOOK_IDS.pill
    );
    expect(initialTextLook([theme({ text: '' })])?.id).toBe(
      TEXT_LOOK_IDS.plain
    );
    expect(initialTextLook([theme({ text: null })])).toBeNull();
  });
});
