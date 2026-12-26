/** NumInput / SliderInput keyboard: Escape reverts the draft, the slider
 *  readout edits on a single click (U57). */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';
import { renderWithProviders, screen, userEvent } from './helpers/render';
import { NumInput, SliderInput } from '../src/components/editor/numericInputs';

afterEach(() => cleanup());

describe('NumInput Escape', () => {
  it('puts the old value back and commits nothing', async () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    renderWithProviders(
      <NumInput
        value={2}
        precision={1}
        onChange={onChange}
        onCommit={onCommit}
      />
    );
    const input = screen.getByRole('textbox') as HTMLInputElement;
    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, '7');
    expect(onChange).toHaveBeenLastCalledWith(7);
    const ev = fireEvent.keyDown(input, { key: 'Escape' });
    // Handled: Escape doesn't also close the window around the field.
    expect(ev).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('2.0');
  });

  it('leaves Escape alone when nothing was typed', async () => {
    renderWithProviders(<NumInput value={2} precision={1} />);
    const input = screen.getByRole('textbox');
    await userEvent.click(input);
    expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(true);
  });

  it('Enter still commits', async () => {
    const onCommit = vi.fn();
    renderWithProviders(<NumInput value={2} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, '5{Enter}');
    expect(onCommit).toHaveBeenCalledWith(5);
  });
});

describe('SliderInput readout', () => {
  it('a single click opens the editor; Escape cancels it', async () => {
    const onCommit = vi.fn();
    renderWithProviders(
      <SliderInput
        value={1}
        min={0}
        max={10}
        precision={1}
        onCommit={onCommit}
      />
    );
    await userEvent.click(screen.getByText('1.0'));
    const editor = screen.getByRole('textbox') as HTMLInputElement;
    await userEvent.clear(editor);
    await userEvent.type(editor, '4{Escape}');
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();

    await userEvent.click(screen.getByText('1.0'));
    const again = screen.getByRole('textbox');
    await userEvent.clear(again);
    await userEvent.type(again, '4{Enter}');
    expect(onCommit).toHaveBeenCalledWith(4);
  });
});
