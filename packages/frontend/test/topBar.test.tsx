/**
 * The editor top bar (UX B3): the project name renames in place through the
 * project document, the server status follows the mesh link, the "?" is a
 * help menu, and the language picker is gone (it lives in Settings › General).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderWithProviders, screen, userEvent } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { useEditorStore } from '../src/store/editorStore';
import { useHelpStore } from '../src/help/helpStore';
import type { ProjectDoc } from '../src/mesh/projects';

// The bar asks the backend for update and multiplayer state on mount; neither
// is under test here.
vi.mock('../src/hooks/useConnectionsSeed', () => ({
  useConnectionsSeed: () => {},
}));
vi.mock('../src/api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/api/client')>();
  return {
    ...real,
    api: {
      ...real.api,
      getUpdateStatus: () => Promise.resolve({ updateAvailable: false }),
    },
  };
});

const { TopBar } = await import('../src/components/editor/TopBar');

const projects = () => testPeer().collection<ProjectDoc>('project');

beforeEach(() => {
  projects().create({
    id: 'p1',
    name: 'My Stream',
    description: '',
    active: true,
  } as ProjectDoc);
  act(() => {
    useEditorStore.setState({ projectId: 'p1', leftTab: 'scene' });
    useHelpStore.setState({ open: false, topic: null, anchor: null });
  });
});

describe('TopBar project name', () => {
  it('shows the name from the project document', () => {
    renderWithProviders(<TopBar />);
    expect(screen.getByText('My Stream')).toBeTruthy();
    act(() => {
      projects().set('p1', 'name', 'Renamed elsewhere');
    });
    expect(screen.getByText('Renamed elsewhere')).toBeTruthy();
  });

  it('renames the project in place: Enter keeps the new name', async () => {
    const { container } = renderWithProviders(<TopBar />);
    await userEvent.click(
      container.querySelector('.vs-topbar-project-name') as HTMLElement
    );
    const input = container.querySelector(
      '.vs-topbar-project-name-input'
    ) as HTMLInputElement;
    expect(input.value).toBe('My Stream');
    await userEvent.clear(input);
    await userEvent.type(input, 'Late Show{Enter}');
    expect(projects().get('p1')?.name).toBe('Late Show');
    expect(container.querySelector('.vs-topbar-project-name-input')).toBeNull();
    expect(screen.getByText('Late Show')).toBeTruthy();
  });

  it('Escape leaves the name as it was', async () => {
    const { container } = renderWithProviders(<TopBar />);
    await userEvent.click(
      container.querySelector('.vs-topbar-project-name') as HTMLElement
    );
    const input = container.querySelector(
      '.vs-topbar-project-name-input'
    ) as HTMLInputElement;
    await userEvent.type(input, ' 2{Escape}');
    expect(projects().get('p1')?.name).toBe('My Stream');
  });
});

describe('TopBar', () => {
  it('has no language picker any more', () => {
    const { container } = renderWithProviders(<TopBar />);
    expect(container.querySelector('select')).toBeNull();
  });

  it('names the multiplayer button "Multiplayer"', () => {
    renderWithProviders(<TopBar />);
    expect(
      screen.getByRole('button', { name: /Multiplayer/ }).className
    ).toContain('vs-topbar-connections');
  });

  it('shows the server as offline while the mesh link is down', () => {
    // The test peer is its own "server", so it never has a link to it.
    renderWithProviders(<TopBar />);
    expect(screen.getByText('Server offline · reconnecting…')).toBeTruthy();
  });
});

describe('TopBar help menu', () => {
  const openMenu = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Help' }));
  };

  it.each([
    ['scene', 'scene'],
    ['compose', 'compose'],
    ['graphs', 'logic'],
    ['actions', 'actions'],
  ] as const)('"Help for this screen" on %s opens %s', async (tab, topic) => {
    act(() => useEditorStore.setState({ leftTab: tab }));
    renderWithProviders(<TopBar />);
    await openMenu();
    await userEvent.click(screen.getByText('Help for this screen'));
    expect(useHelpStore.getState()).toMatchObject({ open: true, topic });
  });

  it.each([
    ['Getting started', 'overview', 'first-session'],
    ['Keyboard and mouse', 'overview', 'keyboard'],
    ['About undo & redo', 'scene', 'undo'],
  ])('"%s" opens %s#%s', async (label, topic, anchor) => {
    renderWithProviders(<TopBar />);
    await openMenu();
    await userEvent.click(screen.getByText(label));
    expect(useHelpStore.getState()).toMatchObject({
      open: true,
      topic,
      anchor,
    });
  });

  it('"All help pages" opens the docs in a new tab', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderWithProviders(<TopBar />);
    await openMenu();
    await userEvent.click(screen.getByText('All help pages'));
    expect(open).toHaveBeenCalledWith('/docs', '_blank');
    open.mockRestore();
  });
});
