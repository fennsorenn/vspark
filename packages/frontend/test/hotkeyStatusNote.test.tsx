/**
 * The hotkey trigger says why hotkeys don't fire — the server's keyboard hook
 * failed (with its reason and a Retry) or runs under Wayland — and stays
 * quiet while the hook runs normally.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from './helpers/render';

const state = vi.hoisted(() => ({
  status: undefined as Record<string, unknown> | undefined,
  retry: vi.fn(async () => 'running'),
}));
vi.mock('../src/mesh/runtime', () => ({
  useServerStatus: () => state.status,
}));
vi.mock('../src/mesh/hotkeyCommands', () => ({
  retryHotkeyHook: state.retry,
}));

import { HotkeyStatusNote } from '../src/components/editor/actions/HotkeyStatusNote';

describe('HotkeyStatusNote', () => {
  beforeEach(() => state.retry.mockClear());

  it('shows nothing while the hook runs, or without a status', () => {
    state.status = undefined;
    const a = renderWithProviders(<HotkeyStatusNote />);
    expect(a.container.querySelector('.vs-hotkey-status')).toBeNull();
    a.unmount();
    state.status = { state: 'running', warning: null };
    const b = renderWithProviders(<HotkeyStatusNote />);
    expect(b.container.querySelector('.vs-hotkey-status')).toBeNull();
  });

  it('a failed hook shows its reason and retries', async () => {
    state.status = { state: 'failed', message: 'hook blocked' };
    const { container } = renderWithProviders(<HotkeyStatusNote />);
    expect(container.querySelector('.vs-hotkey-status')?.textContent).toContain(
      'hook blocked'
    );
    fireEvent.click(container.querySelector('.vs-hotkey-retry')!);
    await waitFor(() => expect(state.retry).toHaveBeenCalledTimes(1));
  });

  it('warns under Wayland, without a Retry', () => {
    state.status = { state: 'running', warning: 'wayland' };
    const { container } = renderWithProviders(<HotkeyStatusNote />);
    expect(screen.getByRole('status').textContent).toMatch(/Wayland/);
    expect(container.querySelector('.vs-hotkey-retry')).toBeNull();
  });
});
