/**
 * OBS "Test" says what happened: "Testing…" while the backend reconnects,
 * then "Connected to OBS." or a plain reason, decided by the connection's
 * next live status (a server_status document).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { act, fireEvent, render, screen, i18n } from './helpers/render';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { resetTestPeer, seedEditor, testPeer } from './helpers/mesh';

const conn = {
  id: 'c1',
  projectId: 'p1',
  label: 'Studio OBS',
  host: 'localhost',
  port: 4455,
  hasPassword: true,
  enabled: true,
  status: 'connected',
  statusReason: null,
  statusMessage: null,
};

vi.mock('../src/api/client', () => ({
  api: {
    getOverliveAppCredentials: vi.fn(async () => []),
    getOverliveAccounts: vi.fn(async () => []),
    getObsConnections: vi.fn(async () => [conn]),
    testObsConnection: vi.fn(async () => ({ status: 'connecting' })),
  },
  ApiError: class ApiError extends Error {},
}));
vi.mock('../src/components/editor/PluginAccountsSection', () => ({
  PluginAccountsSection: () => null,
}));

import { AccountsPanel } from '../src/components/editor/AccountsPanel';
import { DialogProvider } from '../src/components/DialogProvider';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

const status = (fields: Record<string, unknown>) =>
  act(() => {
    putDoc(
      testPeer().collection('server_status'),
      {
        id: 'obs_connection:c1',
        kind: 'obs_connection',
        key: 'c1',
        projectId: 'p1',
        ...fields,
      },
      { channel: RUNTIME }
    );
  });

const ta = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'accounts', ...opts });

function mount() {
  return render(
    <MeshProvider peer={testPeer()}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/editor/p1']}>
          <DialogProvider>
            <Routes>
              <Route path="/editor/:projectId" element={<AccountsPanel />} />
            </Routes>
          </DialogProvider>
        </MemoryRouter>
      </I18nextProvider>
    </MeshProvider>
  );
}

const testButton = () =>
  document.querySelector('.vs-obs-test') as HTMLButtonElement;

describe('OBS Test feedback', () => {
  beforeEach(() => {
    resetTestPeer();
    seedEditor({ projectId: 'p1', obsConnections: [conn] as never });
    status({ status: 'connected' });
  });

  it('shows Testing… and then the success once OBS reconnects', async () => {
    mount();
    await act(async () => {
      fireEvent.click(testButton());
    });
    expect(testButton().textContent).toBe(ta('obs.testing'));
    expect(testButton().disabled).toBe(true);
    status({ status: 'connecting' });
    expect(screen.queryByText(ta('obs.testOk'))).toBeNull();
    status({ status: 'connected' });
    expect(screen.getByText(ta('obs.testOk'))).toBeTruthy();
    expect(testButton().textContent).toBe(ta('obs.test'));
  });

  it('gives a plain reason when OBS refuses the connection', async () => {
    mount();
    await act(async () => {
      fireEvent.click(testButton());
    });
    status({
      status: 'error',
      reason: 'connect_error',
      message: 'connect ECONNREFUSED 127.0.0.1:4455',
    });
    expect(
      screen.getByText(
        ta('obs.testFailed', { reason: ta('obs.testReason.refused') })
      )
    ).toBeTruthy();
  });
});
