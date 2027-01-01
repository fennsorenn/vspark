/**
 * The top bar's Output button (UX B5): its label follows the project's OBS
 * connection status documents (none / connected / offline), and its popover
 * links to the connection, lists compose scenes (Add to OBS into the current
 * OBS scene, Open, Copy link) and cameras (Open, Copy link).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  i18n,
  renderWithProviders,
  screen,
} from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';

vi.mock('../src/mesh/obsCommands', () => ({
  sendObsCommand: vi.fn(async () => ({
    ok: true,
    sceneName: 'Main',
    sourceName: 'vspark – Overlay',
    mode: 'browser',
    reused: false,
  })),
}));

import { sendObsCommand } from '../src/mesh/obsCommands';
import { OutputButton } from '../src/components/editor/OutputPopover';
import { useWindowsStore } from '../src/store/windowsStore';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

const tt = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'topbar', ...opts });
const tc = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'compose', ...opts });

const obsStatus = (
  projectId: string,
  status: string,
  key = 'c1',
  message: string | null = null
) =>
  act(() => {
    putDoc(
      testPeer().collection('server_status'),
      {
        id: `obs_connection:${key}`,
        kind: 'obs_connection',
        key,
        projectId,
        status,
        message,
      },
      { channel: RUNTIME }
    );
  });

const layer = (id: string, extra = {}) => ({
  id,
  projectId: 'p1',
  rootComposeSceneId: id,
  parentId: null,
  name: id,
  kind: 'compose_scene',
  assetId: null,
  config: {},
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  orderKey: 'a0',
  visible: true,
  ...extra,
});

const node = (id: string, kind: string, name: string) => ({
  id,
  name,
  kind,
  parentId: 'sc1',
  rootSceneNodeId: 'sc1',
  components: {},
  properties: {},
});

const button = () =>
  document.querySelector('.vs-topbar-output') as HTMLButtonElement;
const open = () => fireEvent.click(button());

describe('OutputButton', () => {
  beforeEach(() => {
    vi.mocked(sendObsCommand).mockClear();
    seedEditor({
      projectId: 'p1',
      scenes: [{ id: 'sc1', name: 'Stage' }],
      composeLayers: [layer('cs1', { name: 'Overlay' })],
      nodes: [node('cam1', 'camera', 'Main Cam'), node('av1', 'vrm', 'Avatar')],
    });
  });

  it('says plain Output without an OBS connection', () => {
    renderWithProviders(<OutputButton projectId="p1" barBtn={{}} />);
    expect(button().textContent).toContain(tt('output.label'));
    expect(button().textContent).not.toContain(tt('output.labelOffline'));
    // Another project's connection doesn't count.
    obsStatus('p2', 'connected');
    expect(button().textContent).not.toContain(tt('output.labelConnected'));
  });

  it('shows connected and offline from the status documents', () => {
    renderWithProviders(<OutputButton projectId="p1" barBtn={{}} />);
    obsStatus('p1', 'reconnecting');
    expect(button().textContent).toContain(tt('output.labelOffline'));
    obsStatus('p1', 'connected');
    expect(button().textContent).toContain(tt('output.labelConnected'));
  });

  it('opens a popover with the OBS row, compose scenes and cameras', () => {
    obsStatus('p1', 'error', 'c1', 'connect ECONNREFUSED');
    renderWithProviders(<OutputButton projectId="p1" barBtn={{}} />);
    open();
    expect(document.querySelector('.vs-topbar-output-popover')).toBeTruthy();
    expect(screen.getByText(tt('output.obs.status.error'))).toBeTruthy();
    expect(screen.getByText('connect ECONNREFUSED')).toBeTruthy();
    expect(screen.getByText('Overlay')).toBeTruthy();
    expect(screen.getByText('Main Cam')).toBeTruthy();
    // Only cameras are listed.
    expect(screen.queryByText('Avatar')).toBeNull();
    const links = [
      ...document.querySelectorAll<HTMLAnchorElement>('.vs-output-open-link'),
    ].map((a) => a.getAttribute('href'));
    const origin = window.location.origin;
    expect(links).toEqual([
      `${origin}/viewer/p1/compose/cs1`,
      `${origin}/viewer/p1/cam1`,
    ]);
    expect(document.querySelectorAll('.vs-output-copy-link')).toHaveLength(2);
  });

  it('Connection… opens Settings › Accounts and closes the popover', () => {
    renderWithProviders(<OutputButton projectId="p1" barBtn={{}} />);
    open();
    // No connection yet: the link offers to set one up.
    const link = document.querySelector(
      '.vs-output-obs-connection'
    ) as HTMLButtonElement;
    expect(link.textContent).toBe(tt('output.obs.setup'));
    fireEvent.click(link);
    const s = useWindowsStore.getState();
    expect(s.settingsOpen).toBe(true);
    expect(s.settingsTab).toBe('accounts');
    expect(document.querySelector('.vs-topbar-output-popover')).toBeNull();
  });

  it('Add to OBS is off until OBS is connected, then adds into the current OBS scene', async () => {
    renderWithProviders(<OutputButton projectId="p1" barBtn={{}} />);
    open();
    const add = () =>
      document.querySelector('.vs-output-add-to-obs') as HTMLButtonElement;
    expect(add().disabled).toBe(true);
    obsStatus('p1', 'connected');
    expect(add().disabled).toBe(false);
    await act(async () => {
      fireEvent.click(add());
    });
    expect(sendObsCommand).toHaveBeenCalledWith({
      action: 'add_compose_scene',
      projectId: 'p1',
      composeSceneId: 'cs1',
      target: 'current',
    });
    expect(
      screen.getByText(
        tc('addToObs.added', { source: 'vspark – Overlay', scene: 'Main' })
      )
    ).toBeTruthy();
  });

  it('Escape and the button close the popover', () => {
    renderWithProviders(<OutputButton projectId="p1" barBtn={{}} />);
    open();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('.vs-topbar-output-popover')).toBeNull();
    open();
    expect(document.querySelector('.vs-topbar-output-popover')).toBeTruthy();
    open();
    expect(document.querySelector('.vs-topbar-output-popover')).toBeNull();
  });
});
