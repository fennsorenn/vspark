/** Picking a look by preview tiles (user decision 2026-12-22): the button
 *  shows the current choice; the window lists special choices first, then
 *  the looks by theme, filters by search, picks and closes, closes on Esc. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from './helpers/render';

vi.mock('../src/components/looks/LookCard', () => ({
  CARD_W: 168,
  LookPreview: ({ look }: { look: { id: string } }) => (
    <div data-testid={`preview-${look.id}`} />
  ),
}));

const { LookChooser } = await import('../src/components/looks/LookChooser');

const look = (id: string) =>
  ({
    id,
    themeId: 't',
    kind: 'frame',
    name: id,
    template: '',
    css: '',
    vars: {},
  }) as never;
const ITEMS = [
  { key: '__none', label: 'None' },
  { key: 'wood', label: 'Wood', look: look('wood'), group: 'Cozy' },
  { key: 'moss', label: 'Moss', look: look('moss'), group: 'Cozy' },
  { key: 'solid', label: 'Solid', look: look('solid'), group: 'Built in' },
];

describe('LookChooser', () => {
  it('shows the choice; picks from tiles; search and Esc', () => {
    const onPick = vi.fn();
    renderWithProviders(
      <LookChooser
        className="vs-test"
        title="Pick a frame"
        items={ITEMS}
        value="wood"
        onPick={onPick}
      />
    );
    const button = screen.getByRole('button', { name: 'Pick a frame' });
    expect(button.textContent).toContain('Wood');
    expect(screen.getByTestId('preview-wood')).toBeTruthy();

    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Pick a frame' });
    expect(dialog.textContent).toContain('Cozy');
    expect(dialog.textContent).toContain('Built in');
    const tiles = dialog.querySelectorAll('.vs-look-chooser-tile');
    expect([...tiles].map((t) => t.textContent)).toEqual([
      '—None',
      'Wood',
      'Moss',
      'Solid',
    ]);
    expect(tiles[1]!.getAttribute('aria-selected')).toBe('true');

    fireEvent.change(dialog.querySelector('.vs-look-chooser-search')!, {
      target: { value: 'mo' },
    });
    expect(dialog.querySelectorAll('.vs-look-chooser-tile')).toHaveLength(1);
    fireEvent.click(dialog.querySelector('.vs-look-chooser-tile')!);
    expect(onPick).toHaveBeenCalledWith('moss');
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(button);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});
