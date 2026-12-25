import { afterEach, describe, expect, it } from 'vitest';
import {
  qualifyForm,
  ACTION_KIND,
  ACTION_PRESETS,
  RegistrationError,
  STEP_TYPES,
  TRIGGER_TYPES,
  buildActionGraph,
  changesShape,
  convertLegacyAction,
  missingTypes,
  normalizeActionSettings,
  registerActionPreset,
  registerLegacyConverter,
  registerStepType,
  registerTriggerType,
  settingsFromPreset,
  settingsFromStep,
  settingsFromTrigger,
  templateFingerprint,
  unmetInputs,
  unregisterModelContributions,
  type StepTypeDef,
} from '../src/actions';

const graph = (settings: unknown) => buildActionGraph(ACTION_KIND, settings, 'g', 'g');

/** Every edge connects existing nodes; ids and settings fields are unique. */
function expectValid(settings: unknown) {
  const g = graph(settings);
  const ids = g.nodes.map((n) => n.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const e of g.edges) {
    expect(ids, `edge from ${e.fromNodeId}`).toContain(e.fromNodeId);
    expect(ids, `edge to ${e.toNodeId}`).toContain(e.toNodeId);
  }
  const fields = g.nodes.filter((n) => n.kind === 'settings').map((n) => (n.defaultConfig as { field: string }).field);
  expect(new Set(fields).size).toBe(fields.length);
  return g;
}
const node = (settings: unknown, id: string) => graph(settings).nodes.find((n) => n.id === id);
const edgesInto = (settings: unknown, id: string) => graph(settings).edges.filter((e) => e.toNodeId === id);

const queueStep: StepTypeDef = {
  type: 'demo_queue',
  label: 'Queue',
  icon: '🎵',
  inputs: [
    { name: 'query', type: 'text', required: true, label: 'input.query', default: '${message}' },
    { name: 'user', type: 'text', label: 'input.user', default: '${username}' },
  ],
  defaults: () => ({}),
  normalize: (raw) => ({ ...(raw as object) }),
  build(b, _shape, ctx) {
    b.node('add', 'demo_add', 280, 0);
    for (const f of ctx.fire) b.wire(f[0], f[1], 'add', 'fire');
    b.wire(ctx.inputs.query![0], ctx.inputs.query![1], 'add', 'query');
    b.wire(ctx.inputs.user![0], ctx.inputs.user![1], 'add', 'user');
  },
  preview: () => [{ t: 'msg', key: 'preview.queue' }],
};

afterEach(() => unregisterModelContributions('demo'));

describe('built-in parts', () => {
  it('has the former kinds as triggers and the responses, reply and send trigger as steps', () => {
    expect(Object.keys(TRIGGER_TYPES)).toEqual(
      expect.arrayContaining(['hotkey', 'chat_command', 'chat_message', 'chat_keyword', 'keyword_combo', 'redemption', 'named_trigger'])
    );
    expect(Object.keys(STEP_TYPES)).toEqual(expect.arrayContaining(['play_clip', 'play_sound', 'set_property', 'reply', 'send_trigger']));
  });

  it('assembles a valid graph for every preset', () => {
    for (const p of ACTION_PRESETS) {
      const s = settingsFromPreset(p);
      const g = expectValid(s);
      expect(g.nodes.length, p.id).toBeGreaterThan(3);
      expect(normalizeActionSettings(s)).toEqual(s); // idempotent
    }
  });

  it('assembles every trigger with every step', () => {
    for (const t of Object.keys(TRIGGER_TYPES))
      for (const st of Object.keys(STEP_TYPES))
        expectValid(normalizeActionSettings({ trigger: settingsFromTrigger(t).trigger, steps: [{ type: st }] }));
  });
});

