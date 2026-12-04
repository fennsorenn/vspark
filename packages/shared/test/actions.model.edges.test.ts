import { afterEach, describe, expect, it } from 'vitest';
import {
  ACTION_KIND,
  ACTION_PRESETS,
  PLUGIN_ACTIONS_SDK,
  RESPONSE_TYPE_IDS,
  RegistrationError,
  STEP_TYPES,
  TRIGGER_TYPES,
  actionKind,
  actionRunnable,
  buildActionGraph,
  convertLegacyAction,
  normalizeActionSettings,
  normalizeSettings,
  previewAction,
  registerActionPreset,
  registerLegacyConverter,
  registerStepType,
  registerTriggerType,
  settingsFromPreset,
  stepDefaults,
  templateFingerprint,
  triggerDefaults,
  unregisterModelContributions,
  type StepTypeDef,
  replyPlaceholders,
  settingsFromStep,
  settingsFromTrigger,
  shapeOf,
  stepsOf,
  unmetInputs,
} from '../src/actions';

/**
 * Edge cases of the trigger → steps model, table-driven: every built-in
 * trigger and step with junk, default and filled settings; every former kind
 * converted from empty and from filled settings; option previews and input
 * bindings. Complements actions.model.test.ts (the behaviour) with the
 * normalization and preview corners.
 */

const graph = (settings: unknown) => buildActionGraph(ACTION_KIND, settings, 'g', 'g');

/** Every edge connects existing nodes. */
function expectWired(settings: unknown) {
  const g = graph(settings);
  const ids = new Set(g.nodes.map((n) => n.id));
  for (const e of g.edges) {
    expect(ids.has(e.fromNodeId), `edge from ${e.fromNodeId}`).toBe(true);
    expect(ids.has(e.toNodeId), `edge to ${e.toNodeId}`).toBe(true);
  }
  return g;
}

const FILLED_TRIGGERS: Record<string, Record<string, unknown>> = {
  hotkey: { shortcut: { key: 'F8', ctrl: true, shift: true, alt: true, meta: true } },
  chat_command: { account: 'a', command: '!hug', aliases: 'cuddle, snuggle', argsPattern: '^(?<t>\\w+)$' },
  chat_message: { account: 'a', pattern: '(?<q>.+)' },
  chat_keyword: { account: 'a', keywords: 'LUL, KEKW' },
  keyword_combo: { mode: 'timeout', account: 'a', keywords: 'hype', threshold: 3, window: 5, uniqueChatters: false, endMessage: '${count}!' },
  redemption: { account: 'a', reward: 'Hydrate', markComplete: true },
  named_trigger: { name: 'raid' },
};

const FILLED_STEPS: Record<string, Record<string, unknown>> = {
  reply: { template: '${user} hi', account: 'a' },
  send_trigger: { name: 'next' },
  play_clip: { clipId: 'c1' },
  spawn_clip: { clipId: 'c1' },
  set_expression: { nodeId: 'n1', expression: 'happy', weight: 1 },
  set_property: { targetId: 'n1', paramPath: 'visible', value: true },
  set_layer_property: { targetId: 'l1', paramPath: 'opacity', value: 0.5 },
  play_sound: { assetId: 's1', volume: 0.5 },
  play_video: { target: 'v1', assetId: 'a1' },
  control_media: { target: 'v1', action: 'stop' },
};

describe('every built-in trigger', () => {
  for (const type of Object.keys(TRIGGER_TYPES)) {
    it(`${type}: junk, defaults and filled settings normalize, preview and build`, () => {
      const def = TRIGGER_TYPES[type]!;
      for (const raw of [undefined, 'junk', { type }, { ...def.defaults(), type }, { ...FILLED_TRIGGERS[type], type }]) {
        const n = def.normalize(raw);
        expect(n).toBeTypeOf('object');
        expect(Array.isArray(def.preview(n))).toBe(true);
      }
      for (const trig of [{ type }, { ...FILLED_TRIGGERS[type], type }])
        expectWired(normalizeActionSettings({ trigger: trig, steps: [{ type: 'reply' }, { type: 'send_trigger', name: 'x' }] }));
      // A new action from the trigger alone.
      const s = settingsFromTrigger(type);
      expect((s.trigger as { type: string }).type).toBe(type);
      expect(previewAction(s).lines).toEqual([[{ t: 'msg', key: 'preview.noStep' }]]);
    });
  }
});

