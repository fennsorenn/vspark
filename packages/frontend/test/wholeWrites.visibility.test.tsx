/**
 * VisibilitySection writes only the field its control edits, so untouched
 * fields stay unset (at their defaults) — on this layer and, through the
 * multi-edit diff, on the other selected layers.
 */
import { describe, expect, test, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { renderWithProviders } from './helpers/render';
import { VisibilitySection } from '../src/components/editor/VisibilitySection';

describe('VisibilitySection', () => {
  test('turning on "changed" writes only that field', () => {
    const commit = vi.fn();
    const { container } = renderWithProviders(
      <VisibilitySection
        layer={{ id: 'l1', kind: 'text', config: {} } as never}
        commit={commit}
      />
    );
    fireEvent.click(
      container.querySelector('.vs-layer-vis-changed-on') as HTMLInputElement
    );
    expect(commit).toHaveBeenCalledTimes(1);
    expect(Object.keys(commit.mock.calls[0]![0])).toEqual(['changed']);
  });
});
