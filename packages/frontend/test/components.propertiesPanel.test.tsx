import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DialogProvider } from '../src/components/DialogProvider';
import {
  renderWithProviders,
  screen,
  fireEvent,
  act,
  i18n,
} from './helpers/render';
import { useLogicViewStore } from '../src/store/logicViewStore';
import { type StageObject } from '../src/store/editorTypes';

// PropertiesPanel pulls in network + media + 3D-adjacent modules; stub the ones
// that aren't relevant to rendering a plain node's inspector.
vi.mock('../src/api/client', async (importOriginal) => ({
  // any api.* call resolves to a no-op promise
  api: new Proxy({}, { get: () => () => Promise.resolve({}) }),
  // Logic documents → records (the node inspector reads the open graph).
  mapLogic: (await importOriginal<typeof import('../src/api/client')>())
    .mapLogic,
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
  ComposeLayerProperties: ({ layer }: { layer: { id: string } }) => (
    <div data-testid="compose-layer-props">{layer.id}</div>
  ),
}));
vi.mock('../src/vrmRegistry', () => ({
  getVrm: () => undefined,
}));
vi.mock('../src/components/editor/materialOverrides', () => ({
  getMaterialSlots: () => [],
}));
vi.mock('../src/particleTextures', () => ({
  getBuiltinParticleTextures: () => [],
  builtinParticleTextureUrl: () => '',
}));

import { PropertiesPanel } from '../src/components/editor/PropertiesPanel';
import { docsOf, seedEditor, testPeer } from './helpers/mesh';
import { foldOpen } from '../src/lib/folds';
import { putDoc } from './helpers/mesh';

/** Open the Stylized Tracking rig section unless it is open already (it
 *  remembers its state between renders, lib/folds.ts). */
function openRigSection(container: HTMLElement): HTMLElement {
  if (!foldOpen('section:stylizedTracking.rigSection', false))
    fireEvent.click(rigHeader());
  return container;
}

const tp = (key: string) => i18n.t(key, { ns: 'properties' });

/** The rig section's header button; its name carries the bone count. */
const rigHeader = () =>
  screen.getByRole('button', {
    name: new RegExp(`^${tp('stylizedTracking.rigSection')} ?\\(\\d+\\)$`),
  });

const makeNode = (over: Partial<StageObject> = {}): StageObject => ({
  id: 'node-1',
  rootSceneNodeId: 'scene-1',
  projectId: 'proj-1',
  parentId: null,
  name: 'My Group',
  kind: 'group',
  components: {},
  ...over,
});

/** Reset only the store slices the panel reads, preserving the action fns. */
function seed(partial: Record<string, unknown>) {
  seedEditor({
    nodes: [],
    selectedNodeId: null,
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
    ...partial,
  });
}

beforeEach(() => {
  seed({});
});

describe('PropertiesPanel — scene settings', () => {
  it('renames the selected scene from its Name field', () => {
    seed({
      projectId: 'proj-1',
      sceneSelected: true,
      activeSceneId: 'scene-1',
      scenes: [{ id: 'scene-1', name: 'New Scene' }],
    });
    renderWithProviders(<PropertiesPanel />);
    const input = screen.getByLabelText(tp('scene.name')) as HTMLInputElement;
    expect(input.value).toBe('New Scene');
    fireEvent.change(input, { target: { value: '  Stage A ' } });
    fireEvent.blur(input);
    expect(
      docsOf<{ id: string; name: string }>('scene_node').find(
        (d) => d.id === 'scene-1'
      )?.name
    ).toBe('Stage A');
  });

  it('puts the old name back when the field is emptied', () => {
    seed({
      projectId: 'proj-1',
      sceneSelected: true,
      activeSceneId: 'scene-1',
      scenes: [{ id: 'scene-1', name: 'Keep' }],
    });
    renderWithProviders(<PropertiesPanel />);
    const input = screen.getByLabelText(tp('scene.name')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    expect(input.value).toBe('Keep');
    expect(docsOf<{ name: string }>('scene_node')[0].name).toBe('Keep');
  });
});

describe('PropertiesPanel — selection branches', () => {
  it('shows the graphs-tab empty state when the graphs tab is active', () => {
    seed({ leftTab: 'graphs', activeLogicId: null });
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByText(tp('emptyState.graphsTabNoGraph'))).toBeTruthy();
  });

  it('graphs tab: one selected logic node shows the node inspector', () => {
    seed({ leftTab: 'graphs', activeLogicId: 'g1' });
    putDoc(testPeer().collection('logic'), {
      id: 'g1',
      ownerKind: 'project',
      ownerId: 'proj-1',
      name: 'Hug',
      enabled: true,
      descriptor: {
        id: 'g1',
        label: 'Hug',
        readonly: false,
        nodes: { a: { id: 'a', kind: 'demo', position: { x: 0, y: 0 } } },
        edges: {},
      },
    });
    useLogicViewStore.setState({ selectedSignalNodeId: 'a' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(container.querySelector('.vs-signal-inspector')).toBeTruthy();
    expect(screen.queryByText(tp('emptyState.graphsTab'))).toBeNull();
  });

  it('graphs tab: no single node selected (none, or several) keeps the hint', () => {
    seed({ leftTab: 'graphs', activeLogicId: 'g1' });
    useLogicViewStore.setState({ selectedSignalNodeId: null });
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByText(tp('emptyState.graphsTab'))).toBeTruthy();
  });

  it('delegates to ComposeLayerProperties for a selected compose layer', () => {
    seed({
      leftTab: 'compose',
      selectedComposeLayerId: 'layer-9',
      projectId: 'proj-1',
      composeLayers: [
        { id: 'layer-9', projectId: 'proj-1', name: 'L', kind: 'image' },
      ],
    });
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByTestId('compose-layer-props').textContent).toBe(
      'layer-9'
    );
  });
});

