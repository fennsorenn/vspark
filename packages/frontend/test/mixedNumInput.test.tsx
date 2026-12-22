/**
 * A number field inside a multi-selection whose items differ (multi-select
 * step 8): it shows "mixed", starts empty when focused, and leaving it
 * untouched commits nothing — only a typed value is written.
 */
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from './helpers/render';
import { MixedValuesProvider } from '../src/components/editor/mixedValues';
import { NumInput } from '../src/components/editor/numericInputs';

describe('NumInput with mixed values', () => {
  test('placeholder, empty on focus, no commit unless typed', () => {
    const onCommit = vi.fn();
    renderWithProviders(
      <MixedValuesProvider docs={[{ x: 1 }, { x: 2 }]}>
        <NumInput value={1} mixedPath="x" onCommit={onCommit} />
      </MixedValuesProvider>
    );
    const input = screen.getByRole('textbox') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('mixed');
    fireEvent.focus(input);
    expect(input.value).toBe('');
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(7);
  });
});
