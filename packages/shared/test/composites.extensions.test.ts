/**
 * Composite extensions: the alert's `prepareExtensions` upgrade (clock →
 * show sequencer, trigger data through the queue), the extension-only
 * settings, the extension registry and the toggle writes.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  ALERT_COMPOSITE,
  ALERT_SEQUENCER_EDGES,
  COMPOSITE_EXTENSIONS,
  COMPOSITE_EXTENSION_SDK,
  alertTriggerEdges,
  compositeMarkerOf,
  extensible,
  extensionToggleWrites,
  extensionsOf,
  getPath,
  readSetting,
  registerCompositeExtension,
  settingVisible,
  unregisterCompositeContributions,
  viewWithWrites,
  writeSetting,
  type CompositeExtensionDef,
  type CompositeView,
  type FieldWrite,
  type PartRtype,
} from '../src/composites';
import { edgeKey } from '../src/signal';

type Doc = Record<string, unknown>;

/** An alert as placed before extensions existed: a clock releases the queue. */
function oldAlert() {
  const edges: Doc = {};
  const add = (e: Doc) => (edges[edgeKey(e as never)] = e);
  for (const e of alertTriggerEdges('raid')) add(e as never);
  add({
    fromNodeId: 'fmt',
    fromPort: 'text',
    toNodeId: 'pack',
    toPort: 'text',
    kind: 'value',
  });
  add({
    fromNodeId: 'pack',
    fromPort: 'packed',
    toNodeId: 'queue',
    toPort: 'push',
    kind: 'event',
  });
  add({
    fromNodeId: 'clock',
    fromPort: 'tick',
    toNodeId: 'queue',
    toPort: 'pop',
    kind: 'event',
  });
  add({
    fromNodeId: 'queue',
    fromPort: 'popped',
    toNodeId: 'unpack',
    toPort: 'event',
    kind: 'event',
  });
  const node = (id: string, kind: string, defaultConfig: Doc = {}) => ({
    id,
    kind,
    position: { x: 0, y: 0 },
    defaultConfig,
  });
  const docs: Record<string, Doc> = {
    root: {
      id: 'root',
      config: {
        composite: {
          type: 'alert',
          parts: { caption: 'cap', fade: 'clip', queue: 'g' },
        },
      },
    },
    cap: { id: 'cap', config: { content: '${displayName}' } },
    clip: {
      id: 'clip',
      duration: 4.5,
      lanes: {
        ln: {
          id: 'ln',
          keyframes: {
            k1: { id: 'k1', t: 0 },
            k2: { id: 'k2', t: 0.5 },
            k3: { id: 'k3', t: 4 },
            k4: { id: 'k4', t: 4.5 },
          },
        },
      },
    },
    g: {
      id: 'g',
      descriptor: {
        nodes: {
          ev: node('ev', 'overlive_raid', { account: 'acc1' }),
          fmt: node('fmt', 'text_format', { template: '${displayName}' }),
          pack: node('pack', 'pack_event', { fields: ['text'] }),
          queue: node('queue', 'queue'),
          clock: node('clock', 'clock', { hz: 0.2 }),
          unpack: node('unpack', 'unpack_event', { fields: ['text'] }),
          play: node('play', 'clip_play', { clipId: 'clip' }),
        },
        edges,
      },
    },
  };
  const view = (): CompositeView => ({
    rtype: 'compose_layer',
    rootId: 'root',
    marker: compositeMarkerOf('compose_layer', docs.root)!,
    get: (_r: PartRtype, id: string) => docs[id],
  });
  const apply = (writes: FieldWrite[]) => {
    for (const w of writes) {
      const keys = w.path.split('.');
      let cur = docs[w.id] as Doc;
      for (const k of keys.slice(0, -1)) {
        if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
        cur = cur[k] as Doc;
      }
      const last = keys[keys.length - 1];
      if (w.value === null) delete cur[last];
      else cur[last] = w.value;
    }
  };
  const setting = (key: string) =>
    ALERT_COMPOSITE.settings.find((s) => s.key === key)!;
  const read = (key: string) =>
    readSetting(view(), ALERT_COMPOSITE, setting(key));
  const write = (key: string, value: unknown) =>
    apply(writeSetting(view(), ALERT_COMPOSITE, setting(key), value));
  const visible = (key: string) =>
    settingVisible(view(), ALERT_COMPOSITE, setting(key));
  const nodes = () =>
    getPath(docs.g, 'descriptor.nodes') as Record<string, Doc>;
  const edgeList = () =>
    Object.values(getPath(docs.g, 'descriptor.edges') as Doc) as Doc[];
  return { docs, view, apply, read, write, visible, nodes, edgeList };
}