describe('options', () => {
  it('gates on rank and per-user cooldown only when the trigger provides them', () => {
    const chat = settingsFromPreset(ACTION_PRESETS.find((p) => p.id === 'chat_reply')!);
    expect(node(chat, 'opt_rank')).toBeDefined();
    expect(node(chat, 'opt_user_cd')).toBeDefined();
    const hotkey = settingsFromPreset(ACTION_PRESETS.find((p) => p.id === 'hotkey_clip')!);
    expect(node(hotkey, 'opt_rank')).toBeUndefined();
    expect(node(hotkey, 'opt_user_cd')).toBeUndefined();
    expect(node(hotkey, 'opt_cooldown')).toBeDefined();
  });

  it('starts with the trigger\'s default cooldown', () => {
    expect((settingsFromTrigger('chat_command').options as { cooldown: { seconds: number } }).cooldown.seconds).toBe(10);
    expect((settingsFromTrigger('hotkey').options as { cooldown: { seconds: number } }).cooldown.seconds).toBe(0);
  });
});

describe('shape vs value', () => {
  const base = () => settingsFromPreset(ACTION_PRESETS.find((p) => p.id === 'chat_reply')!);
  it('value edits do not change the graph', () => {
    const s = base();
    const next = normalizeActionSettings({
      ...s,
      trigger: { ...(s.trigger as object), command: 'hello' },
      steps: { '0': { ...(s.steps as Record<string, object>)['0'], template: 'Hi ${user}' } },
      options: { ...(s.options as object), minRank: 'mod' },
    });
    expect(changesShape(ACTION_KIND, s, next)).toBe(false);
  });
  it('swapping the trigger or a step type, or the step mode, rebuilds', () => {
    const s = base();
    expect(changesShape(ACTION_KIND, s, { ...s, trigger: settingsFromTrigger('hotkey').trigger })).toBe(true);
    expect(changesShape(ACTION_KIND, s, { ...s, steps: [{ type: 'play_clip' }] })).toBe(true);
    expect(changesShape(ACTION_KIND, s, { ...s, steps: [{ type: 'reply' }, { type: 'play_clip' }] })).toBe(true);
  });
  it('reads trigger, step and option values through prefixed settings nodes', () => {
    const fields = graph(base())
      .nodes.filter((n) => n.kind === 'settings')
      .map((n) => (n.defaultConfig as { field: string }).field);
    expect(fields).toEqual(expect.arrayContaining(['trigger.account', 'trigger.derived.commandPattern', 'steps.0.inputs.text', 'options.minRank', 'options.cooldown.seconds']));
  });
});

