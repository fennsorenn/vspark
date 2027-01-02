/**
 * Action editor — the built-in triggers' and steps' forms (trigger → steps
 * model). What is pinned is what the TAB writes (the test peer decides its own
 * writes, so no server normalization): every field writes its path under
 * `trigger.`, `options.` or `steps.<i>.`; only the combo mode and a step's
 * type rebuild the graph.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  ACTION_KIND,
  actionGraphId,
  buildActionGraph,
  normalizeActionSettings,
  templateFingerprint,
} from '@vspark/shared/actions';
import { toDescriptorDoc } from '@vspark/shared/signal';
import { fireEvent, renderWithProviders, userEvent, waitFor } from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import { DialogProvider } from '../src/components/DialogProvider';
import { ActionsPanel } from '../src/components/editor/actions/ActionsPanel';
import { ActionEditor } from '../src/components/editor/actions/ActionEditor';
import type { ActionRecord } from '../src/mesh/actions';
import { useActionsViewStore } from '../src/store/actionsViewStore';
import { useCatalogStore } from '../src/store/catalogStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const P = 'proj-kinds';
const actions = () => typedCollection<ActionRecord>(testPeer(), 'action');
const logic = () => typedCollection<Record<string, unknown>>(testPeer(), 'logic');
const settingsOf = (id: string) => actions().get(id)!.settings as Record<string, any>;
const fpOf = (id: string) => actions().get(id)!.templateFingerprint;

function seed(id: string, trigger: Record<string, unknown>, steps: Record<string, unknown>[] = [], options: Record<string, unknown> = {}): ActionRecord {
  const settings = normalizeActionSettings({ trigger, steps, options });
  const a: ActionRecord = {
    id,
    projectId: P,
    kind: ACTION_KIND,
    name: id,
    enabled: true,
    settings,
    templateFingerprint: templateFingerprint(ACTION_KIND, settings),
    createdAt: `2026-01-01T00:00:00-${id}`,
  };
  loadDoc(actions(), a, { v: { t: 1, c: 0, n: 'seed' } });
  loadDoc(logic(), {
      id: actionGraphId(id),
      ownerKind: 'action',
      ownerId: id,
      name: id,
      enabled: true,
      descriptor: toDescriptorDoc(buildActionGraph(ACTION_KIND, settings, actionGraphId(id), id)),
    }, { v: { t: 1, c: 0, n: 'seed' } });
  return a;
}

const renderPanel = () =>
  renderWithProviders(
    <DialogProvider>
      <ActionsPanel projectId={P} />
      <ActionEditor projectId={P} />
    </DialogProvider>
  );

/** Type into a draft field and commit it (Enter blurs). */
async function commitText(user: ReturnType<typeof userEvent.setup>, el: Element, text: string) {
  await user.clear(el as HTMLInputElement);
  // `{` / `[` open key descriptors in user-event; doubled they are literal.
  if (text) await user.type(el as HTMLInputElement, text.replace(/[{[]/g, '$&$&'));
  await user.type(el as HTMLInputElement, '{Enter}');
}

const open = async (user: ReturnType<typeof userEvent.setup>, c: HTMLElement) => user.click(c.querySelector('.vs-action-row')!);
const q = (c: HTMLElement, sel: string) => c.querySelector(sel)!;

beforeEach(() => {
  useActionsViewStore.setState({ activeActionId: null, actionDrawerMode: 'actions', actionGrouping: 'step' });
  seedEditor({ projectId: P, nodes: [] });
  useCatalogStore.setState({ overliveAccounts: [{ id: 'acc-2', label: 'Bot' }] as never });
});

describe('Chat command trigger', () => {
  it('command, aliases, args pattern and account are value writes under trigger.', async () => {
    seed('a1', { type: 'chat_command' }, [{ type: 'reply' }]);
    const fp = fpOf('a1');
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    await commitText(user, q(container, '.vs-action-command'), '!hug');
    await commitText(user, q(container, '.vs-action-aliases'), 'cuddle');
    await commitText(user, q(container, '.vs-action-args-pattern'), '^(?<who>\\w+)$');
    await user.selectOptions(q(container, '.vs-action-trigger-card .vs-action-account') as HTMLSelectElement, 'acc-2');
    expect(settingsOf('a1').trigger).toMatchObject({ command: '!hug', aliases: 'cuddle', argsPattern: '^(?<who>\\w+)$', account: 'acc-2' });
    expect(settingsOf('a1').trigger.derived.commandPattern).toBe('^(?:hug|cuddle)$');
    expect(fpOf('a1')).toBe(fp);
  });

  it('a draft field commits once, on Enter; Escape reverts; a bad number reverts', async () => {
    seed('a1', { type: 'chat_command' }, [{ type: 'reply' }], { cooldown: { seconds: 10 } });
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    const input = q(container, '.vs-action-command') as HTMLInputElement;
    await user.type(input, 'abc');
    expect(settingsOf('a1').trigger.command).toBe('');
    await user.type(input, '{Escape}');
    expect(input.value).toBe('');
    await user.type(input, 'x{Enter}');
    expect(settingsOf('a1').trigger.command).toBe('x');
    await commitText(user, q(container, '.vs-action-cooldown-seconds'), '');
    expect(settingsOf('a1').options.cooldown.seconds).toBe(10);
  });
});

describe('Options', () => {
  it('rank, cooldown, per-viewer cooldown and counter write under options.', async () => {
    seed('a1', { type: 'chat_command' }, [{ type: 'reply' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    await user.selectOptions(q(container, '.vs-action-min-rank') as HTMLSelectElement, 'mod');
    await commitText(user, q(container, '.vs-action-cooldown-seconds'), '5');
    await commitText(user, q(container, '.vs-action-cooldown-group'), 'fun');
    await commitText(user, q(container, '.vs-action-user-cooldown'), '30');
    await user.click(q(container, '.vs-action-counter-enabled'));
    expect(settingsOf('a1').options).toMatchObject({
      minRank: 'mod',
      cooldown: { seconds: 5, group: 'fun' },
      userCooldown: { seconds: 30 },
      counter: { enabled: true },
    });
  });

  it('a trigger without a rank or a user hides those options', async () => {
    seed('a1', { type: 'named_trigger' }, [{ type: 'play_clip' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    expect(container.querySelector('.vs-action-min-rank')).toBeNull();
    expect(container.querySelector('.vs-action-user-cooldown')).toBeNull();
    expect(container.querySelector('.vs-action-cooldown-seconds')).toBeTruthy();
  });
});

describe('other triggers', () => {
  it('chat message: the pattern and its anchored form', async () => {
    seed('a1', { type: 'chat_message', pattern: 'a+b' }, [{ type: 'reply' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    expect(container.querySelector('.vs-action-preview')!.textContent).toContain('/a+b/');
    await open(user, container);
    await commitText(user, q(container, '.vs-action-pattern'), 'x+');
    expect(settingsOf('a1').trigger).toMatchObject({ pattern: 'x+', derived: { fullPattern: '^(?:x+)$' } });
  });

  it('keyword combo: the mode is a shape edit; threshold, window, unique, end message are values', async () => {
    seed('a1', { type: 'keyword_combo', keywords: 'hype' }, [{ type: 'play_clip' }]);
    const fp = fpOf('a1');
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    await commitText(user, q(container, '.vs-action-threshold'), '7');
    await commitText(user, q(container, '.vs-action-window'), '20');
    await user.click(q(container, '.vs-action-unique'));
    await commitText(user, q(container, '.vs-action-end-message'), '${count}×');
    expect(settingsOf('a1').trigger).toMatchObject({ threshold: 7, window: 20, uniqueChatters: false, endMessage: '${count}×' });
    expect(fpOf('a1')).toBe(fp);
    await user.selectOptions(q(container, '.vs-action-combo-mode') as HTMLSelectElement, 'timeout');
    expect(settingsOf('a1').trigger.mode).toBe('timeout');
    expect(fpOf('a1')).not.toBe(fp);
  });

  it('redemption: reward and mark complete', async () => {
    seed('a1', { type: 'redemption' }, [{ type: 'play_sound' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    await commitText(user, q(container, '.vs-action-reward'), 'Hydrate');
    await user.click(q(container, '.vs-action-mark-complete'));
    expect(settingsOf('a1').trigger).toMatchObject({ reward: 'Hydrate', markComplete: true });
    expect(container.querySelector('.vs-action-preview')!.textContent).toContain('Hydrate');
  });

  it('named trigger: the name', async () => {
    seed('a1', { type: 'named_trigger' }, [{ type: 'play_clip' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    await commitText(user, q(container, '.vs-action-trigger-name'), 'raid');
    expect(settingsOf('a1').trigger.name).toBe('raid');
  });

  it('hotkey: the shortcut is recorded in the editor', async () => {
    seed('a1', { type: 'hotkey' }, [{ type: 'play_clip' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    expect(container.querySelector('.vs-action-shortcut')).toBeNull();
    await open(user, container);
    await user.click(q(container, '.vs-action-shortcut'));
    fireEvent.keyDown(window, { key: 'F9', code: 'F9', ctrlKey: true });
    await waitFor(() => expect(settingsOf('a1').trigger.shortcut).toMatchObject({ key: 'F9', ctrl: true }));
  });
});

describe('steps', () => {
  it('shoutout: queue and maximum wait are value writes; the wait hides without the queue', async () => {
    seed('a1', { type: 'raid' }, [{ type: 'shoutout' }]);
    const fp = fpOf('a1');
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    expect(container.querySelector('.vs-action-preview')!.textContent).toContain('${username}');
    const wait = q(container, '.vs-action-shoutout-max-wait');
    await commitText(user, wait, '45');
    expect(settingsOf('a1').steps['0']).toMatchObject({ queue: true, maxWait: 45 });
    await user.click(q(container, '.vs-action-shoutout-queue'));
    expect(settingsOf('a1').steps['0'].queue).toBe(false);
    expect(container.querySelector('.vs-action-shoutout-max-wait')).toBeNull();
    expect(fpOf('a1')).toBe(fp);
  });

  it('reply: message template and account; the chips are what the trigger provides', async () => {
    seed('r1', { type: 'redemption' }, [{ type: 'reply' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    const step = q(container, '.vs-action-step-0') as HTMLElement;
    const chips = [...step.querySelectorAll('.vs-action-placeholder')].map((c) => c.textContent);
    expect(chips).toEqual(['${user}', '${username}', '${message}', '${reward}', '${payload.…}', '${count}']);
    await commitText(user, q(step, '.vs-action-input-text'), 'Thanks ${user}');
    await user.selectOptions(q(step, '.vs-action-account') as HTMLSelectElement, 'acc-2');
    expect(settingsOf('r1').steps['0']).toMatchObject({ inputs: { text: 'Thanks ${user}' }, account: 'acc-2' });
    // A chip appends its placeholder.
    await user.click([...step.querySelectorAll('.vs-action-placeholder')].find((c) => c.textContent === '${reward}')!);
    expect(settingsOf('r1').steps['0'].inputs.text).toBe('Thanks ${user}${reward}');
    // A placeholder the trigger does not provide is flagged.
    expect(step.querySelector('.vs-action-placeholder-missing')).toBeNull();
    await commitText(user, q(step, '.vs-action-input-text'), 'x ${combo}');
    expect(step.querySelector('.vs-action-placeholder-missing')?.textContent).toContain('${combo}');
  });

  it('send named trigger: the name, payload rows and forwarding', async () => {
    seed('a1', { type: 'chat_keyword' }, [{ type: 'send_trigger' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    await commitText(user, q(container, '.vs-action-step-0 .vs-action-trigger'), 'hyped');
    expect(settingsOf('a1').steps['0'].name).toBe('hyped');
    await user.click(q(container, '.vs-action-payload-add'));
    expect(settingsOf('a1').steps['0'].payload).toEqual([{ key: '', value: '' }]);
    await commitText(user, q(container, '.vs-action-payload-key'), 'song');
    await commitText(user, q(container, '.vs-action-payload-value'), '${message}');
    expect(settingsOf('a1').steps['0'].payload).toEqual([{ key: 'song', value: '${message}' }]);
    expect(settingsOf('a1').steps['0'].forward).toBe(true);
    await user.click(q(container, '.vs-action-payload-forward'));
    expect(settingsOf('a1').steps['0'].forward).toBe(false);
    // The icon-only remove button has a name (U197).
    expect(q(container, '.vs-action-payload-remove').getAttribute('aria-label')).toBe('Remove');
    await user.click(q(container, '.vs-action-payload-remove'));
    expect(settingsOf('a1').steps['0'].payload).toEqual([]);
  });

  it('a response step edits its typed fields as values', async () => {
    seed('a1', { type: 'hotkey' }, [{ type: 'play_sound' }]);
    const fp = fpOf('a1');
    const user = userEvent.setup();
    const { container } = renderPanel();
    await open(user, container);
    expect(container.querySelectorAll('.vs-action-step-0 .vs-action-field').length).toBeGreaterThan(0);
    expect(fpOf('a1')).toBe(fp);
  });

  it('the group "+" adds another action with the same step, its form open', async () => {
    seed('a1', { type: 'chat_command' }, [{ type: 'reply' }]);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(q(container, '.vs-action-group-step-reply .vs-action-group-add'));
    await waitFor(() => expect(actions().all()).toHaveLength(2));
    const added = actions().all().find((a) => a.id !== 'a1')!;
    expect(added).toMatchObject({ kind: ACTION_KIND, name: 'Reply in chat 1' });
    expect((added.settings as Record<string, any>).steps['0'].type).toBe('reply');
    await waitFor(() => expect(container.querySelectorAll('.vs-action-form')).toHaveLength(1));
  });
});
