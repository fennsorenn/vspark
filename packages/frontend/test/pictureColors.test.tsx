/**
 * Colour sources (colour-sources plan step 4, user decision 2026-12-21):
 * the themes looks resolve against take a picture's colours below a
 * provider, by the element's setting, blending over about a second.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useContext, useEffect } from 'react';
import {
  pictureColors,
  type PictureColor,
  type Theme,
} from '@vspark/shared/looks';

const THEME: Theme = {
  id: 't1',
  projectId: 'p',
  name: 'T',
  sourceId: '',
  version: '',
  order: 'a',
  own: false,
  vars: {
    surface: { type: 'color', default: '#202020' },
    text: { type: 'color', default: '#f0f0f0' },
    accent: { type: 'color', default: '#9146ff' },
  },
  defaults: {},
};

const px = (r: number, g: number, b: number) =>
  Array.from({ length: 100 }, () => [r, g, b, 255]).flat();
const PICS: Record<string, PictureColor[]> = {
  'blue.png': pictureColors([...px(20, 60, 170), ...px(230, 40, 40)]),
};

const THEMES = [THEME];
vi.mock('../src/mesh/looks', () => ({
  useThemes: () => THEMES,
  useLooks: () => [],
}));
vi.mock('../src/lib/imageColors', async (orig) => {
  const real = await orig<typeof import('../src/lib/imageColors')>();
  return {
    ...real,
    knownPictureColors: () => undefined,
    loadPictureColors: (src: string) => Promise.resolve(PICS[src] ?? null),
  };
});

const {
  ElementColors,
  ElementPictureContext,
  ThemeColorsContext,
  useThemesWithColors,
  blendColors,
  BLEND_MS,
} = await import('../src/components/looks/pictureColors');

/** Shows the surface colour looks would resolve against here. */
function Surface() {
  const [t] = useThemesWithColors([THEME]);
  return <span data-testid="s">{String(t!.vars.surface!.default)}</span>;
}

/** An element's content reporting its picture. */
function Shows({ src }: { src: string | null }) {
  const sink = useContext(ElementPictureContext);
  useEffect(() => sink?.(src), [sink, src]);
  return null;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const settle = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    vi.advanceTimersByTime(BLEND_MS + 100);
  });
};

describe('ElementColors', () => {
  it('own picture: the theme takes the picture’s colours, blended in', async () => {
    const r = render(
      <ElementColors follow="own" scheme="two-colours">
        <Shows src="blue.png" />
        <Surface />
      </ElementColors>
    );
    expect(r.getByTestId('s').textContent).toBe('#202020');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(BLEND_MS / 2);
    });
    const half = r.getByTestId('s').textContent;
    expect(half).not.toBe('#202020');
    await act(async () => {
      vi.advanceTimersByTime(BLEND_MS);
    });
    const done = r.getByTestId('s').textContent!;
    expect(done).not.toBe(half);
    // Blue now, and still dark.
    const [rr, , bb] = [1, 3, 5].map((i) => parseInt(done.slice(i, i + 2), 16));
    expect(bb).toBeGreaterThan(rr!);
    expect(bb).toBeLessThan(110);
  });

  it('follows the project’s colours, or keeps the theme’s', async () => {
    const project = new Map([['t1', { surface: '#334455' }]]);
    const r = render(
      <ThemeColorsContext.Provider value={project}>
        <ElementColors follow="project" scheme="two-colours">
          <Surface />
        </ElementColors>
      </ThemeColorsContext.Provider>
    );
    expect(r.getByTestId('s').textContent).toBe('#334455');
    r.rerender(
      <ThemeColorsContext.Provider value={project}>
        <ElementColors follow="theme" scheme="two-colours">
          <Surface />
        </ElementColors>
      </ThemeColorsContext.Provider>
    );
    expect(r.getByTestId('s').textContent).toBe('#202020');
  });

  it('without a picture, own keeps the theme’s colours', async () => {
    const r = render(
      <ElementColors follow="own" scheme="two-colours">
        <Shows src={null} />
        <Surface />
      </ElementColors>
    );
    await settle();
    expect(r.getByTestId('s').textContent).toBe('#202020');
  });
});

describe('blendColors', () => {
  it('goes from one set to the other; a new slot comes at once', () => {
    const a = new Map([['t', { surface: '#000000' }]]);
    const b = new Map([['t', { surface: '#ffffff', text: '#ff0000' }]]);
    expect(blendColors(a, b, 0).get('t')).toMatchObject({
      surface: '#000000',
      text: '#ff0000',
    });
    expect(blendColors(a, b, 1).get('t')!.surface).toBe('#ffffff');
    const mid = blendColors(a, b, 0.5).get('t')!.surface!;
    expect(mid).not.toBe('#000000');
    expect(mid).not.toBe('#ffffff');
  });
});
