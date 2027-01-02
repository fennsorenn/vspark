/**
 * Duplicate in the Home card's ⋯ menu (HOME-3): it asks the server for a copy
 * named "<name> (copy)" (localized), shows a busy line on the card meanwhile,
 * then stays on Home with a notice that can open the copy; a refusal is a
 * toast.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, userEvent, act, i18n } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { DialogProvider } from '../src/components/DialogProvider';
import { Home } from '../src/pages/Home';
import { useToastStore } from '../src/store/toastStore';
import type { ProjectDoc } from '../src/mesh/projects';
import type { ProjectArchiveReply } from '@vspark/shared/types';

vi.mock('@fennsorenn/mesh-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@fennsorenn/mesh-react')>()),
  useMeshStatus: () => ({ peers: [{ peerId: 'test-server' }] }),
}));
vi.mock('../src/help/HelpWindow', () => ({ HelpWindow: () => null }));
vi.mock('../src/mesh/projectArchive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/mesh/projectArchive')>()),
  duplicateProject: vi.fn(),
}));

import { duplicateProject } from '../src/mesh/projectArchive';
import { typedCollection } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

const q = <T extends Element>(sel: string) => document.querySelector(sel) as T;

function seed(id: string, name: string) {
  putDoc(typedCollection<ProjectDoc>(testPeer(), 'project'), {
    id,
    name,
    description: '',
    active: true,
  } as ProjectDoc);
}

const render = () =>
  renderWithProviders(
    <DialogProvider>
      <Home />
    </DialogProvider>
  );

async function chooseDuplicate() {
  await userEvent.click(q<HTMLElement>('.vs-project-menu'));
  await userEvent.click(q<HTMLElement>('.vs-project-menu-duplicate'));
}

describe('Home: Duplicate (HOME-3)', () => {
  afterEach(async () => {
    vi.mocked(duplicateProject).mockReset();
    await act(() => i18n.changeLanguage('en'));
  });

  it('copies as "<name> (copy)", busy meanwhile, then a notice with Open', async () => {
    seed('dup-1', 'Main');
    let finish!: (r: ProjectArchiveReply) => void;
    vi.mocked(duplicateProject).mockReturnValue(
      new Promise((res) => (finish = res))
    );
    render();
    await chooseDuplicate();
    expect(duplicateProject).toHaveBeenCalledWith('dup-1', 'Main (copy)');
    expect(q('.vs-project-duplicating')?.textContent).toContain('Duplicating…');
    // A second Duplicate while the first runs is off.
    await userEvent.click(q<HTMLElement>('.vs-project-menu'));
    expect(q('.vs-project-menu-duplicate')?.getAttribute('aria-disabled')).toBe(
      'true'
    );
    await userEvent.keyboard('{Escape}');

    await act(async () =>
      finish({
        ok: true,
        kind: 'project',
        projectId: 'dup-2',
        projectName: 'Main (copy)',
      })
    );
    expect(q('.vs-project-duplicating')).toBeNull();
    expect(q('.vs-project-notice')?.textContent).toContain(
      'Duplicated as “Main (copy)”.'
    );
    expect(q('.vs-project-notice-open')).toBeTruthy();
  });

  it('names the copy in the current language', async () => {
    seed('dup-3', 'Haupt');
    vi.mocked(duplicateProject).mockResolvedValue({
      ok: true,
      projectId: 'dup-4',
      projectName: 'Haupt (Kopie)',
    });
    await act(() => i18n.changeLanguage('de'));
    render();
    await chooseDuplicate();
    expect(duplicateProject).toHaveBeenCalledWith('dup-3', 'Haupt (Kopie)');
  });

  it('reports a refusal as a toast', async () => {
    seed('dup-5', 'Gone');
    vi.mocked(duplicateProject).mockResolvedValue({
      ok: false,
      error: 'not_found',
    });
    render();
    await chooseDuplicate();
    await act(async () => {});
    expect(
      useToastStore.getState().toasts.map((t) => t.message)
    ).toContainEqual(
      expect.stringContaining('Couldn’t duplicate the project.')
    );
    expect(q('.vs-project-notice')).toBeNull();
    expect(q('.vs-project-duplicating')).toBeNull();
  });
});
