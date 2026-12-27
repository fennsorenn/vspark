import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

/**
 * Control-coverage spec: the built-in triggers' and steps' forms and the
 * options (trigger → steps model). Sibling of cov-actions.spec.ts (lifecycle,
 * drawer, card buttons).
 *
 * Targeted `vs-` handles:
 *   vs-action-card-triggers-<type>, vs-action-command, vs-action-aliases,
 *   vs-action-args-pattern, vs-action-min-rank, vs-action-cooldown-seconds,
 *   vs-action-cooldown-group, vs-action-user-cooldown, vs-action-counter-enabled,
 *   vs-action-counter-name, vs-action-counter-step, vs-action-counter-persistent,
 *   vs-action-counter-per-user,
 *   vs-action-input, vs-action-placeholder, vs-action-account, vs-action-pattern,
 *   vs-action-keywords, vs-action-trigger, vs-action-payload-add,
 *   vs-action-payload-key, vs-action-payload-value, vs-action-payload-forward,
 *   vs-action-payload-remove, vs-action-threshold,
 *   vs-action-window, vs-action-unique, vs-action-combo-mode,
 *   vs-action-end-message, vs-action-reward, vs-action-mark-complete,
 *   vs-action-trigger-name, vs-action-group-add, vs-action-card-triggers-raid,
 *   vs-action-shoutout-queue, vs-action-shoutout-max-wait.
 *
 * Every mutation is asserted by REST read-back. The account list is served by
 * a route stub (no real Twitch / StreamElements account can be created here).
 */

type Json = Record<string, any>;

async function actionsOf(request: APIRequestContext, projectId: string): Promise<Json[]> {
  const res = await request.get(`/api/projects/${projectId}/actions`);
  return ((await res.json()).data as Json[]) ?? [];
}
const byTrigger = async (request: APIRequestContext, projectId: string, type: string) =>
  (await actionsOf(request, projectId)).filter((a) => a.settings?.trigger?.type === type);

async function graphKinds(request: APIRequestContext, graphId: string): Promise<string[]> {
  const res = await request.get(`/api/logic/${graphId}`);
  if (!res.ok()) return [];
  const nodes = (await res.json()).data.descriptor.nodes;
  return (Array.isArray(nodes) ? nodes : Object.values(nodes)).map((n: Json) => n.kind);
}

async function openActionsTab(page: Page, projectId: string): Promise<void> {
  await page.route(`**/api/projects/${projectId}/overlive-accounts`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            ok: true,
            data: [
              {
                id: 'acc-bot',
                projectId,
                platform: 'twitch',
                label: 'Bot account',
                appCredentialId: null,
                credentials: {},
                broadcasterId: null,
                broadcasterLogin: null,
                status: 'disconnected',
                statusReason: null,
                statusMessage: null,
                isDefault: false,
              },
            ],
          },
        })
      : route.continue()
  );
  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.locator('.vs-tab-actions').click();
}

/** Add an action from a trigger card, then a step; its form opens by itself.
 *  Returns the editor and the action's REST read-back getter. */
async function addWith(page: Page, request: APIRequestContext, projectId: string, trigger: string, step?: string) {
  await page.locator('.vs-action-drawer-mode-triggers').click();
  await page.locator(`.vs-action-card-triggers-${trigger} .vs-action-card-new`).click();
  await expect.poll(async () => (await byTrigger(request, projectId, trigger)).length).toBe(1);
  const editor = page.locator('.vs-action-editor');
  await expect(editor.locator('.vs-action-trigger-card')).toBeVisible();
  if (step) {
    await editor.locator('.vs-action-add-step').click();
    await page.locator(`.vs-action-card-steps-${step} .vs-action-card-add`).click();
    await expect.poll(async () => Object.keys((await byTrigger(request, projectId, trigger))[0]?.settings.steps ?? {}).length).toBe(1);
  }
  const read = async () => (await byTrigger(request, projectId, trigger))[0];
  return { editor, read };
}

