/**
 * Create palette tiles (DOCK-8): help sits inside the tile next to the tile
 * button (not inside it), and a composite's tag is on its own line.
 */
import { describe, it, expect } from 'vitest';
import { CreatePalette } from '../src/components/editor/CreatePalette';
import { renderWithProviders, screen } from './helpers/render';
import { seedEditor } from './helpers/mesh';

describe('CreatePalette tiles', () => {
  it('a kind with help has its ? beside the tile button, inside the tile', () => {
    seedEditor({
      leftTab: 'scene',
      activeSceneId: 's1',
      scenes: [{ id: 's1', name: 'Main' }],
    });
    renderWithProviders(<CreatePalette />);
    // The tile button's name is the kind alone (no help text inside it).
    const avatar = screen.getByRole('button', { name: 'Avatar' });
    const card = avatar.parentElement!;
    const help = Array.from(card.querySelectorAll('button')).filter(
      (b) => b !== avatar
    );
    expect(help).toHaveLength(1);
    expect(avatar.contains(help[0]!)).toBe(false);
    // Kinds without a help section get no ? (D79).
    const group = screen.getByRole('button', { name: 'Group' });
    expect(group.parentElement!.querySelectorAll('button')).toHaveLength(1);
  });

  it("a composite's tag sits on its own line under the label", () => {
    seedEditor({
      leftTab: 'scene',
      activeSceneId: 's1',
      scenes: [{ id: 's1', name: 'Main' }],
    });
    const { container } = renderWithProviders(<CreatePalette />);
    const tile = container.querySelector('.vs-palette-composite')!;
    const tag = Array.from(tile.querySelectorAll('span')).find(
      (s) => s.textContent?.toLowerCase() === 'composite'
    )!;
    expect(tag).toBeTruthy();
    // Stacked in a column with the label, not pushed to the row's end.
    expect((tag.parentElement as HTMLElement).style.flexDirection).toBe(
      'column'
    );
    expect(tag.style.marginLeft).toBe('');
  });
});
