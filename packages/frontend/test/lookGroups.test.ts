/**
 * The Looks dock shows a theme's looks one row per kind (lookGroups).
 */
import { describe, it, expect } from 'vitest';
import type { Look } from '@vspark/shared/looks';
import { lookGroups } from '../src/components/looks/LooksLibrary';
import { asDoc } from '../../shared/test/helpers/docs';

const look = (id: string, kind: string, order: string, themeId = 't'): Look =>
  asDoc('look', {
    id,
    kind,
    order,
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
        look('goal', 'goal', 'a'),
        look('win', 'frame', 'c'),
        look('tag', 'text', 'd'),
        look('chat', 'chat_overlay', 'e'),
        look('panel', 'frame', 'b'),
        look('other', 'frame', 'a', 'u'),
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
    expect(lookGroups([look('x', 'frame', 'a', 'u')], 't')).toEqual([]);
  });
});
