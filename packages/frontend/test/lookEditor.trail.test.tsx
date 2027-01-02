/**
 * The look editor's trail (ux-layout plan, LOOKS-1/2/3/4/5/7): the store's
 * origin + trail, the trail header (crumbs, ←, ×, the element crumb),
 * Escape through the Escape stack while focus is inside, "Edit ›" links,
 * folded sections and the theme editor's split of standard colours and
 * own values.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Look, Theme } from '@vspark/shared/looks';
import {
  act,
  fireEvent,
  renderWithProviders,
  userEvent,
  waitFor,
} from './helpers/render';
import { resetFoldsForTests } from '../src/lib/folds';
import { useEscapeKey } from '../src/hooks/useEscapeKey';
import { currentLookEntry, useLookEditStore } from '../src/store/lookEditStore';
import { useSelectionStore } from '../src/store/selectionStore';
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
    // A standard colour the theme sets, and two own values.
    accent: { type: 'color', default: '#ff8800', order: 0 },
    radius: { type: 'length', default: '8px', order: 1 },
    title: { type: 'text', default: 'Hi', order: 2 },
  },
  defaults: { colours: 'fern' },
});
const LOOKS: Look[] = [
  {
    id: 'outline',
    themeId: 't1',
    kind: 'text',
    name: 'Outline',
    template: '',
    css: ':scope { color: var(--colour); --spare: 1px; }',
    vars: {},
  },
  {
    id: 'fern',
    themeId: 't1',
    kind: 'colours',
    name: 'Fern',
    template: '',
    css: '',
    vars: {},
  },
  {
    id: 'night',
    themeId: 't1',
    kind: 'colours',
    name: 'Night',
    template: '',
    css: '',
    vars: {},
  },
].map((d) => asDoc('look', d));
/** The themes the editor sees (a test may take the colour set away). */
let themesShown: Theme[] = [THEME];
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
].map((d) => asDoc('compose_layer', d));

vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => vi.fn(),
  useChoose: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));
vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/looks')>()),
  useLooks: () => LOOKS,
  useThemes: () => themesShown,
  ensureOwnTheme: async () => THEME,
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
  // Duplicating a built-in look makes "Outline" here.
  duplicateLook: async () => LOOKS[0],
}));

const { LookEditorPanel } =
  await import('../src/components/looks/LookEditorPanel');

const store = () => useLookEditStore.getState();
const look = (id: string) => ({ kind: 'look' as const, id });
const theme = (id: string) => ({ kind: 'theme' as const, id });

beforeEach(() => {
  themesShown = [THEME];
  localStorage.clear();
  resetFoldsForTests();
  useSelectionStore.setState({
    selectedComposeLayerId: 'title1',
    selectedNodeId: null,
  });
  useLookEditStore.setState({ lookEditing: null });
});

describe('look editor trail in the store', () => {
  it('starts a trail, pushes, goes back and closes at the root', () => {
    store().editLook(look('outline'), { kind: 'compose_layer', id: 'title1' });
    store().pushLookEdit(theme('t1'));
    store().pushLookEdit(look('fern'));
    expect(store().lookEditing).toEqual({
      origin: { kind: 'compose_layer', id: 'title1' },
      trail: [look('outline'), theme('t1'), look('fern')],
    });
    expect(currentLookEntry(store().lookEditing)).toEqual(look('fern'));
    store().lookEditBack();
    expect(currentLookEntry(store().lookEditing)).toEqual(theme('t1'));
    store().lookEditTo(0);
    expect(store().lookEditing?.trail).toEqual([look('outline')]);
    store().lookEditBack();
    expect(store().lookEditing).toBeNull();
  });

  it('pushing an entry already on the trail goes back to it', () => {
    store().editLook(look('outline'));
    store().pushLookEdit(theme('t1'));
    store().pushLookEdit(look('outline'));
    expect(store().lookEditing?.trail).toEqual([look('outline')]);
  });

  it('replace keeps the origin and the earlier entries', () => {
    store().editLook(look('outline'), { kind: 'scene_node', id: 'n1' });
    store().pushLookEdit(theme('t1'));
    store().replaceLookEdit(look('fern'));
    expect(store().lookEditing).toEqual({
      origin: { kind: 'scene_node', id: 'n1' },
      trail: [look('outline'), look('fern')],
    });
  });

  it('opening from the dock has no origin', () => {
    store().editLook(theme('t1'));
    expect(store().lookEditing).toEqual({ origin: null, trail: [theme('t1')] });
  });
});

