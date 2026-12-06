import { afterEach, describe, expect, it } from 'vitest';
import {
  ACTION_KIND,
  ACTION_KINDS,
  PLUGIN_ACTIONS_SDK,
  RESPONSE_TYPE_IDS,
  STEP_TYPES,
  actionKind,
  buildActionGraph,
  missingTypes,
  normalizeActionSettings,
  registerStepType,
  responseTypeIds,
  unregisterActionContributions,
} from '../src/actions';
import {
  COMPOSITE_TYPES,
  registerCompositeType,
  unregisterCompositeContributions,
} from '../src/composites';

/** Plugin registries (plugin API 2): plugins add trigger / step types,
 *  presets and composite types; the composed `action` is the only kind. */

afterEach(() => {
  unregisterActionContributions('demo');
  unregisterCompositeContributions('demo');
});

describe('action kinds', () => {
  it('the composed action is the only kind; response types are built-in steps', () => {
    expect(ACTION_KINDS.map((k) => k.kind)).toEqual([ACTION_KIND]);
    expect(actionKind('hotkey')).toBeUndefined();
    expect(responseTypeIds()).toEqual(RESPONSE_TYPE_IDS);
    for (const id of RESPONSE_TYPE_IDS) expect(STEP_TYPES[id]).toBeDefined();
  });
});

describe('sinkStep (SDK helper)', () => {
  const ping = () =>
    PLUGIN_ACTIONS_SDK.sinkStep('demo_ping', {
      nodeKind: 'demo_ping',
      fields: ['volume'],
      form: [{ path: 'volume', control: 'slider', label: 'field.volume' }],
      defaults: () => ({ volume: 5 }),
      preview: (s) => [{ t: 'msg', key: 'preview.ping', params: { v: String(s.volume) } }],
    });

  it('fires one sink node and feeds its fields from the step settings', () => {
    registerStepType('demo', ping());
    expect(STEP_TYPES.demo_ping!.plugin).toBe('demo');
    expect(STEP_TYPES.demo_ping!.labelKey).toBeUndefined();
    expect(STEP_TYPES.demo_ping!.form![0]!.label).toBe('plugin-demo:field.volume');
    const settings = normalizeActionSettings({ trigger: { type: 'named_trigger', name: 'x' }, steps: [{ type: 'demo_ping' }] });
    // Defaults fill a missing field.
    expect((settings.steps as Record<string, Record<string, unknown>>)['0']!.volume).toBe(5);
    const g = buildActionGraph(ACTION_KIND, settings, 'g', 'L');
    expect(g.nodes.find((n) => n.id === 's0_sink')?.kind).toBe('demo_ping');
    expect(g.edges.some((e) => e.toNodeId === 's0_sink' && e.toPort === 'fire')).toBe(true);
    expect(g.edges.some((e) => e.toNodeId === 's0_sink' && e.toPort === 'volume')).toBe(true);
    expect(actionKind(ACTION_KIND)!.preview(settings).lines[0]).toContainEqual({ t: 'msg', key: 'plugin-demo:preview.ping', params: { v: '5' } });
  });

  it('unregistering drops the step; actions using it list it as missing', () => {
    registerStepType('demo', ping());
    unregisterActionContributions('demo');
    expect(STEP_TYPES.demo_ping).toBeUndefined();
    expect(missingTypes({ trigger: { type: 'hotkey' }, steps: { '0': { type: 'demo_ping' } } }).steps).toEqual(['demo_ping']);
  });
});

describe('composite type registration', () => {
  it('adds and removes a plugin composite type', () => {
    registerCompositeType('demo', { type: 'demo_banner', rootRtype: 'compose_layer', parts: { panel: 'compose_layer' }, settings: [] });
    expect(COMPOSITE_TYPES.demo_banner?.plugin).toBe('demo');
    expect(() =>
      registerCompositeType('demo', { type: 'alert', rootRtype: 'compose_layer', parts: {}, settings: [] })
    ).toThrow();
    unregisterCompositeContributions('demo');
    expect(COMPOSITE_TYPES.demo_banner).toBeUndefined();
    expect(COMPOSITE_TYPES.alert).toBeDefined();
  });
});
