/** Sibling order keys: always room between two, and one order for everyone. */
import { describe, expect, it } from 'vitest';
import {
  compareByOrder,
  compareOrderKey,
  keyAfter,
  keyBefore,
  keyBetween,
  keysBetween,
} from '../src/orderKeys.js';

describe('order keys', () => {
  it('fit between any two neighbours, again and again', () => {
    let [lo, hi] = [keyBetween(null, null), keyAfter(keyBetween(null, null))];
    for (let i = 0; i < 200; i++) {
      const mid = keyBetween(lo, hi);
      expect(lo < mid && mid < hi).toBe(true);
      expect(mid.endsWith('0')).toBe(false);
      if (i % 2) lo = mid;
      else hi = mid;
    }
  });

  it('go before the first and after the last, as often as asked', () => {
    let first = keyBetween(null, null);
    let last = first;
    for (let i = 0; i < 100; i++) {
      const b = keyBefore(first);
      const a = keyAfter(last);
      expect(b < first && a > last).toBe(true);
      [first, last] = [b, a];
    }
  });

  it('refuse neighbours in the wrong order', () => {
    expect(() => keyBetween('b', 'a')).toThrow('disordered');
    expect(() => keyBetween('a', 'a')).toThrow('disordered');
  });

  it('spread over a gap, distinct and ascending', () => {
    expect(keysBetween('A', 'B', 0)).toEqual([]);
    expect(keysBetween('A', 'B', 1)).toHaveLength(1);
    const keys = ['A', ...keysBetween('A', 'B', 20), 'B'];
    expect(new Set(keys).size).toBe(22);
    expect([...keys].sort()).toEqual(keys);
  });

  it('compare by byte, then by id', () => {
    expect(compareOrderKey('V', 'k')).toBe(-1); // localeCompare says otherwise
    expect(compareOrderKey('k', 'V')).toBe(1);
    const a = { orderKey: 'k', id: 'a' };
    const b = { orderKey: 'k', id: 'b' };
    expect(compareByOrder(a, b)).toBe(-1);
    expect(compareByOrder(a, a)).toBe(0);
    expect(compareByOrder({ orderKey: 'V', id: 'z' }, a)).toBe(-1);
  });
});
