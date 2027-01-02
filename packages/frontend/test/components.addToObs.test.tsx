/**
 * "Add to OBS" in the compose scene settings: enabled only while the
 * project's OBS connection is up; sends an obs_command with the chosen target
 * and shows OBS's answer.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  act,
  renderWithProviders,
  screen,
  fireEvent,
  i18n,
} from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';

vi.mock('../src/mesh/obsCommands', () => ({
  sendObsCommand: vi.fn(async () => ({
    ok: true,
    sceneName: 'Main',
    sourceName: 'vspark – Output',
    mode: 'browser',
    reused: false,
  })),
}));

import { sendObsCommand } from '../src/mesh/obsCommands';
import { AddToObsSection } from '../src/components/editor/AddToObsSection';
import { useWindowsStore } from '../src/store/windowsStore';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

const tc = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'compose', ...opts });

const obsStatus = (projectId: string, status: string) =>
  act(() => {
    putDoc(testPeer()
      .collection('server_status'), { id: 'obs_connection:c1', kind: 'obs_connection', key: 'c1', projectId, status }, { channel: RUNTIME });
  });

const scene = (config: Record<string, unknown> = {}) => ({
  id: 'cs1',
  name: 'Output',
  config,
});

const button = () =>
  document.querySelector('.vs-compose-add-to-obs') as HTMLButtonElement;

describe('AddToObsSection', () => {
  beforeEach(() => {
    vi.mocked(sendObsCommand).mockClear();
    seedEditor({ projectId: 'p1' });
  });

  it('is disabled until the project has a connected OBS', () => {
    renderWithProviders(<AddToObsSection scene={scene()} headerStyle={{}} />);
    expect(button().disabled).toBe(true);
    expect(screen.getByText(tc('addToObs.notConnected'))).toBeTruthy();
    // Another project's connection doesn't count.
    obsStatus('p2', 'connected');
    expect(button().disabled).toBe(true);
    obsStatus('p1', 'connected');
    expect(button().disabled).toBe(false);
    expect(screen.getByText(tc('addToObs.asBrowser'))).toBeTruthy();
  });

  it('links to the OBS connections in Settings → Accounts while not connected', () => {
    renderWithProviders(<AddToObsSection scene={scene()} headerStyle={{}} />);
    fireEvent.click(screen.getByText(tc('addToObs.setupLink')));
    const s = useWindowsStore.getState();
    expect(s.settingsOpen).toBe(true);
    expect(s.settingsTab).toBe('accounts');
    obsStatus('p1', 'connected');
    expect(screen.queryByText(tc('addToObs.setupLink'))).toBeNull();
  });

  it('says it adds a Window Capture source when window capture is on', () => {
    obsStatus('p1', 'connected');
    renderWithProviders(
      <AddToObsSection scene={scene({ obsWindowCapture: true })} headerStyle={{}} />
    );
    expect(screen.getByText(tc('addToObs.asWindow'))).toBeTruthy();
  });

  it('adds into the current OBS scene and shows the result', async () => {
    obsStatus('p1', 'connected');
    renderWithProviders(<AddToObsSection scene={scene()} headerStyle={{}} />);
    await act(async () => {
      fireEvent.click(button());
    });
    expect(sendObsCommand).toHaveBeenCalledWith({
      action: 'add_compose_scene',
      projectId: 'p1',
      composeSceneId: 'cs1',
      target: 'current',
    });
    expect(
      screen.getByText(tc('addToObs.added', { source: 'vspark – Output', scene: 'Main' }))
    ).toBeTruthy();
  });

  it('adds into a new OBS scene named after the compose scene by default', async () => {
    obsStatus('p1', 'connected');
    renderWithProviders(<AddToObsSection scene={scene()} headerStyle={{}} />);
    fireEvent.change(document.querySelector('.vs-compose-add-to-obs-target')!, {
      target: { value: 'new' },
    });
    const name = document.querySelector('.vs-compose-add-to-obs-name') as HTMLInputElement;
    expect(name.value).toBe('Output');
    fireEvent.change(name, { target: { value: 'Stream' } });
    await act(async () => {
      fireEvent.click(button());
    });
    expect(sendObsCommand).toHaveBeenCalledWith(
      expect.objectContaining({ target: 'new', sceneName: 'Stream' })
    );
    // A blank name can't be sent.
    fireEvent.change(name, { target: { value: '  ' } });
    expect(button().disabled).toBe(true);
  });

  it("shows a failure, with OBS's message for obs_error", async () => {
    obsStatus('p1', 'connected');
    vi.mocked(sendObsCommand)
      .mockResolvedValueOnce({ ok: false, error: 'scene_exists', sceneName: 'Main' })
      .mockResolvedValueOnce({ ok: false, error: 'obs_error', message: 'nope' })
      .mockResolvedValueOnce({ ok: false, error: 'mystery' });
    renderWithProviders(<AddToObsSection scene={scene()} headerStyle={{}} />);
    await act(async () => {
      fireEvent.click(button());
    });
    expect(screen.getByText(tc('addToObs.error.scene_exists', { scene: 'Main' }))).toBeTruthy();
    await act(async () => {
      fireEvent.click(button());
    });
    expect(screen.getByText(tc('addToObs.error.obs_error', { message: 'nope' }))).toBeTruthy();
    // An unknown code falls back to the generic message.
    await act(async () => {
      fireEvent.click(button());
    });
    expect(screen.getByText(tc('addToObs.error.obs_error', { message: 'mystery' }))).toBeTruthy();
  });
});
