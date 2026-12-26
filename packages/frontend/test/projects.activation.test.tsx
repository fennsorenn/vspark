/**
 * Projects as `project` documents: Home lists them from the store with an
 * active switch per card, the editor shows a banner with Activate while the
 * open project is off, and project writes stay off the undo stack.
 */
import { describe, expect, it } from 'vitest';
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

const projects = () => testPeer().collection<ProjectDoc>('project');

function seed(doc: Partial<ProjectDoc> & { id: string }) {
  projects().create({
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
      // The project names its server's home (testHandles' serverPeerId).
      home: 'test-server',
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
    expect(screen.getByText('Inactive')).toBeTruthy();

    await userEvent.click(switches[0]);
    expect(projects().get('new')?.active).toBe(true);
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

  it('Rename… on the card edits name and description', async () => {
    seed({ id: 'r2', name: 'Typo', description: 'old desc' });
    renderWithProviders(
      <DialogProvider>
        <Home />
      </DialogProvider>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Rename…' }));
    const name = screen.getByLabelText('Project name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Fixed');
    const desc = screen.getByLabelText('Project description');
    await userEvent.clear(desc);
    await userEvent.type(desc, 'new desc');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(projects().get('r2')).toMatchObject({
      name: 'Fixed',
      description: 'new desc',
    });
    expect(screen.queryByLabelText('Project name')).toBeNull();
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
