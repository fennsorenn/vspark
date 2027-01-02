/**
 * Projects as `project` documents: Home lists them from the store with an
 * active switch per card, the editor shows a banner with Activate while the
 * open project is off, and project writes stay off the undo stack.
 */
import { describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { api } from '../src/api/client';
import { renderWithProviders, screen, userEvent, act } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { DialogProvider } from '../src/components/DialogProvider';
import { Home } from '../src/pages/Home';
import { InactiveProjectBanner } from '../src/components/editor/InactiveProjectBanner';
import {
  createProject,
  deleteProject,
  setProjectActive,
  updateProject,
  type ProjectDoc,
} from '../src/mesh/projects';
import { typedCollection } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
import { parentOf } from '../src/mesh/tree';

const projects = () => typedCollection<ProjectDoc>(testPeer(), 'project');

function seed(doc: Partial<ProjectDoc> & { id: string }) {
  putDoc(projects(), {
    name: doc.id,
    description: '',
    active: true,
    ...doc,
  } as ProjectDoc);
}

describe('project writes', () => {
  it('create, switch and delete never land on the undo stack', async () => {
    const p = await createProject('Main', 'desc');
    expect(projects().get(p.id)).toMatchObject({
      name: 'Main',
      description: 'desc',
      active: true,
    });
    // The project belongs to its server's home (testHandles' serverPeerId).
    expect(parentOf(projects().get(p.id))).toEqual({
      rtype: 'home',
      id: 'test-server',
    });
    setProjectActive(p.id, false);
    expect(projects().get(p.id)?.active).toBe(false);
    expect(testPeer().undo()).toBe(false);
    expect(await deleteProject(p.id)).toBe(true);
    expect(projects().get(p.id)).toBeUndefined();
    expect(testPeer().undo()).toBe(false);
  });
});

describe('Home', () => {
  it('lists the projects newest first, with their switch', async () => {
    seed({ id: 'old', name: 'Old', createdAt: '2026-01-01T00:00:00Z' });
    seed({
      id: 'new',
      name: 'New',
      active: false,
      createdAt: '2026-06-01T00:00:00Z',
    });
    renderWithProviders(
      <DialogProvider>
        <Home />
      </DialogProvider>
    );
    const cards = document.querySelectorAll('.vs-project-card');
    expect([...cards].map((c) => c.textContent)).toEqual([
      expect.stringContaining('New'),
      expect.stringContaining('Old'),
    ]);
    const switches = [
      ...document.querySelectorAll<HTMLInputElement>('.vs-project-active'),
    ];
    expect(switches.map((s) => s.checked)).toEqual([false, true]);
    // A fixed label, with a note that says what the state means.
    expect(switches.every((s) => s.getAttribute('role') === 'switch')).toBe(
      true
    );
    expect(
      [...document.querySelectorAll('.vs-project-active-note')].map(
        (n) => n.textContent
      )
    ).toEqual(['· off', '· tracking and output are live']);

    await userEvent.click(switches[0]);
    expect(projects().get('new')?.active).toBe(true);
  });
});

describe('Home — creating a project (U7)', () => {
  it('opens the new project in the editor', async () => {
    const createScene = vi
      .spyOn(api, 'createScene')
      .mockResolvedValue({} as Awaited<ReturnType<typeof api.createScene>>);
    renderWithProviders(
      <DialogProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route
            path="/editor/:projectId"
            element={<div className="editor-probe">editor</div>}
          />
        </Routes>
      </DialogProvider>
    );
    await userEvent.click(
      document.querySelector<HTMLElement>('.vs-new-project-button')!
    );
    await userEvent.type(
      document.querySelector<HTMLElement>('.vs-new-project-name')!,
      'Fresh'
    );
    await userEvent.click(
      document.querySelector<HTMLElement>('.vs-new-project-create')!
    );
    expect(await screen.findByText('editor')).toBeTruthy();
    const created = projects()
      .all()
      .find((p) => p.name === 'Fresh');
    expect(created).toBeTruthy();
    expect(createScene).toHaveBeenCalledWith(
      created!.id,
      expect.any(String),
      expect.objectContaining({ populate: true })
    );
    createScene.mockRestore();
  });
});

describe('Home: new project form keys', () => {
  const open = async () => {
    renderWithProviders(
      <DialogProvider>
        <Home />
      </DialogProvider>
    );
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('.vs-new-project-button')!
    );
  };

  it('Escape cancels the form', async () => {
    await open();
    await userEvent.type(
      document.querySelector<HTMLInputElement>('.vs-new-project-name')!,
      'Draft{Escape}'
    );
    expect(document.querySelector('.vs-new-project-name')).toBeNull();
  });

  it('Enter in the description field creates the project', async () => {
    await open();
    await userEvent.type(
      document.querySelector<HTMLInputElement>('.vs-new-project-name')!,
      'From desc'
    );
    const desc =
      document.querySelectorAll<HTMLInputElement>('input')[
        [...document.querySelectorAll('input')].findIndex((i) =>
          i.classList.contains('vs-new-project-name')
        ) + 1
      ]!;
    await userEvent.type(desc, 'about{Enter}');
    await vi.waitFor(() =>
      expect(
        projects()
          .all()
          .some((p) => p.name === 'From desc')
      ).toBe(true)
    );
  });
});

