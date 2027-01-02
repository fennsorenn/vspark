/**
 * An address that leads nowhere says so (U10): a project page for a project
 * that is not in the loaded project list shows "not found" with a way home,
 * while the list is still loading it waits.
 */
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { i18n, render, screen } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { NotFound } from '../src/components/NotFound';
import type { ProjectDoc } from '../src/mesh/projects';
import { typedCollection } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

const loaded = vi.hoisted(() => ({ value: true }));
vi.mock('../src/mesh/peer', async (importOriginal) => {
  // What setup.ts mocks too, since this mock replaces that one.
  const { testHandles } = await import('./helpers/mesh');
  return {
    ...(await importOriginal<typeof import('../src/mesh/peer')>()),
    getMeshHandles: () => testHandles(),
    projectsLoaded: () => loaded.value,
    onProjectsLoaded: () => () => {},
  };
});
vi.mock('../src/components/MediaInputWindow', () => ({
  MediaInputWindow: () => <div>media-input-window</div>,
}));

const { MediaInputPage } = await import('../src/pages/MediaInputPage');

function renderAt(path: string) {
  return render(
    <MeshProvider peer={testPeer()}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/media-input/:projectId"
              element={<MediaInputPage />}
            />
            <Route path="*" element={<NotFound what="page" />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>
    </MeshProvider>
  );
}

describe('not found (U10)', () => {
  it('an unknown route says so and links home', () => {
    renderAt('/no/such/page');
    expect(screen.getByText('There is no page at this address.')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Back to the projects' })
    ).toHaveProperty('pathname', '/');
  });

  it('a project page for a missing project says so once the list is in', () => {
    loaded.value = true;
    renderAt('/media-input/nope');
    expect(document.querySelector('.vs-not-found')).toBeTruthy();
    expect(
      screen.getByText(
        "This project doesn't exist (any more). It may have been deleted."
      )
    ).toBeTruthy();
    expect(screen.queryByText('media-input-window')).toBeNull();
  });

  it('waits while the project list is still loading', () => {
    loaded.value = false;
    renderAt('/media-input/nope');
    expect(document.querySelector('.vs-not-found')).toBeNull();
  });

  it('shows the page for a project that exists', () => {
    loaded.value = true;
    putDoc(typedCollection<ProjectDoc>(testPeer(), 'project'), {
      id: 'p1',
      name: 'P',
      description: '',
      active: true,
    });
    renderAt('/media-input/p1');
    expect(document.querySelector('.vs-not-found')).toBeNull();
    expect(screen.getByText('media-input-window')).toBeTruthy();
  });
});