describe('every built-in step', () => {
  for (const type of Object.keys(STEP_TYPES)) {
    it(`${type}: junk, defaults and filled settings normalize, preview and build`, () => {
      const def = STEP_TYPES[type]!;
      for (const raw of [undefined, 'junk', { type }, { ...def.defaults(), type }, { ...FILLED_STEPS[type], type }]) {
        const n = def.normalize(raw);
        expect(n).toBeTypeOf('object');
        expect(Array.isArray(def.preview({ ...n, type }))).toBe(true);
      }
      for (const trig of Object.keys(TRIGGER_TYPES))
        expectWired(normalizeActionSettings({ trigger: { type: trig }, steps: [{ ...FILLED_STEPS[type], type }] }));
      // A step alone: no trigger yet (built-ins have no default trigger).
      const s = settingsFromStep(type);
      expect(stepsOf(s.steps)).toHaveLength(1);
      expect(graph(s).nodes).toEqual([]);
    });
  }

  it('the response types are all steps', () => {
    for (const id of RESPONSE_TYPE_IDS) expect(STEP_TYPES[id]).toBeDefined();
  });
});

describe('preview', () => {
  const base = { trigger: { type: 'chat_command', command: '!hi' }, steps: [{ type: 'reply', template: 'hi' }] };

  it('lists the options the trigger supports', () => {
    const p = previewAction({
      ...base,
      options: { minRank: 'mod', cooldown: { seconds: 5, group: 'fun' }, userCooldown: { seconds: 9 }, counter: { enabled: true, name: 'hugs' } },
    });
    const keys = p.headline.filter((t) => t.t === 'msg').map((t) => (t as { key: string }).key);
    expect(keys).toEqual(expect.arrayContaining(['preview.rank.mod', 'preview.cooldownGroup', 'preview.userCooldown', 'preview.counter']));
    const own = previewAction({ ...base, options: { cooldown: { seconds: 5, group: '' }, counter: { enabled: true } } });
    expect(own.headline).toEqual(
      expect.arrayContaining([{ t: 'msg', key: 'preview.cooldown', params: { s: 5 } }, { t: 'msg', key: 'preview.counterOwn' }])
    );
  });

  it('hides rank and per-viewer cooldown for a trigger without a viewer', () => {
    const p = previewAction({ trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip' }], options: { minRank: 'mod', userCooldown: { seconds: 9 } } });
    expect(JSON.stringify(p.headline)).not.toMatch(/rank|userCooldown/);
  });

  it('marks a missing trigger, missing and unset steps, and the cycle positions', () => {
    expect(previewAction({ trigger: null, steps: [] }).headline[0]).toEqual({ t: 'msg', key: 'preview.noTrigger' });
    expect(previewAction({ trigger: { type: 'gone_x' }, steps: [] }).headline[0]).toMatchObject({ key: 'preview.missingTrigger', params: { type: 'gone_x' } });
    const p = previewAction({ trigger: { type: 'hotkey' }, steps: [{ type: 'gone_y' }, {}], stepMode: 'cycle' });
    expect(p.headline).toContainEqual({ t: 'msg', key: 'preview.cycle', params: { n: 2 } });
    expect(p.lines[0]).toEqual([{ t: 'msg', key: 'preview.position', params: { n: 1 } }, { t: 'msg', key: 'preview.missingStep', params: { type: 'gone_y' } }]);
    expect(p.lines[1]![1]).toEqual({ t: 'msg', key: 'preview.noResponse' });
  });
});

describe('normalization corners', () => {
  it('accepts junk at every level', () => {
    for (const raw of [undefined, null, 'x', [], { trigger: 'x', steps: 'x', options: 'x' }, { steps: { a: 1, 1: {}, 0: 'x' } }]) {
      const n = normalizeActionSettings(raw);
      expect(n).toMatchObject({ stepMode: expect.any(String), options: expect.any(Object), derived: expect.any(Object) });
      expectWired(n);
    }
    expect(stepsOf('x')).toEqual([]);
    expect(stepsOf({ b: 1, 10: 'ten', 2: 'two' })).toEqual(['two', 'ten']);
  });

  it('keeps an unknown trigger / step as it is', () => {
    const n = normalizeActionSettings({ trigger: { type: 'gone_x', a: 1 }, steps: [{ type: 'gone_y', b: 2 }] });
    expect(n.trigger).toEqual({ type: 'gone_x', a: 1 });
    expect((n.steps as Record<string, unknown>)['0']).toEqual({ type: 'gone_y', b: 2 });
  });

  it('drops an input binding from a source the input type cannot take', () => {
    const n = normalizeActionSettings({
      trigger: { type: 'chat_command' },
      steps: [{ type: 'send_trigger', inputs: { payload: { from: 'user', value: 'v' } } }],
    });
    expect((n.steps as Record<string, Record<string, unknown>>)['0']!.inputs).toEqual({ payload: { from: '', value: 'v' } });
  });

  it('shape and normalization of unknown kinds', () => {
    expect(shapeOf('nope', {})).toEqual({});
    expect(normalizeSettings('nope', { a: 1 })).toEqual({ a: 1 });
    expect(normalizeSettings('nope', 'x')).toEqual({});
    expect(actionRunnable('nope', {})).toBe(false);
    expect(actionRunnable(ACTION_KIND, { trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip' }] })).toBe(true);
    expect(actionRunnable(ACTION_KIND, { trigger: { type: 'gone' }, steps: [] })).toBe(false);
    expect(actionKind(ACTION_KIND)!.defaults()).toMatchObject({ trigger: null });
  });
});

describe('inputs', () => {
  it('a fixed value feeds an input the trigger cannot', () => {
    const s = { trigger: { type: 'hotkey' }, steps: [{ type: 'send_trigger', name: 'x', inputs: { payload: { from: '', value: 'fixed' } } }] };
    const g = expectWired(normalizeActionSettings(s));
    expect(g.edges.some((e) => e.toNodeId === 's0_emit' && e.toPort === 'payload')).toBe(true);
    expect(unmetInputs(s)).toEqual([]);
  });

  it('reply placeholders follow what the trigger provides', () => {
    expect(replyPlaceholders([])).toEqual(['count']);
    expect(replyPlaceholders(['user', 'text', 'reward', 'count'])).toEqual(['user', 'message', 'args', 'reward', 'combo', 'count']);
  });
});

describe('converting every former kind', () => {
  const FILLED: Record<string, Record<string, unknown>> = {
    hotkey: { shortcut: { key: 'F1' }, mode: 'cycle', positions: 4, responses: { 0: { type: 'play_clip', clipId: 'a' }, 1: 'junk' } },
    chat_command: { account: 'a', command: 'hi', aliases: 'yo', argsPattern: 'x', reply: 'hey', minRank: 'sub', cooldown: { seconds: 3, group: 'g' }, counter: { enabled: true } },
    chat_pattern: { account: 'a', pattern: 'x', reply: 'r' },
    chat_keyword: { account: 'a', keywords: 'k', response: { type: 'play_clip' }, trigger: 'fx', cooldown: 2 },
    keyword_combo: { mode: 'timeout', keywords: 'k', threshold: 4, window: 2, uniqueChatters: false, endMessage: 'e', response: { type: 'spawn_clip' } },
    redemption: { account: 'a', reward: 'R', markComplete: true, response: { type: 'play_sound' }, reply: 'thanks', trigger: 'redeemed', counter: { enabled: true } },
    named_trigger: { name: 'n', response: { type: 'play_clip' }, cooldown: { seconds: 1 } },
  };

  for (const kind of Object.keys(FILLED)) {
    it(`${kind}: from empty and from filled settings`, () => {
      for (const raw of [undefined, {}, FILLED[kind]]) {
        const s = convertLegacyAction(kind, raw)!;
        expect((s.trigger as { type: string }).type).toBeTruthy();
        expectWired(s);
      }
    });
  }

  it('a hotkey toggle becomes two steps in turn', () => {
    const s = convertLegacyAction('hotkey', { mode: 'toggle', responses: {} })!;
    expect(stepsOf(s.steps)).toHaveLength(2);
    expect(s.stepMode).toBe('cycle');
  });

  it('a redemption keeps its reply and trigger as extra steps', () => {
    const s = convertLegacyAction('redemption', FILLED.redemption)!;
    expect(stepsOf(s.steps).map((x) => (x as { type: string }).type)).toEqual(['play_sound', 'reply', 'send_trigger']);
  });

  it('an unknown kind is not a former kind', () => {
    expect(convertLegacyAction('nope_x', {})).toBeUndefined();
  });
});

describe('plugin parts', () => {
  afterEach(() => unregisterModelContributions('demo'));

  /** A step with an input of every type and nested shape fields. */
  const probe: StepTypeDef = {
    type: 'demo_probe',
    label: 'Probe',
    icon: '?',
    shapeFields: ['deep.mode', 'missing.path'],
    inputs: [
      { name: 'who', type: 'user', label: 'input.who', from: 'user' },
      { name: 'name', type: 'text', label: 'input.name', from: 'user' },
      { name: 'rec', type: 'record', label: 'input.rec', from: 'groups' },
      { name: 'n', type: 'number', label: 'input.n', required: true },
    ],
    defaults: () => ({ deep: { mode: 'a' } }),
    normalize: (raw) => ({ deep: { mode: 'a' }, ...(raw as object) }),
    build: (b, shape, ctx) => {
      b.node('sink', 'log', 280, 0, { mode: (shape.deep as { mode?: string } | undefined)?.mode });
      for (const f of ctx.fire) b.wire(f[0], f[1], 'sink', 'in');
      for (const [k, v] of Object.entries(ctx.inputs)) {
        const o = v && !Array.isArray(v) ? v.display : v;
        if (o) b.wire(o[0], o[1], 'sink', k);
      }
    },
    preview: () => [{ t: 'text', text: 'probe' }, { t: 'msg', key: 'preview.probe' }],
  };

  it('resolves inputs of every type from the trigger or a fixed value', () => {
    registerStepType('demo', probe);
    const chat = normalizeActionSettings({ trigger: { type: 'chat_command' }, steps: [{ type: 'demo_probe' }] });
    const g = expectWired(chat);
    const into = (port: string) => g.edges.find((e) => e.toNodeId === 's0_sink' && e.toPort === port);
    expect(into('who')?.fromPort).toBe('displayName');
    expect(into('name')?.fromPort).toBe('displayName');
    expect(into('rec')).toBeDefined();
    expect(into('n')?.fromNodeId).toMatch(/inputs_n_value/); // fixed value
    expect(unmetInputs(chat)).toEqual([{ step: 0, input: 'n' }]);
    // A hotkey provides nothing: every input falls back to its fixed value.
    expectWired(normalizeActionSettings({ trigger: { type: 'hotkey' }, steps: [{ type: 'demo_probe', inputs: { who: { from: 'user', value: 'x' } } }] }));
    // A preview's text tokens stay; msg keys are qualified.
    expect(STEP_TYPES.demo_probe!.preview({})).toEqual([{ t: 'text', text: 'probe' }, { t: 'msg', key: 'plugin-demo:preview.probe' }]);
  });

  it('nested shape fields change the fingerprint; a value field does not', () => {
    registerStepType('demo', probe);
    const fp = (deep: unknown, other: unknown) =>
      templateFingerprint(ACTION_KIND, { trigger: { type: 'hotkey' }, steps: [{ type: 'demo_probe', deep, other }] });
    expect(fp({ mode: 'a' }, 1)).toBe(fp({ mode: 'a' }, 2));
    expect(fp({ mode: 'a' }, 1)).not.toBe(fp({ mode: 'b' }, 1));
    expect(fp('junk', 1)).toBeTypeOf('string');
  });

  it('a bare sink step has no fields, defaults or preview', () => {
    registerStepType('demo', PLUGIN_ACTIONS_SDK.sinkStep('demo_bare', { nodeKind: 'log', entryPort: 'in' }));
    expect(STEP_TYPES.demo_bare!.normalize('junk')).toEqual({});
    expect(STEP_TYPES.demo_bare!.preview({})).toEqual([]);
    const g = expectWired(normalizeActionSettings({ trigger: { type: 'hotkey' }, steps: [{ type: 'demo_bare' }] }));
    expect(g.edges.some((e) => e.toNodeId === 's0_sink' && e.toPort === 'in')).toBe(true);
  });

  it('refuses duplicates; presets may leave the trigger open; converters go with the plugin', () => {
    registerTriggerType('demo', { ...TRIGGER_TYPES.named_trigger!, type: 'demo_sig', plugin: undefined, form: [{ path: 'name', control: 'text', label: 'x', hint: 'h' }] });
    expect(TRIGGER_TYPES.demo_sig!.form![0]).toMatchObject({ label: 'plugin-demo:x', hint: 'plugin-demo:h' });
    expect(() => registerTriggerType('demo', { ...TRIGGER_TYPES.named_trigger!, type: 'demo_sig' })).toThrow(RegistrationError);
    registerActionPreset('demo', { id: 'demo_open', label: 'other-ns:already', icon: '?', trigger: null, steps: [{ type: 'reply' }, { type: 'gone' }] });
    expect(ACTION_PRESETS.find((p) => p.id === 'demo_open')!.label).toBe('other-ns:already');
    expect(() => registerActionPreset('demo', { id: 'demo_open', label: 'x', icon: '?', trigger: null, steps: [] })).toThrow(/already exists/);
    const s = settingsFromPreset(ACTION_PRESETS.find((p) => p.id === 'demo_open')!);
    expect(s.trigger).toBeNull();
    expect(stepsOf(s.steps)).toHaveLength(1);
    registerLegacyConverter('demo', 'demo_old', (x) => ({ trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip', clipId: x.c }] }));
    expect(convertLegacyAction('demo_old', { c: 'q' })).toMatchObject({ steps: { '0': { clipId: 'q' } } });
    unregisterModelContributions('demo');
    expect(convertLegacyAction('demo_old', {})).toBeUndefined();
    expect(triggerDefaults('gone')).toBeNull();
    expect(stepDefaults('gone')).toBeNull();
  });
});
