/**
 * Preset library wording (U150, U151): the file button says it inserts into
 * the scene, a preset's button says "Add to scene", and when it can't (no
 * scene of its kind is open) its tooltip says why.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders, screen } from './helpers/render';
import { seedEditor } from './helpers/mesh';

vi.mock('../src/api/client', async (orig) => ({
  ...(await orig<typeof import('../src/api/client')>()),
  getPresets: vi.fn(() => Promise.resolve([])),
  getBuiltinPresets: vi.fn(() => Promise.resolve([])),
}));

import { PresetLibrary } from '../src/components/editor/PresetLibrary';
import { DialogProvider } from '../src/components/DialogProvider';

const ui = () => (
  <DialogProvider>
    <PresetLibrary />
  </DialogProvider>
);

const preset = (id: string, rootKind: string) => ({
  id,
  projectId: 'p1',
  name: id,
  description: '',
  rootKind,
  createdAt: '2026-01-01T00:00:00Z',
});

describe('preset library wording', () => {
  it('names the file button for what it does', () => {
    seedEditor({ projectId: 'p1', presets: [] });
    renderWithProviders(ui());
    expect(
      screen.getByRole('button', { name: 'Insert from file…' })
    ).toBeTruthy();
  });

  it('a disabled Add to scene says which scene to open', () => {
    seedEditor({
      projectId: 'p1',
      activeSceneId: null,
      activeComposeSceneId: null,
      presets: [preset('a', 'scene_node'), preset('b', 'compose_layer')],
    });
    const { container } = renderWithProviders(ui());
    const [three, compose] = [
      ...container.querySelectorAll<HTMLButtonElement>('.vs-preset-use'),
    ];
    expect(three!.textContent).toBe('Add to scene');
    expect(three!.disabled).toBe(true);
    expect(three!.title).toBe('Open a 3D scene first');
    expect(compose!.title).toBe('Open a compose scene first');
  });
});