/** Fill a draft text / number field and commit it with Enter. */
async function commit(field: Locator, value: string): Promise<void> {
  await field.fill(value);
  await field.press('Enter');
}

test('Actions: chat command trigger, options, reply step (REST-verified)', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await openActionsTab(page, projectId);
  const { editor, read } = await addWith(page, request, projectId, 'chat_command', 'reply');
  const graphId = (await read())!.graphId as string;
  const fp = (await read())!.templateFingerprint;

  await commit(editor.locator('.vs-action-command'), '!hug');
  await commit(editor.locator('.vs-action-aliases'), 'cuddle snuggle');
  await commit(editor.locator('.vs-action-args-pattern'), '^@?(?<target>\\w+)$');
  await editor.locator('.vs-action-trigger-card .vs-action-account').selectOption('acc-bot');
  await expect
    .poll(async () => (await read())?.settings.trigger)
    .toMatchObject({ command: '!hug', aliases: 'cuddle snuggle', argsPattern: '^@?(?<target>\\w+)$', account: 'acc-bot' });

  // Options (values).
  await editor.locator('.vs-action-min-rank').selectOption('vip');
  await expect.poll(async () => (await read())?.settings.options?.minRank).toBe('vip');
  await editor.locator('.vs-action-min-rank').selectOption('mod');
  await commit(editor.locator('.vs-action-cooldown-seconds'), '30');
  await commit(editor.locator('.vs-action-cooldown-group'), 'fun');
  await commit(editor.locator('.vs-action-user-cooldown'), '60');
  await editor.locator('.vs-action-counter-enabled').click();
  await expect(editor.locator('.vs-action-counter-name')).toBeVisible();
  await commit(editor.locator('.vs-action-counter-name'), 'hugs');
  await commit(editor.locator('.vs-action-counter-step'), '2');
  await editor.locator('.vs-action-counter-persistent').click();
  await editor.locator('.vs-action-counter-per-user').click();
  await expect
    .poll(async () => (await read())?.settings.options)
    .toMatchObject({
      minRank: 'mod',
      cooldown: { seconds: 30, group: 'fun' },
      userCooldown: { seconds: 60 },
      counter: { enabled: true, name: 'hugs', step: 2, persistent: false, perUser: true },
    });

  // Reply step (values).
  const reply = editor.locator('.vs-action-step-0');
  await commit(reply.locator('.vs-action-input-text'), '${user} hugs ${groups.target}');
  await reply.locator('.vs-action-placeholder', { hasText: '${count}' }).click();
  await reply.locator('.vs-action-account').selectOption('acc-bot');
  await expect
    .poll(async () => (await read())?.settings.steps['0'])
    .toMatchObject({ inputs: { text: '${user} hugs ${groups.target}${count}' }, account: 'acc-bot' });
  // None of it changed the graph's structure.
  expect((await read())?.templateFingerprint).toBe(fp);
  expect(await graphKinds(request, graphId)).toEqual(expect.arrayContaining(['overlive_chat_command', 'chat_rank', 'cooldown', 'overlive_send_chat']));
});