describe('PropertiesPanel — compose tab with a 3D node picked', () => {
  it('shows the node panel when a model is picked and no layer is selected', () => {
    const node = makeNode({ name: 'Picked Model' });
    seed({ leftTab: 'compose', nodes: [node], selectedNodeId: node.id });
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByDisplayValue('Picked Model')).toBeTruthy();
    expect(screen.getByText(tp('transform.position'))).toBeTruthy();
  });

  it('a selected compose layer wins over the picked node', () => {
    const node = makeNode({ name: 'Picked Model' });
    seed({
      leftTab: 'compose',
      nodes: [node],
      selectedNodeId: node.id,
      selectedComposeLayerId: 'layer-9',
      projectId: 'proj-1',
      composeLayers: [
        { id: 'layer-9', projectId: 'proj-1', name: 'L', kind: 'image' },
      ],
    });
    renderWithProviders(<PropertiesPanel />);
    expect(screen.getByTestId('compose-layer-props')).toBeTruthy();
    expect(screen.queryByDisplayValue('Picked Model')).toBeNull();
  });
});

describe('PropertiesPanel — node inspector', () => {
  it('renders the selected node name + transform controls', () => {
    const node = makeNode({ name: 'Hero Rig' });
    seed({ nodes: [node], selectedNodeId: node.id });
    renderWithProviders(<PropertiesPanel />);

    // Name field reflects the node.
    expect(
      (screen.getByDisplayValue('Hero Rig') as HTMLInputElement).value
    ).toBe('Hero Rig');
    // Transform group labels render (i18n-resolved, so locale-proof).
    expect(screen.getByText(tp('transform.position'))).toBeTruthy();
    expect(screen.getByText(tp('transform.rotation'))).toBeTruthy();
    expect(screen.getByText(tp('transform.scale'))).toBeTruthy();
  });

  it('editing the name and blurring writes through to the store', () => {
    const node = makeNode({ name: 'Old Name' });
    seed({ nodes: [node], selectedNodeId: node.id });
    renderWithProviders(<PropertiesPanel />);

    const input = screen.getByDisplayValue('Old Name') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'New Name' } });
    fireEvent.blur(input);

    expect(docsOf<{ name: string }>('scene_node')[0].name).toBe('New Name');
  });
});

// ---------------------------------------------------------------------------
// Stylized Tracking (pose_stylizer) behavior panel
// ---------------------------------------------------------------------------

const STYLIZER_KIND = {
  kind: 'pose_stylizer',
  label: 'Stylized Tracking',
  icon: '🎭',
  description: 'Stylizes tracking.',
  applicableTo: ['avatar'],
  defaultConfig: {},
};

/** Select a pose_stylizer behavior so PropertiesPanel renders its panel. */
function seedStylizer(config: Record<string, unknown> = {}) {
  // Most rig-editor tests target the per-bone list, so default these to it; the
  // simplified grid has its own suite below.
  if (!('rigMode' in config)) config = { ...config, rigMode: 'detailed' };
  seed({
    behaviors: [
      {
        id: 'beh-1',
        nodeId: 'node-1',
        kind: 'pose_stylizer',
        enabled: true,
        config,
      },
    ],
    behaviorKinds: [STYLIZER_KIND],
    selectedBehaviorId: 'beh-1',
  });
}

const cfgOf = () =>
  (docsOf<{ config?: Record<string, unknown> }>('behavior')[0].config ??
    {}) as Record<string, unknown>;

