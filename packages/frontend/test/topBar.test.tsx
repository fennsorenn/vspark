/**
 * The editor top bar (UX B3): the project name renames in place through the
 * project document, the server status follows the mesh link, the "?" is a
 * help menu, and the language picker is gone (it lives in Settings › General).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderWithProviders, screen, userEvent } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { useProjectStore } from '../src/store/projectStore';
import { useLayoutStore } from '../src/store/layoutStore';
import { useMediaStore } from '../src/store/mediaStore';
import { useHelpStore } from '../src/help/helpStore';
import type { ProjectDoc } from '../src/mesh/projects';
import { typedCollection } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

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

// The real Media window would report its own (idle) capture state; these
// tests set the state in the store directly.
vi.mock('../src/components/MediaInputWindow', () => ({
  MediaInputWindow: () => null,
}));

const { TopBar } = await import('../src/components/editor/TopBar');

const projects = () => typedCollection<ProjectDoc>(testPeer(), 'project');

beforeEach(() => {
  putDoc(projects(), {
    id: 'p1',
    name: 'My Stream',
    description: '',
    active: true,
  } as ProjectDoc);
  act(() => {
    useProjectStore.setState({ projectId: 'p1' });
    useLayoutStore.setState({ leftTab: 'scene' });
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

  it('has the Output button between Multiplayer and the server status', () => {
    const { container } = renderWithProviders(<TopBar />);
    const multiplayer = container.querySelector('.vs-topbar-connections')!;
    const output = container.querySelector('.vs-topbar-output')!;
    expect(output.textContent).toContain('Output');
    expect(
      multiplayer.compareDocumentPosition(output) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(output.nextElementSibling?.textContent).toContain('Server');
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
    act(() => useLayoutStore.setState({ leftTab: tab }));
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

describe('TopBar Media button', () => {
  type Doc = { id: string } & Record<string, unknown>;
  const seedMediaBehavior = (kind = 'lipsync_processor', enabled = true) => {
    act(() => {
      putDoc(typedCollection<Doc>(testPeer(), 'scene_node'), {
        id: 'n1',
        kind: 'avatar',
        name: 'Avatar',
        projectId: 'p1',
        parentId: 's1',
        rootSceneNodeId: 's1',
        components: {},
        properties: {},
      });
      putDoc(typedCollection<Doc>(testPeer(), 'behavior'), {
        id: 'b1',
        nodeId: 'n1',
        kind,
        enabled,
        config: {},
      });
    });
  };
  const mediaBtn = () =>
    document.querySelector('.vs-topbar-media') as HTMLElement | null;

  beforeEach(() => {
    act(() =>
      useMediaStore.setState({
        mediaCapture: { mic: false, camera: false },
        mediaModalOpen: false,
        mediaStopNonce: 0,
      })
    );
  });

  it('is hidden while the project has no lip sync or tracking behavior', () => {
    renderWithProviders(<TopBar />);
    expect(mediaBtn()).toBeNull();
    expect(document.querySelector('.vs-topbar-media-newtab')).toBeNull();
  });

  it.each(['lipsync_processor', 'mediapipe_tracker'])(
    'shows for an enabled %s behavior',
    (kind) => {
      seedMediaBehavior(kind);
      renderWithProviders(<TopBar />);
      expect(mediaBtn()).toBeTruthy();
    }
  );

  it('does not count a disabled behavior', () => {
    seedMediaBehavior('lipsync_processor', false);
    renderWithProviders(<TopBar />);
    expect(mediaBtn()).toBeNull();
  });

  it('comes back when a behavior is added', () => {
    renderWithProviders(<TopBar />);
    expect(mediaBtn()).toBeNull();
    seedMediaBehavior();
    expect(mediaBtn()).toBeTruthy();
  });

  it('stays while capture runs after the last behavior is gone', () => {
    act(() =>
      useMediaStore.setState({ mediaCapture: { mic: true, camera: false } })
    );
    renderWithProviders(<TopBar />);
    expect(mediaBtn()).toBeTruthy();
    expect(
      screen.getByLabelText('Microphone or camera is running')
    ).toBeTruthy();
  });

  it('toggles the window straight away while nothing runs', async () => {
    seedMediaBehavior();
    renderWithProviders(<TopBar />);
    expect(
      screen.queryByLabelText('Microphone or camera is running')
    ).toBeNull();
    await userEvent.click(mediaBtn()!);
    expect(useMediaStore.getState().mediaModalOpen).toBe(true);
    expect(
      screen.queryByRole('dialog', { name: 'Media is running' })
    ).toBeNull();
  });

  it('opens the popover while capture runs: Show window, Stop all', async () => {
    seedMediaBehavior();
    act(() =>
      useMediaStore.setState({ mediaCapture: { mic: false, camera: true } })
    );
    renderWithProviders(<TopBar />);
    await userEvent.click(mediaBtn()!);
    expect(useMediaStore.getState().mediaModalOpen).toBe(false);
    expect(
      screen.getByRole('dialog', { name: 'Media is running' })
    ).toBeTruthy();

    await userEvent.click(
      document.querySelector('.vs-topbar-media-popover-window') as HTMLElement
    );
    expect(useMediaStore.getState().mediaModalOpen).toBe(true);
    expect(
      screen.queryByRole('dialog', { name: 'Media is running' })
    ).toBeNull();

    await userEvent.click(mediaBtn()!);
    expect(
      document.querySelector('.vs-topbar-media-popover-window')?.textContent
    ).toBe('Hide window');
    await userEvent.click(
      document.querySelector('.vs-topbar-media-stop-all') as HTMLElement
    );
    expect(useMediaStore.getState().mediaStopNonce).toBe(1);
    expect(
      screen.queryByRole('dialog', { name: 'Media is running' })
    ).toBeNull();
  });

  it('closes the popover on Escape, a click outside, or when capture stops', async () => {
    seedMediaBehavior();
    act(() =>
      useMediaStore.setState({ mediaCapture: { mic: true, camera: false } })
    );
    renderWithProviders(<TopBar />);
    const dialog = () =>
      screen.queryByRole('dialog', { name: 'Media is running' });

    await userEvent.click(mediaBtn()!);
    expect(dialog()).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(dialog()).toBeNull();

    await userEvent.click(mediaBtn()!);
    expect(dialog()).toBeTruthy();
    await userEvent.click(document.body);
    expect(dialog()).toBeNull();

    await userEvent.click(mediaBtn()!);
    expect(dialog()).toBeTruthy();
    // A second click on the button closes it too.
    await userEvent.click(mediaBtn()!);
    expect(dialog()).toBeNull();

    await userEvent.click(mediaBtn()!);
    act(() =>
      useMediaStore.setState({ mediaCapture: { mic: false, camera: false } })
    );
    expect(dialog()).toBeNull();
  });
});