describe('steps', () => {
  it('stores steps as a keyed map in order (mesh paths treat arrays as one value)', () => {
    const s = normalizeActionSettings({ trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip' }, { type: 'reply' }] });
    expect(Object.keys(s.steps as object)).toEqual(['0', '1']);
    expect(normalizeActionSettings(s)).toEqual(s);
  });

  it('runs all steps from the gated fire, or one per firing in cycle mode', () => {
    const all = normalizeActionSettings({ trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip' }, { type: 'play_sound' }] });
    expect(node(all, 'cycle')).toBeUndefined();
    expect(edgesInto(all, 's0_sink').filter((e) => e.toPort === 'fire').map((e) => e.fromNodeId)).toEqual(['opt_counter', 'opt_counter_gate']);
    const cycle = { ...all, stepMode: 'cycle' };
    expect(node(cycle, 'cycle')?.defaultConfig).toEqual({ count: 2 });
    expect(edgesInto(cycle, 's1_sink').filter((e) => e.toPort === 'fire')).toEqual([expect.objectContaining({ fromNodeId: 'cycle', fromPort: 'out1' })]);
  });

  it('renders each step input from its template, fed by every trigger field', () => {
    registerStepType('demo', queueStep);
    const chat = normalizeActionSettings({ trigger: { type: 'chat_command' }, steps: [{ type: 'demo_queue' }] });
    expect((chat.steps as Record<string, { inputs: unknown }>)['0']!.inputs).toEqual({ query: '${message}', user: '${username}' });
    expect(edgesInto(chat, 's0_add')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fromNodeId: 's0_fmt0', fromPort: 'text', toPort: 'query' }),
        expect.objectContaining({ fromNodeId: 's0_fmt1', fromPort: 'text', toPort: 'user' }),
      ])
    );
    expect(node(chat, 's0_fmt0')).toMatchObject({ kind: 'text_format' });
    expect(edgesInto(chat, 's0_fmt0')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fromNodeId: 'trigger', fromPort: 'args', toPort: 'message' }),
        expect.objectContaining({ fromNodeId: 'trigger', fromPort: 'displayName', toPort: 'user' }),
        expect.objectContaining({ fromNodeId: 'args_match', fromPort: 'groups', toPort: 'groups' }),
        expect.objectContaining({ fromNodeId: 'opt_count', fromPort: 'value', toPort: 'count' }),
        expect.objectContaining({ fromNodeId: 'cfg_steps_0_inputs_query', toPort: 'template' }),
      ])
    );
    expect(unmetInputs(chat)).toEqual([]);
    // A hotkey provides no message: the template's placeholder is missing.
    const hotkey = normalizeActionSettings({ trigger: { type: 'hotkey' }, steps: [{ type: 'demo_queue' }] });
    expect(unmetInputs(hotkey)).toEqual([{ step: 0, input: 'query' }]);
    expect(unmetInputs({ ...hotkey, steps: { '0': { type: 'demo_queue', inputs: { query: 'never gonna' } } } })).toEqual([]);
    expect(unmetInputs({ ...hotkey, steps: { '0': { type: 'demo_queue', inputs: { query: '  ' } } } })).toEqual([{ step: 0, input: 'query' }]);
    // Editing a template is a value change: same graph.
    expect(changesShape(ACTION_KIND, chat, { ...chat, steps: { '0': { type: 'demo_queue', inputs: { query: 'x' } } } })).toBe(false);
  });

  it('keeps an unknown step in place (cycle count) but builds nothing for it', () => {
    const s = normalizeActionSettings({ trigger: { type: 'hotkey' }, steps: [{ type: 'gone_step' }, { type: 'play_clip' }], stepMode: 'cycle' });
    expect(node(s, 'cycle')?.defaultConfig).toEqual({ count: 2 });
    expect(node(s, 's0_sink')).toBeUndefined();
    expect(missingTypes(s)).toEqual({ steps: ['gone_step'] });
  });

  it('builds nothing without a (known) trigger', () => {
    expect(graph({ trigger: null, steps: [{ type: 'play_clip' }] }).nodes).toEqual([]);
    expect(graph({ trigger: { type: 'gone_trigger' }, steps: [] }).nodes).toEqual([]);
    expect(missingTypes({ trigger: { type: 'gone_trigger' } }).trigger).toBe('gone_trigger');
  });

  it('creates an action from a single step with its default trigger', () => {
    registerStepType('demo', { ...queueStep, defaultTrigger: 'chat_command' });
    const s = settingsFromStep('demo_queue');
    expect((s.trigger as { type: string }).type).toBe('chat_command');
    expectValid(s);
  });
});

describe('raid shoutout', () => {
  it('the preset shouts out the raider, queued, at most 30 minutes', () => {
    const preset = ACTION_PRESETS.find((p) => p.id === 'raid_shoutout')!;
    const s = settingsFromPreset(preset);
    const step = (s.steps as Record<string, Record<string, unknown>>)['0']!;
    expect(step).toMatchObject({ type: 'shoutout', queue: true, maxWait: 30, inputs: { user: '${username}' } });
    expect(unmetInputs(s)).toEqual([]);
    const g = expectValid(s);
    expect(g.nodes.find((n) => n.id === 'trigger')?.kind).toBe('overlive_raid');
    expect(edgesInto(s, 's0_shout')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fromNodeId: 's0_fmt0', fromPort: 'text', toPort: 'user' }),
        expect.objectContaining({ fromNodeId: 'cfg_steps_0_queue', toPort: 'queue' }),
        expect.objectContaining({ fromNodeId: 'cfg_steps_0_maxWait', toPort: 'maxWait' }),
      ])
    );
    // The raider's name, id and viewer count are placeholders.
    expect(edgesInto(s, 's0_fmt0')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fromNodeId: 'trigger', fromPort: 'fromUsername', toPort: 'username' }),
        expect.objectContaining({ fromNodeId: 'trigger', fromPort: 'fromUserId', toPort: 'userId' }),
        expect.objectContaining({ fromNodeId: 'trigger', fromPort: 'viewerCount', toPort: 'viewers' }),
      ])
    );
  });

  it('a new Shoutout step starts with an Incoming raid; the wait is clamped', () => {
    expect((settingsFromStep('shoutout').trigger as { type: string }).type).toBe('raid');
    const s = normalizeActionSettings({
      trigger: { type: 'raid' },
      steps: [{ type: 'shoutout', queue: false, maxWait: 9999 }],
    });
    expect((s.steps as Record<string, Record<string, unknown>>)['0']).toMatchObject({ queue: false, maxWait: 120 });
    // Queue and wait are values: editing them doesn't rebuild the graph.
    expect(changesShape(ACTION_KIND, s, { ...s, steps: { '0': { type: 'shoutout', queue: true, maxWait: 5 } } })).toBe(false);
  });
});

