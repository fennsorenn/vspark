/**
 * The mouse wheel changes a number field only while the field has focus;
 * over an unfocused field the wheel is left alone so the panel scrolls.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { NumInput } from '../src/components/editor/numericInputs';

describe('NumInput wheel', () => {
  it('ignores the wheel while unfocused, steps it when focused', () => {
    const onChange = vi.fn();
    const { container } = render(
      <NumInput value={1} step={1} onChange={onChange} />
    );
    const input = container.querySelector('input')!;
    const wrapper = input.parentElement!;

    const unfocused = new WheelEvent('wheel', {
      deltaY: -100,
      bubbles: true,
      cancelable: true,
    });
    wrapper.dispatchEvent(unfocused);
    expect(onChange).not.toHaveBeenCalled();
    expect(unfocused.defaultPrevented).toBe(false);

    input.focus();
    const focused = new WheelEvent('wheel', {
      deltaY: -100,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(focused);
    expect(onChange).toHaveBeenCalledWith(2);
    expect(focused.defaultPrevented).toBe(true);
    fireEvent.blur(input);
  });
});
