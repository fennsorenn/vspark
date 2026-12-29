/**
 * The Properties panel's sections (UX bundle B13): the shared folding header
 * on every section, the avatar order Model / Animation / Transform /
 * Tracking / Face / Materials / Advanced with its default open states, the
 * name row, the File row, the Face section's "N more…", and the embedded
 * (multi-selection) mode keeping Opacity and Shadows.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderWithProviders, screen, fireEvent, i18n } from './helpers/render';
import { useEditorStore } from '../src/store/editorStore';
import { type StageObject } from '../src/store/editorTypes';
import { foldOpen } from '../src/lib/folds';

vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  fireSignalEvent: vi.fn(),
  updateScene: vi.fn(),
}));
vi.mock('../src/media/MicCapture', () => ({ MicCapture: class {} }));
vi.mock('../src/hooks/useTrackClipRecorder', () => ({
  useTrackClipRecorder: () => ({
    canRecord: false,
    recordKeyframe: vi.fn(),
    recordKeyframes: vi.fn(),
  }),
}));
vi.mock('../src/vrmRegistry', () => ({ getVrm: () => undefined }));
vi.mock('../src/particleTextures', () => ({
  getBuiltinParticleTextures: () => [],
  builtinParticleTextureUrl: () => '',
}));

import { PropertiesPanel } from '../src/components/editor/PropertiesPanel';
import { seedEditor } from './helpers/mesh';

const tp = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'properties', ...opts });

const makeNode = (over: Partial<StageObject> = {}): StageObject => ({
  id: 'node-1',
  rootSceneNodeId: 'scene-1',
  projectId: 'proj-1',
  parentId: null,
  name: 'Kiraya',
  kind: 'avatar',
  components: {},
  ...over,
});

function seed(node: StageObject) {
  seedEditor({
    projectId: 'proj-1',
    nodes: [node],
    selectedNodeId: node.id,
    selectedEffect: null,
    selectedComposeLayerId: null,
    sceneSelected: false,
    scenes: [],
    behaviors: [],
    cameraEffects: [],
    composeLayers: [],
    assets: [],
    leftTab: 'scene',
    activeLogicId: null,
  });
}

/** The section header buttons, in order: [title, expanded]. */
function sections(container: HTMLElement): Array<[string, boolean]> {
  return [...container.querySelectorAll('button.ui-fold-btn')].map((b) => [
    b.querySelector('span:not(.ui-fold-caret):not(.ui-fold-count)')!
      .textContent!,
    b.getAttribute('aria-expanded') === 'true',
  ]);
}

beforeEach(() => {
  useEditorStore.setState({
    vrmExpressionsByNode: {},
    vrmMorphTargetsByNode: {},
  });
});

describe('avatar sections', () => {
  it('come in the order Model, Animation, Transform, Tracking, Materials, Advanced with Model, Transform and Materials open', () => {
    seed(makeNode());
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(sections(container)).toEqual([
      [tp('avatar.modelHeader'), true],
      [tp('avatar.animationHeader'), false],
      [tp('transform.header'), true],
      [tp('avatar.trackingHeader'), false],
      [tp('material.header'), true],
      [tp('avatar.advancedHeader'), false],
    ]);
  });

  it('a header folds its section and the state is remembered per section', () => {
    seed(makeNode());
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(container.querySelector('.vs-avatar-tracking-grace')).toBeNull();
    fireEvent.click(container.querySelector('.vs-section-avatar-animation')!);
    expect(container.querySelector('.vs-avatar-tracking-grace')).not.toBeNull();
    expect(
      container.querySelector('.vs-avatar-blend-transition')
    ).not.toBeNull();
    expect(foldOpen('section:avatar.animation', false)).toBe(true);
    fireEvent.click(container.querySelector('.vs-section-transform')!);
    expect(container.querySelector('.vs-transform-position')).toBeNull();
    expect(foldOpen('section:transform', true)).toBe(false);
  });

  it('Tracking holds the motion filter and the tracking mix', () => {
    seed(makeNode());
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(container.querySelector('.vs-section-avatar-tracking')!);
    expect(container.querySelector('.vs-pose-filter-preset')).not.toBeNull();
    expect(container.querySelector('.vs-mix-open')).not.toBeNull();
    expect(screen.getByText(tp('avatar.poseFilter.advanced'))).toBeTruthy();
  });

  it('Advanced holds forearm twist and the editor-only debug toggle', () => {
    seed(makeNode({ properties: { forceTwistBone: true } }));
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(container.querySelector('.vs-section-avatar-advanced')!);
    expect(container.querySelector('.vs-avatar-twist-force')).not.toBeNull();
    expect(
      container.querySelector('.vs-avatar-twist-exclude-sleeves')
    ).not.toBeNull();
    expect(container.querySelector('.vs-avatar-fbx-debug')).not.toBeNull();
  });

  it('the Model section shows the file path', () => {
    seed(makeNode({ filePath: 'assets/kiraya.vrm' }));
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByText(tp('file.header'))).toBeTruthy();
    // The field shows the asset's name with the url as its tooltip; the File
    // row spells the path out.
    expect(
      screen
        .getAllByTitle('assets/kiraya.vrm')
        .some((el) => el.textContent === 'assets/kiraya.vrm')
    ).toBe(true);
  });

  it('the name row carries the kind as the icon name and a help button', () => {
    seed(makeNode());
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByRole('img', { name: 'Avatar' })).toBeTruthy();
    expect(screen.getByLabelText(tp('name'))).toBeTruthy();
    expect(screen.queryByText(tp('header'))).toBeNull();
  });
});

