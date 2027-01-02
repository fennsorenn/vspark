/**
 * Colour sets in the look editor and an element's properties (ux-layout
 * plan, B20: LOOKS-6/8/9/12): the theme's standard colours shown read-only
 * from its colour set with "Edit ›" (U111), "Inherited" showing what it
 * resolves to ("now <set>"), "+ New colour set…" assigning and opening the
 * new set, and the set's usage line counting what picks it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Look, Theme } from '@vspark/shared/looks';
import { renderWithProviders, userEvent, within } from './helpers/render';
import { resetFoldsForTests } from '../src/lib/folds';
import { useLookEditStore } from '../src/store/lookEditStore';
import { asDoc } from '../../shared/test/helpers/docs';

const THEME: Theme = asDoc('theme', {
  id: 't1',
  projectId: 'p',
  name: 'Cozy',
  sourceId: '',
  version: '',
  order: 'a',
  own: true,
  vars: {
    accent: { type: 'color', default: '#ff8800', order: 0 },
    radius: { type: 'length', default: '8px', order: 1 },
  },
  defaults: { colours: 'fern', colours_fallback: 'night' },
});
const set = (id: string, name: string): Look =>
  asDoc('look', {
    id,
    themeId: 't1',
    kind: 'colours',
    name,
    template: '',
    css: '',
    vars: {},
  });
const LOOKS: Look[] = [
  asDoc('look', {
    id: 'outline',
    themeId: 't1',
    kind: 'text',
    name: 'Outline',
    template: '',
    css: '',
    vars: {},
  }),
  asDoc('look', {
    id: 'badge',
    themeId: 't1',
    kind: 'text',
    name: 'Badge',
    template: '',
    css: '',
    vars: {},
    colours: 'fern',
  }),
  set('fern', 'Fern'),
  set('night', 'Night'),
];
const LAYERS = [
  {
    id: 'scene1',
    kind: 'compose_scene',
    name: 'Scene',
    parentId: null,
    rootComposeSceneId: null,
    config: { colours: { id: 'night' } },
  },
  {
    id: 'title1',
    kind: 'text',
    name: 'Live Title',
    parentId: null,
    rootComposeSceneId: 'scene1',
    config: {},
  },
  {
    id: 'img1',
    kind: 'image',
    name: 'Picture',
    parentId: null,
    rootComposeSceneId: 'scene1',
    config: { colours: { id: 'fern' } },
  },
].map((d) => asDoc('compose_layer', d));

const newSet = vi.fn();
const confirm = vi.fn().mockResolvedValue(false);
vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => confirm,
  useChoose: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));
vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/looks')>()),
  useLooks: () => LOOKS,
  useThemes: () => [THEME],
  setLookField: vi.fn(),
  setThemeField: vi.fn(),
}));
vi.mock('../src/mesh/compose', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/compose')>()),
  useComposeAll: () => LAYERS,
  useComposeLayers: () => LAYERS.filter((l) => l.kind !== 'compose_scene'),
}));
vi.mock('../src/mesh/nodes', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/nodes')>()),
  useSceneNodes: () => [],
}));
vi.mock('../src/mesh/lookActions', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/lookActions')>()),
  elementsUsingLooks: () => [],
  // "Creates" Night (an existing set, so the editor can show it).
  newColourSetAssigned: (opts: unknown) => {
    newSet(opts);
    return { id: 'night', done: Promise.resolve() };
  },
}));

const { LookEditorPanel } =
  await import('../src/components/looks/LookEditorPanel');
const { ColourSetSection } =
  await import('../src/components/looks/ColourSetSection');
const { setLookField } = await import('../src/mesh/looks');

const store = () => useLookEditStore.getState();
const look = (id: string) => ({ kind: 'look' as const, id });
const theme = (id: string) => ({ kind: 'theme' as const, id });

beforeEach(() => {
  localStorage.clear();
  resetFoldsForTests();
  newSet.mockClear();
  confirm.mockClear();
  vi.mocked(setLookField).mockClear();
  useLookEditStore.setState({ lookEditing: null });
});

describe('theme standard colours (U111)', () => {
  it('shows them read-only from the default colour set, with Edit ›', async () => {
    store().editLook(theme('t1'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    // No editable standard colour: only the theme's own value.
    const editable = [...container.querySelectorAll('.vs-look-var')].map((el) =>
      [...el.classList].pop()
    );
    expect(editable).toEqual(['vs-look-var-radius']);
    expect(container.querySelector('.vs-theme-slots-from')!.textContent).toBe(
      'From colour set Fern: the standard colours are changed there.'
    );
    const rows = () => container.querySelectorAll('.vs-theme-slot-from-set');
    expect(rows()).toHaveLength(9);
    expect(rows()[0]!.textContent).toContain('Backdrop');
    const user = userEvent.setup();
    await user.click(container.querySelector('.vs-theme-more-slots')!);
    expect(rows()).toHaveLength(15);
    await user.click(container.querySelector('.vs-theme-slots-set-edit')!);
    expect(store().lookEditing?.trail).toEqual([theme('t1'), look('fern')]);
  });
});

describe('Inherited shows what it resolves to (LOOKS-8)', () => {
  it('in the look editor: the scene’s set from an element, else the theme’s', () => {
    store().editLook(look('outline'), { kind: 'compose_layer', id: 'title1' });
    const { container, unmount } = renderWithProviders(<LookEditorPanel />);
    const value = () =>
      container.querySelector('.vs-look-colour-set .vs-look-chooser-value')!
        .textContent;
    expect(value()).toBe('Inherited now Night');
    unmount();
    store().editLook(look('outline'));
    const again = renderWithProviders(<LookEditorPanel />);
    expect(
      again.container.querySelector(
        '.vs-look-colour-set .vs-look-chooser-value'
      )!.textContent
    ).toBe('Inherited now Fern');
  });

  it('in an element’s properties: its scene’s set', () => {
    const { container } = renderWithProviders(
      <ColourSetSection layer={LAYERS[1] as never} commit={vi.fn()} />
    );
    expect(
      container.querySelector('.vs-layer-colour-set .vs-look-chooser-value')!
        .textContent
    ).toBe('Inherited now Night');
  });

  it('on a frame-only element: the set its frame look names', () => {
    // A video outside any scene: Inherited would be the theme's Fern, but
    // its frame look picks Night and the frame is drawn in Night.
    const frame: Look = asDoc('look', {
      id: 'nightframe',
      themeId: 't1',
      kind: 'frame',
      name: 'Night frame',
      template: '',
      css: '',
      vars: {},
      colours: 'night',
    });
    LOOKS.push(frame);
    try {
      const video = asDoc('compose_layer', {
        id: 'vid1',
        kind: 'video',
        name: 'Clip',
        parentId: null,
        rootComposeSceneId: null,
        config: { frame: { id: 'nightframe', vars: {} } },
      });
      const { container } = renderWithProviders(
        <ColourSetSection layer={video as never} commit={vi.fn()} />
      );
      expect(
        container.querySelector('.vs-layer-colour-set .vs-look-chooser-value')!
          .textContent
      ).toBe('Inherited now Night');
    } finally {
      LOOKS.pop();
    }
  });
});

describe('+ New colour set… (LOOKS-9)', () => {
  it('from the look editor: in the look’s theme, assigned, opened on the trail', async () => {
    store().editLook(look('outline'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    const user = userEvent.setup();
    await user.click(container.querySelector('.vs-look-colour-set')!);
    await user.click(document.querySelector('.vs-colour-set-new')!);
    expect(newSet).toHaveBeenCalledTimes(1);
    const opts = newSet.mock.calls[0]![0] as {
      themeId: string | null;
      assign: (id: string) => void;
    };
    expect(opts.themeId).toBe('t1');
    opts.assign('night');
    expect(setLookField).toHaveBeenCalledWith('outline', 'colours', 'night');
    expect(store().lookEditing?.trail).toEqual([
      look('outline'),
      look('night'),
    ]);
  });

  it('from an element: in the own theme, assigned with its single colours, opened from the element', async () => {
    const commit = vi.fn();
    const layer = {
      ...LAYERS[1],
      config: { colours: { id: null, vars: { text: '#fff' } } },
    };
    const { container } = renderWithProviders(
      <ColourSetSection layer={layer as never} commit={commit} />
    );
    const user = userEvent.setup();
    await user.click(container.querySelector('.vs-layer-colour-set')!);
    const dialog = document.querySelector('.vs-look-chooser') as HTMLElement;
    expect(within(dialog).getByText('+ New colour set…')).toBeTruthy();
    await user.click(dialog.querySelector('.vs-colour-set-new')!);
    const opts = newSet.mock.calls[0]![0] as {
      themeId: string | null;
      assign: (id: string) => void;
    };
    expect(opts.themeId).toBeNull();
    opts.assign('night');
    expect(commit).toHaveBeenCalledWith({
      id: 'night',
      vars: { text: '#fff' },
    });
    expect(store().lookEditing).toEqual({
      origin: { kind: 'compose_layer', id: 'title1' },
      trail: [look('night')],
    });
  });
});

describe('colour set usage line (LOOKS-12)', () => {
  it('counts the elements and looks picking it and names the themes', () => {
    store().editLook(look('fern'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    expect(container.querySelector('.vs-look-used-by')!.textContent).toBe(
      'Used by 1 element · 1 look · default of Cozy'
    );
  });

  it('a fallback set says so', () => {
    store().editLook(look('night'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    expect(container.querySelector('.vs-look-used-by')!.textContent).toBe(
      'Used by 1 element · fallback of Cozy'
    );
  });
});

describe('deleting a colour set (LOOKS-12)', () => {
  it('the confirm names the themes it is the default or fallback of', async () => {
    store().editLook(look('night'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    const user = userEvent.setup();
    await user.click(container.querySelector('.vs-look-delete')!);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect((confirm.mock.calls[0]![0] as { message: string }).message).toBe(
      'Delete “Night”? 1 element or look picks this colour set. ' +
        'It is the default or fallback colour set of Cozy: everything using ' +
        'their standard colours changes colour.'
    );
  });
});