const hasEdge = (
  edges: Doc[],
  from: string,
  fp: string,
  to: string,
  tp: string
) =>
  edges.some(
    (e) =>
      e.fromNodeId === from &&
      e.fromPort === fp &&
      e.toNodeId === to &&
      e.toPort === tp
  );

/** A toy extension: one node `x_demo_say` fed by the sequencer. */
const say: CompositeExtensionDef = {
  id: 'demo_say',
  type: 'alert',
  group: 'say',
  enabled: (v) => {
    if (!COMPOSITE_EXTENSION_SDK.graphNode(v, 'queue', 'seq')) {
      return COMPOSITE_EXTENSION_SDK.graphPart(v, 'queue') ? false : undefined;
    }
    return !!COMPOSITE_EXTENSION_SDK.graphNode(v, 'queue', 'x_demo_say');
  },
  enable: (v) =>
    COMPOSITE_EXTENSION_SDK.nodeWrites(
      v,
      'queue',
      'x_demo_say',
      { kind: 'demo_say', defaultConfig: { voice: 'a' } },
      [
        COMPOSITE_EXTENSION_SDK.edge(
          'seq',
          'prepare',
          'x_demo_say',
          'prepare',
          'event'
        ),
      ]
    ),
  disable: (v) =>
    COMPOSITE_EXTENSION_SDK.nodeWrites(v, 'queue', 'x_demo_say', null, []),
  settings: [],
};

afterEach(() => unregisterCompositeContributions('demo'));

describe('alert prepareExtensions', () => {
  it('replaces the clock with a show sequencer, keeping the pacing', () => {
    const w = oldAlert();
    expect(w.read('gap')).toBe(5);
    const writes = ALERT_COMPOSITE.prepareExtensions!(w.view());
    w.apply(writes);
    const n = w.nodes();
    expect(n.clock).toBeUndefined();
    expect(n.seq).toMatchObject({
      kind: 'show_sequencer',
      defaultConfig: {
        clipId: 'clip',
        holdAt: 4,
        gap: 0.5, // period 5 − clip 4.5
        readyTimeout: 20,
        overrun: 'outlive',
      },
    });
    const edges = w.edgeList();
    expect(
      edges.some((e) => e.fromNodeId === 'clock' || e.toNodeId === 'clock')
    ).toBe(false);
    expect(hasEdge(edges, 'queue', 'popped', 'unpack', 'event')).toBe(false);
    for (const e of ALERT_SEQUENCER_EDGES)
      expect(
        hasEdge(edges, e.fromNodeId, e.fromPort, e.toNodeId, e.toPort)
      ).toBe(true);
    // The trigger's data now travels through the queue.
    expect((n.pack.defaultConfig as Doc).fields).toEqual(['text', 'data']);
    expect(hasEdge(edges, 'ev', 'data', 'pack', 'data')).toBe(true);
    // Idempotent.
    expect(ALERT_COMPOSITE.prepareExtensions!(w.view())).toEqual([]);
    expect(w.read('gap')).toBe(0.5);
  });

  it('after preparing, gap / showFor write the sequencer; trigger keeps the data edge', () => {
    const w = oldAlert();
    w.apply(ALERT_COMPOSITE.prepareExtensions!(w.view()));
    w.write('gap', 2);
    expect(getPath(w.docs.g, 'descriptor.nodes.seq.defaultConfig.gap')).toBe(2);
    w.write('gap', 0);
    expect(w.read('gap')).toBe(0);
    w.write('showFor', 8);
    expect(getPath(w.docs.g, 'descriptor.nodes.seq.defaultConfig.holdAt')).toBe(
      7.5
    );
    w.write('trigger', 'follow');
    const edges = w.edgeList();
    expect(
      edges.filter((e) => e.toNodeId === 'pack' && e.toPort === 'data')
    ).toHaveLength(1);
  });

  it('extension settings show only once an extension node is in the graph', () => {
    const w = oldAlert();
    expect(w.visible('readyTimeout')).toBe(false);
    w.apply(ALERT_COMPOSITE.prepareExtensions!(w.view()));
    expect(w.visible('overrun')).toBe(false);
    w.apply(say.enable(w.view()));
    expect(w.read('readyTimeout')).toBe(20);
    expect(w.read('overrun')).toBe('outlive');
    w.write('overrun', 'extend');
    w.write('readyTimeout', 5);
    expect(w.read('overrun')).toBe('extend');
    expect(w.read('readyTimeout')).toBe(5);
    w.write('overrun', 'bogus');
    expect(w.read('overrun')).toBe('extend');
  });
});

