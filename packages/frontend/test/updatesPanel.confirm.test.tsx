/**
 * "Update Now" restarts the server once the download is ready, so it asks
 * first, saying that output pages and OBS sources drop (U2).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from './helpers/render';
import { DialogProvider } from '../src/components/DialogProvider';
import { useUpdateStore } from '../src/store/updateStore';

const startDownload = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../src/api/client', async (orig) => {
  const real = await orig<typeof import('../src/api/client')>();
  return {
    ...real,
    api: {
      ...real.api,
      getUpdateStatus: vi.fn().mockResolvedValue({
        currentVersion: '1.0.0',
        channel: 'stable',
        updateAvailable: true,
        downloadedBytes: null,
        totalBytes: null,
        downloadReady: false,
      }),
      startUpdateDownload: startDownload,
      applyUpdate: vi.fn(),
    },
  };
});
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));

const { UpdatesPanel } = await import('../src/components/editor/UpdatesPanel');

describe('UpdatesPanel Update Now (U2)', () => {
  beforeEach(() => {
    startDownload.mockClear();
    useUpdateStore.getState().setUpdateAvailable(true, {
      latestVersion: '1.1.0',
      releaseNotes: '',
      channel: 'stable',
    });
  });

  it('asks before downloading and restarting; Cancel does nothing', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DialogProvider>
        <UpdatesPanel />
      </DialogProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Update Now' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('OBS browser sources');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(startDownload).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Update Now' }));
    await user.click(
      document.querySelector('.vs-dialog-confirm') as HTMLElement
    );
    expect(startDownload).toHaveBeenCalledTimes(1);
  });
});
