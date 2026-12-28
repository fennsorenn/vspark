/**
 * Deleting a compose scene from the tree uses the app's danger dialog (not the
 * browser's confirm) and names how many layers go with it (U105).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, userEvent, waitFor } from './helpers/render';
import { seedEditor } from './helpers/mesh';

const confirmMock = vi.hoisted(() => vi.fn());
const deleteMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => confirmMock,
  useChoose: () => vi.fn().mockResolvedValue(null),
  usePrompt: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));
vi.mock('../src/mesh/layerWrites', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/layerWrites')>()),
  commitLayerDelete: deleteMock,
}));

const { ComposeTree } = await import('../src/components/editor/ComposeTree');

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

describe('compose scene delete (U105)', () => {
  beforeEach(() => {
    confirmMock.mockReset();
    deleteMock.mockClear();
    seedEditor({
      projectId: 'p1',
      composeLayers: [
        layer('cs', null, {
          name: 'Overlay',
          kind: 'compose_scene',
          rootComposeSceneId: 'cs',
        }),
        layer('a', null),
        layer('b', 'a'),
      ],
    });
  });

  it('asks with the danger dialog, naming the layer count', async () => {
    const native = vi.spyOn(window, 'confirm');
    confirmMock.mockResolvedValue(false);
    const { container } = renderWithProviders(<ComposeTree />);
    const more = await waitFor(() => {
      const el = container.querySelector('.vs-compose-scene-more');
      expect(el).toBeTruthy();
      return el!;
    });
    // Delete scene sits in the row's ⋯ menu (TREE-16), not on the row.
    expect(container.querySelector('.vs-compose-scene-delete')).toBeNull();
    const user = userEvent.setup();
    const openDelete = async () => {
      await user.click(more);
      await user.click(document.querySelector('.vs-compose-scene-delete')!);
    };
    await openDelete();
    expect(native).not.toHaveBeenCalled();
    expect(confirmMock.mock.calls[0][0]).toMatchObject({
      danger: true,
      message:
        'Delete compose scene “Overlay” and its 2 layers? Undo brings them back.',
    });
    expect(deleteMock).not.toHaveBeenCalled();

    confirmMock.mockResolvedValue(true);
    await openDelete();
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('cs'));
  });
});
