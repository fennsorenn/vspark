/**
 * The compose layer menu (B10, COMP-8…11): one builder for the tree row and
 * the preview canvas, Lock / Lock 3D / Hide (also for several layers),
 * Rename… in the tree row (also F2's target), Bring to front / Send to back
 * with Ctrl+] / Ctrl+[ matched by the physical key, and the canvas menu
 * rendered outside the zoomed stage.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, renderWithProviders } from './helpers/render';
import { docsOf, seedEditor } from './helpers/mesh';
import { useSelectionStore } from '../src/store/selectionStore';
import { useComposeViewStore } from '../src/store/composeViewStore';
import { resetFoldsForTests } from '../src/lib/folds';
import { useRenameStore } from '../src/store/renameStore';
import {
  composeStageScale,
  composeViewportRect,
} from '../src/components/editor/composeHitTest';
import { parentIdOf } from '../src/mesh/tree';

vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => vi.fn().mockResolvedValue(false),
  useChoose: () => vi.fn().mockResolvedValue(null),
  usePrompt: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('react-router-dom', async (orig) => ({
  ...(await orig<typeof import('react-router-dom')>()),
  useParams: () => ({ projectId: 'p1' }),
}));
vi.mock('../src/help/HelpButton', () => ({
  HelpButton: () => <span data-testid="mock-help-button" />,
}));

const { ComposeTree } = await import('../src/components/editor/ComposeTree');
const { ComposeEventCapture } =
  await import('../src/components/editor/ComposeEventCapture');
const { restackKey } = await import('../src/components/editor/composeKeys');
const { restackLayer } = await import('../src/components/editor/composeOrder');
const { startLayerRename } =
  await import('../src/components/editor/composeLayerMenu');

type Layer = {
  id: string;
  name: string;
  orderKey: string;
  visible: boolean;
  config: Record<string, unknown>;
};

const layer = (id: string, parentId: string | null, extra = {}) => ({
  id,
  projectId: 'p1',
  rootComposeSceneId: 'cs',
  parentId,
  name: id,
  kind: 'text',
  assetId: null,
  config: {},
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  orderKey: 'a0',
  visible: true,
  ...extra,
});

function seed(layers: Record<string, unknown>[]) {
  seedEditor({
    projectId: 'p1',
    composeLayers: [
      layer('cs', null, {
        name: 'Overlay',
        kind: 'compose_scene',
        rootComposeSceneId: 'cs',
        width: 1920,
        height: 1080,
      }),
      ...layers,
    ],
  });
  useComposeViewStore.setState({ activeComposeSceneId: 'cs' });
  useSelectionStore.getState().clearSelection('compose_layer');
}

const doc = (id: string) =>
  docsOf<Layer>('compose_layer').find((l) => l.id === id)!;
const rowOf = (c: HTMLElement, id: string) =>
  c.querySelector<HTMLElement>(`.vs-layer-row[data-attach-id="${id}"]`)!;
/** The menu's labels, without the key hints and submenu arrows. */
const menuLabels = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map((el) => {
    const c = el.cloneNode(true) as HTMLElement;
    c.querySelectorAll('[aria-hidden]').forEach((h) => h.remove());
    return c.textContent?.replace(/▶$/, '');
  });
const click = (selector: string) => {
  const el = document.querySelector<HTMLElement>(selector);
  expect(el).toBeTruthy();
  fireEvent.click(el!);
};

