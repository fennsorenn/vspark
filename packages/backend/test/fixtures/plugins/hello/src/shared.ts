// Fixture: a plugin's shared module (factory receives the injected SDK).
// Plugin API 2: trigger / step types, presets and legacy converters.
export default function shared(sdk: any) {
  const wave = {
    type: 'hello_wave',
    label: 'Wave',
    icon: '👋',
    provides: ['text', 'payload'],
    form: [{ path: 'name', control: 'text', label: 'field.name' }],
    defaults: () => ({ name: '' }),
    normalize: (raw: any) => ({ name: typeof raw?.name === 'string' ? raw.name : '' }),
    build: (b: any) => {
      b.node('trigger', sdk.actions.sources.namedTrigger, 0, 0);
      b.setting('name', 'trigger', 'name', -280, 0);
      return { fire: ['trigger', 'event'], data: { text: ['trigger', 'payload'], payload: ['trigger', 'payload'] } };
    },
    preview: (s: any) => [{ t: 'text', text: s.name || '—' }],
  };
  const greet = sdk.actions.sinkStep('hello_greet', {
    nodeKind: 'hello_greet',
    fields: ['name'],
    form: [{ path: 'name', control: 'text', label: 'field.name' }],
    defaults: () => ({ name: '' }),
  });
  return {
    triggerTypes: [wave],
    stepTypes: [greet],
    actionPresets: [{ id: 'hello_wave_greet', label: 'presets.hello_wave_greet.label', icon: '👋', trigger: { type: 'hello_wave' }, steps: [{ type: 'hello_greet' }] }],
    legacyConverters: {
      // A former (API 1) kind: a named trigger that greeted.
      hello_wave: (s: any) => ({ trigger: { type: 'hello_wave', name: s.name }, steps: [{ type: 'hello_greet', name: s.name }] }),
    },
    compositeTypes: [{ type: 'hello_banner', rootRtype: 'compose_layer', parts: { panel: 'compose_layer' }, settings: [] }],
    compositePresets: [
      {
        type: 'hello_banner',
        name: 'composite.banner.name',
        description: 'composite.banner.description',
        template: '${helloGreeting ? html`<b>${helloGreeting}</b>` : null}',
        css: 'b { color: white; }',
        box: { x: 0, y: 0, width: 300, height: 80 },
      },
    ],
  };
}
