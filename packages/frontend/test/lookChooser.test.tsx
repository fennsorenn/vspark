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

vi.mock('../src/components/looks/SetStrip', () => ({
  SetStrip: ({ look }: { look: { id: string } }) => (
    <span data-testid={`strip-${look.id}`} />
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

  it('Enter in the search picks the first match; arrows move between tiles', () => {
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
    fireEvent.click(button);
    let dialog = screen.getByRole('dialog');
    const search = dialog.querySelector('.vs-look-chooser-search')!;
    fireEvent.change(search, { target: { value: 'o' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    // "None", "Wood", "Moss", "Solid" all contain an o: the first shown wins.
    expect(onPick).toHaveBeenLastCalledWith('__none');
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(button);
    dialog = screen.getByRole('dialog');
    const tiles = [
      ...dialog.querySelectorAll<HTMLButtonElement>('.vs-look-chooser-tile'),
    ];
    // Roving focus: only the current choice is a tab stop.
    expect(tiles.map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1]);
    fireEvent.keyDown(dialog.querySelector('.vs-look-chooser-search')!, {
      key: 'ArrowDown',
    });
    expect(document.activeElement).toBe(tiles[0]);
    fireEvent.keyDown(tiles[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tiles[1]);
    fireEvent.keyDown(tiles[1]!, { key: 'End' });
    expect(document.activeElement).toBe(tiles[3]);
  });

  it('a colour set chooser: strips, "now <set>" and an action at the end', () => {
    const onPick = vi.fn();
    const onRun = vi.fn();
    const set = (id: string) =>
      ({ ...(look(id) as object), kind: 'colours' }) as never;
    renderWithProviders(
      <LookChooser
        className="vs-test"
        title="Colour set"
        sets
        items={[
          {
            key: '__inherited',
            label: 'Inherited',
            look: set('fern'),
            note: 'now Fern',
          },
          { key: 'fern', label: 'Fern', look: set('fern'), group: 'Cozy' },
          { key: 'night', label: 'Night', look: set('night'), group: 'Cozy' },
        ]}
        actions={[
          {
            key: 'new',
            label: '+ New colour set…',
            className: 'vs-colour-set-new',
            onRun,
          },
        ]}
        value="__inherited"
        onPick={onPick}
      />
    );
    const button = screen.getByRole('button', { name: 'Colour set' });
    // The button: the strip of what Inherited resolves to, and the note.
    expect(button.textContent).toBe('Inherited now Fern');
    expect(screen.getByTestId('strip-fern')).toBeTruthy();
    expect(screen.queryByTestId('preview-fern')).toBeNull();

    fireEvent.click(button);
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('[data-testid^="strip-"]')).toHaveLength(3);
    // Search filters the choices; the action stays.
    fireEvent.change(dialog.querySelector('.vs-look-chooser-search')!, {
      target: { value: 'night' },
    });
    expect(dialog.querySelectorAll('.vs-look-chooser-tile')).toHaveLength(1);
    fireEvent.click(dialog.querySelector('.vs-colour-set-new')!);
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
