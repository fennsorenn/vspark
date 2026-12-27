/**
 * A toast can carry one action button: clicking it runs the action and
 * dismisses the toast.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderWithProviders, screen, fireEvent } from './helpers/render';
import { Toasts } from '../src/components/Toasts';
import { pushToast, useToastStore } from '../src/store/toastStore';

describe('toast action', () => {
  it('runs the action and dismisses the toast', () => {
    useToastStore.getState().clear();
    const run = vi.fn();
    renderWithProviders(<Toasts />);
    act(() => {
      pushToast('info', 'Moved it', { action: { label: 'Show', run } });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByText('Moved it')).toBeNull();
  });
});
