// Type-level check: a minimal plugin written against the SDK must compile.
// Not shipped (see package.json "files").
import type { BackendFactory, Emitter, SharedFactory } from '../index.js';

export const shared: SharedFactory = (sdk) => ({
  triggerTypes: [
    {
      type: 'example_wave',
      label: 'Wave',
      icon: '👋',
      fields: [{ name: 'payload', type: 'record' }],
      shapeFields: ['mode'],
      form: [
        {
          path: 'mode',
          control: 'select',
          label: 'field.mode',
          options: ['a', 'b'],
          status: (read) => `model:${String(read('mode'))}`,
          buttons: [{ id: 'example_test', icon: 'play', label: 'button.test', when: (read) => read('mode') === 'a' }],
        },
        {
          path: 'people',
          control: 'records',
          label: 'field.people',
          itemLabel: 'people.item',
          addLabel: 'people.add',
          newItem: () => ({ name: '', loud: false }),
          fields: [
            { path: 'name', control: 'text', label: 'field.name' },
            { path: 'loud', control: 'toggle', label: 'field.loud', when: (read) => read('mode') === 'b' },
          ],
        },
      ],
      defaults: () => ({ mode: 'a', name: '' }),
      normalize: (raw) => ({ mode: (raw as { mode?: string })?.mode ?? 'a', name: '' }),
      build: (b) => {
        b.node('trigger', sdk.actions.sources.namedTrigger, 0, 0);
        b.setting('name', 'trigger', 'name', -280, 0);
        return { fire: ['trigger', 'event'], fields: { payload: ['trigger', 'payload'] } };
      },
      preview: (s) => [{ t: 'text', text: String(s.name || '—') }],
    },
  ],
  stepTypes: [
    sdk.actions.sinkStep('example_ping', {
      nodeKind: 'example_ping',
      category: 'media',
      inputs: [{ name: 'who', type: 'text', label: 'input.who', default: '${user}', escape: '[]' }],
    }),
    {
      type: 'example_say',
      label: 'Say',
      icon: '💬',
      category: 'chatter',
      inputs: [
        { name: 'who', type: 'text', required: true, label: 'input.who', default: '${user}' },
        { name: 'times', type: 'number', label: 'input.times', default: '1' },
      ],
      defaults: () => ({}),
      normalize: (raw) => ({ ...(raw as object) }),
      build: (b, _shape, ctx) => {
        b.node('say', 'example_ping', 280, 0);
        for (const f of ctx.fire) b.wire(f[0], f[1], 'say', 'fire');
        b.wire(ctx.inputs.who![0], ctx.inputs.who![1], 'say', 'who');
        b.wire(ctx.inputs.times![0], ctx.inputs.times![1], 'say', 'times');
        const extra = ctx.format('suffix', 'text', 280, 200);
        b.wire(extra[0], extra[1], 'say', 'suffix');
      },
      preview: () => [{ t: 'msg', key: 'preview.say' }],
    },
  ],
  actionPresets: [{ id: 'example_wave_ping', label: 'presets.example_wave_ping.label', icon: '👋', trigger: { type: 'example_wave' }, steps: [{ type: 'example_ping' }] }],
  legacyConverters: { example_old: () => null },
  compositeTypes: [
    {
      type: 'example_badge',
      rootRtype: 'compose_layer',
      parts: { panel: 'compose_layer' },
      demo: (live) => ({ message: live.message ?? 'Hello from the demo' }),
      settings: [
        {
          key: 'template',
          control: 'template',
          group: 'look',
          links: [
            { part: 'panel', path: 'config.template' },
            { part: 'panel', path: 'config.css' },
          ],
          presets: [{ id: 'plain', template: '<div className="b">hi</div>', css: '.b { --c: red; color: var(--c); }' }],
        },
      ],
    },
  ],
});

export const backend: BackendFactory = (sdk) => {
  const { Node, SignalNode, eventIn, eventOut } = sdk.signal;

  @SignalNode({ label: 'Example: Ping', tags: ['example'], color: '#336699' })
  class ExamplePing extends Node {
    static readonly kind = 'example_ping';
    @eventOut('done', 'Trigger') done!: Emitter<void>;
    @eventIn('fire', 'Trigger')
    onFire(): void {
      this.done.emit(undefined);
    }
  }

  return {
    activate(ctx) {
      ctx.nodes.register(ExamplePing);
      ctx.data.publish('p', { examplePing: 1 });
      // Field controls (SDK 0.2.3): a status circle and a command.
      ctx.status?.set('model', { state: 'busy', progress: 0.5, message: 'status.downloading' });
      ctx.commands?.handle('example_test', async (values, { projectId, locale }) => {
        if (typeof values.text !== 'string') return { error: 'error.noText' };
        ctx.log.info(projectId, locale);
        return { audio: { data: new Uint8Array([1]), mime: 'audio/wav', volume: 0.5 } };
      });
      ctx.onDispose(() => ctx.log.info('bye'));
    },
  };
};
