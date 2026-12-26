/**
 * An account row explains its status reason in a sentence instead of the
 * adapter's raw code (U169).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MeshProvider } from '@fennsorenn/mesh-react';
import i18n from '../src/i18n';
import { testPeer } from './helpers/mesh';
import { DialogProvider } from '../src/components/DialogProvider';

vi.mock('../src/api/client', async (importOriginal) => {
  const orig = await importOriginal<{ api: object }>();
  return {
    ...orig,
    api: {
      ...orig.api,
      getOverliveAppCredentials: () => Promise.resolve([]),
      getObsConnections: () => Promise.resolve([]),
      getOverliveAccounts: () =>
        Promise.resolve([
          {
            id: 'a1',
            projectId: 'p1',
            platform: 'twitch',
            label: 'MyChannel',
            appCredentialId: null,
            credentials: {},
            broadcasterId: null,
            broadcasterLogin: null,
            status: 'needs_reauth',
            statusReason: 'token_revoked',
            statusMessage: null,
          },
        ]),
    },
  };
});

import { AccountsPanel } from '../src/components/editor/AccountsPanel';

describe('AccountsPanel status reason', () => {
  it('shows a sentence, not the reason code', async () => {
    const { container } = render(
      <MeshProvider peer={testPeer()}>
        <I18nextProvider i18n={i18n}>
          <DialogProvider>
            <MemoryRouter initialEntries={['/editor/p1']}>
              <Routes>
                <Route path="/editor/:projectId" element={<AccountsPanel />} />
              </Routes>
            </MemoryRouter>
          </DialogProvider>
        </I18nextProvider>
      </MeshProvider>
    );
    expect(await screen.findByText(/The sign-in was revoked/)).toBeTruthy();
    expect(container.textContent).not.toContain('token_revoked');
    expect(screen.getByText(/Sign in again/)).toBeTruthy();
  });
});
