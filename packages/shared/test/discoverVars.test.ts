/**
 * Variables found in custom code (themes plan phase 5): CSS custom property
 * declarations and `vars.x` in the template become look variables, typed
 * from the value or an annotation; rendering drops the declarations of
 * variables that resolve to a value.
 */
import { describe, expect, it } from 'vitest';
import {
  cssForResolved,
  discoverVars,
  guessVarType,
  lookDecls,
  resolveLookVars,
} from '../src/looks';

describe('guessing a type', () => {
  it.each([
    ['#f0f', 'color'],
    ['#ff00ff80', 'color'],
    ['rgba(0,0,0,.5)', 'color'],
    ['transparent', 'color'],
    ['12px', 'length'],
    ['1.5em', 'length'],
    ['0.5', 'number'],
    ['3', 'number'],
    ['Inter, sans-serif', 'font'],
    ['monospace', 'font'],
    ['"Hello"', 'text'],
    ['solid', 'length'],
  ])('%s → %s', (v, t) => expect(guessVarType(v)).toBe(t));
});

describe('discovering variables', () => {
  it('finds CSS declarations with annotations, and template vars', () => {
    const found = discoverVars({
      css: `.a { --glow: #f0f; /* @color Glow */ --gap: 6px; }
.b { --glow: red; --speed: 2; --title: "Hi" }`,
      template: '<div>${vars.title} ${vars["sub"]} ${vars.title}</div>',
    });
    expect(Object.keys(found)).toEqual([
      'glow',
      'gap',
      'speed',
      'title',
      'sub',
    ]);
    expect(found.glow).toMatchObject({
      type: 'color',
      label: 'Glow',
      default: '#f0f',
    });
    expect(found.gap).toMatchObject({ type: 'length', default: '6px' });
    expect(found.speed).toMatchObject({ type: 'number', default: 2 });
    expect(found.title).toMatchObject({ type: 'text', default: 'Hi' });
    expect(found.sub).toMatchObject({ type: 'text', default: '' });
  });

  it('an annotation picks the type', () => {
    expect(
      discoverVars({ css: ':scope { --n: 4; /* @length */ }' }).n
    ).toMatchObject({
      type: 'length',
      default: '4',
    });
  });

  it('declarations win over found ones; null hides one; built-ins are as declared', () => {
    const look = {
      themeId: 't',
      css: ':scope { --a: 1px; --b: #fff; }',
      template: '',
      vars: { a: { type: 'number' as const, default: 3 }, b: null },
    };
    const d = lookDecls(look);
    expect(d.a).toEqual({ type: 'number', default: 3 });
    expect(d.b).toBeNull();
    expect(lookDecls({ ...look, id: 'builtin:frame.solid', vars: {} })).toEqual(
      {}
    );
  });

  it('rendering drops the declarations of variables with a value', () => {
    const css = '.x { --glow: #f0f; color: var(--glow); --gap: 2px; }';
    const decls = lookDecls({ themeId: null, css, vars: {} });
    const resolved = resolveLookVars(
      { themeId: null, vars: decls },
      { glow: '#00ff00' },
      []
    );
    // Every found variable has a value (its default at least): all go.
    expect(cssForResolved(css, resolved)).toBe('.x { color: var(--glow); }');
    expect(resolved.find((r) => r.key === 'glow')?.value).toBe('#00ff00');
  });

  it("a theme's widget look names its values like the widget's settings", () => {
    const d = lookDecls({
      themeId: 't',
      kind: 'goal',
      css: ':scope { --w-size: 20px; --w-accent: #5e825e; --mine: 1px; }',
      template: '',
      vars: { 'w-font': { type: 'font', default: 'serif', label: 'Own' } },
    });
    expect(d['w-size']?.labelKey).toMatch(/^composites:setting\./);
    expect(d['w-accent']?.labelKey).toMatch(/^composites:setting\./);
    // Its own label stays; a value the widget has no setting for gets none.
    expect(d['w-font']?.label).toBe('Own');
    expect(d['w-font']?.labelKey).toBeUndefined();
    expect(d.mine?.labelKey).toBeUndefined();
  });
});