describe('PropertiesPanel — Stylized Tracking behavior', () => {
  it('renders the headline controls and both collapsible sections', () => {
    seedStylizer();
    renderWithProviders(<PropertiesPanel />);

    expect(screen.getByText(tp('stylizedTracking.amount'))).toBeTruthy();
    expect(screen.getByText(tp('stylizedTracking.strength'))).toBeTruthy();
    expect(screen.getByText(tp('stylizedTracking.lag'))).toBeTruthy();
    expect(screen.getByText(tp('stylizedTracking.restUnmapped'))).toBeTruthy();
    expect(
      screen.getByText(tp('stylizedTracking.responseSection'))
    ).toBeTruthy();
    // The rig section header carries the bone count.
    expect(rigHeader()).toBeTruthy();
  });

  it('defaults amount to fully stylized and follow-through to 0.08s', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    const amount = container.querySelector(
      '.vs-stylize-amount input[type="range"]'
    ) as HTMLInputElement;
    expect(amount.value).toBe('1');
    const lag = container.querySelector(
      '.vs-stylize-lag input'
    ) as HTMLInputElement;
    expect(lag.value).toBe('0.08');
  });

  it('writes the amount dial through to the behavior config', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    const amount = container.querySelector(
      '.vs-stylize-amount input[type="range"]'
    ) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: '0.4' } });
    expect(cfgOf().amount).toBeCloseTo(0.4, 6);
  });

  it('toggles restUnmapped', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    const box = container.querySelector(
      '.vs-stylize-rest-unmapped'
    ) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(cfgOf().restUnmapped).toBe(true);
  });

  it('shows response knobs seeded from the shared defaults and writes edits back', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(screen.getByText(tp('stylizedTracking.responseSection')));

    const maxRate = container.querySelector(
      '.vs-stylize-response-maxRate input'
    ) as HTMLInputElement;
    expect(maxRate.value).toBe('5'); // DEFAULT_STYLE_RESPONSE.maxRate

    fireEvent.change(maxRate, { target: { value: '2' } });
    expect((cfgOf().response as Record<string, unknown>).maxRate).toBe(2);
  });

  it('lists the stock rig bones and reveals a bone’s drivers when expanded', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(rigHeader());

    const headRow = container.querySelector('.vs-stylize-bone-head');
    expect(headRow).toBeTruthy();
    // Drivers are hidden until the row is expanded.
    expect(container.querySelector('.vs-stylize-drv-head-headYaw')).toBeNull();

    fireEvent.click(headRow!);
    expect(
      container.querySelector('.vs-stylize-drv-head-headYaw')
    ).toBeTruthy();
  });

  it('stores ONLY the edited bone as an override, seeded from the stock entry', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(rigHeader());
    fireEvent.click(container.querySelector('.vs-stylize-bone-head')!);

    // X / Y / Z — Y is the yaw column.
    const yaw = container.querySelectorAll(
      '.vs-stylize-drv-head-headYaw input'
    )[1] as HTMLInputElement;
    expect(yaw.value).toBe('20'); // DEFAULT_STYLE_RIG.head.drivers.headYaw[1]

    fireEvent.change(yaw, { target: { value: '35' } });

    const rig = cfgOf().rig as Record<
      string,
      { mode?: string; drivers?: Record<string, number[]> }
    >;
    expect(Object.keys(rig)).toEqual(['head']); // only the edited bone is stored
    expect(rig.head.drivers!.headYaw).toEqual([0, 35, 0]);
    // The rest of the stock entry came along, so the override is self-contained.
    expect(rig.head.mode).toBe('replace');
    expect(rig.head.drivers!.headPitch).toEqual([22, 0, 0]);
  });

  it('reset-rig clears every override back to stock', () => {
    seedStylizer({
      rig: {
        head: { mode: 'replace', lag: 0.2, drivers: { headYaw: [0, 35, 0] } },
      },
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(rigHeader());
    fireEvent.click(container.querySelector('.vs-stylize-reset-rig')!);
    expect(cfgOf().rig).toBeNull();
  });
});

