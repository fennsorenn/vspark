/**
 * The Looks dock shows a theme's looks one row per kind (lookGroups).
 */
import { describe, it, expect } from 'vitest';
import type { Look } from '@vspark/shared/looks';
import { lookGroups } from '../src/components/looks/LooksLibrary';
import { asDoc } from '../../shared/test/helpers/docs';

const look = (id: string, kind: string, themeId = 't'): Look =>
  asDoc('look', {
    id,
    kind,
    themeId,
    name: id,
    template: '',
    css: '',
    vars: {},
  });

describe('lookGroups', () => {
  it('groups by kind: frame, text, image first, then the rest by name; theme order within', () => {
    const groups = lookGroups(
      [
        look('goal', 'goal'),
        look('tag', 'text'),
        look('chat', 'chat_overlay'),
        look('panel', 'frame'),
        look('win', 'frame'),
        look('other', 'frame', 'u'),
      ],
      't'
    );
    expect(groups.map((g) => g.map((l) => l.id))).toEqual([
      ['panel', 'win'],
      ['tag'],
      ['chat'],
      ['goal'],
    ]);
  });

  it('a theme without looks: no groups', () => {
    expect(lookGroups([look('x', 'frame', 'u')], 't')).toEqual([]);
  });
});
