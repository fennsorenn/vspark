/**
 * The behavior panel (UX bundle B14): a selected behavior replaces the
 * Properties panel, with "← <owner>" back to the node it belongs to; one
 * header with a per-kind ?, an On / Off switch and a live status line; the
 * VMC receiver's folding Gaze / Face mappers / Calibration sections with the
 * IP chips under Host; and the Behaviors list at the end of an avatar.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import { renderWithProviders, screen, fireEvent, i18n } from './helpers/render';
import { useProjectStore } from '../src/store/projectStore';
import { useSelectionStore } from '../src/store/selectionStore';
import { useRigStore } from '../src/store/rigStore';
import { type StageObject } from '../src/store/editorTypes';
import { behaviorKindHelp } from '../src/components/editor/properties/kindHelp';

vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  fireSignalEvent: vi.fn(),
  updateScene: vi.fn(),
  api: {
    ...(await importOriginal<typeof import('../src/api/client')>()).api,
    getLocalIps: vi.fn(() => Promise.resolve(['192.168.1.20'])),
  },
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
import { docsOf, seedEditor, testPeer } from './helpers/mesh';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';

const tp = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'properties', ...opts });

const node = (over: Partial<StageObject> = {}): StageObject => ({
  id: 'node-1',
  rootSceneNodeId: 'scene-1',
  projectId: 'proj-1',
  parentId: null,
  name: 'Kiraya',
  kind: 'avatar',
  components: {},
  ...over,
});

const kind = (k: string, label: string, hasGraph = false) => ({
  kind: k,
  label,
  icon: '',
  description: `${label} description`,
  applicableTo: ['avatar'],
  defaultConfig: {},
  hasGraph,
});

const KINDS = [
  kind('vmc_receiver', 'VMC Receiver'),
  kind('breathing', 'Breathing'),
];

function seed(partial: Record<string, unknown>) {
  seedEditor({
    projectId: 'proj-1',
    nodes: [node(), node({ id: 'node-2', name: 'Other', kind: 'group' })],
    selectedNodeId: 'node-1',
    selectedBehaviorId: null,
    selectedEffect: null,
    selectedComposeLayerId: null,
    sceneSelected: false,
    scenes: [],
    behaviors: [
      {
        id: 'vmc-1',
        nodeId: 'node-1',
        kind: 'vmc_receiver',
        enabled: true,
        config: { port: 39539 },
      },
      {
        id: 'br-1',
        nodeId: 'node-1',
        kind: 'breathing',
        enabled: false,
        config: {},
      },
    ],
    behaviorKinds: KINDS,
    cameraEffects: [],
    composeLayers: [],
    assets: [],
    leftTab: 'scene',
    activeLogicId: null,
    ...partial,
  });
}

const behaviorDoc = (id: string) =>
  docsOf<{ id: string; enabled: boolean; config: Record<string, unknown> }>(
    'behavior'
  ).find((b) => b.id === id)!;

function setStatus(key: string, connected: boolean, tracking: boolean) {
  act(() => {
    putDoc(
      testPeer().collection('server_status'),
      { id: `tracking:${key}`, kind: 'tracking', key, connected, tracking },
      { channel: RUNTIME }
    );
  });
}

beforeEach(() => {
  useSelectionStore.setState({ selections: {} });
  useRigStore.setState({ vrmExpressionsByNode: {}, vrmMorphTargetsByNode: {} });
});

describe('a selected behavior replaces the panel', () => {
  it('shows only the behavior, with a way back to its node', () => {
    seed({ selectedBehaviorId: 'vmc-1' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    // The node's own fields are gone.
    expect(container.querySelector('.vs-node-name')).toBeNull();
    expect(container.querySelector('.vs-section-avatar-model')).toBeNull();
    expect(screen.getByRole('heading', { name: 'VMC Receiver' })).toBeTruthy();
    const back = container.querySelector('.vs-behavior-back')!;
    expect(back.textContent).toBe('← Kiraya');

    fireEvent.click(back);
    const st = useSelectionStore.getState();
    expect(st.selectedBehaviorId).toBeNull();
    expect(st.selectedNodeId).toBe('node-1');
    expect(container.querySelector('.vs-node-name')).not.toBeNull();
  });

  it('goes back to the owner, not to whichever node is selected', () => {
    seed({ selectedNodeId: 'node-2', selectedBehaviorId: 'vmc-1' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(container.querySelector('.vs-behavior-back')!);
    expect(useSelectionStore.getState().selectedNodeId).toBe('node-1');
  });

  it('goes back to scene settings with no node left selected', () => {
    seed({
      scenes: [{ id: 'scene-1', name: 'Stage' }],
      selectedNodeId: 'node-2',
      selectedBehaviorId: 'sc-1',
      behaviors: [
        {
          id: 'sc-1',
          nodeId: 'scene-1',
          kind: 'breathing',
          enabled: true,
          config: {},
        },
      ],
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    const back = container.querySelector('.vs-behavior-back')!;
    expect(back.textContent).toBe('← Stage');
    fireEvent.click(back);
    const st = useProjectStore.getState();
    const stSel = useSelectionStore.getState();
    expect(stSel.selectedBehaviorId).toBeNull();
    expect(stSel.selectedNodeId).toBeNull();
    expect(stSel.sceneSelected).toBe(true);
    expect(st.activeSceneId).toBe('scene-1');
  });

  it('leaves the way back out when the owner is not in the scene', () => {
    seed({
      nodes: [],
      selectedNodeId: null,
      selectedBehaviorId: 'vmc-1',
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(container.querySelector('.vs-behavior-back')).toBeNull();
    expect(screen.getByRole('heading', { name: 'VMC Receiver' })).toBeTruthy();
  });

  it('several selected nodes keep the multi-selection panel', () => {
    seed({ selectedBehaviorId: 'vmc-1' });
    useSelectionStore.setState({
      selections: { scene_node: { ids: ['node-1', 'node-2'] } },
    } as never);
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(container.querySelector('.vs-behavior-back')).toBeNull();
  });
});

describe('the behavior header', () => {
  it('On / Off switches the behavior, like the tree row', () => {
    seed({ selectedBehaviorId: 'vmc-1' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    const pill = container.querySelector('.vs-behavior-enabled')!;
    expect(pill.getAttribute('aria-pressed')).toBe('true');
    expect(pill.textContent).toBe(tp('behaviorPanel.on'));
    fireEvent.click(pill);
    expect(behaviorDoc('vmc-1').enabled).toBe(false);
    expect(pill.textContent).toBe(tp('behaviorPanel.off'));
    fireEvent.click(pill);
    expect(behaviorDoc('vmc-1').enabled).toBe(true);
  });

  it('the status line follows the tracking status', () => {
    seed({ selectedBehaviorId: 'vmc-1' });
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByRole('status').textContent).toBe(
      tp('behaviorPanel.status.waiting')
    );
    setStatus('vmc-1', true, false);
    expect(screen.getByRole('status').textContent).toBe(
      tp('behaviorPanel.status.receivingNoTracking')
    );
    setStatus('vmc-1', true, true);
    expect(screen.getByRole('status').textContent).toBe(
      tp('behaviorPanel.status.receivingTracking')
    );
  });

  it('a behavior that reports nothing has no status line', () => {
    seed({ selectedBehaviorId: 'br-1' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(container.querySelector('.vs-behavior-enabled')!.textContent).toBe(
      tp('behaviorPanel.off')
    );
  });

  it('every kind has a help section, with the intro as fallback', () => {
    expect(behaviorKindHelp('vmc_receiver')).toEqual({
      topic: 'behaviors',
      anchor: 'vmc',
    });
    expect(behaviorKindHelp('lipsync_processor').anchor).toBe('lipsync');
    expect(behaviorKindHelp('something_new').anchor).toBe('behaviors');
  });
});

describe('the VMC receiver layout', () => {
  /** The section header buttons, in order: [title, expanded]. */
  const sections = (container: HTMLElement) =>
    [...container.querySelectorAll('button.ui-fold-btn')].map((b) => [
      b.querySelector('span:not(.ui-fold-caret):not(.ui-fold-count)')!
        .textContent!,
      b.getAttribute('aria-expanded') === 'true',
    ]);

  it('folds into Gaze (closed), Face mappers and Calibration', () => {
    seed({ selectedBehaviorId: 'vmc-1' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(sections(container).slice(0, 3)).toEqual([
      [tp('eyeRange.header'), false],
      [tp('vmc.faceMappersHeader'), true],
      [tp('calibration.header'), true],
    ]);
    expect(container.querySelector('.vs-eye-range-enabled')).toBeNull();
    fireEvent.click(container.querySelector('.vs-section-behavior-gaze')!);
    expect(container.querySelector('.vs-eye-range-enabled')).not.toBeNull();
  });

  it('a local IP chip under Host sets the host', async () => {
    seed({ selectedBehaviorId: 'vmc-1' });
    renderWithProviders(<PropertiesPanel />);
    const chip = await screen.findByRole('button', { name: '192.168.1.20' });
    fireEvent.click(chip);
    expect(behaviorDoc('vmc-1').config.host).toBe('192.168.1.20');
  });
});

describe('the avatar Behaviors list', () => {
  it('lists the behaviors, and Settings › opens one', () => {
    seed({});
    const { container } = renderWithProviders(<PropertiesPanel />);
    const links = container.querySelectorAll('.vs-avatar-behavior-open');
    expect(links).toHaveLength(2);
    fireEvent.click(
      [...links].find(
        (l) =>
          l.getAttribute('title') ===
          tp('behaviorsList.openTip', { name: 'Breathing' })
      )!
    );
    expect(useSelectionStore.getState().selectedBehaviorId).toBe('br-1');
    expect(screen.getByRole('heading', { name: 'Breathing' })).toBeTruthy();
  });

  it('is left out while the avatar has no behaviors', () => {
    seed({ behaviors: [] });
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(container.querySelector('.vs-section-avatar-behaviors')).toBeNull();
  });
});