test('Actions: chat message / keyword / combo / redemption / named trigger forms (REST-verified)', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await openActionsTab(page, projectId);

  // Chat message: pattern.
  {
    const { editor, read } = await addWith(page, request, projectId, 'chat_message', 'reply');
    await commit(editor.locator('.vs-action-pattern'), '"(?<quote>.+)"');
    await expect.poll(async () => (await read())?.settings.trigger.pattern).toBe('"(?<quote>.+)"');
  }

  // Chat keyword → Send named trigger: payload rows (templates) and forwarding.
  {
    const { editor, read } = await addWith(page, request, projectId, 'chat_keyword', 'send_trigger');
    await commit(editor.locator('.vs-action-keywords'), 'LUL, KEKW');
    await commit(editor.locator('.vs-action-step-0 .vs-action-trigger'), 'laughs');
    // Each row edit writes the whole list: wait for one to land before the next.
    const rows = async () => (await read())?.settings.steps['0'].payload;
    await editor.locator('.vs-action-payload-add').click();
    await expect.poll(rows).toHaveLength(1);
    await editor.locator('.vs-action-payload-add').click();
    await expect.poll(rows).toHaveLength(2);
    await commit(editor.locator('.vs-action-payload-key').first(), 'who');
    await expect.poll(async () => (await rows())?.[0]?.key).toBe('who');
    await commit(editor.locator('.vs-action-payload-value').first(), '${user}');
    await expect.poll(async () => (await rows())?.[0]?.value).toBe('${user}');
    await editor.locator('.vs-action-payload-remove').last().click();
    await expect.poll(rows).toHaveLength(1);
    await editor.locator('.vs-action-payload-forward').click();
    await expect.poll(async () => (await read())?.settings).toMatchObject({
      trigger: { keywords: 'LUL, KEKW' },
      steps: { '0': { name: 'laughs', forward: false, payload: [{ key: 'who', value: '${user}' }] } },
    });
  }

  // Keyword combo: values, then the mode (shape).
  {
    const { editor, read } = await addWith(page, request, projectId, 'keyword_combo', 'play_clip');
    const fp = (await read())!.templateFingerprint;
    await commit(editor.locator('.vs-action-keywords'), 'hype');
    await commit(editor.locator('.vs-action-threshold'), '7');
    await commit(editor.locator('.vs-action-window'), '15');
    await editor.locator('.vs-action-unique').click();
    await commit(editor.locator('.vs-action-end-message'), '${count}× hype!');
    await expect
      .poll(async () => (await read())?.settings.trigger)
      .toMatchObject({ keywords: 'hype', threshold: 7, window: 15, uniqueChatters: false, endMessage: '${count}× hype!' });
    expect((await read())?.templateFingerprint).toBe(fp);
    await editor.locator('.vs-action-combo-mode').selectOption('timeout');
    await expect.poll(async () => (await read())?.settings.trigger.mode).toBe('timeout');
    await expect.poll(async () => (await read())?.templateFingerprint).not.toBe(fp);
  }

  // Redemption: reward, mark complete.
  {
    const { editor, read } = await addWith(page, request, projectId, 'redemption', 'play_sound');
    await commit(editor.locator('.vs-action-reward'), 'Hydrate');
    await editor.locator('.vs-action-mark-complete').click();
    await expect.poll(async () => (await read())?.settings.trigger).toMatchObject({ reward: 'Hydrate', markComplete: true });
  }

  // Incoming raid → Shoutout: the maximum wait, then the queue off (the wait
  // field goes away with it).
  {
    const { editor, read } = await addWith(page, request, projectId, 'raid', 'shoutout');
    await commit(editor.locator('.vs-action-shoutout-max-wait'), '45');
    await expect
      .poll(async () => (await read())?.settings.steps['0'])
      .toMatchObject({ queue: true, maxWait: 45, inputs: { user: '${username}' } });
    await editor.locator('.vs-action-shoutout-queue').click();
    await expect.poll(async () => (await read())?.settings.steps['0'].queue).toBe(false);
    await expect(editor.locator('.vs-action-shoutout-max-wait')).toHaveCount(0);
  }

  // Named trigger: the name; the group "+" adds another with the same step.
  {
    const { editor, read } = await addWith(page, request, projectId, 'named_trigger', 'spawn_clip');
    await commit(editor.locator('.vs-action-trigger-name'), 'raid');
    await expect.poll(async () => (await read())?.settings.trigger.name).toBe('raid');
    await page.locator('.vs-action-grouping').selectOption('step');
    await page.locator('.vs-action-group-step-spawn_clip .vs-action-group-add').click();
    await expect
      .poll(async () => (await actionsOf(request, projectId)).filter((a) => a.settings?.steps?.['0']?.type === 'spawn_clip').length)
      .toBe(2);
  }
});
