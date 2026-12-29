/**
 * The Materials window (UX bundle B15, PROP-9) and the Model drop area
 * (PROP-5): the panel lists the materials and opens the window, the window
 * holds every material control under sub-headings, a list click opens and
 * shows that card, edits reach every selected avatar (the multi-selection
 * context reaches the portalled window), the window closes when the node or
 * the selection changes, and a model dropped on the empty Model section is
 * assigned.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import {
  renderWithProviders,
  screen,
  fireEvent,
  waitFor,
  i18n,
} from './helpers/render';
import { useSelectionStore } from '../src/store/selectionStore';
import { useRigStore } from '../src/store/rigStore';
import { type StageObject } from '../src/store/editorTypes';
import { seedEditor, docsOf } from './helpers/mesh';
import type {
  MaterialDefaults,
  MaterialSlotInfo,
} from '../src/components/editor/materialOverrides';

const uploadAsset = vi.fn();
vi.mock('../src/api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/api/client')>();
  return {
    ...real,
    fireSignalEvent: vi.fn(),
    updateScene: vi.fn(),
    uploadAsset: (...a: unknown[]) => uploadAsset(...a),
    api: {
      ...real.api,
      uploadAsset: (...a: unknown[]) => uploadAsset(...a),
    },
  };
});
vi.mock('../src/media/MicCapture', () => ({ MicCapture: class {} }));
vi.mock('../src/hooks/useTrackClipRecorder', () => ({
  useTrackClipRecorder: () => ({
    canRecord: false,
    recordKeyframe: vi.fn(),
    recordKeyframes: vi.fn(),
  }),
}));
// Every avatar with a model has a "loaded VRM".
vi.mock('../src/vrmRegistry', () => ({
  getVrm: (id: string) => (id.startsWith('av') ? { id } : undefined),
}));
vi.mock('../src/particleTextures', () => ({
  getBuiltinParticleTextures: () => [],
  builtinParticleTextureUrl: () => '',
}));

const defaults: MaterialDefaults = {
  baseColor: '#ffffff',
  emissive: '#000000',
  emissiveIntensity: 1,
  hasEmissiveMap: false,
  normalScale: 1,
  hasNormalMap: false,
  flatShading: false,
  doubleSided: false,
  alphaMode: 'opaque',
  alphaCutoff: 0.5,
  opacity: 1,
  shadeColor: '#cccccc',
  shadingShiftFactor: 0,
  shadingToonyFactor: 0.9,
  giEqualization: 0.9,
  matcapColor: '#000000',
  rimColor: '#000000',
  rimLightingMix: 0,
  rimFresnelPower: 1,
  rimLift: 0,
  outlineWidth: 0,
  outlineColor: '#000000',
  outlineLightingMix: 1,
  hasOutline: true,
  roughness: 0.9,
  metalness: 0,
  envMapIntensity: 1,
  specularIntensity: 1,
  specularColor: '#ffffff',
  clearcoat: 0,
  clearcoatRoughness: 0,
  sheen: 0,
  sheenRoughness: 1,
  sheenColor: '#000000',
  transmission: 0,
  thickness: 0,
  ior: 1.5,
  attenuationColor: '#ffffff',
  attenuationDistance: 0,
  iridescence: 0,
  iridescenceIor: 1.3,
  anisotropy: 0,
};
const SLOTS: MaterialSlotInfo[] = [
  {
    key: 'Face_SKIN' as MaterialSlotInfo['key'],
    displayName: 'Face_SKIN',
    nativeShader: 'mtoon',
    supportsMToon: true,
    defaults,
  },
  {
    key: 'Hair_01' as MaterialSlotInfo['key'],
    displayName: 'Hair_01',
    nativeShader: 'pbr',
    supportsMToon: false,
    defaults,
  },
];
vi.mock('../src/components/editor/materialOverrides', async (orig) => ({
  ...(await orig<
    typeof import('../src/components/editor/materialOverrides')
  >()),
  getMaterialSlots: () => SLOTS,
}));

import { PropertiesPanel } from '../src/components/editor/PropertiesPanel';
import { MultiSelectionProperties } from '../src/components/editor/MultiSelectionProperties';
import { DND_ASSET } from '../src/components/editor/dndPayloads';

const tp = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'properties', ...opts });

const avatar = (id: string, over: Partial<StageObject> = {}): StageObject => ({
  id,
  rootSceneNodeId: 'scene-1',
  projectId: 'proj-1',
  parentId: null,
  name: id === 'av1' ? 'Kiraya' : 'Mira',
  kind: 'avatar',
  filePath: '/uploads/proj-1/models/a.vrm',
  components: {},
  ...over,
});

function seed(nodes: StageObject[], selected: string[] = [nodes[0]!.id]) {
  seedEditor({
    projectId: 'proj-1',
    nodes,
    selectedNodeId: selected[selected.length - 1],
    selections: { scene_node: { ids: selected, anchor: null, primary: null } },
    selectedEffect: null,
    selectedComposeLayerId: null,
    sceneSelected: false,
    scenes: [],
    behaviors: [],
    cameraEffects: [],
    composeLayers: [],
    assets: [
      { id: 'asset-m', name: 'b.vrm', url: '/uploads/proj-1/models/b.vrm' },
    ],
    leftTab: 'scene',
    activeLogicId: null,
  });
  useRigStore.setState({
    vrmMaterialsByNode: Object.fromEntries(
      nodes.map((n) => [n.id, SLOTS.map((s) => s.key)])
    ) as never,
  });
}

const win = () => document.querySelector('.vs-materials-window');
const nodeDoc = (id: string) =>
  docsOf<StageObject>('scene_node').find((n) => n.id === id)!;
const overrides = (id: string) =>
  (nodeDoc(id).properties?.materialOverrides ?? {}) as Record<
    string,
    { shader?: string } | null
  >;

beforeEach(() => {
  localStorage.clear();
  uploadAsset.mockReset();
  useRigStore.setState({
    vrmExpressionsByNode: {},
    vrmMorphTargetsByNode: {},
  });
});

describe('Materials section and window', () => {
  it('the panel lists the materials with their shader and holds no material controls', () => {
    seed([avatar('av1')]);
    const { container } = renderWithProviders(<PropertiesPanel />);
    const items = [...container.querySelectorAll('.vs-materials-panel-item')];
    expect(items.map((b) => b.textContent)).toEqual([
      `Face_SKIN${tp('material.shaderToon')}`,
      `Hair_01${tp('material.shaderPbr')}`,
    ]);
    expect(container.querySelector('.vs-materials-edit')!.textContent).toBe(
      tp('material.editButton')
    );
    expect(container.querySelector('.vs-material-shader')).toBeNull();
    expect(win()).toBeNull();
  });

  it('"Edit materials…" opens the window with the hint, the list and a card per material', () => {
    seed([avatar('av1')]);
    renderWithProviders(<PropertiesPanel />);
    fireEvent.click(document.querySelector('.vs-materials-edit')!);
    const w = win()!;
    expect(w).not.toBeNull();
    expect(w.getAttribute('aria-label')).toBe(
      tp('material.windowTitle', { name: 'Kiraya' })
    );
    expect(w.textContent).toContain(tp('material.toonHint'));
    expect(w.querySelectorAll('.vs-materials-window-item')).toHaveLength(2);
    expect(w.querySelectorAll('.vs-material-card')).toHaveLength(2);
    // Cards start folded.
    expect(w.querySelector('.vs-material-shader')).toBeNull();
  });

  it('a list click opens that card, with the controls under sub-headings', () => {
    seed([avatar('av1')]);
    renderWithProviders(<PropertiesPanel />);
    fireEvent.click(document.querySelector('.vs-materials-edit')!);
    const [face] = [...win()!.querySelectorAll('.vs-materials-window-item')];
    fireEvent.click(face!);
    expect(face!.getAttribute('aria-current')).toBe('true');
    const card = win()!.querySelectorAll('.vs-material-card')[0]!;
    expect(
      card
        .querySelector('.vs-material-card-toggle')!
        .getAttribute('aria-expanded')
    ).toBe('true');
    for (const k of [
      'groupSurface',
      'groupGlow',
      'groupToon',
      'groupRim',
      'groupOutline',
    ])
      expect(card.textContent).toContain(tp(`material.${k}`));
    expect(card.querySelectorAll('.vs-material-shader')).toHaveLength(3);
    expect(card.querySelector('.vs-material-reset')).not.toBeNull();
  });

  it('a PBR material shows Reflections instead of the toon groups', () => {
    seed([avatar('av1')]);
    renderWithProviders(<PropertiesPanel />);
    // The panel row opens the window at that card.
    fireEvent.click(document.querySelectorAll('.vs-materials-panel-item')[1]!);
    const card = win()!.querySelectorAll('.vs-material-card')[1]!;
    expect(card.textContent).toContain(tp('material.groupReflections'));
    expect(card.textContent).not.toContain(tp('material.groupRim'));
    // Toon can't be picked for a material not authored as MToon.
    const [toon] = [...card.querySelectorAll('.vs-material-shader')];
    expect((toon as HTMLButtonElement).disabled).toBe(true);
  });

  it('writes the shader to the node and Reset clears the slot', () => {
    seed([avatar('av1')]);
    renderWithProviders(<PropertiesPanel />);
    fireEvent.click(document.querySelector('.vs-materials-panel-item')!);
    const card = win()!.querySelector('.vs-material-card')!;
    fireEvent.click(card.querySelectorAll('.vs-material-shader')[1]!);
    expect(overrides('av1').Face_SKIN?.shader).toBe('pbr');
    fireEvent.click(win()!.querySelector('.vs-material-reset')!);
    expect(overrides('av1').Face_SKIN ?? null).toBeNull();
  });

  it('✕ closes the window', () => {
    seed([avatar('av1')]);
    renderWithProviders(<PropertiesPanel />);
    fireEvent.click(document.querySelector('.vs-materials-edit')!);
    fireEvent.click(document.querySelector('.vs-materials-window-close')!);
    expect(win()).toBeNull();
  });

  it('closes when another node is selected, and stays shut on coming back', () => {
    seed([avatar('av1'), avatar('av2')]);
    renderWithProviders(<PropertiesPanel />);
    fireEvent.click(document.querySelector('.vs-materials-edit')!);
    expect(win()).not.toBeNull();
    act(() => useSelectionStore.getState().selectNode('av2'));
    expect(win()).toBeNull();
    act(() => useSelectionStore.getState().selectNode('av1'));
    expect(win()).toBeNull();
  });

  it('with several avatars selected, edits reach all of them and differing values show mixed', async () => {
    seed(
      [
        avatar('av1', {
          properties: { materialOverrides: { Face_SKIN: { shader: 'pbr' } } },
        }),
        avatar('av2'),
      ],
      ['av1', 'av2']
    );
    renderWithProviders(<MultiSelectionProperties rtype="scene_node" />);
    fireEvent.click(document.querySelector('.vs-materials-panel-item')!);
    const w = win()!;
    expect(w.getAttribute('aria-label')).toBe(
      tp('material.windowTitleMany', { count: 2 })
    );
    const card = w.querySelector('.vs-material-card')!;
    // The two avatars differ in Face_SKIN's shader.
    expect(card.querySelector('.vs-mixed-mark')).not.toBeNull();
    fireEvent.click(card.querySelectorAll('.vs-material-shader')[2]!);
    await waitFor(() => {
      expect(overrides('av1').Face_SKIN?.shader).toBe('apbr');
      expect(overrides('av2').Face_SKIN?.shader).toBe('apbr');
    });
  });

  it('closes when the multi-selection changes', () => {
    seed([avatar('av1'), avatar('av2')], ['av1', 'av2']);
    renderWithProviders(<MultiSelectionProperties rtype="scene_node" />);
    fireEvent.click(document.querySelector('.vs-materials-edit')!);
    expect(win()).not.toBeNull();
    act(() =>
      useSelectionStore.setState({
        selections: {
          scene_node: { ids: ['av2', 'av1'], anchor: null, primary: 'av1' },
        },
      })
    );
    expect(win()).toBeNull();
  });
});

describe('Model drop area', () => {
  /** A drop event's dataTransfer carrying `types` and `data`. */
  const transfer = (data: Record<string, string>, files: File[] = []) => ({
    types: [...Object.keys(data), ...(files.length ? ['Files'] : [])],
    files,
    getData: (k: string) => data[k] ?? '',
    dropEffect: 'none',
  });

  it('shows only while the node has no model', () => {
    seed([avatar('av1')]);
    const { container, unmount } = renderWithProviders(<PropertiesPanel />);
    expect(container.querySelector('.vs-model-drop')).toBeNull();
    unmount();
    seed([avatar('nm1', { filePath: undefined })]);
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByText(tp('avatar.modelDrop'))).toBeTruthy();
  });

  it('a model card from the dock becomes the model', () => {
    seed([avatar('nm1', { filePath: undefined })]);
    const { container } = renderWithProviders(<PropertiesPanel />);
    const area = container.querySelector('.vs-model-drop')!;
    fireEvent.drop(area, {
      dataTransfer: transfer({ [DND_ASSET]: 'asset-m' }),
    });
    expect(nodeDoc('nm1').filePath).toBe('/uploads/proj-1/models/b.vrm');
  });

  it('a .vrm from the computer is uploaded, then becomes the model', async () => {
    seed([avatar('nm1', { filePath: undefined })]);
    uploadAsset.mockResolvedValue({
      id: 'up1',
      name: 'c.vrm',
      url: '/uploads/proj-1/models/c.vrm',
      kind: 'model',
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    const file = new File(['x'], 'c.vrm');
    fireEvent.drop(container.querySelector('.vs-model-drop')!, {
      dataTransfer: transfer({}, [file]),
    });
    await waitFor(() =>
      expect(nodeDoc('nm1').filePath).toBe('/uploads/proj-1/models/c.vrm')
    );
    expect(uploadAsset).toHaveBeenCalledWith('proj-1', file);
  });

  it('a second drop during an upload is ignored', async () => {
    seed([avatar('nm1', { filePath: undefined })]);
    let finish!: (v: unknown) => void;
    uploadAsset.mockReturnValue(new Promise((r) => (finish = r)));
    const { container } = renderWithProviders(<PropertiesPanel />);
    const area = container.querySelector('.vs-model-drop')!;
    fireEvent.drop(area, {
      dataTransfer: transfer({}, [new File(['x'], 'c.vrm')]),
    });
    fireEvent.drop(area, {
      dataTransfer: transfer({}, [new File(['y'], 'd.vrm')]),
    });
    fireEvent.drop(area, {
      dataTransfer: transfer({ [DND_ASSET]: 'asset-m' }),
    });
    expect(uploadAsset).toHaveBeenCalledTimes(1);
    expect(nodeDoc('nm1').filePath ?? '').toBe('');
    await act(async () => {
      finish({
        id: 'up1',
        name: 'c.vrm',
        url: '/uploads/proj-1/models/c.vrm',
        kind: 'model',
      });
    });
    await waitFor(() =>
      expect(nodeDoc('nm1').filePath).toBe('/uploads/proj-1/models/c.vrm')
    );
  });

  it('a model picked during an upload is not overwritten by it', async () => {
    seed([avatar('nm1', { filePath: undefined })]);
    let finish!: (v: unknown) => void;
    uploadAsset.mockReturnValue(new Promise((r) => (finish = r)));
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.drop(container.querySelector('.vs-model-drop')!, {
      dataTransfer: transfer({}, [new File(['x'], 'c.vrm')]),
    });
    fireEvent.click(screen.getByRole('button', { name: 'b.vrm' }));
    expect(nodeDoc('nm1').filePath).toBe('/uploads/proj-1/models/b.vrm');
    await act(async () => {
      finish({
        id: 'up1',
        name: 'c.vrm',
        url: '/uploads/proj-1/models/c.vrm',
        kind: 'model',
      });
    });
    expect(nodeDoc('nm1').filePath).toBe('/uploads/proj-1/models/b.vrm');
  });

  it('a file that is not a model is not uploaded', () => {
    seed([avatar('nm1', { filePath: undefined })]);
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.drop(container.querySelector('.vs-model-drop')!, {
      dataTransfer: transfer({}, [new File(['x'], 'pic.png')]),
    });
    expect(uploadAsset).not.toHaveBeenCalled();
    expect(nodeDoc('nm1').filePath ?? '').toBe('');
  });
});