describe('PropertiesPanel — Stylized Tracking rig presets', () => {
  const openRig = (container: HTMLElement) => openRigSection(container);

  const headYawField = (container: HTMLElement) => {
    // The bone row remembers that it is open (lib/folds.ts).
    if (!container.querySelector('.vs-stylize-drv-head-headYaw'))
      fireEvent.click(container.querySelector('.vs-stylize-bone-head')!);
    return container.querySelectorAll(
      '.vs-stylize-drv-head-headYaw input'
    )[1] as HTMLInputElement;
  };

  it('offers the full preset selection and defaults to follow', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    const sel = container.querySelector(
      '.vs-stylize-preset'
    ) as HTMLSelectElement;
    expect(sel.value).toBe('follow');
    expect([...sel.options].map((o) => o.value)).toEqual([
      'follow',
      'counter',
      'headOnly',
      'headOnlyCounter',
      'expressive',
    ]);
    // Every option is translated, not a raw key.
    for (const o of [...sel.options]) expect(o.textContent).not.toContain('.');
  });

  it('writes the chosen preset to the behavior config', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.change(container.querySelector('.vs-stylize-preset')!, {
      target: { value: 'counter' },
    });
    expect(cfgOf().preset).toBe('counter');
  });

  it('re-baselines the rig editor on the selected preset', () => {
    // follow: the head carries 20° of yaw; counter cranks it to 38° because the
    // torso is subtracting instead of adding.
    seedStylizer({ preset: 'follow' });
    const a = renderWithProviders(<PropertiesPanel />);
    openRig(a.container);
    expect(headYawField(a.container).value).toBe('20');
    a.unmount();

    seedStylizer({ preset: 'counter' });
    const b = renderWithProviders(<PropertiesPanel />);
    openRig(b.container);
    expect(headYawField(b.container).value).toBe('38');
  });

  it('shows the torso countering the head under the counter preset', () => {
    seedStylizer({ preset: 'counter' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    fireEvent.click(container.querySelector('.vs-stylize-bone-hips')!);
    const hipsYaw = container.querySelectorAll(
      '.vs-stylize-drv-hips-headYaw input'
    )[1] as HTMLInputElement;
    expect(parseFloat(hipsYaw.value)).toBeLessThan(0);
  });

  it('seeds an override from the SELECTED preset when a bone is edited', () => {
    seedStylizer({ preset: 'counter' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    const yaw = headYawField(container);
    fireEvent.change(yaw, { target: { value: '42' } });

    const rig = cfgOf().rig as Record<
      string,
      { drivers?: Record<string, number[]> }
    >;
    expect(rig.head.drivers!.headYaw).toEqual([0, 42, 0]);
    // The untouched drivers came from counter (37), not follow (22).
    expect(rig.head.drivers!.headPitch).toEqual([37, 0, 0]);
  });
});

describe('PropertiesPanel — presets that reach past the rig', () => {
  const openResponse = () => {
    // The section remembers that it is open (lib/folds.ts).
    if (!foldOpen('section:stylizedTracking.responseSection', false))
      fireEvent.click(screen.getByText(tp('stylizedTracking.responseSection')));
  };

  it('headOnly drops the body-driven bones from the rig editor', () => {
    seedStylizer({ preset: 'headOnly' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(rigHeader());
    // The forearms exist only for body follow-through, so headOnly loses them.
    expect(container.querySelector('.vs-stylize-bone-leftLowerArm')).toBeNull();
    expect(container.querySelector('.vs-stylize-bone-chest')).toBeTruthy();
  });

  it('shows only head drivers on a headOnly bone', () => {
    seedStylizer({ preset: 'headOnly' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(rigHeader());
    fireEvent.click(container.querySelector('.vs-stylize-bone-chest')!);
    expect(
      container.querySelector('.vs-stylize-drv-chest-headYaw')
    ).toBeTruthy();
    expect(container.querySelector('.vs-stylize-drv-chest-bodyYaw')).toBeNull();
  });

  it('expressive re-baselines the response fields from its own preset values', () => {
    seedStylizer({ preset: 'follow' });
    const a = renderWithProviders(<PropertiesPanel />);
    openResponse();
    expect(
      (
        a.container.querySelector(
          '.vs-stylize-response-headRange input'
        ) as HTMLInputElement
      ).value
    ).toBe('45');
    a.unmount();

    seedStylizer({ preset: 'expressive' });
    const b = renderWithProviders(<PropertiesPanel />);
    openResponse();
    expect(
      (
        b.container.querySelector(
          '.vs-stylize-response-headRange input'
        ) as HTMLInputElement
      ).value
    ).toBe('30');
  });

  it('expressive re-baselines follow-through too', () => {
    seedStylizer({ preset: 'expressive' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    const lag = container.querySelector(
      '.vs-stylize-lag input'
    ) as HTMLInputElement;
    expect(lag.value).toBe('0.12');
  });

  it('a user response edit still wins over the preset baseline', () => {
    seedStylizer({ preset: 'expressive', response: { headRange: 60 } });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openResponse();
    expect(
      (
        container.querySelector(
          '.vs-stylize-response-headRange input'
        ) as HTMLInputElement
      ).value
    ).toBe('60');
    // …and an untouched field still comes from the preset.
    expect(
      (
        container.querySelector(
          '.vs-stylize-response-bodyRange input'
        ) as HTMLInputElement
      ).value
    ).toBe('18');
  });

  it('reset response clears both the response override and the lag override', () => {
    seedStylizer({
      preset: 'expressive',
      response: { headRange: 60 },
      lag: 0.4,
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openResponse();
    fireEvent.click(container.querySelector('.vs-stylize-reset-response')!);
    expect(cfgOf().response).toEqual({});
    expect(cfgOf().lag).toBeNull();
  });
});

describe('PropertiesPanel — Stylized Tracking strength', () => {
  const slider = (container: HTMLElement, cls: string) =>
    container.querySelector(`${cls} input[type="range"]`) as HTMLInputElement;

  it('defaults to the neutral 1× and offers a 0–2 range', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    const s = slider(container, '.vs-stylize-strength');
    expect(s.value).toBe('1');
    expect(s.min).toBe('0');
    expect(s.max).toBe('2');
  });

  it('writes the multiplier through to the behavior config', () => {
    seedStylizer();
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.change(slider(container, '.vs-stylize-strength'), {
      target: { value: '1.6' },
    });
    expect(cfgOf().strength).toBeCloseTo(1.6, 6);
  });

  it('is a separate control from the blend dial', () => {
    seedStylizer({ amount: 0.4, strength: 1.5 });
    const { container } = renderWithProviders(<PropertiesPanel />);
    expect(slider(container, '.vs-stylize-amount').value).toBe('0.4');
    expect(slider(container, '.vs-stylize-strength').value).toBe('1.5');
    // Editing one leaves the other alone.
    fireEvent.change(slider(container, '.vs-stylize-strength'), {
      target: { value: '2' },
    });
    expect(cfgOf().amount).toBe(0.4);
    expect(cfgOf().strength).toBe(2);
  });

  it('labels the pair distinguishably (blend vs multiplier)', () => {
    expect(tp('stylizedTracking.amount')).not.toBe(
      tp('stylizedTracking.strength')
    );
  });
});

describe('PropertiesPanel — contrapposto head-only preset', () => {
  it('re-baselines the rig editor on headOnlyCounter', () => {
    seedStylizer({ preset: 'headOnlyCounter' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(rigHeader());
    fireEvent.click(container.querySelector('.vs-stylize-bone-chest')!);
    // Torso counters the head turn → negative yaw.
    const chestYaw = container.querySelectorAll(
      '.vs-stylize-drv-chest-headYaw input'
    )[1] as HTMLInputElement;
    expect(parseFloat(chestYaw.value)).toBeLessThan(0);
    // …and it stays head-only: no body drivers offered on the bone.
    expect(container.querySelector('.vs-stylize-drv-chest-bodyYaw')).toBeNull();
  });

  it('shows the nod weaker on the torso than the turn', () => {
    seedStylizer({ preset: 'headOnlyCounter' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    fireEvent.click(rigHeader());
    fireEvent.click(container.querySelector('.vs-stylize-bone-chest')!);
    const nodX = parseFloat(
      (
        container.querySelectorAll(
          '.vs-stylize-drv-chest-headPitch input'
        )[0] as HTMLInputElement
      ).value
    );
    const turnY = parseFloat(
      (
        container.querySelectorAll(
          '.vs-stylize-drv-chest-headYaw input'
        )[1] as HTMLInputElement
      ).value
    );
    expect(Math.abs(nodX)).toBeLessThan(Math.abs(turnY));
  });
});

describe('PropertiesPanel — simplified rig editor', () => {
  const openRig = (container: HTMLElement) => openRigSection(container);
  const cellInput = (container: HTMLElement, row: string, col: string) =>
    container.querySelector(
      `.vs-stylize-cell-${row}-${col} input`
    ) as HTMLInputElement;

  it('is the default editor for a new behavior', () => {
    seedStylizer({ rigMode: undefined });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    expect(
      (container.querySelector('.vs-stylize-rigmode') as HTMLSelectElement)
        .value
    ).toBe('simple');
  });

  it('renders a 9-row x 6-column grid — the extra rows are the body shift', () => {
    seedStylizer({ rigMode: 'simple' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    expect(
      container.querySelectorAll('[class^="vs-stylize-cell-"]')
    ).toHaveLength(54);
  });

  it('shows the body shift in hip-height fractions, not degrees', () => {
    seedStylizer({ rigMode: 'simple', preset: 'follow' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    const side = cellInput(container, 'shiftSide', 'bodySway');
    expect(parseFloat(side.value)).toBeGreaterThan(0);
    expect(parseFloat(side.value)).toBeLessThan(1);
  });

  it('writes a shift edit as a section-total override like any other row', () => {
    seedStylizer({ rigMode: 'simple' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    fireEvent.change(cellInput(container, 'shiftSide', 'bodySway'), {
      target: { value: '0.25' },
    });
    expect(
      (cfgOf().simpleRig as Record<string, Record<string, number>>).shiftSide
        .bodySway
    ).toBeCloseTo(0.25, 6);
  });

  it('shows the preset’s own totals, and the head counter as a negative cell', () => {
    seedStylizer({ rigMode: 'simple', preset: 'follow' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    // follow's bodyYaw chain sums to 26 across hips/spine/chest/upperChest.
    expect(cellInput(container, 'bodyTurn', 'bodyTurn').value).toBe('26');
    // The head counter-rotating against body sway is an off-diagonal negative.
    expect(
      parseFloat(cellInput(container, 'headTilt', 'bodySway').value)
    ).toBeLessThan(0);
  });

  it('writes an edited cell as a section-total override', () => {
    seedStylizer({ rigMode: 'simple' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    fireEvent.change(cellInput(container, 'bodyTurn', 'bodyTurn'), {
      target: { value: '52' },
    });
    expect(
      (cfgOf().simpleRig as Record<string, Record<string, number>>).bodyTurn
        .bodyTurn
    ).toBe(52);
  });

  it('reveals a head-only preset at a glance — empty diagonal, live cross cell', () => {
    seedStylizer({ rigMode: 'simple', preset: 'headOnly' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    expect(cellInput(container, 'bodyTurn', 'bodyTurn').value).toBe('0');
    expect(
      parseFloat(cellInput(container, 'bodyTurn', 'headTurn').value)
    ).toBeGreaterThan(0);
  });

  it('every preset populates the grid', () => {
    for (const preset of [
      'follow',
      'counter',
      'headOnlyCounter',
      'expressive',
    ]) {
      seedStylizer({ rigMode: 'simple', preset });
      const { container, unmount } = renderWithProviders(<PropertiesPanel />);
      openRig(container);
      expect(
        parseFloat(cellInput(container, 'headTurn', 'headTurn').value),
        preset
      ).not.toBe(0);
      unmount();
    }
  });

  it('switching to per-bone BAKES the running rig so the pose cannot jump', () => {
    seedStylizer({
      rigMode: 'simple',
      simpleRig: { bodyTurn: { bodyTurn: 52 } },
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    fireEvent.change(container.querySelector('.vs-stylize-rigmode')!, {
      target: { value: 'detailed' },
    });

    const cfg = cfgOf();
    expect(cfg.rigMode).toBe('detailed');
    expect(cfg.simpleRig).toBeNull();
    // The compiled rig landed in the per-bone overrides, doubled as asked.
    const rig = cfg.rig as Record<
      string,
      { drivers: Record<string, number[]> }
    >;
    const total = ['hips', 'spine', 'chest', 'upperChest'].reduce(
      (sum, b) => sum + (rig[b]?.drivers.bodyYaw?.[1] ?? 0),
      0
    );
    expect(total).toBeCloseTo(52, 6);
  });

  it('switching back to simplified needs no data change', () => {
    seedStylizer({ rigMode: 'detailed' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    fireEvent.change(container.querySelector('.vs-stylize-rigmode')!, {
      target: { value: 'simple' },
    });
    expect(cfgOf().rigMode).toBe('simple');
    expect(cfgOf().simpleRig ?? null).toBeNull();
  });

  it('the per-bone list is baselined on the rig the simplified view produced', () => {
    // Bake a doubled body turn, then read it back off a bone row.
    seedStylizer({
      rigMode: 'simple',
      simpleRig: { bodyTurn: { bodyTurn: 52 } },
    });
    const a = renderWithProviders(<PropertiesPanel />);
    openRig(a.container);
    fireEvent.change(a.container.querySelector('.vs-stylize-rigmode')!, {
      target: { value: 'detailed' },
    });
    const baked = cfgOf().rig as Record<
      string,
      { drivers: Record<string, number[]> }
    >;
    a.unmount();

    seedStylizer({ rigMode: 'detailed', rig: baked });
    const b = renderWithProviders(<PropertiesPanel />);
    openRig(b.container);
    fireEvent.click(b.container.querySelector('.vs-stylize-bone-chest')!);
    const chestYaw = (
      b.container.querySelectorAll(
        '.vs-stylize-drv-chest-bodyYaw input'
      )[1] as HTMLInputElement
    ).value;
    expect(parseFloat(chestYaw)).toBeCloseTo(14, 6); // follow's 7, doubled
  });
});

describe('PropertiesPanel — presets stay live in both editors', () => {
  const openRig = (container: HTMLElement) => openRigSection(container);
  const cellInput = (container: HTMLElement, row: string, col: string) =>
    container.querySelector(
      `.vs-stylize-cell-${row}-${col} input`
    ) as HTMLInputElement;

  it('the preset dropdown re-baselines the simplified grid', () => {
    seedStylizer({ rigMode: 'simple', preset: 'follow' });
    const a = renderWithProviders(<PropertiesPanel />);
    openRig(a.container);
    const followHead = cellInput(a.container, 'headTurn', 'headTurn').value;
    a.unmount();

    seedStylizer({ rigMode: 'simple', preset: 'counter' });
    const b = renderWithProviders(<PropertiesPanel />);
    openRig(b.container);
    expect(cellInput(b.container, 'headTurn', 'headTurn').value).not.toBe(
      followHead
    );
  });

  it('leaving the simplified editor with no edits pins NOTHING', () => {
    seedStylizer({ rigMode: 'simple' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    fireEvent.change(container.querySelector('.vs-stylize-rigmode')!, {
      target: { value: 'detailed' },
    });
    // An empty bake must leave the preset completely in charge.
    expect(cfgOf().rig).toBeNull();
  });

  it('baking one edited cell leaves the rest of the rig on the preset', () => {
    seedStylizer({
      rigMode: 'simple',
      preset: 'follow',
      simpleRig: { bodyTurn: { bodyTurn: 52 } },
    });
    const { container } = renderWithProviders(<PropertiesPanel />);
    openRig(container);
    fireEvent.change(container.querySelector('.vs-stylize-rigmode')!, {
      target: { value: 'detailed' },
    });
    const rig = cfgOf().rig as Record<string, unknown>;
    // Only the body chain + the arms riding with it are pinned…
    expect(Object.keys(rig)).toContain('chest');
    // …the head is left free to follow the preset.
    expect(Object.keys(rig)).not.toContain('head');
    expect(Object.keys(rig)).not.toContain('neck');
  });
});

describe('PropertiesPanel — Live2D section (U46)', () => {
  it('renders its labels in German and drops the dev note', async () => {
    const node = makeNode({ kind: 'live2d', name: 'Puppet' });
    seed({ nodes: [node], selectedNodeId: node.id });
    await i18n.changeLanguage('de');
    try {
      const { container } = renderWithProviders(<PropertiesPanel />);
      expect(screen.getByText('Ausrichtung')).toBeTruthy();
      expect(screen.getByText('Parameter-Zuordnung')).toBeTruthy();
      expect(container.textContent).not.toContain('Facing');
      expect(container.textContent).not.toContain('in-browser verification');
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});

describe('PropertiesPanel — kind badge (U51)', () => {
  it('names the kind like the Create palette, in the UI language', async () => {
    const node = makeNode({
      kind: 'light',
      name: 'Lamp',
      components: { light: { type: 'light', lightType: 'point' } },
    });
    seed({ nodes: [node], selectedNodeId: node.id });
    await i18n.changeLanguage('de');
    try {
      renderWithProviders(<PropertiesPanel />);
      expect(screen.getByRole('img', { name: 'Punktlicht' })).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('shows a friendly name, not the kind id', () => {
    const node = makeNode({ kind: 'text_troika', name: 'Title' });
    seed({ nodes: [node], selectedNodeId: node.id });
    const { container } = renderWithProviders(
      <DialogProvider>
        <PropertiesPanel />
      </DialogProvider>
    );
    // The kind is the icon's name (its tooltip), beside the name field.
    expect(screen.getByRole('img', { name: 'Plain Text' })).toBeTruthy();
    expect(container.textContent).not.toContain('text_troika');
  });
});

// ---------------------------------------------------------------------------
// Light / camera fields bind to the document (no local copy)
// ---------------------------------------------------------------------------

describe('PropertiesPanel — light fields follow the document', () => {
  const lamp = (id: string, light?: Record<string, unknown>) =>
    makeNode({
      id,
      name: 'Lamp',
      kind: 'light',
      components: light ? { light: { type: 'light', ...light } } : {},
    });
  const lightOf = (id: string) =>
    docsOf<{ id: string; components: { light?: Record<string, unknown> } }>(
      'scene_node'
    ).find((d) => d.id === id)?.components.light ?? {};
  const commitIntensity = (value: string) => {
    const input = document.querySelector(
      '.vs-light-intensity input'
    ) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
  };

  it('an intensity edit keeps a colour changed elsewhere after the panel opened', () => {
    const node = lamp('lamp-1', {
      lightType: 'point',
      intensity: 1,
      color: '#ff0000',
    });
    seed({ projectId: 'proj-1', nodes: [node], selectedNodeId: node.id });
    renderWithProviders(<PropertiesPanel />);

    // Another tab (or undo) changes the colour while the panel is open.
    act(() => {
      testPeer()
        .collection('scene_node')
        .set(node.id, 'components.light.color', '#0000ff');
    });
    commitIntensity('5');

    expect(lightOf('lamp-1')).toMatchObject({ intensity: 5, color: '#0000ff' });
  });
});

describe('PropertiesPanel — transform fields follow the document', () => {
  const transformOf = (id: string) =>
    docsOf<{ id: string; components: { transform?: Record<string, unknown> } }>(
      'scene_node'
    ).find((d) => d.id === id)?.components.transform ?? {};

  it('a Y changed elsewhere while X is being typed survives the X commit', () => {
    const node = makeNode({
      id: 'tf-1',
      components: { transform: { type: 'transform', x: 1, y: 0, z: 0 } },
    });
    seed({ projectId: 'proj-1', nodes: [node], selectedNodeId: node.id });
    const { container } = renderWithProviders(<PropertiesPanel />);
    const [x, y] = Array.from(
      container.querySelectorAll('.vs-transform-position input')
    ) as HTMLInputElement[];

    fireEvent.focus(x!);
    fireEvent.change(x!, { target: { value: '2' } });
    act(() => {
      testPeer()
        .collection('scene_node')
        .set(node.id, 'components.transform.y', 7);
    });
    expect(y!.value).toBe('7');
    fireEvent.keyDown(x!, { key: 'Enter' });
    fireEvent.blur(x!);

    expect(transformOf(node.id)).toMatchObject({ x: 2, y: 7, z: 0 });
  });
});

describe('PropertiesPanel — receiver and lipsync fields follow the document', () => {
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
      projectId: 'proj-1',
      behaviors: [{ id, nodeId: 'node-1', kind: k, enabled: true, config }],
      behaviorKinds: [kind(k)],
      selectedBehaviorId: id,
    });
  const configOf = (id: string) =>
    (docsOf<{ id: string; config?: Record<string, unknown> }>('behavior').find(
      (d) => d.id === id
    )?.config ?? {}) as Record<string, any>;
  const external = (id: string, path: string, value: unknown) =>
    act(() => {
      testPeer().collection('behavior').set(id, path, value);
    });
  const NODE_CONFIG = {
    arkit_fcl_cfg: { enabled: true, mapping: null },
    arkit_expr_cfg: { enabled: false, mapping: null },
    arkit_pass_cfg: { enabled: false, mapping: null },
  };

  it('a receiver without mapper settings gets the defaults, not as an undo step', () => {
    seedBehavior('vmc-0', 'vmc_receiver', { port: 39539 });
    testPeer().clearUndoHistory();
    renderWithProviders(<PropertiesPanel />);

    expect(configOf('vmc-0').nodeConfig).toEqual(NODE_CONFIG);
    expect(testPeer().undoStatus().canUndo).toBe(false);
  });

  it('mapper settings removed while the panel is open are filled in again', () => {
    seedBehavior('ifm-0', 'ifacialmocap_receiver', { nodeConfig: NODE_CONFIG });
    renderWithProviders(<PropertiesPanel />);

    external('ifm-0', 'config.nodeConfig', null);

    expect(configOf('ifm-0').nodeConfig).toEqual(NODE_CONFIG);
  });

  it('a mapper switch writes only its own field', () => {
    seedBehavior('vmc-1', 'vmc_receiver', { nodeConfig: NODE_CONFIG });
    renderWithProviders(<PropertiesPanel />);

    external('vmc-1', 'config.nodeConfig.arkit_pass_cfg.enabled', true);
    const fcl = screen.getByText('VRoid Blendshapes')
      .previousElementSibling as HTMLInputElement;
    fireEvent.click(fcl);

    expect(configOf('vmc-1').nodeConfig).toMatchObject({
      arkit_fcl_cfg: { enabled: false },
      arkit_pass_cfg: { enabled: true },
    });
  });

  it('the host field shows a host set elsewhere and a blur keeps it', () => {
    seedBehavior('vmc-2', 'vmc_receiver', {
      host: '0.0.0.0',
      nodeConfig: NODE_CONFIG,
    });
    renderWithProviders(<PropertiesPanel />);

    external('vmc-2', 'config.host', '192.168.1.5');
    const host = screen.getByPlaceholderText('0.0.0.0') as HTMLInputElement;
    expect(host.value).toBe('192.168.1.5');
    fireEvent.focus(host);
    fireEvent.blur(host);

    expect(configOf('vmc-2').host).toBe('192.168.1.5');
  });

  it('lipsync sensitivity shows a value set elsewhere and a blur keeps it', () => {
    seedBehavior('lip-1', 'lipsync_processor', { sensitivity: 1 });
    const { container } = renderWithProviders(<PropertiesPanel />);

    external('lip-1', 'config.sensitivity', 2);
    const input = container.querySelector(
      'input[type="number"][step="0.05"]'
    ) as HTMLInputElement;
    expect(input.value).toBe('2');
    fireEvent.focus(input);
    fireEvent.blur(input);

    expect(configOf('lip-1').sensitivity).toBe(2);
  });
});