describe('converting the former kinds', () => {
  it('chat command → Chat command → Reply in chat, options kept', () => {
    const s = convertLegacyAction('chat_command', {
      command: '!hi',
      aliases: 'hey',
      account: 'acc',
      reply: 'Hi ${user}',
      minRank: 'mod',
      cooldown: { seconds: 5, group: 'g' },
      counter: { enabled: true, name: '', step: 1, persistent: true },
    })!;
    expect(s.trigger).toMatchObject({ type: 'chat_command', command: '!hi', aliases: 'hey', account: 'acc' });
    expect(s.steps).toEqual({ '0': { type: 'reply', inputs: { text: 'Hi ${user}' }, account: 'acc' } });
    expect(s.options).toMatchObject({ minRank: 'mod', cooldown: { seconds: 5, group: 'g' }, counter: { enabled: true } });
    expectValid(s);
  });

  it('hotkey toggle / cycle → steps in cycle mode', () => {
    const s = convertLegacyAction('hotkey', {
      shortcut: { key: 'F8', ctrl: true },
      mode: 'toggle',
      responses: { '0': { type: 'play_clip', clipId: 'a' }, '1': { type: 'play_clip', clipId: 'b' } },
    })!;
    expect(s).toMatchObject({ stepMode: 'cycle', steps: { '0': { type: 'play_clip', clipId: 'a' }, '1': { type: 'play_clip', clipId: 'b' } } });
    expect(node(s, 'cycle')?.defaultConfig).toEqual({ count: 2 });
    const single = convertLegacyAction('hotkey', { mode: 'single', responses: { '0': { type: 'play_sound' } } })!;
    expect(single).toMatchObject({ stepMode: 'all', steps: { '0': { type: 'play_sound' } } });
  });

  it('redemption → response, reply and send trigger as steps; mark complete stays with the trigger', () => {
    const s = convertLegacyAction('redemption', {
      reward: 'Hydrate',
      response: { type: 'play_sound', assetId: 'x' },
      reply: 'Thanks ${user}',
      trigger: 'hydrated',
      markComplete: true,
    })!;
    expect(Object.values(s.steps as Record<string, { type: string }>).map((x) => x.type)).toEqual(['play_sound', 'reply', 'send_trigger']);
    expect(s.trigger).toMatchObject({ type: 'redemption', reward: 'Hydrate', markComplete: true });
    expect(node(s, 'complete')).toBeDefined();
    expectValid(s);
  });

  it('converts every other former kind into a valid action', () => {
    for (const kind of ['chat_pattern', 'chat_keyword', 'keyword_combo', 'named_trigger']) {
      const s = convertLegacyAction(kind, { response: { type: 'play_clip' }, trigger: 'x', keywords: 'hype', mode: 'timeout' });
      expect(s, kind).toBeTruthy();
      expectValid(s);
    }
    expect(convertLegacyAction('keyword_combo', { mode: 'timeout' })!.trigger).toMatchObject({ mode: 'timeout' });
  });

  it('leaves unknown kinds alone; plugins convert or drop theirs', () => {
    expect(convertLegacyAction('nope', {})).toBeUndefined();
    registerLegacyConverter('demo', 'demo_old', () => null);
    expect(convertLegacyAction('demo_old', {})).toBeNull();
    registerLegacyConverter('demo', 'demo_older', (s) => ({ trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip', clipId: s.clip }] }));
    expect(convertLegacyAction('demo_older', { clip: 'c' })!.steps).toEqual({ '0': expect.objectContaining({ clipId: 'c' }) });
  });

  it('a converted action gets a new template fingerprint (the boot rebuild picks it up)', () => {
    const s = convertLegacyAction('named_trigger', { name: 'go', response: { type: 'play_clip' } })!;
    expect(templateFingerprint(ACTION_KIND, s)).not.toBe(templateFingerprint('named_trigger', { name: 'go', response: { type: 'play_clip' } }));
  });
});

describe('plugin registration', () => {
  it('marks a form field with its plugin and qualifies its button labels', () => {
    const status = () => 'voice:a';
    const [f] = qualifyForm('demo', [
      { path: 'voice', control: 'select', label: 'field.voice', status, buttons: [{ id: 'test', icon: 'play', label: 'button.test' }] },
    ])!;
    expect(f).toMatchObject({ plugin: 'demo', label: 'plugin-demo:field.voice', status, buttons: [{ id: 'test', label: 'plugin-demo:button.test' }] });
  });

  it("qualifies a records field's entry fields and labels", () => {
    const [f] = qualifyForm('demo', [
      {
        path: 'voices',
        control: 'records',
        label: 'field.voices',
        itemLabel: 'voices.item',
        addLabel: 'voices.add',
        fields: [{ path: 'name', control: 'text', label: 'field.name', buttons: [{ id: 't', icon: 'play', label: 'button.t' }] }],
      },
    ])!;
    expect(f).toMatchObject({
      itemLabel: 'plugin-demo:voices.item',
      addLabel: 'plugin-demo:voices.add',
      fields: [{ label: 'plugin-demo:field.name', plugin: 'demo', buttons: [{ label: 'plugin-demo:button.t' }] }],
    });
  });

  it('passes a step input\'s escape to its formatter', () => {
    registerStepType('demo', {
      ...queueStep,
      inputs: [{ ...queueStep.inputs![0]!, escape: '[]' }, queueStep.inputs![1]!],
    });
    const s = normalizeActionSettings({ trigger: { type: 'chat_command' }, steps: [{ type: 'demo_queue' }] });
    const fmt = (id: string) => graph(s).nodes.find((n) => n.id === id)?.defaultConfig;
    expect(fmt('s0_fmt0')).toMatchObject({ escape: '[]' });
    expect(fmt('s0_fmt1')).not.toHaveProperty('escape');
  });

  it('prefixes ids and qualifies i18n keys', () => {
    expect(() => registerStepType('demo', { ...queueStep, type: 'queue' })).toThrow(RegistrationError);
    registerStepType('demo', queueStep);
    expect(STEP_TYPES.demo_queue!.inputs![0]!.label).toBe('plugin-demo:input.query');
    expect(STEP_TYPES.demo_queue!.preview({})).toEqual([{ t: 'msg', key: 'plugin-demo:preview.queue' }]);
    expect(() => registerStepType('demo', queueStep)).toThrow(/already exists/);
    registerTriggerType('demo', { ...TRIGGER_TYPES.named_trigger!, type: 'demo_signal', plugin: undefined });
    registerActionPreset('demo', { id: 'demo_preset', label: 'preset.label', icon: '🎵', trigger: { type: 'demo_signal' }, steps: [{ type: 'demo_queue' }] });
    expect(ACTION_PRESETS.find((p) => p.id === 'demo_preset')).toMatchObject({ label: 'plugin-demo:preset.label', plugin: 'demo' });
    unregisterModelContributions('demo');
    expect(STEP_TYPES.demo_queue).toBeUndefined();
    expect(TRIGGER_TYPES.demo_signal).toBeUndefined();
    expect(ACTION_PRESETS.find((p) => p.id === 'demo_preset')).toBeUndefined();
  });
});
