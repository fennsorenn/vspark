/**
 * The theme open in the look editor (B19): the Presets and Assets docks
 * keep its section as a drop target. They read the trail's current entry,
 * so a theme opened from a look of another theme wins, and stepping back
 * brings the look's theme back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Look, Theme } from '@vspark/shared/looks';
import { act, renderWithProviders } from './helpers/render';
import { seedEditor } from './helpers/mesh';
import type { Section } from '../src/mesh/themeAssets';
import { useLookEditStore } from '../src/store/lookEditStore';
import { asDoc } from '../../shared/test/helpers/docs';

const theme = (id: string, name: string, order: string): Theme =>
  asDoc('theme', {
    id,
    projectId: 'proj-1',
    name,
    sourceId: '',
    version: '',
    order,
    own: true,
    vars: {},
  });
const THEMES = [theme('A', 'Alpha', 'a'), theme('B', 'Beta', 'b')];
const LOOKS: Look[] = [
  {
    id: 'L',
    themeId: 'A',
    kind: 'text',
    name: 'Outline',
    template: '',
    css: '',
    vars: {},
  },
].map((d) => asDoc('look', d));

vi.mock('../src/mesh/looks', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/looks')>()),
  useLooks: () => LOOKS,
  useThemes: () => THEMES,
}));
// Neither theme owns a file or preset: a theme section shows only as the
// edited theme's drop target. The mock lists the sections' themes.
vi.mock('../src/components/editor/ThemeSections', () => ({
  ThemeSections: ({ sections }: { sections: Section<unknown>[] }) => (
    <ul className="test-sections">
      {sections
        .filter((s) => s.theme)
        .map((s) => (
          <li key={s.theme!.id}>{s.theme!.id}</li>
        ))}
    </ul>
  ),
}));
// One project image, so the Images tab lists its sections.
vi.mock('../src/mesh/assets', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/assets')>()),
  useAssets: () => [
    {
      id: 'img1',
      projectId: 'proj-1',
      name: 'pic.png',
      storedPath: '',
      url: '',
      mimeType: 'image/png',
      kind: 'image',
      metadata: null,
    },
  ],
}));
vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => vi.fn(),
  usePrompt: () => vi.fn(),
  useChoose: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('../src/help/HelpButton', () => ({ HelpButton: () => null }));
vi.mock('../src/api/client', async (orig) => ({
  ...(await orig<typeof import('../src/api/client')>()),
  getBuiltinPresets: vi.fn().mockResolvedValue([]),
  getPresets: vi.fn().mockResolvedValue([]),
}));
vi.mock('../src/components/editor/TrackClipTimeline', () => ({
  TrackClipTimeline: () => null,
}));
vi.mock('../src/components/editor/AssetThumb', () => ({
  AssetThumb: () => null,
}));

const { PresetLibrary } =
  await import('../src/components/editor/PresetLibrary');
const { AssetManager } = await import('../src/components/editor/AssetManager');

const shown = (container: HTMLElement) =>
  [...container.querySelectorAll('.test-sections li')].map(
    (li) => li.textContent
  );

beforeEach(() => {
  seedEditor({ projectId: 'proj-1', presets: [], bottomTab: 'images' });
  // A look of theme A, then theme B opened from it.
  useLookEditStore.setState({
    lookEditing: {
      origin: null,
      trail: [
        { kind: 'look', id: 'L' },
        { kind: 'theme', id: 'B' },
      ],
    },
  });
});

describe.each([
  ['PresetLibrary', () => <PresetLibrary />],
  ['AssetManager', () => <AssetManager />],
])('%s', (_name, render) => {
  it("keeps the current trail entry's theme, then the look's after ←", () => {
    const { container } = renderWithProviders(render());
    expect(shown(container)).toEqual(['B']);
    act(() => useLookEditStore.getState().lookEditBack());
    expect(shown(container)).toEqual(['A']);
  });
});
