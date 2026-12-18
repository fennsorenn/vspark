import { describe, expect, test } from 'vitest';
import { kindGroups } from '../src/components/editor/MultiSelectionProperties';

describe('kindGroups', () => {
  test('kinds in first-seen order with their ids', () => {
    expect(
      kindGroups([
        { id: '1', kind: 'image' },
        { id: '2', kind: 'feed' },
        { id: '3', kind: 'image' },
      ])
    ).toEqual([
      { kind: 'image', ids: ['1', '3'] },
      { kind: 'feed', ids: ['2'] },
    ]);
  });
});
