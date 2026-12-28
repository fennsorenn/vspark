/**
 * The empty Home (HOME-4): once the tab knows there are no projects it offers
 * New, Import and the getting-started guide instead of a grey line.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders, screen, userEvent, act } from './helpers/render';
import { DialogProvider } from '../src/components/DialogProvider';
import { Home } from '../src/pages/Home';
import { useHelpStore } from '../src/help/helpStore';

// The test peer has no backend; pretend one answered, so an empty list means
// "no projects" rather than "not loaded yet".
vi.mock('@fennsorenn/mesh-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@fennsorenn/mesh-react')>()),
  useMeshStatus: () => ({ peers: [{ peerId: 'test-server' }] }),
}));
// Home mounts the help window (jsdom can't scroll it to an anchor): a probe
// shows it opened.
vi.mock('../src/help/HelpWindow', async () => {
  const { useHelpStore } = await import('../src/help/helpStore');
  return {
    HelpWindow: () =>
      useHelpStore((s) => s.open) ? <div className="help-probe" /> : null,
  };
});

describe('Home empty state (HOME-4)', () => {
  const render = () =>
    renderWithProviders(
      <DialogProvider>
        <Home />
      </DialogProvider>
    );

  it('offers New, Import and the getting-started guide', async () => {
    render();
    expect(screen.getByText('Create your first project')).toBeTruthy();
    expect(document.querySelector('.vs-empty-import')?.textContent).toBe(
      'Import a project…'
    );
    await userEvent.click(
      document.querySelector<HTMLElement>('.vs-empty-guide')!
    );
    expect(document.querySelector('.help-probe')).toBeTruthy();
    expect(useHelpStore.getState()).toMatchObject({
      open: true,
      topic: 'overview',
      anchor: 'first-session',
    });
    act(() => useHelpStore.getState().closeHelp());
  });

  it('New project opens the form and hides the empty block', async () => {
    render();
    await userEvent.click(
      document.querySelector<HTMLElement>('.vs-empty-new-project')!
    );
    expect(document.querySelector('.vs-new-project-name')).toBeTruthy();
    expect(document.querySelector('.vs-empty-home')).toBeNull();
    await userEvent.type(
      document.querySelector<HTMLInputElement>('.vs-new-project-name')!,
      '{Escape}'
    );
    expect(document.querySelector('.vs-empty-home')).toBeTruthy();
  });
});
