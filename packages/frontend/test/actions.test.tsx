/**
 * Actions panel, editor, drawer + their mesh writes (mesh/actions.ts), for the
 * trigger → steps model. The test peer decides its own writes, so what is
 * pinned here is what the TAB authors: the documents it writes, the undo steps
 * they form, and what the panel shows for them.
 */
import { afterEach, describe, it, expect, beforeEach } from 'vitest';
import {
  ACTION_KIND,
  actionGraphId,
  buildActionGraph,
  normalizeActionSettings,
  registerStepType,
  templateFingerprint,
  unregisterModelContributions,
  type ActionSettings,
} from '@vspark/shared/actions';
import { toDescriptorDoc, toGraphDescriptor } from '@vspark/shared/signal';
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
  within,
  act,
} from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import { DialogProvider } from '../src/components/DialogProvider';
import { ActionsPanel } from '../src/components/editor/actions/ActionsPanel';
import { ActionKindDrawer } from '../src/components/editor/actions/ActionKindDrawer';
import { useActionsViewStore } from '../src/store/actionsViewStore';
import { ActionEditor } from '../src/components/editor/actions/ActionEditor';
import {
  commitActionCreate,
  commitActionDelete,
  commitActionReset,
  commitActionSetting,
  type ActionRecord,
} from '../src/mesh/actions';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';
import { parentOf } from '../src/mesh/tree';

const P = 'proj-actions';
const actions = () => typedCollection<ActionRecord>(testPeer(), 'action');
const logic = () =>
  typedCollection<Record<string, unknown>>(testPeer(), 'logic');
const graphOf = (id: string) =>
  toGraphDescriptor(logic().get(actionGraphId(id))?.descriptor as never);
const settingsOf = (id: string) =>
  actions().get(id)!.settings as Record<string, any>;

/** A hotkey → play clip action unless `settings` says otherwise. */
const hotkeyClip = (over: ActionSettings = {}) =>
  normalizeActionSettings({
    trigger: { type: 'hotkey' },
    steps: [{ type: 'play_clip' }],
    ...over,
  });

/** Put an action (and, unless `graph: false`, its generated graph) into the
 *  replica, as hydration would. */
function seedAction(
  id: string,
  over: Partial<ActionRecord> = {},
  opts: { graph?: boolean } = {}
): ActionRecord {
  const settings = normalizeActionSettings(over.settings ?? hotkeyClip());
  const a: ActionRecord = {
    id,
    projectId: P,
    kind: ACTION_KIND,
    name: id,
    enabled: true,
    templateFingerprint: templateFingerprint(ACTION_KIND, settings),
    createdAt: `2026-01-01T00:00:0${id.length}`,
    ...over,
    settings,
  };
  loadDoc(actions(), a, { v: { t: 1, c: 0, n: 'seed' } });
  if (opts.graph !== false)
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
  return a;
}

const renderPanel = () =>
  renderWithProviders(
    <DialogProvider>
      <ActionsPanel projectId={P} />
      <ActionEditor projectId={P} />
      <ActionKindDrawer />
    </DialogProvider>
  );
const rowOf = (c: HTMLElement, name: string) =>
  Array.from(c.querySelectorAll('.vs-action-row')).find((r) =>
    r.textContent?.includes(name)
  ) as HTMLElement;

beforeEach(() => {
  useActionsViewStore.setState({
    activeActionId: null,
    actionDrawerMode: 'actions',
    actionGrouping: 'step',
  });
  seedEditor({
    projectId: P,
    nodes: [
      {
        id: 'n1',
        name: 'Avatar',
        kind: 'vrm',
        parentId: null,
        rootSceneNodeId: 's1',
      },
    ],
  });
});
afterEach(() => unregisterModelContributions('demo'));