describe('compose layer menu (B10)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFoldsForTests();
    useRenameStore.getState().stop();
  });

  it('carries rename, order and lock / hide entries on a layer row', () => {
    seed([
      layer('front', null, { orderKey: 'a2' }),
      layer('back', null, { orderKey: 'a1' }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.contextMenu(rowOf(container, 'back'));
    const labels = menuLabels();
    for (const l of [
      'Rename…',
      'Copy layer',
      'Duplicate layer',
      'Bring to front',
      'Send to back',
      'Lock',
      'Hide',
      'Delete',
    ])
      expect(labels).toContain(l);
    // Lock 3D is for camera views only.
    expect(document.querySelector('.vs-layer-menu-lock3d')).toBeNull();
    // Already at the back: Send to back is off.
    expect(
      document
        .querySelector('.vs-layer-menu-back')!
        .getAttribute('aria-disabled')
    ).toBe('true');

    click('.vs-layer-menu-lock');
    expect(doc('back').config.locked).toBe(true);
    fireEvent.contextMenu(rowOf(container, 'back'));
    click('.vs-layer-menu-hide');
    expect(doc('back').visible).toBe(false);
    // The labels follow the state.
    fireEvent.contextMenu(rowOf(container, 'back'));
    expect(menuLabels()).toEqual(expect.arrayContaining(['Unlock', 'Show']));
  });

  it('brings a layer to the front of its level', () => {
    seed([
      layer('a', null, { orderKey: 'a3' }),
      layer('b', null, { orderKey: 'a2' }),
      layer('c', null, { orderKey: 'a1' }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.contextMenu(rowOf(container, 'c'));
    click('.vs-layer-menu-front');
    expect(doc('c').orderKey > doc('a').orderKey).toBe(true);
    expect(restackLayer('c', 'front')).toBe(false); // there already
    expect(restackLayer('c', 'back')).toBe(true);
    expect(doc('c').orderKey < doc('b').orderKey).toBe(true);
  });

  it('locks and hides every selected layer from the multi menu', () => {
    seed([
      layer('cam', null, { orderKey: 'a3', kind: 'camera_view' }),
      layer('t1', null, { orderKey: 'a2', config: { locked: true } }),
      layer('t2', null, { orderKey: 'a1' }),
    ]);
    useSelectionStore
      .getState()
      .setSelection('compose_layer', ['cam', 't1', 't2']);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.contextMenu(rowOf(container, 't2'));
    expect(menuLabels()).toEqual(
      expect.arrayContaining(['Copy 3 layers', 'Arrange', 'Lock', 'Lock 3D'])
    );
    // Not all locked: Lock locks every one.
    click('.vs-layer-menu-lock');
    for (const id of ['cam', 't1', 't2'])
      expect(doc(id).config.locked).toBe(true);
    fireEvent.contextMenu(rowOf(container, 't2'));
    click('.vs-layer-menu-lock3d');
    expect(doc('cam').config.locked3d).toBe(true);
    expect(doc('t1').config.locked3d).toBeUndefined();
    fireEvent.contextMenu(rowOf(container, 't2'));
    click('.vs-layer-menu-hide');
    for (const id of ['cam', 't1', 't2']) expect(doc(id).visible).toBe(false);
  });

  it('renames in the row, unfolding the group around it', () => {
    seed([
      layer('grp', null, { kind: 'group', name: 'Group' }),
      layer('child', 'grp', { name: 'Old name' }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.click(
      rowOf(container, 'grp').querySelector('.vs-layer-collapse')!
    );
    expect(rowOf(container, 'child')).toBeNull();

    useSelectionStore.getState().selectComposeLayer('child');
    act(() => startLayerRename('child'));
    const input = container.querySelector<HTMLInputElement>(
      '.vs-layer-name-input'
    )!;
    expect(input).toBeTruthy();
    expect(input.value).toBe('Old name');
    fireEvent.change(input, { target: { value: 'New name' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(doc('child').name).toBe('New name');
    expect(container.querySelector('.vs-layer-name-input')).toBeNull();
  });

  it('a click on the selected layer’s name renames it, on another selects', () => {
    seed([
      layer('a', null, { orderKey: 'a2', name: 'Alpha' }),
      layer('b', null, { orderKey: 'a1', name: 'Bravo' }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    const nameIn = (id: string) =>
      rowOf(container, id).querySelector('.vs-layer-name-label')!;
    fireEvent.click(nameIn('a'), { detail: 1 });
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('a');
    expect(container.querySelector('.vs-layer-name-input')).toBeNull();
    fireEvent.click(nameIn('a'), { detail: 1 });
    expect(
      container.querySelector<HTMLInputElement>('.vs-layer-name-input')?.value
    ).toBe('Alpha');
  });

  it('starts the rename from the menu entry', () => {
    seed([layer('t', null, { name: 'Title' })]);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.contextMenu(rowOf(container, 't'));
    click('.vs-layer-menu-rename');
    expect(
      container.querySelector<HTMLInputElement>('.vs-layer-name-input')?.value
    ).toBe('Title');
  });

  it('groups the selection from the menu, and ungroups a group (B24)', () => {
    seed([
      layer('a', null, { orderKey: 'a2', x: 300, y: 200 }),
      layer('b', null, { orderKey: 'a1', x: 100, y: 100 }),
    ]);
    useSelectionStore.getState().setSelection('compose_layer', ['a', 'b']);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.contextMenu(rowOf(container, 'a'));
    expect(menuLabels()).toContain('Group selection');
    click('.vs-layer-menu-group');
    const group = docsOf<Layer & { kind: string }>('compose_layer').find(
      (l) => l.kind === 'group'
    )!;
    expect(group).toBeTruthy();
    expect(parentIdOf(doc('a'))).toBe(group.id);
    expect(parentIdOf(doc('b'))).toBe(group.id);

    fireEvent.contextMenu(rowOf(container, group.id));
    click('.vs-layer-menu-ungroup');
    expect(
      docsOf<{ kind: string }>('compose_layer').some((l) => l.kind === 'group')
    ).toBe(false);
    expect(doc('a')).toMatchObject({ x: 300, y: 200 });
    expect(parentIdOf(doc('a'))).toBe('cs');
  });

  it('disables Group with a hint for layers in different parents (B24)', () => {
    seed([
      layer('grp', null, { kind: 'group', orderKey: 'a2' }),
      layer('in', 'grp'),
      layer('out', null, { orderKey: 'a1' }),
    ]);
    useSelectionStore.getState().setSelection('compose_layer', ['in', 'out']);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.contextMenu(rowOf(container, 'out'));
    const item = document.querySelector('.vs-layer-menu-group')!;
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(item.getAttribute('title')).toMatch(/same parent/);
    // A group among the selection offers Ungroup too.
    expect(document.querySelector('.vs-layer-menu-ungroup')).toBeNull();
  });
});

describe('compose canvas menu (B10)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFoldsForTests();
    composeViewportRect.current = () =>
      ({ left: 0, top: 0, width: 1920, height: 1080 }) as DOMRect;
    composeStageScale.current = () => 1;
  });

  function renderCapture() {
    const ref = { current: null as HTMLDivElement | null };
    const utils = renderWithProviders(
      <div
        className="stage"
        style={{ transform: 'scale(0.5)' }}
        ref={(el) => {
          ref.current = el;
        }}
      >
        <ComposeEventCapture viewportRef={ref as never} />
      </div>
    );
    const capture = utils.container.querySelector<HTMLElement>('.stage > div')!;
    return { ...utils, capture };
  }

  it('opens the topmost layer’s menu outside the scaled stage', () => {
    seed([
      layer('top', null, { orderKey: 'a2' }),
      layer('under', null, { orderKey: 'a1' }),
    ]);
    const { capture, container } = renderCapture();
    const ev = fireEvent.contextMenu(capture, { clientX: 50, clientY: 50 });
    expect(ev).toBe(false); // the browser's menu is suppressed
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('top');
    expect(menuLabels()).toEqual(
      expect.arrayContaining(['Rename…', 'Copy layer', 'Bring to front'])
    );
    // Portalled to <body>, not inside the transformed stage.
    const menu = document.querySelector('[role="menu"]')!;
    expect(container.querySelector('.stage')!.contains(menu)).toBe(false);
  });

  it('skips locked layers, and only suppresses the menu over empty stage', () => {
    seed([
      layer('locked', null, { orderKey: 'a2', config: { locked: true } }),
      layer('under', null, { orderKey: 'a1' }),
    ]);
    const { capture } = renderCapture();
    fireEvent.contextMenu(capture, { clientX: 50, clientY: 50 });
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('under');
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });

    useSelectionStore.getState().selectComposeLayer(null);
    const ev = fireEvent.contextMenu(capture, { clientX: 1500, clientY: 900 });
    expect(ev).toBe(false);
    expect(useSelectionStore.getState().selectedComposeLayerId).toBeNull();
  });

  it('opens the selection’s menu over a selected layer', () => {
    seed([
      layer('a', null, { orderKey: 'a2', x: 500 }),
      layer('b', null, { orderKey: 'a1' }),
    ]);
    useSelectionStore.getState().setSelection('compose_layer', ['a', 'b']);
    const { capture } = renderCapture();
    fireEvent.contextMenu(capture, { clientX: 50, clientY: 50 });
    expect(menuLabels()).toEqual(
      expect.arrayContaining(['Copy 2 layers', 'Arrange', 'Delete 2 layers'])
    );
    expect(useSelectionStore.getState().selections.compose_layer?.ids).toEqual([
      'a',
      'b',
    ]);
  });

  it('restacks the selected layer with Ctrl(+Shift)+arrow keys', () => {
    seed([
      layer('a', null, { orderKey: 'a3' }),
      layer('b', null, { orderKey: 'a2' }),
      layer('c', null, { orderKey: 'a1' }),
    ]);
    useSelectionStore.getState().selectComposeLayer('c');
    renderCapture();
    const press = (key: string, shiftKey = false) =>
      fireEvent.keyDown(window, { key, code: key, ctrlKey: true, shiftKey });
    // Ctrl+↑: one step forward (past b, still behind a).
    press('ArrowUp');
    expect(doc('c').orderKey > doc('b').orderKey).toBe(true);
    expect(doc('c').orderKey < doc('a').orderKey).toBe(true);
    // Ctrl+Shift+↑: all the way to the front.
    press('ArrowUp', true);
    expect(doc('c').orderKey > doc('a').orderKey).toBe(true);
    // Ctrl+↓: one step back (behind a, in front of b).
    press('ArrowDown');
    expect(doc('c').orderKey < doc('a').orderKey).toBe(true);
    expect(doc('c').orderKey > doc('b').orderKey).toBe(true);
    // Ctrl+Shift+↓: all the way to the back. The layer did not move (no
    // nudge): plain arrows nudge, Ctrl+arrows restack.
    press('ArrowDown', true);
    expect(doc('c').orderKey < doc('b').orderKey).toBe(true);
    expect(doc('c').y).toBe(0);
  });

  it('moves a layer one step from the menu', () => {
    seed([
      layer('a', null, { orderKey: 'a3' }),
      layer('b', null, { orderKey: 'a2' }),
      layer('c', null, { orderKey: 'a1' }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    fireEvent.contextMenu(rowOf(container, 'c'));
    click('.vs-layer-menu-forward');
    expect(doc('c').orderKey > doc('b').orderKey).toBe(true);
    expect(doc('c').orderKey < doc('a').orderKey).toBe(true);
    fireEvent.contextMenu(rowOf(container, 'c'));
    click('.vs-layer-menu-backward');
    expect(doc('c').orderKey < doc('b').orderKey).toBe(true);
  });

  it('groups with Ctrl+G and ungroups with Ctrl+Shift+G (B24)', () => {
    seed([
      layer('a', null, { orderKey: 'a2' }),
      layer('b', null, { orderKey: 'a1' }),
    ]);
    useSelectionStore.getState().setSelection('compose_layer', ['a', 'b']);
    renderCapture();
    const ev = fireEvent.keyDown(window, {
      key: 'g',
      code: 'KeyG',
      ctrlKey: true,
    });
    expect(ev).toBe(false); // no browser "find next"
    const groupId = useSelectionStore.getState().selectedComposeLayerId!;
    expect(parentIdOf(doc('a'))).toBe(groupId);
    fireEvent.keyDown(window, {
      key: 'G',
      code: 'KeyG',
      ctrlKey: true,
      shiftKey: true,
    });
    expect(parentIdOf(doc('a'))).toBe('cs');
    expect(docsOf('compose_layer').some((l) => l.id === groupId)).toBe(false);
  });

  it('maps Ctrl/⌘ (+Shift) + ↑ / ↓ to the restack targets', () => {
    const k = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);
    expect(restackKey(k({ key: 'ArrowUp', ctrlKey: true }))).toBe('forward');
    expect(restackKey(k({ key: 'ArrowDown', metaKey: true }))).toBe('backward');
    expect(
      restackKey(k({ key: 'ArrowUp', ctrlKey: true, shiftKey: true }))
    ).toBe('front');
    expect(
      restackKey(k({ key: 'ArrowDown', ctrlKey: true, shiftKey: true }))
    ).toBe('back');
    // Plain arrows nudge; Alt combinations are left alone.
    expect(restackKey(k({ key: 'ArrowUp' }))).toBeNull();
    expect(
      restackKey(k({ key: 'ArrowUp', ctrlKey: true, altKey: true }))
    ).toBeNull();
    // The old bracket keys are gone.
    expect(restackKey(k({ code: 'BracketRight', ctrlKey: true }))).toBeNull();
  });
});