describe('extension registry', () => {
  it('registers under the plugin id and lists by type', () => {
    expect(extensible(ALERT_COMPOSITE)).toBe(true);
    registerCompositeExtension('demo', say);
    expect(extensionsOf('alert').map((e) => e.id)).toEqual(['demo_say']);
    expect(extensionsOf('alert')[0].plugin).toBe('demo');
    expect(() => registerCompositeExtension('demo', say)).toThrow(/already/);
    expect(() =>
      registerCompositeExtension('other', { ...say, id: 'other2_x' })
    ).toThrow(/must start/);
    unregisterCompositeContributions('demo');
    expect(COMPOSITE_EXTENSIONS.some((e) => e.id === 'demo_say')).toBe(false);
  });

  it("qualifies a records setting's entry fields with the plugin's namespace", () => {
    registerCompositeExtension('demo', {
      ...say,
      settings: [
        {
          key: 'voices',
          control: 'records',
          group: 'say',
          addLabel: 'voices.add',
          fields: [{ path: 'name', control: 'text', label: 'field.name' }],
        },
      ],
    });
    expect(extensionsOf('alert')[0]!.settings[0]).toMatchObject({
      addLabel: 'plugin-demo:voices.add',
      fields: [{ label: 'plugin-demo:field.name', plugin: 'demo' }],
    });
    unregisterCompositeContributions('demo');
  });

  it('toggle writes prepare an old alert, add the nodes, and remove them again', () => {
    const w = oldAlert();
    expect(say.enabled(w.view())).toBe(false);
    w.apply(extensionToggleWrites(w.view(), ALERT_COMPOSITE, say, true));
    expect(w.nodes().seq).toBeDefined();
    expect(w.nodes().x_demo_say).toMatchObject({ kind: 'demo_say' });
    expect(
      hasEdge(w.edgeList(), 'seq', 'prepare', 'x_demo_say', 'prepare')
    ).toBe(true);
    expect(say.enabled(w.view())).toBe(true);
    w.apply(extensionToggleWrites(w.view(), ALERT_COMPOSITE, say, false));
    expect(w.nodes().x_demo_say).toBeUndefined();
    expect(w.edgeList().some((e) => e.toNodeId === 'x_demo_say')).toBe(false);
    expect(w.nodes().seq).toBeDefined();
  });

  it('viewWithWrites overlays writes, null deleting', () => {
    const w = oldAlert();
    const v = viewWithWrites(w.view(), [
      { rtype: 'logic', id: 'g', path: 'descriptor.nodes.clock', value: null },
      { rtype: 'logic', id: 'g', path: 'descriptor.extra.a', value: 1 },
    ]);
    const g = v.get('logic', 'g')!;
    expect(getPath(g, 'descriptor.nodes.clock')).toBeUndefined();
    expect(getPath(g, 'descriptor.extra.a')).toBe(1);
    // The original is untouched.
    expect(w.nodes().clock).toBeDefined();
  });

  it('SDK nodeConfigPath / extensionNodeId', () => {
    expect(COMPOSITE_EXTENSION_SDK.nodeConfigPath('x_a', 'voice')).toBe(
      'descriptor.nodes.x_a.defaultConfig.voice'
    );
    expect(COMPOSITE_EXTENSION_SDK.extensionNodeId('demo_say')).toBe(
      'x_demo_say'
    );
  });
});
