/**
 * Plugins in the editor (plugin API 2): a plugin step type gets a generated
 * form inside the step, a plugin gets its own drawer tab, and a plugin
 * composite joins the palette defs.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ACTION_KIND,
  PLUGIN_ACTIONS_SDK,
  actionGraphId,
  buildActionGraph,
  normalizeActionSettings,
  registerStepType,
  templateFingerprint,
  unregisterActionContributions,
  type StepTypeDef,
} from '@vspark/shared/actions';
import { toDescriptorDoc } from '@vspark/shared/signal';
import { renderWithProviders, userEvent } from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import { DialogProvider } from '../src/components/DialogProvider';
import { ActionsPanel } from '../src/components/editor/actions/ActionsPanel';
import { ActionKindDrawer } from '../src/components/editor/actions/ActionKindDrawer';
import { ActionEditor } from '../src/components/editor/actions/ActionEditor';
import {
  COMPOSITE_DEFS,
  compositeLabelKey,
  registerCompositeDef,
  unregisterCompositeDefs,
} from '../src/components/editor/composites/compositeModel';
import type { ActionRecord } from '../src/mesh/actions';
import { useActionsViewStore } from '../src/store/actionsViewStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const P = 'proj-plugins';
const actions = () => typedCollection<ActionRecord>(testPeer(), 'action');
const logic = () =>
  typedCollection<Record<string, unknown>>(testPeer(), 'logic');
const settingsOf = (id: string) =>
  actions().get(id)!.settings as Record<string, any>;

const greeter: StepTypeDef = {
  type: 'demo_greeter',
  label: 'Greeter',
  icon: '👋',
  shapeFields: ['mode'],
  form: [
    {
      path: 'mode',
      control: 'select',
      label: 'field.mode',
      options: ['a', 'b'],
    },
    {
      path: 'greeting',
      control: 'text',
      label: 'field.greeting',
      placeholders: ['user'],
    },
    { path: 'loud', control: 'toggle', label: 'field.loud' },
    {
      path: 'repeat',
      control: 'number',
      label: 'field.repeat',
      min: 1,
      when: (r) => r('loud') === true,
    },
  ],
  defaults: () => ({ mode: 'a', greeting: '', loud: false, repeat: 1 }),
  normalize: (raw) => ({
    mode: 'a',
    greeting: '',
    loud: false,
    repeat: 1,
    ...(raw as object),
  }),
  build: (b, shape, ctx) => {
    const id = b.node(shape.mode === 'b' ? 'tb' : 'ta', 'log', 280, 0);
    for (const f of ctx.fire) b.wire(f[0], f[1], id, 'in');
  },
  preview: (s) => [{ t: 'text', text: String(s.greeting || '—') }],
};

function seedStep(id: string, step: string) {
  const settings = normalizeActionSettings({
    trigger: { type: 'named_trigger', name: 'x' },
    steps: [{ type: step }],
  });
  loadDoc(
    logic(),
    {
      id: actionGraphId(id),
      ownerKind: 'action',
      ownerId: id,
      name: id,
      enabled: true,
      descriptor: toDescriptorDoc(
        buildActionGraph(ACTION_KIND, settings, actionGraphId(id), id)
      ),
    },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
  loadDoc(
    actions(),
    {
      id,
      projectId: P,
      kind: ACTION_KIND,
      name: id,
      enabled: true,
      settings,
      templateFingerprint: templateFingerprint(ACTION_KIND, settings),
      createdAt: `2026-01-01-${id}`,
    },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
}

const renderPanel = () =>
  renderWithProviders(
    <DialogProvider>
      <ActionsPanel projectId={P} />
      <ActionEditor projectId={P} />
    </DialogProvider>
  );

beforeEach(() => {
  registerStepType('demo', greeter);
  registerStepType(
    'demo',
    PLUGIN_ACTIONS_SDK.sinkStep('demo_beep', {
      nodeKind: 'demo_beep',
      fields: ['pitch'],
      form: [
        {
          path: 'pitch',
          control: 'slider',
          label: 'field.pitch',
          min: 0,
          max: 10,
        },
      ],
      category: 'media', // joins the built-in category
    })
  );
  useActionsViewStore.setState({
    activeActionId: null,
    actionGrouping: 'step',
  });
  seedEditor({ projectId: P, nodes: [] });
});

afterEach(() => {
  unregisterActionContributions('demo');
  unregisterCompositeDefs('demo');
});

describe('plugin step type', () => {
  const stepOf = (id: string) =>
    settingsOf(id).steps['0'] as Record<string, unknown>;

  it('groups by the plugin step and renders its generated form in the step', async () => {
    seedStep('g1', 'demo_greeter');
    const user = userEvent.setup();
    const { container } = renderPanel();
    expect(
      container.querySelector('.vs-action-group-step-demo_greeter')
    ).not.toBeNull();
    await user.click(container.querySelector('.vs-action-row')!);
    const form = container.querySelector(
      '.vs-action-step-0 .vs-action-schema-form'
    )!;
    expect(
      form.querySelector('.vs-action-schema-field-greeting')
    ).not.toBeNull();
    // `repeat` is hidden until `loud` is on.
    expect(form.querySelector('.vs-action-schema-field-repeat')).toBeNull();
    await user.click(form.querySelector('.vs-action-schema-field-loud')!);
    expect(stepOf('g1').loud).toBe(true);
    expect(
      container.querySelector('.vs-action-schema-field-repeat')
    ).not.toBeNull();
  });

  it('a text field is a value write; a shape select rebuilds the graph', async () => {
    seedStep('g2', 'demo_greeter');
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(container.querySelector('.vs-action-row')!);
    const fp = actions().get('g2')!.templateFingerprint;
    const text = container.querySelector(
      '.vs-action-schema-field-greeting'
    ) as HTMLInputElement;
    await user.type(text, 'hello{Enter}');
    expect(stepOf('g2').greeting).toBe('hello');
    expect(actions().get('g2')!.templateFingerprint).toBe(fp);
    // Declared placeholders: a button inserts one; others are flagged.
    const form = container.querySelector('.vs-action-schema-form')!;
    expect(
      [...form.querySelectorAll('.vs-action-placeholder')].map(
        (c) => c.textContent
      )
    ).toEqual(['${user}']);
    await user.click(form.querySelector('.vs-action-placeholder')!);
    expect(stepOf('g2').greeting).toBe('hello${user}');
    expect(form.querySelector('.vs-action-placeholder-missing')).toBeNull();
    await user.clear(text);
    await user.type(text, 'hi ${{titel}{Enter}');
    expect(stepOf('g2').greeting).toBe('hi ${titel}');
    expect(
      form.querySelector('.vs-action-placeholder-missing')?.textContent
    ).toBe('Not available in this text: ${titel}');
    await user.selectOptions(
      container.querySelector(
        '.vs-action-schema-field-mode'
      ) as HTMLSelectElement,
      'b'
    );
    const desc = logic().get(actionGraphId('g2'))!.descriptor as {
      nodes: Record<string, unknown>;
    };
    expect(Object.keys(desc.nodes)).toContain('s0_tb');
  });

  it('a sink step (SDK helper) renders its declared form', async () => {
    seedStep('nt', 'demo_beep');
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(container.querySelector('.vs-action-row')!);
    const step = container.querySelector('.vs-action-step-0')!;
    expect(step.querySelector('.vs-action-schema-field-pitch')).not.toBeNull();
  });
});

describe('action drawer', () => {
  it('a plugin type without a category gets a tab named after the plugin; one naming a built-in category joins it', async () => {
    loadDoc(
      typedCollection<Record<string, unknown>>(testPeer(), 'plugin'),
      {
        id: 'srv:demo',
        pluginId: 'demo',
        name: { en: 'Demo Plugin' },
      } as never,
      { v: { t: 1, c: 0, n: 'seed' } }
    );
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <DialogProvider>
        <ActionKindDrawer />
      </DialogProvider>
    );
    await user.click(container.querySelector('.vs-action-drawer-mode-steps')!);
    const tab = container.querySelector('.vs-action-drawer-tab-plugin-demo')!;
    expect(tab.textContent).toBe('Demo Plugin');
    await user.click(tab);
    const cards = [...container.querySelectorAll('.vs-action-card')].map(
      (c) => c.className
    );
    expect(cards).toEqual([
      expect.stringContaining('vs-action-card-steps-demo_greeter'),
    ]);
    await user.click(container.querySelector('.vs-action-drawer-tab-media')!);
    expect(
      container.querySelector('.vs-action-card-steps-demo_beep')
    ).not.toBeNull();
    expect(
      container.querySelector('.vs-action-card-steps-play_sound')
    ).not.toBeNull();
    expect(
      container.querySelector('.vs-action-card-steps-demo_greeter')
    ).toBeNull();
  });
});

describe('plugin composite', () => {
  it('joins the palette defs with a default icon and a plugin label key', () => {
    registerCompositeDef('demo', {
      type: 'demo_banner',
      presetId: 'plugin:demo:banner',
      rootRtype: 'compose_layer',
      label: 'Banner',
    });
    const def = COMPOSITE_DEFS.find((d) => d.type === 'demo_banner')!;
    expect(def.icon).toBeDefined();
    expect(compositeLabelKey(def)).toBe('plugin-demo:type.demo_banner');
    expect(() =>
      registerCompositeDef('demo', {
        type: 'alert',
        presetId: 'x',
        rootRtype: 'compose_layer',
        label: 'x',
      })
    ).toThrow();
  });
});