describe('trail header', () => {
  it('shows the element, the trail and the editing line', async () => {
    store().editLook(look('outline'), { kind: 'compose_layer', id: 'title1' });
    store().pushLookEdit(theme('t1'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    const trail = container.querySelector('.vs-look-trail')!;
    expect(trail.querySelector('.vs-look-trail-origin')!.textContent).toBe(
      'Live Title'
    );
    expect(trail.querySelector('.vs-look-trail-crumb')!.textContent).toBe(
      'Outline'
    );
    expect(trail.querySelector('[aria-current="page"]')!.textContent).toBe(
      'Cozy'
    );
    expect(container.querySelector('.vs-look-editing-kind')!.textContent).toBe(
      'Editing theme'
    );
    await userEvent.setup().click(trail.querySelector('.vs-look-trail-crumb')!);
    expect(currentLookEntry(store().lookEditing)).toEqual(look('outline'));
    expect(container.querySelector('.vs-look-editing-kind')!.textContent).toBe(
      'Editing look · Text'
    );
  });

  it('the element crumb closes and keeps the element selected', async () => {
    store().editLook(look('outline'), { kind: 'compose_layer', id: 'title1' });
    const { container } = renderWithProviders(<LookEditorPanel />);
    await userEvent
      .setup()
      .click(container.querySelector('.vs-look-trail-origin')!);
    expect(store().lookEditing).toBeNull();
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('title1');
  });

  it('the element crumb of a removed element closes without selecting', async () => {
    store().editLook(look('outline'), { kind: 'compose_layer', id: 'gone' });
    const { container } = renderWithProviders(<LookEditorPanel />);
    const crumb = container.querySelector('.vs-look-trail-origin')!;
    expect(crumb.textContent).toBe('(removed)');
    await userEvent.setup().click(crumb);
    expect(store().lookEditing).toBeNull();
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('title1');
  });

  it('← steps back, and closes from the first entry; × closes', async () => {
    const user = userEvent.setup();
    store().editLook(look('outline'));
    store().pushLookEdit(look('fern'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    await user.click(container.querySelector('.vs-look-editor-back')!);
    expect(store().lookEditing?.trail).toEqual([look('outline')]);
    await user.click(container.querySelector('.vs-look-editor-back')!);
    expect(store().lookEditing).toBeNull();
    act(() => store().editLook(look('outline')));
    await user.click(container.querySelector('.vs-look-editor-close')!);
    expect(store().lookEditing).toBeNull();
  });
});

describe('Escape', () => {
  const press = () => fireEvent.keyDown(window, { key: 'Escape' });

  it('closes while focus is inside the editor, not while it is outside', () => {
    store().editLook(look('outline'));
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    const { container } = renderWithProviders(<LookEditorPanel />);
    // Opened from the dock: focus stayed outside, Escape is not ours.
    press();
    expect(store().lookEditing).not.toBeNull();
    act(() => {
      (container.querySelector('.vs-look-editor') as HTMLElement).focus();
    });
    press();
    expect(store().lookEditing).toBeNull();
    outside.remove();
  });

  it('takes focus when what opened it is gone, so Escape works at once', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    store().editLook(look('outline'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    expect(document.activeElement).toBe(
      container.querySelector('.vs-look-editor')
    );
    press();
    expect(store().lookEditing).toBeNull();
  });

  it('in a text field it first leaves the field', () => {
    store().editLook(look('outline'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    const name = container.querySelector('.vs-look-name') as HTMLInputElement;
    act(() => name.focus());
    press();
    expect(store().lookEditing).not.toBeNull();
    expect(document.activeElement).toBe(
      container.querySelector('.vs-look-editor')
    );
    press();
    expect(store().lookEditing).toBeNull();
  });

  it('an overlay opened above it closes first (stack order)', () => {
    const closeDialog = vi.fn();
    function Dialog() {
      useEscapeKey(closeDialog);
      return null;
    }
    store().editLook(look('outline'));
    const { container, rerender } = renderWithProviders(<LookEditorPanel />);
    act(() => {
      (container.querySelector('.vs-look-editor') as HTMLElement).focus();
    });
    rerender(
      <>
        <LookEditorPanel />
        <Dialog />
      </>
    );
    press();
    expect(closeDialog).toHaveBeenCalledTimes(1);
    expect(store().lookEditing).not.toBeNull();
    rerender(<LookEditorPanel />);
    press();
    expect(store().lookEditing).toBeNull();
  });
});

describe('look editor sections', () => {
  it('folds Frame, Edit variables and Code with a summary', async () => {
    store().editLook(look('outline'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    const frame = container.querySelector('.vs-look-frame-fold')!;
    expect(frame.getAttribute('aria-expanded')).toBe('false');
    expect(frame.textContent).toContain('No preference');
    const decls = container.querySelector('.vs-look-decls-toggle')!;
    expect(decls.textContent).toContain(
      'types, theme links, 1 used in code not declared'
    );
    const code = container.querySelector('.vs-look-code-fold')!;
    expect(code.textContent).toContain('CSS · template');
    expect(container.querySelector('.vs-look-editor-css')).toBeNull();
    await userEvent.setup().click(code);
    expect(container.querySelector('.vs-look-editor-css')).toBeTruthy();
    // Values and Colours start open.
    expect(
      container
        .querySelector('.vs-look-values-fold')!
        .getAttribute('aria-expanded')
    ).toBe('true');
    expect(container.querySelector('.vs-look-colour-set')).toBeTruthy();
  });

  it("a built-in look's copy opens its Code once, not remembered", async () => {
    store().editLook(look('builtin:text.plain'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    await userEvent
      .setup()
      .click(container.querySelector('.vs-look-duplicate')!);
    await waitFor(() =>
      expect(currentLookEntry(store().lookEditing)).toEqual(look('outline'))
    );
    expect(container.querySelector('.vs-look-editor-css')).toBeTruthy();
    expect(localStorage.getItem('vspark.folds') ?? '{}').not.toContain(
      'lookEditor.code'
    );
    // Another visit to an own look: Code is folded as usual.
    act(() => store().editLook(theme('t1')));
    act(() => store().editLook(look('outline')));
    expect(container.querySelector('.vs-look-editor-css')).toBeNull();
  });

  it('Edit › opens the theme, and the set Inherited resolves to', async () => {
    const user = userEvent.setup();
    // From the element: its scene names Night.
    store().editLook(look('outline'), { kind: 'compose_layer', id: 'title1' });
    const { container } = renderWithProviders(<LookEditorPanel />);
    await user.click(container.querySelector('.vs-look-colour-set-edit')!);
    expect(currentLookEntry(store().lookEditing)).toEqual(look('night'));
    expect(container.querySelector('.vs-look-editing-kind')!.textContent).toBe(
      'Editing colour set'
    );
    // From the dock: the theme's default set.
    act(() => store().editLook(look('outline')));
    await user.click(container.querySelector('.vs-look-colour-set-edit')!);
    expect(currentLookEntry(store().lookEditing)).toEqual(look('fern'));
    act(() => store().editLook(look('outline')));
    await user.click(container.querySelector('.vs-look-theme-edit')!);
    expect(store().lookEditing?.trail).toEqual([look('outline'), theme('t1')]);
  });
});

describe('theme editor', () => {
  it('without a colour set: 9 standard colours, 6 more folded, own values apart', async () => {
    // No set gives the standard colours their values: the theme's own apply
    // and can be edited (U111).
    themesShown = [{ ...THEME, defaults: {} }];
    store().editLook(theme('t1'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    const keys = () =>
      [...container.querySelectorAll('.vs-look-var')].map((el) =>
        [...el.classList]
          .filter((c) => c.startsWith('vs-look-var-'))
          .pop()!
          .slice('vs-look-var-'.length)
      );
    expect(keys()).toEqual([
      'backdrop',
      'surface',
      'row',
      'frame',
      'frame-text',
      'line',
      'text',
      'muted',
      'accent',
      'radius',
      'title',
    ]);
    const more = container.querySelector('.vs-theme-more-slots')!;
    expect(more.textContent).toContain('6 more standard colours');
    await userEvent.setup().click(more);
    expect(keys()).toHaveLength(17);
    expect(keys().slice(9, 15)).toEqual([
      'accent-text',
      'accent-2',
      'accent-2-text',
      'accent-3',
      'accent-3-text',
      'track',
    ]);
  });

  it('colours of the theme sit apart, with Edit › on the default set', async () => {
    store().editLook(theme('t1'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    expect(
      container.querySelector('.vs-theme-colours-fold')!.textContent
    ).toContain('Colours of this theme');
    // Defaults groups are folded, with their counts.
    const layers = container.querySelector('.vs-theme-defaults-layers')!;
    expect(layers.getAttribute('aria-expanded')).toBe('false');
    expect(layers.textContent).toContain('Layers(3)');
    expect(container.querySelector('.vs-theme-default-frame')).toBeNull();
    await userEvent
      .setup()
      .click(container.querySelector('.vs-theme-colours-edit')!);
    expect(store().lookEditing?.trail).toEqual([theme('t1'), look('fern')]);
  });

  it('the theme editor links to "How restyling works" in the help (decision 52)', async () => {
    const { useHelpStore } = await import('../src/help/helpStore');
    store().editLook(theme('t1'));
    const { container } = renderWithProviders(<LookEditorPanel />);
    const link = container.querySelector('.vs-theme-restyling-help')!;
    expect(link.textContent).toContain('How restyling works');
    fireEvent.click(link);
    expect(useHelpStore.getState()).toMatchObject({
      open: true,
      topic: 'looks',
      anchor: 'restyling',
    });
  });
});