describe('Actions panel', () => {
  it('groups by step (or trigger) and previews each row', async () => {
    seedAction('a1', {
      name: 'Smile',
      settings: hotkeyClip({
        trigger: { type: 'hotkey', shortcut: { key: 'F8', ctrl: true } },
        steps: [{ type: 'set_expression', nodeId: 'n1', expression: 'happy' }],
      }),
    });
    seedAction('a2', {
      name: 'Wave',
      settings: hotkeyClip({
        stepMode: 'cycle',
        steps: [{ type: 'play_clip' }, { type: 'play_clip' }],
      }),
    });
    seedAction('a3', {
      name: 'Hi',
      settings: normalizeActionSettings({
        trigger: { type: 'chat_command', command: 'hi' },
        steps: [{ type: 'reply' }],
      }),
    });
    seedAction('other', { projectId: 'elsewhere' });
    const user = userEvent.setup();
    const { container } = renderPanel();

    expect(
      container.querySelector('.vs-action-group-step-set_expression')
    ).toBeTruthy();
    expect(
      container.querySelector('.vs-action-group-step-play_clip')
    ).toBeTruthy();
    expect(container.querySelector('.vs-action-group-step-reply')).toBeTruthy();
    expect(container.querySelectorAll('.vs-action-row')).toHaveLength(3);
    const smile = rowOf(container, 'Smile').querySelector(
      '.vs-action-preview'
    )!;
    expect(smile.textContent).toContain('Ctrl + F8');
    expect(smile.textContent).toContain('Set expression');
    expect(smile.textContent).toContain('Avatar'); // the reference resolves to its name
    expect(smile.textContent).toContain('happy');
    const wave = rowOf(container, 'Wave').querySelector('.vs-action-preview')!;
    expect(wave.textContent).toContain('No shortcut');
    expect(wave.textContent).toContain('2.');
    expect(container.querySelector('.vs-action-shortcut')).toBeNull(); // the list only previews

    await user.selectOptions(
      container.querySelector('.vs-action-grouping') as HTMLSelectElement,
      'trigger'
    );
    const hotkeys = container.querySelector(
      '.vs-action-group-trigger-hotkey'
    ) as HTMLElement;
    expect(hotkeys.querySelectorAll('.vs-action-row')).toHaveLength(2);
    expect(
      container.querySelector('.vs-action-group-trigger-chat_command')
    ).toBeTruthy();

    // By category: a hotkey is input, a chat command chat; the steps' are avatar / animation / chat.
    await user.selectOptions(
      container.querySelector('.vs-action-grouping') as HTMLSelectElement,
      'triggerCategory'
    );
    expect(
      container
        .querySelector('.vs-action-group-category-input')!
        .querySelectorAll('.vs-action-row')
    ).toHaveLength(2);
    expect(
      within(
        container.querySelector('.vs-action-group-category-chat') as HTMLElement
      ).getByText('Chat')
    ).toBeTruthy();
    await user.selectOptions(
      container.querySelector('.vs-action-grouping') as HTMLSelectElement,
      'stepCategory'
    );
    const order = Array.from(
      container.querySelectorAll('.vs-action-group')
    ).map((g) => g.className.match(/category-(\w+)/)?.[1]);
    expect(order).toEqual(['chat', 'animation', 'avatar']); // built-in category order
  });

  it('defaults to grouping by trigger category', () => {
    useActionsViewStore.setState({
      actionGrouping: useActionsViewStore.getInitialState().actionGrouping,
    });
    seedAction('a1');
    const { container } = renderPanel();
    expect(
      (container.querySelector('.vs-action-grouping') as HTMLSelectElement)
        .value
    ).toBe('triggerCategory');
    expect(
      container.querySelector('.vs-action-group-category-input')
    ).toBeTruthy();
  });

  it('shows the empty state without actions', () => {
    renderPanel();
    expect(screen.getByText(/No actions yet/)).toBeTruthy();
  });

  it('badges: Modified, Template update, No graph, missing plugin, needs input', () => {
    registerStepType('demo', {
      type: 'demo_say',
      label: 'Say',
      icon: '🗣',
      inputs: [
        {
          name: 'text',
          type: 'text',
          required: true,
          label: 'input.text',
          from: 'text',
        },
      ],
      defaults: () => ({}),
      normalize: (r) => ({ ...(r as object) }),
      build: () => {},
      preview: () => [],
    });
    seedAction('clean');
    seedAction('edited');
    logic().set(actionGraphId('edited'), 'descriptor.nodes.extra', {
      id: 'extra',
      kind: 'log',
      position: { x: 0, y: 0 },
    });
    seedAction('moved');
    const hk = graphOf('moved').nodes.find((n) => n.id === 'hotkey')!;
    logic().set(actionGraphId('moved'), 'descriptor.nodes.hotkey', {
      ...hk,
      position: { x: 500, y: 500 },
    });
    seedAction('outdated', { templateFingerprint: 'older-template' });
    seedAction('nograph', {}, { graph: false });
    seedAction('gone', {
      settings: hotkeyClip({ steps: [{ type: 'gone_step' }] }),
    });
    seedAction('needs', {
      settings: hotkeyClip({ steps: [{ type: 'demo_say' }] }),
    });
    const { container } = renderPanel();
    const has = (name: string, cls: string) =>
      !!rowOf(container, name).querySelector(cls);

    expect(has('clean', '.vs-action-badge-modified')).toBe(false);
    expect(has('clean', '.vs-action-badge-template')).toBe(false);
    expect(has('edited', '.vs-action-badge-modified')).toBe(true);
    expect(has('moved', '.vs-action-badge-modified')).toBe(false); // tidying the canvas is not a modification
    expect(has('outdated', '.vs-action-badge-template')).toBe(true);
    expect(has('nograph', '.vs-action-badge-missing')).toBe(true);
    expect(rowOf(container, 'gone').textContent).toContain('missing');
    expect(has('needs', '.vs-action-badge-input')).toBe(true);
    expect(has('clean', '.vs-action-badge-input')).toBe(false);
  });

  it('the editor offers Reset only when there is something to reset', async () => {
    seedAction('clean');
    seedAction('edited');
    logic().set(actionGraphId('edited'), 'descriptor.nodes.extra', {
      id: 'extra',
      kind: 'log',
      position: { x: 0, y: 0 },
    });
    const user = userEvent.setup();
    const { container } = renderPanel();
    const reset = () =>
      container.querySelector('.vs-action-reset') as HTMLButtonElement;
    expect(container.querySelector('.vs-action-editor-empty')).toBeTruthy();
    await user.click(rowOf(container, 'clean'));
    expect(reset().disabled).toBe(true);
    await user.click(rowOf(container, 'edited'));
    expect(reset().disabled).toBe(false);
    expect(rowOf(container, 'edited').getAttribute('aria-pressed')).toBe(
      'true'
    );
  });

  it('the row toggle does not select; delete in the editor clears it', async () => {
    seedAction('a1');
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(container.querySelector('.vs-action-enable')!);
    expect(actions().get('a1')?.enabled).toBe(false);
    expect(container.querySelector('.vs-action-form')).toBeNull();
    await user.click(container.querySelector('.vs-action-row')!);
    await user.click(container.querySelector('.vs-action-editor-enable')!);
    expect(actions().get('a1')?.enabled).toBe(true);
    await user.click(container.querySelector('.vs-action-delete')!);
    await waitFor(() => expect(actions().get('a1')).toBeUndefined());
    await waitFor(() =>
      expect(container.querySelector('.vs-action-editor-empty')).toBeTruthy()
    );
  });
});

