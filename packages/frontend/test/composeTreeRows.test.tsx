/**
 * Compose tree rows (B8, TREE-12…17): hover-revealed lock / eye / trash with
 * idle marks, the kind line, folding groups, clips and logic as links, the
 * scene ⋯ menu and the header's ?.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  i18n,
  renderWithProviders,
  waitFor,
} from './helpers/render';
import { docsOf, seedEditor, testPeer } from './helpers/mesh';
import { useSelectionStore } from '../src/store/selectionStore';
import { resetFoldsForTests } from '../src/lib/folds';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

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
const { ComposeLayerProperties } =
  await import('../src/components/editor/ComposeLayerProperties');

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
  width: 10,
  height: 10,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  orderKey: 'a0',
  visible: true,
  ...extra,
});

const SEED = { v: { t: 1, c: 0, n: 'seed' } };

function seed(layers: Record<string, unknown>[]) {
  seedEditor({
    projectId: 'p1',
    composeLayers: [
      layer('cs', null, {
        name: 'Overlay',
        kind: 'compose_scene',
        rootComposeSceneId: 'cs',
      }),
      ...layers,
    ],
  });
}

const rowOf = (c: HTMLElement, id: string) =>
  c.querySelector<HTMLElement>(`.vs-layer-row[data-attach-id="${id}"]`)!;

describe('compose tree rows (B8)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetFoldsForTests();
  });

  it('reveals lock, eye and trash by CSS, keeping idle marks', () => {
    seed([
      layer('plain', null, { orderKey: 'a3' }),
      layer('locked', null, { orderKey: 'a2', config: { locked: true } }),
      layer('hidden', null, { orderKey: 'a1', visible: false }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    const plain = rowOf(container, 'plain');
    expect(plain.classList.contains('sg-row')).toBe(true);
    for (const cls of ['vs-layer-lock', 'vs-layer-visibility']) {
      const b = plain.querySelector(`.${cls}`)!;
      expect(b.classList.contains('sg-reveal')).toBe(true);
      expect(b.classList.contains('sg-on')).toBe(false);
    }
    // Only lock, eye and ⋯ float; delete is in the menu ⋯ opens.
    expect(
      [...plain.querySelectorAll('.sg-actions button')].map(
        (b) => b.classList[0]
      )
    ).toEqual(['vs-layer-lock', 'vs-layer-visibility', 'vs-layer-more']);
    expect(plain.querySelector('.vs-layer-delete')).toBeNull();
    fireEvent.click(plain.querySelector('.vs-layer-more')!);
    expect(document.querySelector('.vs-layer-menu-delete')).toBeTruthy();

    // A locked layer keeps a grey lock in view; a hidden one its red eye.
    const lock = rowOf(container, 'locked').querySelector('.vs-layer-lock')!;
    expect(lock.classList.contains('sg-on')).toBe(true);
    expect(lock.classList.contains('cl-locked')).toBe(true);
    const eye = rowOf(container, 'hidden').querySelector(
      '.vs-layer-visibility'
    )!;
    expect(eye.classList.contains('sg-on')).toBe(true);
    expect(eye.classList.contains('cl-hidden')).toBe(true);
  });

  it('keeps the camera view 3D lock always visible', () => {
    seed([layer('cam', null, { kind: 'camera_view' })]);
    const { container } = renderWithProviders(<ComposeTree />);
    const lock3d = rowOf(container, 'cam').querySelector('.vs-layer-lock3d')!;
    expect(lock3d.classList.contains('sg-reveal')).toBe(false);
    expect(lock3d.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(lock3d);
    expect(
      docsOf<{ id: string; config: Record<string, unknown> }>(
        'compose_layer'
      ).find((l) => l.id === 'cam')?.config.locked3d
    ).toBe(true);
  });

  it('shows the kind on a second line, with the child count', () => {
    seed([
      layer('grp', null, { kind: 'group', name: 'Overlay group' }),
      layer('a', 'grp', { orderKey: 'a1' }),
      layer('b', 'grp', { orderKey: 'a2', kind: 'image' }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    const kindOf = (id: string) =>
      rowOf(container, id).querySelector('.cl-kind-line')!.textContent;
    expect(kindOf('grp')).toBe('Group · 2 layers');
    expect(kindOf('a')).toBe('Text');
    expect(kindOf('b')).toBe('Image');
    expect(
      rowOf(container, 'grp').querySelector('.vs-layer-name-label')!.textContent
    ).toBe('Overlay group');
  });

  it('folds a group, leaving its children out of Ctrl+A', () => {
    seed([
      layer('grp', null, { kind: 'group', orderKey: 'a2' }),
      layer('child', 'grp'),
      layer('solo', null, { orderKey: 'a1' }),
    ]);
    const { container } = renderWithProviders(<ComposeTree />);
    expect(rowOf(container, 'child')).toBeTruthy();
    // A layer without children has no fold arrow to use.
    expect(
      rowOf(container, 'solo')
        .querySelector('.vs-layer-collapse')!
        .getAttribute('tabindex')
    ).toBe('-1');

    const fold = rowOf(container, 'grp').querySelector('.vs-layer-collapse')!;
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fold);
    expect(rowOf(container, 'child')).toBeNull();
    expect(fold.getAttribute('aria-expanded')).toBe('false');

    // Ctrl+A selects the rows the tree shows.
    fireEvent.keyDown(rowOf(container, 'grp'), { key: 'a', ctrlKey: true });
    expect(useSelectionStore.getState().selections.compose_layer?.ids).toEqual([
      'grp',
      'solo',
    ]);

    // Unfolding brings the child back.
    fireEvent.click(fold);
    expect(rowOf(container, 'child')).toBeTruthy();
  });

  it('remembers a fold across renders', () => {
    seed([layer('grp', null, { kind: 'group' }), layer('child', 'grp')]);
    const first = renderWithProviders(<ComposeTree />);
    fireEvent.click(
      rowOf(first.container, 'grp').querySelector('.vs-layer-collapse')!
    );
    first.unmount();
    const { container } = renderWithProviders(<ComposeTree />);
    expect(rowOf(container, 'child')).toBeNull();
  });

  it('links clips and logic on the selected row, not inline sections', async () => {
    seed([layer('t', null)]);
    loadDoc(
      typedCollection<{ id: string }>(testPeer(), 'track_clip'),
      {
        id: 'c1',
        name: 'Fly',
        ownerLayerId: 't',
        duration: 1,
        mode: 'override',
        lanes: {},
      } as { id: string },
      SEED
    );
    useSelectionStore.getState().selectComposeLayer('t');
    const { container } = renderWithProviders(<ComposeTree />);
    const row = rowOf(container, 't');
    const clips = await waitFor(() => {
      const el = row.querySelector('.vs-layer-clips-link');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(clips.textContent).toBe('1 clip');
    expect(row.querySelector('.vs-layer-logic-link')!.textContent).toBe(
      'no logic'
    );
    // The links sit on their own wrapping line, not in the kind line that
    // ellipsizes (it would clip them in the 240px dock).
    expect(row.querySelector('.cl-kind-line .cl-link')).toBeNull();
    expect(row.querySelector('.cl-links-line .vs-layer-clips-link')).toBe(
      clips
    );
    // The full sections no longer open under the row.
    expect(container.querySelector('.vs-clip-add')).toBeNull();

    // A click scrolls Properties to the section.
    const target = document.createElement('div');
    target.className = 'compose-layer-clips';
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    document.body.appendChild(target);
    fireEvent.click(clips);
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    target.remove();
  });

  it('marks every row with clips or logic by an icon that opens them', async () => {
    seed([layer('t', null), layer('u', null), layer('plain', null)]);
    loadDoc(
      typedCollection<{ id: string }>(testPeer(), 'track_clip'),
      {
        id: 'c1',
        name: 'Fly',
        ownerLayerId: 't',
        duration: 1,
        mode: 'override',
        lanes: {},
      } as { id: string },
      SEED
    );
    for (const id of ['g1', 'g2'])
      loadDoc(
        typedCollection<{ id: string }>(testPeer(), 'logic'),
        {
          id,
          ownerKind: 'compose_layer',
          ownerId: 'u',
          name: id,
          enabled: true,
          descriptor: {
            id,
            label: id,
            readonly: false,
            nodes: {},
            edges: {},
          },
        } as { id: string },
        SEED
      );
    useSelectionStore.getState().selectComposeLayer(null);
    useSelectionStore.getState().clearSelection('compose_layer');
    const { container } = renderWithProviders(<ComposeTree />);
    // Not selected, and marked.
    const clipBadge = await waitFor(() => {
      const el = rowOf(container, 't').querySelector('.vs-row-clips-badge');
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    expect(clipBadge.title).toBe('1 clip');
    expect(
      rowOf(container, 't').querySelector('.vs-row-logic-badge')
    ).toBeNull();
    expect(
      (
        rowOf(container, 'u').querySelector(
          '.vs-row-logic-badge'
        ) as HTMLElement
      ).title
    ).toBe('2 logic graphs');
    expect(rowOf(container, 'plain').querySelector('.sg-badges')).toBeNull();

    // A click selects the row and scrolls Properties to the section.
    const target = document.createElement('div');
    target.className = 'compose-layer-logic';
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    document.body.appendChild(target);
    fireEvent.click(
      rowOf(container, 'u').querySelector('.vs-row-logic-badge')!
    );
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('u');
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    target.remove();
    // Selected, the row spells the counts out instead of the icons.
    expect(rowOf(container, 'u').querySelector('.sg-badges')).toBeNull();
    expect(
      rowOf(container, 'u').querySelector('.vs-layer-logic-link')!.textContent
    ).toBe('2 logic graphs');
  });

  it('puts Delete scene in the scene ⋯ and the viewer link as an icon', () => {
    seed([]);
    const { container } = renderWithProviders(<ComposeTree />);
    const sceneRow = container.querySelector('.vs-compose-scene-row')!;
    expect(sceneRow.querySelector('.vs-compose-scene-delete')).toBeNull();
    const viewer = sceneRow.querySelector('a[href*="/compose/cs"]')!;
    expect(viewer.textContent).toBe('');
    expect(viewer.querySelector('svg')).toBeTruthy();
    fireEvent.click(sceneRow.querySelector('.vs-compose-scene-more')!);
    expect(
      document.querySelector('.vs-compose-scene-delete')?.textContent
    ).toBe('Delete scene');
  });

  it('puts the ? straight after the header title', () => {
    seed([]);
    const { getByText } = renderWithProviders(<ComposeTree />);
    const title = getByText('Compose Scenes', { exact: true });
    expect(
      title.nextElementSibling?.matches('[data-testid="mock-help-button"]')
    ).toBe(true);
  });
});

describe('compose layer properties (B8)', () => {
  it('names the kind under the name and hosts clips and logic', () => {
    seed([layer('cam', null, { kind: 'camera_view' })]);
    const cam = docsOf<ReturnType<typeof layer>>('compose_layer').find(
      (l) => l.id === 'cam'
    )!;
    const { container, getByText } = renderWithProviders(
      <ComposeLayerProperties layer={cam as never} />
    );
    expect(getByText('Camera View · None')).toBeTruthy();
    expect(
      container.querySelector('.compose-layer-clips .vs-clip-add')
    ).toBeTruthy();
    expect(
      container.querySelector('.compose-layer-logic')!.textContent
    ).toContain(i18n.t('signalGraph:logic.addButton'));
  });

  it('leaves clips and logic out of the multi-selection panel', () => {
    seed([layer('t', null)]);
    const t = docsOf<ReturnType<typeof layer>>('compose_layer').find(
      (l) => l.id === 't'
    )!;
    const { container } = renderWithProviders(
      <ComposeLayerProperties layer={t as never} multi />
    );
    expect(container.querySelector('.compose-layer-clips')).toBeNull();
  });
});
