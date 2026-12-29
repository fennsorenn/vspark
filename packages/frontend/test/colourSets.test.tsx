/**
 * Colour sets in the render tree (colour sets plan, user decisions
 * 2026-12-21): which set a look uses — element, look, group / scene, theme
 * default — and a set following an element's picture, falling back while
 * there is none, blending over about a second.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useContext, useEffect } from 'react';
import {
  COLOUR_SET_KIND,
  colourSetSettingDecls,
  pictureColors,
  type Look,
  type PictureColor,
  type Theme,
  type VarDecls,
  type VarValue,
} from '@vspark/shared/looks';

function set(
  id: string,
  colours: Record<string, string>,
  settings: Record<string, VarValue> = {}
): Look {
  const vars: VarDecls = colourSetSettingDecls();
  for (const [k, v] of Object.entries(settings))
    vars[k] = { ...vars[k]!, default: v };
  for (const [k, v] of Object.entries(colours))
    vars[k] = { type: 'color', default: v };
  return {
    id,
    themeId: 't1',
    kind: COLOUR_SET_KIND,
    name: id,
    template: '',
    css: '',
    vars,
  };
}

const THEME: Theme = {
  id: 't1',
  projectId: 'p',
  name: 'T',
  sourceId: '',
  version: '',
  order: 'a',
  own: false,
  vars: {},
  defaults: { colours: 'base', colours_fallback: 'base' },
};
const LOOKS: Look[] = [
  set('base', { surface: '#202020', accent: '#9146ff' }),
  set('red', { surface: '#400000' }),
  set('blue', { surface: '#000040' }),
  set('cover', {}, { mode: 'dynamic', source: 'picture', fallback: 'red' }),
  set('song', {}, { mode: 'dynamic', source: 'demo_song', fallback: 'red' }),
];

const px = (r: number, g: number, b: number) =>
  Array.from({ length: 100 }, () => [r, g, b, 255]).flat();
const PICS: Record<string, PictureColor[]> = {
  'blue.png': pictureColors([...px(20, 60, 170), ...px(230, 40, 40)]),
};

vi.mock('../src/lib/imageColors', async (orig) => {
  const real = await orig<typeof import('../src/lib/imageColors')>();
  return {
    ...real,
    knownPictureColors: () => undefined,
    loadPictureColors: (src: string) => Promise.resolve(PICS[src] ?? null),
  };
});

let FIELDS: Record<string, unknown> = {};
vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/looks')>()),
  useLooks: () => LOOKS,
  useThemes: () => [THEME],
}));
vi.mock('../src/mesh/runtime', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/runtime')>()),
  useFeedFields: () => FIELDS,
}));

const { useProjectStore } = await import('../src/store/projectStore');
const {
  useSetThumbnailColours,
  SourcePictures,
  ElementColours,
  ElementPictureContext,
  InheritColours,
  useLookColours,
  blendColors,
  BLEND_MS,
} = await import('../src/components/looks/colourSets');

/** The surface colour a look (with its own set `colours`) gets here. */
function Surface({ colours }: { colours?: string }) {
  const c = useLookColours({ themeId: 't1', colours }, LOOKS, [THEME]);
  return <span data-testid="s">{c.surface}</span>;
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
const text = (r: ReturnType<typeof render>) => r.getByTestId('s').textContent;

describe('which set a look uses', () => {
  it('the theme’s default set, with nothing chosen', () => {
    expect(text(render(<Surface />))).toBe('#202020');
  });
  it('a group’s or scene’s set, unless the look names its own', async () => {
    const r = render(
      <InheritColours choice={{ id: 'red' }}>
        <Surface />
      </InheritColours>
    );
    expect(text(r)).toBe('#400000');
    r.rerender(
      <InheritColours choice={{ id: 'red' }}>
        <Surface colours="blue" />
      </InheritColours>
    );
    await settle();
    expect(text(r)).toBe('#000040');
  });
  it('setting or clearing a group’s or scene’s choice keeps the content mounted', async () => {
    let mounts = 0;
    function Content() {
      useEffect(() => {
        mounts++;
      }, []);
      return <Surface />;
    }
    const r = render(
      <InheritColours choice={null}>
        <Content />
      </InheritColours>
    );
    r.rerender(
      <InheritColours choice={{ id: 'red' }}>
        <Content />
      </InheritColours>
    );
    await settle();
    expect(text(r)).toBe('#400000');
    r.rerender(
      <InheritColours choice={null}>
        <Content />
      </InheritColours>
    );
    expect(mounts).toBe(1);
  });
  it('the element’s choice wins; its single colours too', async () => {
    const r = render(
      <InheritColours choice={{ id: 'red' }}>
        <ElementColours choice={{ id: 'base' }}>
          <Surface colours="blue" />
        </ElementColours>
      </InheritColours>
    );
    expect(text(r)).toBe('#202020');
    r.rerender(
      <InheritColours choice={{ id: 'red' }}>
        <ElementColours choice={{ id: null, vars: { surface: '#123456' } }}>
          <Surface colours="blue" />
        </ElementColours>
      </InheritColours>
    );
    await settle();
    expect(text(r)).toBe('#123456');
  });
});

describe('a set following the element’s picture', () => {
  it('takes the picture’s colours, blended in; its fallback without one', async () => {
    const r = render(
      <ElementColours choice={{ id: 'cover' }}>
        <Shows src={null} />
        <Surface />
      </ElementColours>
    );
    expect(text(r)).toBe('#400000');
    r.rerender(
      <ElementColours choice={{ id: 'cover' }}>
        <Shows src="blue.png" />
        <Surface />
      </ElementColours>
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(BLEND_MS / 2);
    });
    const half = text(r);
    expect(half).not.toBe('#400000');
    await settle();
    const done = text(r)!;
    expect(done).not.toBe(half);
    // Bluish and light: the harmonic set's sliders (balanced, light).
    const [rr, gg, bb] = [1, 3, 5].map((i) =>
      parseInt(done.slice(i, i + 2), 16)
    );
    expect(bb).toBeGreaterThanOrEqual(rr!);
    expect(gg).toBeGreaterThan(200);
  });
});

