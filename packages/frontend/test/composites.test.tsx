/**
 * Composites in the editor, on the tab's peer: a part can't be moved out of
 * its container or deleted on its own through any write helper; deleting a
 * composite while keeping its children dissolves it in the same undo step;
 * the Settings section writes every link of a setting as one undo step; and
 * Dissolve drops the marker. See @vspark/shared/composites.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import {
  COMPOSITE_EXTENSION_SDK as X,
  COMPOSITE_TYPES,
  compositeMarkerOf,
  registerCompositeExtension,
  registerCompositeType,
  unregisterCompositeContributions,
  type CompositeView,
} from '@vspark/shared/composites';
import { childIds, testPeer, seedEditor, seedClip } from './helpers/mesh';
import {
  commitLayerDelete,
  commitLayerDeleteKeepChildren,
  commitLayerPatch,
  commitLayerPath,
  commitLayerMove,
} from '../src/mesh/layerWrites';
import {
  commitNodeDelete,
  commitNodePatch,
  commitNodeMove,
} from '../src/mesh/writes';
import { useToastStore } from '../src/store/toastStore';
import { useFeedDemo } from '../src/mesh/composites';
import {
  CompositePartNote,
  CompositeSettings,
} from '../src/components/editor/composites/CompositeSettings';
import {
  formatDuration,
  parseDuration,
} from '../src/components/editor/composites/CompositeControls';
import { Countdown, formatCountdown } from '../src/lib/feedTemplate';
import {
  persistentVariableId,
  type DeadlineState,
} from '@vspark/shared/variables';
import i18n from '../src/i18n';
import { DialogProvider } from '../src/components/DialogProvider';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';
import { parentIdOf } from '../src/mesh/tree';

type Doc = Record<string, unknown>;
const layers = () =>
  typedCollection<Doc & { id: string }>(testPeer(), 'compose_layer');
const nodes = () =>
  typedCollection<Doc & { id: string }>(testPeer(), 'scene_node');
const graphs = () => typedCollection<Doc & { id: string }>(testPeer(), 'logic');

const layer = (id: string, parentId: string | null, extra: Doc = {}) => ({
  id,
  projectId: 'p1',
  rootComposeSceneId: 'cs',
  parentId,
  name: id,
  kind: 'text',
  assetId: null,
  config: {},
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  orderKey: 'a0',
  visible: true,
  ...extra,
});

function seedAlert() {
  seedEditor({
    projectId: 'p1',
    composeLayers: [
      layer('cs', null, { kind: 'compose_scene', rootComposeSceneId: 'cs' }),
      layer('root', 'cs', {
        name: 'My Alert',
        kind: 'group',
        config: {
          opacity: 0,
          composite: {
            type: 'alert',
            parts: {
              caption: 'cap',
              sound: 'snd',
              badgeImage: 'img',
              badgeVideo: 'vid',
              fade: 'clip',
              queue: 'g',
            },
          },
        },
      }),
      layer('cap', 'root', { config: { content: 'Hi', fontSize: 40 } }),
      layer('snd', 'root', { kind: 'audio', config: { volume: 1 } }),
      layer('img', 'root', { kind: 'image' }),
      layer('vid', 'root', { kind: 'video', visible: false }),
      layer('other', 'root'),
    ],
  });
  seedClip({
    id: 'clip',
    lanes: [
      {
        id: 'ln',
        keyframes: [
          { id: 'k1', t: 0 },
          { id: 'k2', t: 0.5 },
          { id: 'k3', t: 4 },
          { id: 'k4', t: 4.5 },
        ],
      },
    ],
    events: [],
  });
  loadDoc(
    typedCollection<{ id: string }>(testPeer(), 'logic'),
    {
      id: 'g',
      ownerKind: 'compose_layer',
      ownerId: 'root',
      name: 'Alert Queue',
      enabled: true,
      descriptor: {
        id: 'g',
        label: 'q',
        readonly: false,
        nodes: {
          ev: {
            id: 'ev',
            kind: 'overlive_raid',
            position: { x: 0, y: 0 },
            defaultConfig: { account: '' },
          },
          fmt: {
            id: 'fmt',
            kind: 'text_format',
            position: { x: 0, y: 0 },
            defaultConfig: { template: 'Hi', fields: ['payload'] },
          },
          clock: {
            id: 'clock',
            kind: 'clock',
            position: { x: 0, y: 0 },
            defaultConfig: { hz: 0.2 },
          },
        },
        edges: {},
      },
    } as { id: string },
    { v: { t: 1e6, c: 0, n: 'seed' } }
  );
}

const lastToast = () => useToastStore.getState().toasts.at(-1)?.message;

describe('composite part protection in the write helpers', () => {
  beforeEach(() => {
    useToastStore.getState().clear();
    seedAlert();
  });

  it('refuses deleting a part, with a notice, and leaves it in place', async () => {
    expect(await commitLayerDelete('cap')).toBe(false);
    expect(layers().get('cap')).toBeDefined();
    expect(lastToast()).toMatch(/composite/i);
    // A child that isn't a listed part is ordinary.
    expect(await commitLayerDelete('other')).toBe(true);
    expect(layers().get('other')).toBeUndefined();
  });

  it('refuses moving a part to another container but allows reordering', () => {
    commitLayerMove('cap', null);
    commitLayerMove('cap', 'cs');
    expect(parentIdOf(layers().get('cap'))).toBe('root');
    commitLayerMove('cap', 'root', { at: 'end' });
    expect(childIds('compose_layer', 'root').at(-1)).toBe('cap');
    commitLayerMove('cap', 'root', { at: 'start' });
    expect(childIds('compose_layer', 'root')[0]).toBe('cap');
  });

  it('delete-keeping-children dissolves the composite in the same undo step', async () => {
    await commitLayerDeleteKeepChildren('root', 'cs');
    expect(layers().get('root')).toBeUndefined();
    expect(parentIdOf(layers().get('cap'))).toBe('cs');
    act(() => {
      testPeer().undo();
    });
    expect(parentIdOf(layers().get('cap'))).toBe('root');
    expect(compositeMarkerOf('compose_layer', layers().get('root'))?.type).toBe(
      'alert'
    );
  });

  it('protects scene-node parts the same way', async () => {
    seedEditor({
      projectId: 'p1',
      nodes: [
        {
          id: 'n1',
          rootSceneNodeId: 's1',
          parentId: null,
          name: 'Chat',
          kind: 'group',
          components: {},
          properties: {
            composite: { type: 'scrolling_chat', parts: { message: 'n2' } },
          },
        },
        {
          id: 'n2',
          rootSceneNodeId: 's1',
          parentId: 'n1',
          name: 'Msg',
          kind: 'text_canvas',
          components: {},
        },
      ],
    });
    expect(await commitNodeDelete('n2')).toBe(false);
    commitNodeMove('n2', null);
    expect(parentIdOf(nodes().get('n2'))).toBe('n1');
  });
});

describe('composite settings section', () => {
  beforeEach(() => {
    useToastStore.getState().clear();
    seedAlert();
  });

  const renderSettings = (rootId = 'root') =>
    render(
      <MeshProvider peer={testPeer()}>
        <CompositeSettings rtype="compose_layer" rootId={rootId} />
        <CompositePartNote rtype="compose_layer" id="cap" />
      </MeshProvider>
    );

  it('shows the type’s settings and writes every link of one as one undo step', () => {
    renderSettings();
    expect(screen.getByText(/Part of “My Alert”/)).toBeTruthy();
    const message = document.querySelector(
      '.vs-composite-setting-message'
    ) as HTMLInputElement;
    expect(message.value).toBe('Hi');
    fireEvent.change(message, { target: { value: '${displayName} raids!' } });
    fireEvent.blur(message);
    const tpl = (
      (graphs().get('g')?.descriptor as Doc).nodes as Record<string, Doc>
    ).fmt.defaultConfig as Doc;
    expect(tpl.template).toBe('${displayName} raids!');
    expect((layers().get('cap')?.config as Doc).content).toBe(
      '${displayName} raids!'
    );
    act(() => {
      testPeer().undo();
    });
    expect((layers().get('cap')?.config as Doc).content).toBe('Hi');
  });

  it('switching the trigger shows that trigger’s settings', () => {
    renderSettings();
    expect(
      document.querySelector('.vs-composite-setting-account')
    ).toBeTruthy();
    const trigger = document.querySelector(
      '.vs-composite-setting-trigger'
    ) as HTMLSelectElement;
    act(() => {
      fireEvent.change(trigger, { target: { value: 'named' } });
    });
    expect(document.querySelector('.vs-composite-setting-account')).toBeNull();
    expect(
      (
        document.querySelector(
          '.vs-composite-setting-triggerName'
        ) as HTMLInputElement
      ).value
    ).toBe('alert');
  });

  it('shows a setting whose part is gone as unavailable', () => {
    layers().remove('snd');
    renderSettings();
    expect(document.querySelector('.vs-composite-setting-volume')).toBeNull();
    expect(screen.getAllByText(/not available/).length).toBeGreaterThan(0);
  });

  it('dissolve drops the marker and the section', () => {
    renderSettings();
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-dissolve')!);
    });
    expect(compositeMarkerOf('compose_layer', layers().get('root'))).toBeNull();
    expect(document.querySelector('.vs-composite-settings')).toBeNull();
    // …and the parts are ordinary now.
    commitLayerMove('cap', 'cs');
    expect(parentIdOf(layers().get('cap'))).toBe('cs');
  });

  it('renders nothing for a plain layer', () => {
    renderSettings('other');
    expect(document.querySelector('.vs-composite-settings')).toBeNull();
  });
});

describe('composite extensions in the settings section', () => {
  const node = (v: CompositeView) => X.graphNode(v, 'queue', 'x_demo_say');
  beforeEach(() => {
    seedAlert();
    registerCompositeExtension('demo', {
      id: 'demo_say',
      type: 'alert',
      group: 'say',
      enabled: (v) => (X.graphPart(v, 'queue') ? !!node(v) : undefined),
      enable: (v) =>
        X.nodeWrites(
          v,
          'queue',
          'x_demo_say',
          { kind: 'demo_say', defaultConfig: { voice: 'a' } },
          []
        ),
      disable: (v) => X.nodeWrites(v, 'queue', 'x_demo_say', null, []),
      settings: [
        {
          key: 'voice',
          control: 'text',
          group: 'say',
          get: (v) => (node(v)?.defaultConfig as Doc | undefined)?.voice,
          set: (v, value) => {
            const p = X.graphPart(v, 'queue');
            return p
              ? [
                  {
                    rtype: 'logic',
                    id: p.id,
                    path: X.nodeConfigPath('x_demo_say', 'voice'),
                    value: String(value),
                  },
                ]
              : [];
          },
        },
      ],
    });
  });
  afterEach(() => unregisterCompositeContributions('demo'));

  const graphNodes = () =>
    (graphs().get('g')?.descriptor as Doc).nodes as Record<string, Doc>;

  it('a switch adds the extension’s node and shows its settings; off removes it', () => {
    render(
      <MeshProvider peer={testPeer()}>
        <CompositeSettings rtype="compose_layer" rootId="root" />
      </MeshProvider>
    );
    const toggle = document.querySelector(
      '.vs-composite-extension-demo-say .vs-composite-extension-toggle'
    ) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(document.querySelector('.vs-composite-setting-voice')).toBeNull();
    act(() => {
      fireEvent.click(toggle);
    });
    expect(graphNodes().x_demo_say).toMatchObject({ kind: 'demo_say' });
    const voice = document.querySelector(
      '.vs-composite-setting-voice'
    ) as HTMLInputElement;
    expect(voice.value).toBe('a');
    fireEvent.change(voice, { target: { value: 'b' } });
    fireEvent.blur(voice);
    expect(graphNodes().x_demo_say.defaultConfig).toEqual({ voice: 'b' });
    act(() => {
      fireEvent.click(toggle);
    });
    expect(graphNodes().x_demo_say).toBeFalsy(); // deleted (null on the tab)
    expect(document.querySelector('.vs-composite-setting-voice')).toBeNull();
  });
});

describe('template setting', () => {
  const CARD = {
    id: 'card',
    template: '<div className="c">card</div>',
    css: '.c { --t-color: #fff; color: var(--t-color); }',
  };
  const BAR = {
    id: 'bar',
    template: '<div className="b">bar</div>',
    css: '.b { --t-color: #000; display: flex; color: var(--t-color); }',
  };
  beforeEach(() => {
    registerCompositeType('tpltest', {
      type: 'tpltest_box',
      rootRtype: 'compose_layer',
      parts: { panel: 'compose_layer' },
      settings: [
        {
          key: 'template',
          control: 'template',
          group: 'look',
          presets: [CARD, BAR],
          links: [
            { part: 'panel', path: 'config.template' },
            { part: 'panel', path: 'config.css' },
          ],
        },
      ],
    });
    seedEditor({
      projectId: 'p1',
      composeLayers: [
        layer('cs', null, { kind: 'compose_scene', rootComposeSceneId: 'cs' }),
        layer('box', 'cs', {
          kind: 'feed',
          config: {
            composite: { type: 'tpltest_box', parts: { panel: 'box' } },
            template: CARD.template,
            css: CARD.css.replace('#fff', '#ff0000'),
          },
        }),
      ],
    });
  });
  afterEach(() => unregisterCompositeContributions('tpltest'));

  const renderBox = () =>
    render(
      <MeshProvider peer={testPeer()}>
        <CompositeSettings rtype="compose_layer" rootId="box" />
      </MeshProvider>
    );
  const select = () =>
    document.querySelector(
      '.vs-composite-setting-template'
    ) as HTMLSelectElement;
  const cfg = () => layers().get('box')?.config as Doc;

  it('shows the matching preset; switching keeps the CSS variables', () => {
    renderBox();
    expect(select().value).toBe('card');
    act(() => {
      fireEvent.change(select(), { target: { value: 'bar' } });
    });
    expect(cfg().template).toBe(BAR.template);
    expect(cfg().css).toBe(BAR.css.replace('#000', '#ff0000'));
    expect(select().value).toBe('bar');
    act(() => {
      testPeer().undo();
    });
    expect(cfg().template).toBe(CARD.template);
  });

  it('edited code reads as Custom', () => {
    renderBox();
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-template-code')!);
    });
    const css = document.querySelector(
      '.vs-composite-template-css'
    ) as HTMLTextAreaElement;
    expect(css.value).toContain('#ff0000');
    act(() => {
      fireEvent.change(css, { target: { value: '.c { color: red; }' } });
      fireEvent.blur(css);
    });
    expect(cfg().css).toBe('.c { color: red; }');
    expect(select().value).toBe('');
    expect(select().selectedOptions[0].textContent).toBe('Custom');
  });
});

describe('demo data', () => {
  beforeEach(() => {
    registerCompositeType('demotest', {
      type: 'demotest_box',
      rootRtype: 'compose_layer',
      parts: { panel: 'compose_layer' },
      settings: [],
      demo: (live) => ({ items: ['a', 'b'], title: live.title ?? 'Demo' }),
    });
    seedEditor({
      projectId: 'p1',
      composeLayers: [
        layer('cs', null, { kind: 'compose_scene', rootComposeSceneId: 'cs' }),
        layer('box', 'cs', {
          kind: 'feed',
          config: {
            composite: { type: 'demotest_box', parts: { panel: 'box' } },
          },
        }),
      ],
    });
  });
  afterEach(() => unregisterCompositeContributions('demotest'));
  const marker = () => (layers().get('box')?.config as Doc).composite as Doc;

  it('the switch at the top stores the flag on the marker', () => {
    render(
      <MeshProvider peer={testPeer()}>
        <CompositeSettings rtype="compose_layer" rootId="box" />
      </MeshProvider>
    );
    const box = document.querySelector(
      '.vs-composite-demo'
    ) as HTMLInputElement;
    expect(box.checked).toBe(false);
    act(() => {
      fireEvent.click(box);
    });
    expect(marker().demo).toBe(true);
    expect(box.checked).toBe(true);
    act(() => {
      fireEvent.click(box);
    });
    expect(marker().demo ?? null).toBeNull();
  });

  it('the editor shows the demo fields over the live ones; the viewer never', () => {
    const doc = {
      config: {
        composite: {
          type: 'demotest_box',
          parts: { panel: 'box' },
          demo: true,
        },
      },
    };
    const live = { title: 'Mine', items: [] as string[] };
    const editor = renderHook(() =>
      useFeedDemo('compose_layer', doc, live, true)
    );
    expect(editor.result.current).toEqual({ title: 'Mine', items: ['a', 'b'] });
    const viewer = renderHook(() =>
      useFeedDemo('compose_layer', doc, live, false)
    );
    expect(viewer.result.current).toBe(live);
    const off = renderHook(() =>
      useFeedDemo(
        'compose_layer',
        { config: { composite: { type: 'demotest_box', parts: {} } } },
        live,
        true
      )
    );
    expect(off.result.current).toBe(live);
  });
});

// ── Stream widgets ──────────────────────────────────────────────────────────

describe('durations and countdowns', () => {
  it('parses typed durations and shows seconds as H:MM:SS', () => {
    expect(parseDuration('1:30:00')).toBe(5400);
    expect(parseDuration('5:00')).toBe(300);
    expect(parseDuration('90')).toBe(5400); // a plain number is minutes
    expect(parseDuration('1h 30m')).toBe(5400);
    expect(parseDuration('45s')).toBe(45);
    expect(parseDuration('5:75')).toBeNull();
    expect(parseDuration('soon')).toBeNull();
    expect(parseDuration('')).toBeNull();
    expect(formatDuration(5400)).toBe('1:30:00');
    expect(formatDuration(30 * 3600)).toBe('30:00:00');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(3665)).toBe('1:01:05');
    expect(formatCountdown(65, 'mm:ss')).toBe('01:05');
    expect(formatCountdown(-3)).toBe('0:00');
  });

  afterEach(() => vi.useRealTimers());

  it('<Countdown> counts down on the page from the end time, or holds a pause', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const running: DeadlineState & { now: number } = {
      endsAt: 1000 + 90,
      remaining: 90,
      total: 90,
      running: true,
      finished: false,
      now: 1000,
    };
    const { container, rerender } = render(<Countdown state={running} />);
    expect(container.textContent).toBe('1:30');
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(container.textContent).toBe('1:00');
    rerender(
      <Countdown
        state={{ ...running, running: false, endsAt: null, remaining: 42 }}
      />
    );
    expect(container.textContent).toBe('0:42');
  });
});

describe('widget controls', () => {
  beforeEach(() => {
    seedEditor({
      projectId: 'p1',
      composeLayers: [
        layer('cs', null, { kind: 'compose_scene', rootComposeSceneId: 'cs' }),
        layer('cd', 'cs', {
          name: 'Countdown',
          kind: 'feed',
          config: {
            css: '.c { --w-font: a; --w-size: 48px; --w-color: #fff; }',
            composite: {
              type: 'countdown',
              parts: { panel: 'cd', timer: 'tg' },
            },
          },
        }),
      ],
    });
    loadDoc(
      typedCollection<{ id: string }>(testPeer(), 'logic'),
      {
        id: 'tg',
        ownerKind: 'compose_layer',
        ownerId: 'cd',
        name: 'Countdown',
        enabled: true,
        descriptor: {
          id: 'tg',
          label: 'c',
          readonly: false,
          nodes: {
            lid: { id: 'lid', kind: 'logic_id', position: { x: 0, y: 0 } },
            dl: {
              id: 'dl',
              kind: 'deadline',
              position: { x: 0, y: 0 },
              defaultConfig: {
                name: 'countdown',
                persistent: true,
                duration: 300,
              },
            },
            dt: {
              id: 'dt',
              kind: 'date_time',
              position: { x: 0, y: 0 },
              defaultConfig: { text: '20:00' },
            },
          },
          edges: {
            'lid:id:dl:scope': {
              fromNodeId: 'lid',
              fromPort: 'id',
              toNodeId: 'dl',
              toPort: 'scope',
              kind: 'value',
            },
          },
        },
      } as { id: string },
      { v: { t: 1e6, c: 0, n: 'seed' } }
    );
  });

  const timerDoc = () =>
    typedCollection<{ id: string; value: DeadlineState }>(
      testPeer(),
      'variable'
    ).get(
      persistentVariableId({
        projectId: 'p1',
        scope: 'tg',
        name: 'countdown',
      })
    );

  it('Start / Pause / Resume / Reset write the timer state into its variable', async () => {
    render(
      <MeshProvider peer={testPeer()}>
        <DialogProvider>
          <CompositeSettings rtype="compose_layer" rootId="cd" />
        </DialogProvider>
      </MeshProvider>
    );
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-timer-start')!);
    });
    expect(timerDoc()?.value).toMatchObject({ running: true, total: 300 });
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-timer-pause')!);
    });
    expect(timerDoc()?.value.running).toBe(false);
    expect(timerDoc()?.value.remaining).toBeGreaterThan(299);
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-timer-resume')!);
    });
    expect(timerDoc()?.value.running).toBe(true);
    // Reset with time left asks first (U135), naming the time; Cancel keeps it.
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-timer-reset')!);
    });
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toMatch(/4:59|5:00/);
    act(() => {
      fireEvent.click(document.querySelector('.vs-dialog-cancel')!);
    });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(timerDoc()?.value.running).toBe(true);
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-timer-reset')!);
    });
    await screen.findByRole('alertdialog');
    act(() => {
      fireEvent.click(document.querySelector('.vs-dialog-confirm')!);
    });
    await waitFor(() =>
      expect(timerDoc()?.value).toMatchObject({ running: false, remaining: 0 })
    );
    // With nothing left, Start acts at once.
    act(() => {
      fireEvent.click(document.querySelector('.vs-composite-timer-start')!);
    });
    await waitFor(() => expect(timerDoc()?.value.running).toBe(true));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // Not undoable: runtime state, not an edit.
    expect(testPeer().undo()).toBe(false);
  });

  it('the mode toggles the until-edge and the length is a duration', () => {
    render(
      <MeshProvider peer={testPeer()}>
        <DialogProvider>
          <CompositeSettings rtype="compose_layer" rootId="cd" />
        </DialogProvider>
      </MeshProvider>
    );
    const length = document.querySelector(
      '.vs-composite-setting-duration'
    ) as HTMLInputElement;
    expect(length.value).toBe('0:05:00');
    fireEvent.change(length, { target: { value: '10:00' } });
    fireEvent.blur(length);
    const g = () => graphs().get('tg')?.descriptor as Doc;
    expect(
      ((g().nodes as Record<string, Doc>).dl.defaultConfig as Doc).duration
    ).toBe(600);
    act(() => {
      fireEvent.change(document.querySelector('.vs-composite-setting-mode')!, {
        target: { value: 'until' },
      });
    });
    expect(Object.keys(g().edges as Doc)).toContain('dt:fromNow:dl:duration');
    expect(document.querySelector('.vs-composite-setting-until')).toBeTruthy();
  });
});

describe('built-in widget looks', () => {
  it('every look has a label in en + de', () => {
    const builtins = Object.values(COMPOSITE_TYPES).filter((d) => !d.plugin);
    const ids = builtins.flatMap(
      (d) =>
        d.settings
          .find((s) => s.control === 'template')
          ?.presets?.map((p) => p.id) ?? []
    );
    expect(ids.length).toBeGreaterThan(0);
    for (const lng of ['en', 'de'])
      for (const id of ids)
        expect(
          i18n.exists(`composites:option.template.${id}`, { lng }),
          `${lng}: option.template.${id}`
        ).toBe(true);
  });
});
