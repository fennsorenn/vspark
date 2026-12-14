/**
 * DraftText's `normalize`: the field shows the rewritten entry (a widget's
 * size setting adds `px` to a plain number), also when it equals the value
 * already stored.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { withPx } from '@vspark/shared/composites';
import { DraftText } from '../src/components/editor/actions/draftInputs';

describe('DraftText normalize', () => {
  it('commits and shows the normalized entry', () => {
    const onCommit = vi.fn();
    const { container } = render(
      <DraftText
        className="vs-x"
        value="20px"
        onCommit={onCommit}
        normalize={withPx}
      />
    );
    const input = container.querySelector('input')!;
    fireEvent.change(input, { target: { value: '30' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith('30px');
    expect(input.value).toBe('30px');
  });

  it('shows the unit even when the entry matches the stored value', () => {
    const onCommit = vi.fn();
    const { container } = render(
      <DraftText
        className="vs-x"
        value="30px"
        onCommit={onCommit}
        normalize={withPx}
      />
    );
    const input = container.querySelector('input')!;
    fireEvent.change(input, { target: { value: '30' } });
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('30px');
  });
});
