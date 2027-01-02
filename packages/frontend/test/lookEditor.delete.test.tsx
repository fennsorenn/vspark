/**
 * The look editor's "Delete look" / "Delete theme" confirm like the dock does
 * when nothing else asks (U116): no elements use the looks and the theme owns
 * no files or presets.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Look, Theme } from '@vspark/shared/looks';
import { renderWithProviders, userEvent, waitFor } from './helpers/render';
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
  vars: {},
});
const LOOKS: Look[] = ['Wood', 'Glow'].map((name) =>
  asDoc('look', {
    id: name.toLowerCase(),
    themeId: 't1',
    kind: 'frame',
    name,
    template: '',
    css: '',
    vars: {},
  })
);

const confirmMock = vi.hoisted(() => vi.fn());
const removeMock = vi.hoisted(() => vi.fn().mockResolvedValue(true));

vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => confirmMock,
  useChoose: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));
vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/looks')>()),
  useLooks: () => LOOKS,
  useThemes: () => [THEME],
}));
vi.mock('../src/mesh/lookActions', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/lookActions')>()),
  elementsUsingLooks: () => [],
  removeLooksWithUses: removeMock,
}));

const { LookEditorPanel } =
  await import('../src/components/looks/LookEditorPanel');

describe('look editor delete confirms (U116)', () => {
  beforeEach(() => {
    confirmMock.mockReset();
    removeMock.mockClear();
  });

  it('Delete look asks first; Cancel keeps it', async () => {
    confirmMock.mockResolvedValue(false);
    useLookEditStore.setState({
      lookEditing: { origin: null, trail: [{ kind: 'look', id: 'wood' }] },
    });
    const { container } = renderWithProviders(<LookEditorPanel />);
    await userEvent.setup().click(container.querySelector('.vs-look-delete')!);
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(confirmMock.mock.calls[0][0]).toMatchObject({
      danger: true,
      message: expect.stringContaining('Wood'),
    });
    expect(removeMock).not.toHaveBeenCalled();
  });

  it('Delete theme asks first, naming the theme and its looks', async () => {
    confirmMock.mockResolvedValue(true);
    useLookEditStore.setState({
      lookEditing: { origin: null, trail: [{ kind: 'theme', id: 't1' }] },
    });
    const { container } = renderWithProviders(<LookEditorPanel />);
    await userEvent.setup().click(container.querySelector('.vs-theme-delete')!);
    expect(confirmMock.mock.calls[0][0]).toMatchObject({
      danger: true,
      message: 'Delete theme “Cozy” and its 2 looks? Undo brings them back.',
    });
    await waitFor(() =>
      expect(removeMock).toHaveBeenCalledWith(
        { themeId: 't1' },
        expect.any(Function)
      )
    );
  });
});
