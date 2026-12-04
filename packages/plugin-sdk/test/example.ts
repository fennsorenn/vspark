// Type-level check: a minimal plugin written against the SDK must compile.
// Not shipped (see package.json "files").
import type { BackendFactory, Emitter, SharedFactory } from '../index.js';

export const shared: SharedFactory = (sdk) => ({
  triggerTypes: [
    {
      type: 'example_wave',
      label: 'Wave',
      icon: '👋',
      provides: ['text', 'payload'],
      shapeFields: ['mode'],
      form: [{ path: 'mode', control: 'select', label: 'field.mode', options: ['a', 'b'] }],
      defaults: () => ({ mode: 'a', name: '' }),
      normalize: (raw) => ({ mode: (raw as { mode?: string })?.mode ?? 'a', name: '' }),
      build: (b) => {
        b.node('trigger', sdk.actions.sources.namedTrigger, 0, 0);
        b.setting('name', 'trigger', 'name', -280, 0);
        return { fire: ['trigger', 'event'], data: { text: ['trigger', 'payload'], payload: ['trigger', 'payload'] } };
      },
      preview: (s) => [{ t: 'text', text: String(s.name || '—') }],
    },
  ],
  stepTypes: [
    sdk.actions.sinkStep('example_ping', { nodeKind: 'example_ping' }),
    {
      type: 'example_say',
      label: 'Say',
      icon: '💬',
      inputs: [{ name: 'who', type: 'user', required: true, label: 'input.who', from: 'user' }],
      defaults: () => ({}),
      normalize: (raw) => ({ ...(raw as object) }),
      build: (b, _shape, ctx) => {
        b.node('say', 'example_ping', 280, 0);
        for (const f of ctx.fire) b.wire(f[0], f[1], 'say', 'fire');
        const who = ctx.inputs.who;
        if (who && !Array.isArray(who)) b.wire(who.display[0], who.display[1], 'say', 'who');
      },
      preview: () => [{ t: 'msg', key: 'preview.say' }],
    },
  ],
  actionPresets: [{ id: 'example_wave_ping', label: 'presets.example_wave_ping.label', icon: '👋', trigger: { type: 'example_wave' }, steps: [{ type: 'example_ping' }] }],
  legacyConverters: { example_old: () => null },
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
      ctx.onDispose(() => ctx.log.info('bye'));
    },
  };
};