describe('a set following a plugin’s picture source', () => {
  it('takes the source’s picture anywhere on the stage', async () => {
    const { registerPictureSource, unregisterCompositeContributions } =
      await import('@vspark/shared/composites');
    registerPictureSource('demo', {
      id: 'demo_song',
      name: 'song',
      picture: (f) => (f.cover as string | undefined) ?? null,
    });
    FIELDS = {};
    const tree = () => (
      <SourcePictures projectId="p">
        <InheritColours choice={{ id: 'song' }}>
          <Surface />
        </InheritColours>
      </SourcePictures>
    );
    const r = render(tree());
    await settle();
    expect(text(r)).toBe('#400000');
    FIELDS = { cover: 'blue.png' };
    r.rerender(tree());
    await settle();
    await settle();
    const [rr, , bb] = [1, 3, 5].map((i) =>
      parseInt(text(r)!.slice(i, i + 2), 16)
    );
    expect(bb).toBeGreaterThanOrEqual(rr!);
    unregisterCompositeContributions('demo');
  });
});

describe('a set’s thumbnail (user decision 2026-12-22)', () => {
  function Thumb({ id }: { id: string }) {
    const { colours, dynamic } = useSetThumbnailColours(
      LOOKS.find((l) => l.id === id)!
    );
    return (
      <span data-testid="s">
        {colours.surface}
        {dynamic ? ' dynamic' : ''}
      </span>
    );
  }
  it('a set following a plugin source shows its live colours, else its fallback’s', async () => {
    const { registerPictureSource, unregisterCompositeContributions } =
      await import('@vspark/shared/composites');
    registerPictureSource('demo', {
      id: 'demo_song',
      name: 'song',
      picture: (f) => (f.cover as string | undefined) ?? null,
    });
    useProjectStore.setState({ projectId: 'p' });
    FIELDS = {};
    const r = render(<Thumb id="song" />);
    await settle();
    expect(text(r)).toBe('#400000 dynamic');
    FIELDS = { cover: 'blue.png' };
    r.rerender(<Thumb id="song" />);
    await settle();
    await settle();
    const [rr, , bb] = [1, 3, 5].map((i) =>
      parseInt(text(r)!.slice(i, i + 2), 16)
    );
    expect(bb).toBeGreaterThanOrEqual(rr!);
    expect(text(r)).toMatch(/ dynamic$/);
    unregisterCompositeContributions('demo');
  });
  it('a fixed set: its own colours, no tag; the element’s picture: tagged', () => {
    expect(text(render(<Thumb id="blue" />))).toBe('#000040');
    const r = render(<Thumb id="cover" />);
    expect(r.getAllByTestId('s').at(-1)!.textContent).toMatch(/ dynamic$/);
  });
});

describe('blendColors', () => {
  it('goes from one set to the other; a new colour comes at once', () => {
    const a = { surface: '#000000' };
    const b = { surface: '#ffffff', text: '#ff0000' };
    expect(blendColors(a, b, 0)).toMatchObject({
      surface: '#000000',
      text: '#ff0000',
    });
    expect(blendColors(a, b, 1).surface).toBe('#ffffff');
    const mid = blendColors(a, b, 0.5).surface!;
    expect(mid).not.toBe('#000000');
    expect(mid).not.toBe('#ffffff');
  });
});
