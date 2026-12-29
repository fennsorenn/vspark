/**
 * Whole-object writes in the Properties panel: a write must not revert a
 * value changed elsewhere, store a default over a field nobody touched,
 * commit a value that is only in flight, or fail to remove what the edit
 * removes.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  renderWithProviders,
  screen,
  fireEvent,
  act,
  i18n,
} from './helpers/render';
import { useLiveViewStore } from '../src/store/liveViewStore';
import { type StageObject } from '../src/store/editorTypes';
import { DialogProvider } from '../src/components/DialogProvider';

vi.mock('../src/api/client', () => ({
  api: new Proxy({}, { get: () => () => Promise.resolve({}) }),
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
vi.mock('../src/components/editor/ComposeLayerProperties', () => ({
  ComposeLayerProperties: () => null,
}));
vi.mock('../src/vrmRegistry', () => ({ getVrm: () => undefined }));
vi.mock('../src/components/editor/materialOverrides', () => ({
  getMaterialSlots: () => [],
}));
vi.mock('../src/particleTextures', () => ({
  getBuiltinParticleTextures: () => [],
  builtinParticleTextureUrl: () => '',
}));

import { PropertiesPanel } from '../src/components/editor/PropertiesPanel';
import { docsOf, seedEditor, testPeer } from './helpers/mesh';

const tp = (key: string) => i18n.t(key, { ns: 'properties' });

const makeNode = (over: Partial<StageObject>): StageObject => ({
  id: 'node-1',
  rootSceneNodeId: 'scene-1',
  projectId: 'proj-1',
  parentId: null,
  name: 'N',
  kind: 'group',
  components: {},
  ...over,
});

function seed(partial: Record<string, unknown>) {
  seedEditor({
    nodes: [],
    selectedNodeId: null,
    selectedBehaviorId: null,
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
    liveNodes: {},
    projectId: 'proj-1',
    ...partial,
  });
}

beforeEach(() => seed({}));

const nodeDoc = (id: string) =>
  docsOf<StageObject>('scene_node').find((d) => d.id === id)!;
const external = (rtype: string, id: string, path: string, value: unknown) =>
  act(() => {
    testPeer().collection(rtype).set(id, path, value);
  });

// ---------------------------------------------------------------------------

describe('3D text — content field and stored defaults', () => {
  const textNode = (id: string, text: Record<string, unknown>) =>
    makeNode({
      id,
      kind: 'text_troika',
      components: { text: { type: 'text', ...text } },
    });
  const renderPanel = () =>
    renderWithProviders(
      <DialogProvider>
        <PropertiesPanel />
      </DialogProvider>
    );
  const textOf = (id: string) =>
    (nodeDoc(id).components as { text: Record<string, unknown> }).text;

  it('leaving the content field untouched keeps content changed elsewhere', () => {
    const node = textNode('txt-a', { content: 'Hello', billboard: true });
    seed({ nodes: [node], selectedNodeId: node.id });
    renderPanel();

    external('scene_node', node.id, 'components.text.content', 'Changed');
    const input = screen.getByDisplayValue(/Hello|Changed/) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.blur(input);

    expect(textOf(node.id).content).toBe('Changed');
  });

  it('editing the content does not store a colour over the look', () => {
    // A new 3D text with a theme look has no colour of its own: its colour
    // follows the look (createKinds.ts). An own `color` overrides the look's
    // (textLookRef, TEXT_FIELD_VARS).
    const node = textNode('txt-b', {
      content: 'Hello',
      billboard: true,
      facing: 'screen',
      look: { id: 'builtin:text.plain', vars: {} },
    });
    seed({ nodes: [node], selectedNodeId: node.id });
    renderPanel();

    const input = screen.getByDisplayValue('Hello') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Hi' } });
    fireEvent.blur(input);

    expect(textOf(node.id).content).toBe('Hi');
    expect(textOf(node.id).color).toBeUndefined();
  });

  it('editing the content does not turn a world-facing text to the camera', () => {
    // No `billboard`: the renderer draws it world-facing (!!cfg.billboard).
    const node = textNode('txt-c', { content: 'Hello' });
    seed({ nodes: [node], selectedNodeId: node.id });
    renderPanel();

    const input = screen.getByDisplayValue('Hello') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Hi' } });
    fireEvent.blur(input);

    expect(textOf(node.id).billboard ?? false).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe('Live2D — settings write', () => {
  it('a settings toggle during a drag does not commit the in-flight transform', () => {
    const node = makeNode({
      id: 'l2d-1',
      kind: 'live2d',
      components: {
        transform: { type: 'transform', x: 0, y: 0, z: 0, opacity: 0.5 },
        live2d: { type: 'live2d', autoBlink: true, autoBreath: true },
      },
    });
    seed({ nodes: [node], selectedNodeId: node.id });
    renderWithProviders(<PropertiesPanel />);

    // A gesture (or another tab's drag tween) is moving the node: its live
    // transform is not committed state.
    act(() => {
      useLiveViewStore.getState().setLiveNode(node.id, { x: 3 });
    });
    const blink = screen.getByText(tp('live2d.autoBlink'))
      .nextElementSibling as HTMLInputElement;
    fireEvent.click(blink);

    const c = nodeDoc(node.id).components as Record<
      string,
      Record<string, unknown>
    >;
    expect(c.live2d!.autoBlink).toBe(false);
    expect(c.transform!.x).toBe(0);
  });
});

// ---------------------------------------------------------------------------

describe('behavior panels — removing an entry from a stored map', () => {
  const kind = (k: string) => ({
    kind: k,
    label: k,
    icon: '',
    description: '',
    applicableTo: ['avatar'],
    defaultConfig: {},
  });
  const seedBehavior = (id: string, k: string, config: object) =>
    seed({
      behaviors: [{ id, nodeId: 'node-1', kind: k, enabled: true, config }],
      behaviorKinds: [kind(k)],
      selectedBehaviorId: id,
    });
  const configOf = (id: string) =>
    (docsOf<{ id: string; config?: Record<string, unknown> }>('behavior').find(
      (d) => d.id === id
    )?.config ?? {}) as Record<string, any>;

  it('Manual calibration: "Reset bone" removes that bone while others stay', () => {
    seedBehavior('cal-1', 'manual_calibration', {
      calibrations: {
        hips: { multiplier: [2, 1, 1] },
        spine: { multiplier: [3, 1, 1] },
      },
    });
    renderWithProviders(<PropertiesPanel />);

    fireEvent.click(screen.getByText('hips', { exact: true }));
    fireEvent.click(screen.getByText('Reset bone'));

    expect(Object.keys(configOf('cal-1').calibrations).sort()).toEqual([
      'spine',
    ]);
  });
});

// ---------------------------------------------------------------------------

describe('camera effect panel — a value in flight', () => {
  it('editing one field does not commit another field’s preview', () => {
    const cam = makeNode({ id: 'cam-fx', kind: 'camera', name: 'Cam' });
    seed({
      nodes: [cam],
      cameraEffects: [
        {
          id: 'fx-1',
          nodeId: cam.id,
          kind: 'fx_brightness_contrast',
          enabled: true,
          config: { brightness: 0, contrast: 0 },
        },
      ],
      selectedEffect: { nodeId: cam.id, kind: 'fx_brightness_contrast' },
    });
    const { container } = renderWithProviders(<PropertiesPanel />);

    // Someone (another tab) is dragging brightness: a preview overlay.
    act(() => {
      testPeer()
        .collection('camera_effect')
        .set('fx-1', 'config.brightness', 0.5, { channel: 'preview' });
    });
    // Brightness, then contrast.
    const contrastInput = container.querySelectorAll('input')[1]!;
    fireEvent.focus(contrastInput);
    fireEvent.change(contrastInput, { target: { value: '0.3' } });
    fireEvent.keyDown(contrastInput, { key: 'Enter' });
    fireEvent.blur(contrastInput);

    const committed = testPeer()
      .store()
      .get<{ config: Record<string, number> }>('camera_effect', 'fx-1')!;
    expect(committed.config.contrast).toBe(0.3);
    expect(committed.config.brightness).toBe(0);
  });
});
