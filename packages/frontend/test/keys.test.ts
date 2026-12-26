/** isDeleteKey / isTypingTarget: Delete and Backspace both delete in lists,
 *  never while typing (U196). */
import { describe, it, expect } from 'vitest';
import { isDeleteKey, isTypingTarget } from '../src/lib/keys';

describe('isDeleteKey', () => {
  const div = document.createElement('div');
  const input = document.createElement('input');
  const area = document.createElement('textarea');

  it('accepts Delete and Backspace on non-text targets', () => {
    expect(isDeleteKey({ key: 'Delete', target: div })).toBe(true);
    expect(isDeleteKey({ key: 'Backspace', target: div })).toBe(true);
    expect(isDeleteKey({ key: 'x', target: div })).toBe(false);
  });

  it('ignores text fields', () => {
    expect(isDeleteKey({ key: 'Backspace', target: input })).toBe(false);
    expect(isDeleteKey({ key: 'Delete', target: area })).toBe(false);
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(null)).toBe(false);
  });
});