describe('Action drawer', () => {
  it('creates from a preset, a lone trigger or a lone step', async () => {
    const user = userEvent.setup();
    const { container } = renderPanel();
    const pick = (card: string, button = '.vs-action-card-new') =>
      user.click(container.querySelector(`${card} ${button}`)!);
    await pick('.vs-action-card-actions-chat_reply');
    await waitFor(() => expect(actions().all()).toHaveLength(1));
    const a = actions().all()[0]!;
    expect(a).toMatchObject({
      kind: ACTION_KIND,
      name: 'Chat command reply 1',
    });
    expect(parentOf(a)).toEqual({ rtype: 'project', id: P });
    expect(settingsOf(a.id).trigger.type).toBe('chat_command');
    expect(settingsOf(a.id).steps['0'].type).toBe('reply');
    expect(parentOf(logic().get(actionGraphId(a.id)))).toEqual({
      rtype: 'action',
      id: a.id,
    });
    await waitFor(() =>
      expect(container.querySelector('.vs-action-trigger-card')).toBeTruthy()
    ); // opens right away

    await user.click(
      container.querySelector('.vs-action-drawer-mode-triggers')!
    );
    // An action is open: "New action" still creates one.
    await pick('.vs-action-card-triggers-redemption');
    await waitFor(() => expect(actions().all()).toHaveLength(2));
    const r = actions()
      .all()
      .find((x) => x.id !== a.id)!;
    expect(settingsOf(r.id)).toMatchObject({
      trigger: { type: 'redemption' },
      steps: {},
    });

    await user.click(container.querySelector('.vs-action-drawer-mode-steps')!);
    await pick('.vs-action-card-steps-play_sound');
    await waitFor(() => expect(actions().all()).toHaveLength(3));
    expect(
      actions()
        .all()
        .every((x) => Object.keys(settingsOf(x.id).steps).length <= 1)
    ).toBe(true);
  });

  it('tabs and search', async () => {
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(
      container.querySelector('.vs-action-drawer-mode-triggers')!
    );
    const cards = () => container.querySelectorAll('.vs-action-card').length;
    const all = cards();
    expect(all).toBe(8);
    // One tab per category: chat, stream, input, automation.
    const tabs = Array.from(
      container.querySelectorAll('.vs-action-drawer-tab')
    ).map((x) => x.textContent);
    expect(tabs).toEqual([
      'All',
      'Chat',
      'Stream events',
      'Input',
      'Automation',
    ]);
    await user.click(container.querySelector('.vs-action-drawer-tab-chat')!);
    expect(cards()).toBe(4);
    await user.click(container.querySelector('.vs-action-drawer-tab-all')!);
    expect(cards()).toBe(all);
    await user.type(
      container.querySelector('.vs-action-drawer-search')!,
      'hotkey'
    );
    expect(
      container.querySelector('.vs-action-card-triggers-hotkey')
    ).toBeTruthy();
    expect(
      container.querySelector('.vs-action-card-triggers-redemption')
    ).toBeNull();
  });

  it('a mode switch from outside (the editor) starts at All with no search', async () => {
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(
      container.querySelector('.vs-action-drawer-tab-animation')!
    );
    act(() => useActionsViewStore.getState().setActionDrawerMode('steps'));
    expect(
      container.querySelector('.vs-action-card-steps-set_property')
    ).toBeTruthy();
  });
});