describe('InactiveProjectBanner', () => {
  it('shows only while the project is off, and Activate switches it on', async () => {
    seed({ id: 'p1', active: false });
    renderWithProviders(<InactiveProjectBanner projectId="p1" />);
    expect(screen.getByRole('status').textContent).toMatch(/switched off/);
    await userEvent.click(screen.getByRole('button', { name: 'Activate' }));
    expect(projects().get('p1')?.active).toBe(true);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is absent for an active project', () => {
    seed({ id: 'p2' });
    renderWithProviders(<InactiveProjectBanner projectId="p2" />);
    expect(screen.queryByRole('status')).toBeNull();
    act(() => setProjectActive('p2', false));
    expect(screen.getByRole('status')).toBeTruthy();
  });
});

describe('renaming a project', () => {
  it('updateProject changes name and description, off the undo stack', () => {
    seed({ id: 'r1', name: 'Old', description: 'a' });
    updateProject('r1', { name: '  New  ', description: 'b' });
    expect(projects().get('r1')).toMatchObject({
      name: 'New',
      description: 'b',
    });
    updateProject('r1', { name: '   ' });
    expect(projects().get('r1')?.name).toBe('New');
    expect(testPeer().undo()).toBe(false);
  });

  it('the card’s name and description edit in place', async () => {
    seed({ id: 'r2', name: 'Typo', description: '' });
    renderWithProviders(
      <DialogProvider>
        <Home />
      </DialogProvider>
    );
    // Rename… in the ⋯ menu (or a click on the name) turns the name into a
    // field.
    await userEvent.click(
      screen.getByRole('button', { name: 'More actions for Typo' })
    );
    await userEvent.click(screen.getByText('Rename…'));
    const name = screen.getByLabelText('Project name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Fixed{Enter}');
    expect(projects().get('r2')?.name).toBe('Fixed');
    expect(screen.queryByLabelText('Project name')).toBeNull();
    // An empty description offers to add one; Ctrl+Enter saves it.
    await userEvent.click(screen.getByText('Add a description'));
    const desc = screen.getByLabelText('Project description');
    await userEvent.type(desc, 'new desc{Control>}{Enter}{/Control}');
    expect(projects().get('r2')?.description).toBe('new desc');
    // Escape keeps the old name.
    await userEvent.click(screen.getByText('Fixed'));
    await userEvent.type(screen.getByLabelText('Project name'), 'xx{Escape}');
    expect(projects().get('r2')?.name).toBe('Fixed');
  });
});

describe('Home card ⋯ menu (HOME-2)', () => {
  const render = () =>
    renderWithProviders(
      <DialogProvider>
        <Home />
      </DialogProvider>
    );

  it('keeps only Open and Export… in the card row', () => {
    seed({ id: 'm0', name: 'Row' });
    render();
    const card = document.querySelector('.vs-project-card')!;
    expect(card.querySelector('.vs-project-open')).toBeTruthy();
    expect(card.querySelector('.vs-project-export')).toBeTruthy();
    expect(card.querySelector('.vs-project-rename')).toBeNull();
    expect(
      [...card.querySelectorAll('button')].some(
        (b) => b.textContent === 'Delete'
      )
    ).toBe(false);
  });

  it('Edit description… opens the description field', async () => {
    seed({ id: 'm1', name: 'Desc', description: 'old' });
    render();
    await userEvent.click(
      document.querySelector<HTMLElement>('.vs-project-menu')!
    );
    await userEvent.click(
      document.querySelector<HTMLElement>('.vs-project-menu-description')!
    );
    const desc = screen.getByLabelText('Project description');
    expect(document.activeElement).toBe(desc);
    await userEvent.clear(desc);
    await userEvent.type(desc, 'new{Control>}{Enter}{/Control}');
    expect(projects().get('m1')?.description).toBe('new');
  });

  it('Delete project… asks first and deletes on confirm', async () => {
    seed({ id: 'm2', name: 'Doomed' });
    render();
    await userEvent.click(
      screen.getByRole('button', { name: 'More actions for Doomed' })
    );
    await userEvent.click(
      document.querySelector<HTMLElement>('.vs-project-menu-delete')!
    );
    expect(screen.getByText(/Delete project "Doomed"\?/)).toBeTruthy();
    expect(projects().get('m2')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(projects().get('m2')).toBeUndefined());
  });
});
