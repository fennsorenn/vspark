/**
 * Custom code's variables (themes plan phase 5): an element's own code and a
 * theme's look get the variables their code declares; a value set on the
 * element replaces the code's declaration when drawn.
 */
import { describe, it, expect } from 'vitest';
import type { Look } from '@vspark/shared/looks';
import { effectiveLook } from '../src/components/looks/LookView';

const css =
  '.box { --glow: #ff00ff; /* @color Glow */ border-color: var(--glow); }';

describe('variables found in code', () => {
  it('custom code: found, settable, the declaration dropped once set', () => {
    const plain = effectiveLook({ id: null }, { css }, [], [], 'El');
    expect(plain.resolved.map((r) => [r.key, r.value, r.decl.label])).toEqual([
      ['glow', '#ff00ff', 'Glow'],
    ]);
    const set = effectiveLook(
      { id: null, vars: { glow: '#00ff00' } },
      { css },
      [],
      [],
      'El'
    );
    expect(set.resolved[0]).toMatchObject({
      value: '#00ff00',
      source: 'element',
    });
    expect(set.css).not.toContain('--glow:');
    expect(set.css).toContain('var(--glow)');
  });

  it('a theme look: declarations win over what the code shows', () => {
    const look: Look = {
      id: 'l',
      themeId: 't',
      kind: 'frame',
      name: 'L',
      template: '<b>${vars.title}</b>',
      css,
      vars: { glow: { type: 'color', default: '#123456' } },
    };
    const e = effectiveLook({ id: 'l' }, {}, [look], [], 'El');
    expect(e.resolved.map((r) => [r.key, r.value])).toEqual([
      ['glow', '#123456'],
      ['title', ''],
    ]);
  });
});