describe('Action editor', () => {
  it("cards replace the open action's trigger and add steps to it", async () => {
    seedAction('a1');
    const user = userEvent.setup();
    const { container } = renderPanel();
    // Nothing open: cards only create.
    await user.click(
      container.querySelector('.vs-action-drawer-mode-triggers')!
    );
    expect(container.querySelector('.vs-action-card-use')).toBeNull();
    await user.click(rowOf(container, 'a1'));

    // "Change trigger" only switches the drawer to triggers.
    await user.click(
      container.querySelector('.vs-action-drawer-mode-actions')!
    );
    await user.click(container.querySelector('.vs-action-change-trigger')!);
    expect(useActionsViewStore.getState().actionDrawerMode).toBe('triggers');
    expect(
      (
        container.querySelector(
          '.vs-action-card-triggers-hotkey .vs-action-card-use'
        ) as HTMLButtonElement
      ).disabled
    ).toBe(true); // the current one
    await user.click(
      container.querySelector(
        '.vs-action-card-triggers-chat_command .vs-action-card-use'
      )!
    );
    await waitFor(() =>
      expect(settingsOf('a1').trigger.type).toBe('chat_command')
    );
    expect(actions().all()).toHaveLength(1);
    // Options the trigger supports appear (a hotkey has no rank).
    expect(container.querySelector('.vs-action-min-rank')).toBeTruthy();
    expect(container.querySelector('.vs-action-user-cooldown')).toBeTruthy();

    await user.click(container.querySelector('.vs-action-add-step')!);
    expect(useActionsViewStore.getState().actionDrawerMode).toBe('steps');
    await user.click(
      container.querySelector(
        '.vs-action-card-steps-reply .vs-action-card-add'
      )!
    );
    await waitFor(() =>
      expect(Object.keys(settingsOf('a1').steps)).toEqual(['0', '1'])
    );
    expect(graphOf('a1').nodes.some((n) => n.id === 's1_send')).toBe(true);
    expect(actions().all()).toHaveLength(1);

    // Two steps: the step mode is offered.
    await user.selectOptions(
      container.querySelector('.vs-action-step-mode') as HTMLSelectElement,
      'cycle'
    );
    expect(settingsOf('a1').stepMode).toBe('cycle');
    expect(graphOf('a1').nodes.some((n) => n.id === 'cycle')).toBe(true);

    // Steps can be reordered: down on the first, then up on the (new) second.
    const types = () =>
      Object.entries<any>(settingsOf('a1').steps)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([, s]) => s.type);
    const before = types();
    expect(
      (container.querySelectorAll('.vs-action-step-up')[0] as HTMLButtonElement)
        .disabled
    ).toBe(true);
    await user.click(container.querySelectorAll('.vs-action-step-down')[0]!);
    await waitFor(() => expect(types()).toEqual([...before].reverse()));
    await user.click(container.querySelectorAll('.vs-action-step-up')[1]!);
    await waitFor(() => expect(types()).toEqual(before));

    await user.click(container.querySelectorAll('.vs-action-remove-step')[0]!);
    await waitFor(() =>
      expect(
        Object.values<any>(settingsOf('a1').steps).map((s) => s.type)
      ).toEqual(['reply'])
    );
  });

  it('a step input is a template; placeholders the trigger lacks are flagged', async () => {
    registerStepType('demo', {
      type: 'demo_say',
      label: 'Say',
      icon: '🗣',
      inputs: [
        {
          name: 'text',
          type: 'text',
          required: true,
          label: 'input.text',
          default: '${message}',
        },
      ],
      defaults: () => ({}),
      normalize: (r) => ({ ...(r as object) }),
      build: () => {},
      preview: () => [],
    });
    seedAction('cmd', {
      settings: normalizeActionSettings({
        trigger: { type: 'chat_command' },
        steps: [{ type: 'demo_say' }],
      }),
    });
    seedAction('key', {
      settings: hotkeyClip({ steps: [{ type: 'demo_say' }] }),
    });
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(rowOf(container, 'cmd'));
    expect(
      (container.querySelector('.vs-action-input-text') as HTMLInputElement)
        .value
    ).toBe('${message}');
    expect(
      container.querySelector('.vs-action-placeholder-missing')
    ).toBeNull();
    await user.click(rowOf(container, 'key'));
    // A hotkey provides no message: the same template is flagged.
    expect(
      container.querySelector('.vs-action-placeholder-missing')?.textContent
    ).toContain('${message}');
    const value = container.querySelector(
      '.vs-action-input-text'
    ) as HTMLInputElement;
    await user.clear(value);
    await user.type(value, 'hello{Enter}');
    expect(settingsOf('key').steps['0'].inputs.text).toBe('hello');
    expect(
      container.querySelector('.vs-action-placeholder-missing')
    ).toBeNull();
  });

  it('asks before a shape edit rebuilds a modified graph', async () => {
    seedAction('a1', {
      settings: hotkeyClip({
        steps: [{ type: 'play_clip' }, { type: 'play_clip' }],
      }),
    });
    logic().set(actionGraphId('a1'), 'descriptor.nodes.extra', {
      id: 'extra',
      kind: 'log',
      position: { x: 0, y: 0 },
    });
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(container.querySelector('.vs-action-row')!);
    const mode = () =>
      container.querySelector('.vs-action-step-mode') as HTMLSelectElement;
    await user.selectOptions(mode(), 'cycle');
    await user.click(await screen.findByText('Cancel'));
    expect(settingsOf('a1').stepMode).toBe('all');
    expect(graphOf('a1').nodes.some((n) => n.id === 'extra')).toBe(true);
    await user.selectOptions(mode(), 'cycle');
    await user.click(
      container.ownerDocument.querySelector('.vs-dialog-confirm')!
    );
    await waitFor(() => expect(settingsOf('a1').stepMode).toBe('cycle'));
    expect(graphOf('a1').nodes.some((n) => n.id === 'extra')).toBe(false);
  });
});

