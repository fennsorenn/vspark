/**
 * `ImageColors` (user decision 2026-12-21: image colours are a general look
 * helper): the palette from an image's pixels, and the helper in a template.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import {
  contrast,
  paletteOf,
  type ImageColorSet,
} from '../src/lib/imageColors';

vi.mock('../src/lib/imageColors', async (orig) => {
  const real = await orig<typeof import('../src/lib/imageColors')>();
  const sets: Record<string, ImageColorSet> = {
    'a.png': {
      background: '#102030',
      accent: '#e05050',
      text: '#ffffff',
      accentText: '#111111',
      dark: true,
    },
    'b.png': {
      background: '#f0f0e0',
      accent: '#205080',
      text: '#111111',
      accentText: '#ffffff',
      dark: false,
    },
  };
  return {
    ...real,
    knownImageColors: () => undefined,
    loadImageColors: (src: string) => Promise.resolve(sets[src] ?? null),
  };
});

const { compileTemplate, FeedContent } =
  await import('../src/lib/feedTemplate');

/** RGBA pixels: `n` of each colour. */
const pixels = (...runs: [number, [number, number, number]][]) =>
  runs.flatMap(([n, [r, g, b]]) =>
    Array.from({ length: n }, () => [r, g, b, 255]).flat()
  );
const rgb = (h: string) =>
  [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];

describe('paletteOf', () => {
  it('takes the most common colour as background and a lively one as accent', () => {
    const c = paletteOf(
      pixels([700, [20, 24, 40]], [200, [40, 44, 60]], [100, [230, 60, 40]])
    )!;
    expect(c.background).toBe('#141828');
    expect(rgb(c.accent)[0]).toBeGreaterThan(200);
    expect(c.text).toBe('#ffffff');
    expect(c.dark).toBe(true);
  });

  it('keeps every pair readable', () => {
    for (const px of [
      pixels([900, [250, 250, 245]], [100, [250, 230, 60]]), // pale yellow on white
      pixels([1000, [128, 128, 128]]), // all grey
      pixels([500, [30, 90, 30]], [500, [40, 100, 40]]),
    ]) {
      const c = paletteOf(px)!;
      expect(contrast(rgb(c.accent), rgb(c.background))).toBeGreaterThanOrEqual(
        3
      );
      expect(contrast(rgb(c.text), rgb(c.background))).toBeGreaterThanOrEqual(
        4.5
      );
      expect(contrast(rgb(c.accentText), rgb(c.accent))).toBeGreaterThanOrEqual(
        4.5
      );
    }
  });

  it('ignores see-through pixels; none visible means no colours', () => {
    expect(paletteOf([255, 0, 0, 0, 255, 0, 0, 10])).toBeNull();
  });
});

describe('ImageColors in a template', () => {
  const draw = async (tpl: string, channels: Record<string, unknown>) => {
    const r = render(
      <FeedContent render={compileTemplate(tpl).render!} channels={channels} />
    );
    await act(async () => {});
    return r;
  };

  it('sets the colours as CSS variables on its div', async () => {
    const { container, rerender } = await draw(
      '<${ImageColors} src=${cover} className="np"><b>x</b><//>',
      { cover: 'a.png' }
    );
    const div = container.querySelector('.np') as HTMLElement;
    expect(div.style.getPropertyValue('--img-background')).toBe('#102030');
    expect(div.style.getPropertyValue('--img-accent-text')).toBe('#111111');
    expect(div.hasAttribute('data-dark')).toBe(true);
    expect(div.querySelector('b')).not.toBeNull();
    const tpl = compileTemplate(
      '<${ImageColors} src=${cover} className="np"><b>x</b><//>'
    ).render!;
    rerender(<FeedContent render={tpl} channels={{ cover: 'b.png' }} />);
    await act(async () => {});
    expect(div.style.getPropertyValue('--img-accent')).toBe('#205080');
    expect(div.hasAttribute('data-dark')).toBe(false);
  });

  it('hands the colours to a function child (null until known)', async () => {
    const { container } = await draw(
      '<${ImageColors} src=${cover}>${(c) => html`<i>${c ? c.accent : "none"}</i>`}<//>',
      { cover: 'a.png' }
    );
    expect(container.textContent).toBe('#e05050');
    const none = await draw(
      '<${ImageColors} src=${cover}>${(c) => html`<i>${c ? c.accent : "none"}</i>`}<//>',
      {
        cover: 'missing.png',
      }
    );
    expect(none.container.textContent).toBe('none');
  });
});
