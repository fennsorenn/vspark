/**
 * The Settings window: one window with Accounts / Updates / Plugins tabs,
 * opened from the top bar, by `openAccounts` and by the assistant's
 * `open_window` action.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithProviders, userEvent } from './helpers/render';
import { useEditorStore } from '../src/store/editorStore';

// The panels talk to the backend; only the window's frame is under test here.
vi.mock('../src/components/editor/AccountsPanel', () => ({
  AccountsPanel: () => <div>accounts-panel</div>,
}));
vi.mock('../src/components/editor/UpdatesPanel', () => ({
  UpdatesPanel: ({ onBusyChange }: { onBusyChange?: (b: boolean) => void }) => (
    <button onClick={() => onBusyChange?.(true)}>updates-panel</button>
  ),
}));
vi.mock('../src/components/editor/PluginsPanel', () => ({
  PluginsPanel: () => <div>plugins-panel</div>,
  updateAvailable: () => false,
}));

const { SettingsWindow } =
  await import('../src/components/editor/SettingsWindow');

beforeEach(() => {
  act(() => {
    useEditorStore.setState({
      settingsOpen: false,
      settingsTab: 'accounts',
      accountsFocus: null,
      updateAvailable: false,
    });
  });
});

describe('Settings window', () => {
  it('switches tabs and reopens on the last tab', async () => {
    act(() => useEditorStore.getState().openSettings());
    const { unmount } = renderWithProviders(<SettingsWindow />);
    expect(screen.getByText('accounts-panel')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'Plugins' }));
    expect(screen.getByText('plugins-panel')).toBeTruthy();
    act(() => useEditorStore.getState().closeSettings());
    unmount();
    act(() => useEditorStore.getState().openSettings());
    expect(useEditorStore.getState().settingsTab).toBe('plugins');
  });

  it('marks the Updates tab when an update is offered', () => {
    act(() => {
      useEditorStore.setState({ updateAvailable: true });
      useEditorStore.getState().openSettings('updates');
    });
    renderWithProviders(<SettingsWindow />);
    expect(screen.getByLabelText('An update is available')).toBeTruthy();
  });

  it('closes on Escape, but not while an update downloads', async () => {
    act(() => useEditorStore.getState().openSettings('updates'));
    renderWithProviders(<SettingsWindow />);
    await userEvent.click(screen.getByText('updates-panel')); // busy
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useEditorStore.getState().settingsOpen).toBe(true);
  });

  it('keeps × and the other tabs off while an update downloads (U3)', async () => {
    act(() => useEditorStore.getState().openSettings('updates'));
    renderWithProviders(<SettingsWindow />);
    await userEvent.click(screen.getByText('updates-panel')); // busy
    await userEvent.click(
      screen.getByRole('button', { name: 'Close settings' })
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Plugins' }));
    expect(useEditorStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsTab: 'updates',
    });
    expect(screen.getByText('updates-panel')).toBeTruthy();
  });

  it('closes on Escape and clears the accounts focus', () => {
    act(() => useEditorStore.getState().openAccounts('demo:none'));
    renderWithProviders(<SettingsWindow />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useEditorStore.getState()).toMatchObject({
      settingsOpen: false,
      accountsFocus: null,
    });
  });
});

describe('open_window opens Settings tabs', () => {
  it.each([
    ['video', 'video'],
    ['audio', 'audio'],
    ['accounts', 'accounts'],
    ['update', 'updates'],
    ['plugins', 'plugins'],
  ] as const)('%s → the %s tab', (window, tab) => {
    useEditorStore
      .getState()
      .dispatchUiAction({ type: 'open_window', window, open: true });
    expect(useEditorStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsTab: tab,
    });
  });

  it('closing a window closes Settings only while its tab shows', () => {
    const s = () => useEditorStore.getState();
    s().openSettings('plugins');
    s().dispatchUiAction({
      type: 'open_window',
      window: 'accounts',
      open: false,
    });
    expect(s().settingsOpen).toBe(true);
    s().dispatchUiAction({
      type: 'open_window',
      window: 'plugins',
      open: false,
    });
    expect(s().settingsOpen).toBe(false);
  });
});