describe('action writes', () => {
  it('create writes the action and its graph as one undo step', async () => {
    const a = (await commitActionCreate(P, ACTION_KIND, 'Mine', hotkeyClip()))!;
    expect(actions().get(a.id)?.templateFingerprint).toBe(
      templateFingerprint(ACTION_KIND, a.settings)
    );
    expect(logic().get(actionGraphId(a.id))).toBeDefined();
    testPeer().undo();
    expect(actions().get(a.id)).toBeUndefined();
    expect(logic().get(actionGraphId(a.id))).toBeUndefined();
    expect(await commitActionCreate(P, 'nope', 'x')).toBeUndefined();
  });

  it('a value edit writes one setting and leaves the graph alone', () => {
    const a = seedAction('a1');
    const before = JSON.stringify(logic().get(actionGraphId('a1')));
    commitActionSetting(a, 'steps.0.clipId', 'c9');
    expect(settingsOf('a1').steps).toEqual({
      '0': expect.objectContaining({ type: 'play_clip', clipId: 'c9' }),
    });
    expect(JSON.stringify(logic().get(actionGraphId('a1')))).toBe(before);
  });

  it("a trigger value edit also writes the trigger's derived values", () => {
    const a = seedAction('c1', {
      settings: normalizeActionSettings({
        trigger: { type: 'chat_command' },
        steps: [{ type: 'reply' }],
      }),
    });
    commitActionSetting(a, 'trigger.command', '!hug');
    expect(settingsOf('c1').trigger.derived.commandPattern).toBe('^(?:hug)$');
  });

  it('a shape edit rewrites graph + fingerprint; one undo restores an edited graph', () => {
    const a = seedAction('a1', {
      settings: hotkeyClip({
        steps: [{ type: 'play_clip' }, { type: 'play_clip' }],
      }),
    });
    logic().set(actionGraphId('a1'), 'descriptor.nodes.extra', {
      id: 'extra',
      kind: 'log',
      position: { x: 0, y: 0 },
    });
    commitActionSetting(actions().get('a1')!, 'stepMode', 'cycle');
    const next = actions().get('a1')!;
    expect(next.templateFingerprint).toBe(
      templateFingerprint(ACTION_KIND, next.settings)
    );
    expect(graphOf('a1').nodes.some((n) => n.kind === 'cycle')).toBe(true);
    testPeer().undo();
    expect(settingsOf('a1').stepMode).toBe('all');
    expect(actions().get('a1')?.templateFingerprint).toBe(
      a.templateFingerprint
    );
    expect(graphOf('a1').nodes.some((n) => n.id === 'extra')).toBe(true);
  });

  it('reset rebuilds (or creates) the graph; delete takes the graph along', async () => {
    seedAction('a1', { templateFingerprint: 'old' }, { graph: false });
    commitActionReset(actions().get('a1')!);
    expect(logic().get(actionGraphId('a1'))).toBeDefined();
    expect(actions().get('a1')?.templateFingerprint).toBe(
      templateFingerprint(ACTION_KIND, actions().get('a1')!.settings)
    );
    expect(await commitActionDelete('a1')).toBe(true);
    expect(actions().get('a1')).toBeUndefined();
    expect(logic().get(actionGraphId('a1'))).toBeUndefined();
  });
});
