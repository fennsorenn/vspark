/**
 * "Theme from elements" (themes plan phase 6): how far an element's look is
 * from what a new element of its kind gets.
 */
import { describe, it, expect } from 'vitest';
import { BUILTIN_LOOKS, type Look } from '@vspark/shared/looks';
import { degreeOf } from '../src/components/looks/themeFromElements';
import { asDoc } from '../../shared/test/helpers/docs';

const builtinFrames = BUILTIN_LOOKS.filter((l) => l.kind === 'frame');
const themeLook: Look = asDoc('look', {
  id: 'mine',
  themeId: 't',
  kind: 'frame',
  name: 'Mine',
  template: '',
  css: '',
  vars: {},
});
const looks = [...BUILTIN_LOOKS, themeLook];

describe('customized elements', () => {
  it('grades own code, another look, own values', () => {
    const [first, other] = builtinFrames;
    expect(degreeOf({ id: null }, 'frame', looks)).toBe('code');
    expect(degreeOf({ id: other.id }, 'frame', looks)).toBe('look');
    expect(
      degreeOf({ id: first.id, vars: { accent: '#f00' } }, 'frame', looks)
    ).toBe('values');
    expect(degreeOf({ id: 'mine', vars: { a: 1 } }, 'frame', looks)).toBe(
      'values'
    );
  });

  it('what a new element gets is not customized', () => {
    expect(degreeOf({ id: builtinFrames[0].id }, 'frame', looks)).toBeNull();
    expect(
      degreeOf({ id: builtinFrames[0].id, vars: { a: null } }, 'frame', looks)
    ).toBeNull();
    expect(degreeOf({ id: 'mine' }, 'frame', looks)).toBeNull();
    expect(degreeOf({ id: 'gone' }, 'frame', looks)).toBeNull();
  });
});
