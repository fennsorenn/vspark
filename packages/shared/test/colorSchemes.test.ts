/** A picture's colours (colour sets take them from a source's picture), and
 *  themes taking a set's colours as their colour values. */
import { describe, expect, it } from 'vitest';
import { pictureColors } from '../src/colorSchemes';
import { themesWithColors, type Theme } from '../src/looks';

/** RGBA pixels: `n` of each colour. */
const pixels = (parts: [number, [number, number, number]][]) => {
  const out: number[] = [];
  for (const [n, [r, g, b]] of parts)
    for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return out;
};

const BLUE_RED = pictureColors(
  pixels([
    [700, [20, 60, 160]],
    [200, [10, 10, 10]],
    [100, [220, 30, 40]],
  ])
);

describe('pictureColors', () => {
  it('groups the pixels, largest first', () => {
    expect(BLUE_RED).toHaveLength(3);
    expect(BLUE_RED[0]!.share).toBeCloseTo(0.7);
    expect(BLUE_RED.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1);
  });

  it('skips see-through pixels', () => {
    expect(pictureColors([255, 0, 0, 0])).toEqual([]);
  });
});

describe('themesWithColors', () => {
  it('sets the colour values, keeps values of other types', () => {
    const t: Theme = {
      id: 't',
      projectId: 'p',
      name: 'T',
      sourceId: '',
      version: '',
      order: 'a',
      own: false,
      vars: { line: { type: 'length', default: '4px' } },
      defaults: {},
    };
    const [a] = themesWithColors(
      [t],
      new Map([['t', { surface: '#112233', line: '#ffffff' }]])
    );
    expect(a!.vars.surface!.default).toBe('#112233');
    expect(a!.vars.line).toEqual({ type: 'length', default: '4px' });
  });
});
