/**
 * The Settings window: one window with General / Video / Audio / Accounts /
 * Updates / Plugins tabs,
 * opened from the top bar, by `openAccounts` and by the assistant's
 * `open_window` action.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { i18n, renderWithProviders, userEvent } from './helpers/render';
import { useEditorStore } from '../src/store/editorStore';
import { useWindowsStore } from '../src/store/windowsStore';
import { useUpdateStore } from '../src/store/updateStore';

// The panels talk to the backend; only the window's frame is under test here.
vi.mock('../src/components/editor/AccountsPanel', () => ({
  AccountsPanel: () => <div>accounts-panel</div>,
  sectionStyle: {},
  sectionHeaderStyle: {},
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
    useWindowsStore.setState({
      settingsOpen: false,
      settingsTab: 'accounts',
      accountsFocus: null,
    });
    useUpdateStore.setState({ updateAvailable: false });
  });
});

describe('Settings window', () => {
  it('switches tabs and reopens on the last tab', async () => {
    act(() => useWindowsStore.getState().openSettings());
    const { unmount } = renderWithProviders(<SettingsWindow />);
    expect(screen.getByText('accounts-panel')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'Plugins' }));
    expect(screen.getByText('plugins-panel')).toBeTruthy();
    act(() => useWindowsStore.getState().closeSettings());
    unmount();
    act(() => useWindowsStore.getState().openSettings());
    expect(useWindowsStore.getState().settingsTab).toBe('plugins');
  });

  it('opens on Accounts; General comes first and holds the language', async () => {
    act(() => useWindowsStore.getState().openSettings());
    const { container } = renderWithProviders(<SettingsWindow />);
    expect(screen.getByText('accounts-panel')).toBeTruthy();
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs[0]).toBe('General');
    await userEvent.click(screen.getByRole('tab', { name: 'General' }));
    const select = container.querySelector(
      'select.vs-settings-language'
    ) as HTMLSelectElement;
    expect(screen.getByLabelText('Language')).toBe(select);
    await userEvent.selectOptions(select, 'de');
    expect(i18n.language).toBe('de');
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  it('shows the Updating pill while an update downloads', async () => {
    act(() => useWindowsStore.getState().openSettings('updates'));
    renderWithProviders(<SettingsWindow />);
    expect(screen.queryByText(/^Updating/)).toBeNull();
    await userEvent.click(screen.getByText('updates-panel')); // busy
    expect(
      screen.getByText('Updating · Esc and outside click are off')
    ).toBeTruthy();
  });

  it('marks the Updates tab when an update is offered', () => {
    act(() => {
      useUpdateStore.setState({ updateAvailable: true });
      useWindowsStore.getState().openSettings('updates');
    });
    renderWithProviders(<SettingsWindow />);
    expect(screen.getByLabelText('An update is available')).toBeTruthy();
  });

  it('closes on Escape, but not while an update downloads', async () => {
    act(() => useWindowsStore.getState().openSettings('updates'));
    renderWithProviders(<SettingsWindow />);
    await userEvent.click(screen.getByText('updates-panel')); // busy
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useWindowsStore.getState().settingsOpen).toBe(true);
  });

  it('keeps × and the other tabs off while an update downloads (U3)', async () => {
    act(() => useWindowsStore.getState().openSettings('updates'));
    renderWithProviders(<SettingsWindow />);
    await userEvent.click(screen.getByText('updates-panel')); // busy
    await userEvent.click(
      screen.getByRole('button', { name: 'Close settings' })
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Plugins' }));
    expect(useWindowsStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsTab: 'updates',
    });
    expect(screen.getByText('updates-panel')).toBeTruthy();
  });

  it('closes on Escape and clears the accounts focus', () => {
    act(() => useWindowsStore.getState().openAccounts('demo:none'));
    renderWithProviders(<SettingsWindow />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useWindowsStore.getState()).toMatchObject({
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
    expect(useWindowsStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsTab: tab,
    });
  });

  it('closing a window closes Settings only while its tab shows', () => {
    const s = () => useEditorStore.getState();
    useWindowsStore.getState().openSettings('plugins');
    s().dispatchUiAction({
      type: 'open_window',
      window: 'accounts',
      open: false,
    });
    expect(useWindowsStore.getState().settingsOpen).toBe(true);
    s().dispatchUiAction({
      type: 'open_window',
      window: 'plugins',
      open: false,
    });
    expect(useWindowsStore.getState().settingsOpen).toBe(false);
  });
});
