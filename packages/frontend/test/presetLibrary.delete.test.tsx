/**
 * PresetLibrary — the project preset card's Delete button asks first (U134),
 * like the card menu and the Delete key: project presets can't be undone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithProviders, userEvent, waitFor } from './helpers/render';
import { useCatalogStore } from '../src/store/catalogStore';
import { seedEditor } from './helpers/mesh';

const confirmMock = vi.hoisted(() => vi.fn());
const deletePresetMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => confirmMock,
  useChoose: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));
vi.mock('../src/api/client', async (orig) => ({
  ...(await orig<typeof import('../src/api/client')>()),
  getBuiltinPresets: vi.fn().mockResolvedValue([]),
  getPresets: vi.fn().mockResolvedValue([]),
  deletePreset: deletePresetMock,
}));

import { PresetLibrary } from '../src/components/editor/PresetLibrary';

const PRESET = {
  id: 'p1',
  projectId: 'proj-1',
  name: 'My Avatar Setup',
  description: '',
  rootKind: 'scene_node' as const,
  thumbnailPath: null,
  createdAt: '',
  updatedAt: '',
};

describe('PresetLibrary card Delete (U134)', () => {
  beforeEach(() => {
    confirmMock.mockReset();
    deletePresetMock.mockClear();
    seedEditor({ projectId: 'proj-1' });
    useCatalogStore.setState({ presets: [PRESET] });
  });

  it('does not delete when the confirm is cancelled', async () => {
    confirmMock.mockResolvedValue(false);
    const { container } = renderWithProviders(<PresetLibrary />);
    const del = container.querySelector<HTMLButtonElement>('.vs-preset-delete');
    expect(del?.textContent).toBe('Delete');
    await userEvent.setup().click(del!);
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(confirmMock.mock.calls[0][0]).toMatchObject({
      danger: true,
      message: expect.stringContaining('My Avatar Setup'),
    });
    expect(deletePresetMock).not.toHaveBeenCalled();
  });

  it('deletes after the confirm', async () => {
    confirmMock.mockResolvedValue(true);
    const { container } = renderWithProviders(<PresetLibrary />);
    await userEvent
      .setup()
      .click(container.querySelector('.vs-preset-delete')!);
    await waitFor(() => expect(deletePresetMock).toHaveBeenCalledWith('p1'));
  });
});