describe('Face section', () => {
  const exprs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  it('shows the first five expressions, then "N more…"', () => {
    seed(makeNode());
    useEditorStore.setState({
      vrmExpressionsByNode: { 'node-1': exprs },
      vrmMorphTargetsByNode: { 'node-1': ['m1', 'm2'] },
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(container.querySelector('.vs-section-avatar-face')!);
    expect(screen.getByText('e')).toBeTruthy();
    expect(screen.queryByText('f')).toBeNull();
    fireEvent.click(
      screen.getByText(tp('avatar.moreExpressions', { count: 3 }))
    );
    expect(screen.getByText('h')).toBeTruthy();
    // The morph target list stays folded until asked for.
    expect(screen.queryByText('m1')).toBeNull();
    fireEvent.click(container.querySelector('.vs-face-morph-list')!);
    expect(screen.getByText('m1')).toBeTruthy();
  });

  it('is absent until the model lists expressions or morph targets', () => {
    seed(makeNode());
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(container.querySelector('.vs-section-avatar-face')).toBeNull();
  });
});

describe('other kinds', () => {
  it('a model shows only Model, Animation and Transform', () => {
    seed(makeNode({ kind: 'model' }));
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(sections(container).map(([t]) => t)).toEqual([
      tp('avatar.modelHeader'),
      tp('avatar.animationHeader'),
      tp('transform.header'),
    ]);
  });

  it('a light gets folding headers for Transform and its own section', () => {
    seed(
      makeNode({
        kind: 'light',
        components: { light: { type: 'light', lightType: 'point' } },
      })
    );
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(sections(container)).toEqual([
      [tp('transform.header'), true],
      [tp('light.header'), true],
    ]);
    fireEvent.click(container.querySelector('.vs-section-light-header')!);
    expect(container.querySelector('.vs-light-type')).toBeNull();
  });

  it('a directional audio source folds Playback and Spatial independently', () => {
    seed(
      makeNode({
        kind: 'audio',
        components: { audio: { audioType: 'directional' } },
      })
    );
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(
      container.querySelector('.vs-section-audio-spatialHeader')
    ).not.toBeNull();
    fireEvent.click(
      container.querySelector('.vs-section-audio-playbackHeader')!
    );
    expect(sections(container).map(([t]) => t)).toContain(
      tp('audio.spatialHeader')
    );
    expect(screen.getByText(tp('audio.refDistance'))).toBeTruthy();
  });

  it('Live2D folds its settings without hiding Parameter mapping', () => {
    seed(makeNode({ kind: 'live2d' }));
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(container.querySelector('.vs-section-live2d-header')!);
    expect(sections(container)).toContainEqual([
      tp('live2d.paramMapping'),
      true,
    ]);
    expect(screen.getByText(tp('live2d.paramFooter'))).toBeTruthy();
  });
});

describe('embedded in the multi-selection panel', () => {
  it('keeps Opacity and Shadows, without name and position', () => {
    seed(makeNode());
    const { container } = renderWithProviders(
      <PropertiesPanel embeddedNodeId="node-1" />
    );
    expect(container.querySelector('.vs-transform-opacity')).not.toBeNull();
    expect(container.querySelector('.vs-transform-cast-shadow')).not.toBeNull();
    expect(container.querySelector('.vs-transform-position')).toBeNull();
    expect(container.querySelector('.vs-node-name')).toBeNull();
  });
});
