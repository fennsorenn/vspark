/**
 * The kind chips of a multi-selection read "3 Cameras", with the kind's
 * plural form, in the UI language (U42).
 */
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, i18n } from './helpers/render';
import { seedEditor } from './helpers/mesh';

vi.mock('../src/components/editor/PropertiesPanel', () => ({
  PropertiesPanel: () => null,
}));
vi.mock('../src/components/editor/ComposeLayerProperties', () => ({
  ComposeLayerProperties: () => null,
}));

import { MultiSelectionProperties } from '../src/components/editor/MultiSelectionProperties';

const node = (id: string, kind: string) => ({
  id,
  name: id,
  kind,
  rootSceneNodeId: 's1',
  parentId: null,
  components: {},
});

function seedSelection() {
  seedEditor({
    nodes: [
      node('c1', 'camera'),
      node('c2', 'camera'),
      node('c3', 'camera'),
      node('l1', 'light'),
    ],
    selections: { scene_node: { ids: ['c1', 'c2', 'c3', 'l1'] } },
    selectedNodeId: 'c1',
  });
}

describe('multi-selection kind chips', () => {
  it('pluralises the kind', () => {
    seedSelection();
    renderWithProviders(<MultiSelectionProperties rtype="scene_node" />);
    expect(screen.getByText('3 Cameras')).toBeTruthy();
    expect(screen.getByText('1 Light')).toBeTruthy();
  });

  it('pluralises in German', async () => {
    seedSelection();
    await i18n.changeLanguage('de');
    try {
      renderWithProviders(<MultiSelectionProperties rtype="scene_node" />);
      expect(screen.getByText('3 Kameras')).toBeTruthy();
      expect(screen.getByText('1 Licht')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
