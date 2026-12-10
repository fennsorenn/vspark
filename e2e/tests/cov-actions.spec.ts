import { test, expect } from '../fixtures/controlCoverage';
import { seedNode, seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

/**
 * Control-coverage spec: the Actions tab — trigger → steps actions, each owning
 * a generated Logic graph (dev-notes/modules/actions.md).
 *
 * Targeted `vs-` handles:
 *   vs-tab-actions, vs-action-drawer-mode-<mode>, vs-action-card-<mode>-<id>,
 *   vs-action-card-new / -use / -add (the card buttons),
 *   vs-action-drawer-tab-*, vs-action-drawer-search,
 *   vs-action-enable, vs-action-row, vs-action-editor-enable, vs-action-name,
 *   vs-action-grouping, vs-action-change-trigger,
 *   vs-action-add-step, vs-action-remove-step, vs-action-step-mode,
 *   vs-action-shortcut, vs-action-field (-paramPath,
 *   -value, -volume, -assetId, -target, -behaviorId, -mode), vs-logic-action-row,
 *   vs-logic-action-enable, vs-action-reset, vs-action-open-graph,
 *   vs-action-delete; badges vs-action-badge-modified / -template / -missing;
 *   vs-dialog-confirm.
 *
 * Every mutation is asserted by REST read-back (the panel writes through the
 * mesh — mesh/actions.ts), never by UI state.
 */

type Json = Record<string, any>;

async function actionsOf(request: APIRequestContext, projectId: string): Promise<Json[]> {
  const res = await request.get(`/api/projects/${projectId}/actions`);
  return ((await res.json()).data as Json[]) ?? [];
}
const first = async (request: APIRequestContext, projectId: string) => (await actionsOf(request, projectId))[0];
const steps = (a: Json | undefined) => Object.values<Json>(a?.settings?.steps ?? {});

async function graphKinds(request: APIRequestContext, graphId: string): Promise<string[]> {
  const res = await request.get(`/api/logic/${graphId}`);
  if (!res.ok()) return [];
  const nodes = (await res.json()).data.descriptor.nodes;
  return (Array.isArray(nodes) ? nodes : Object.values(nodes)).map((n: Json) => n.kind);
}

/** Hand-edit the action's graph over REST: add a node (a "modification"). */
async function editGraph(request: APIRequestContext, graphId: string): Promise<void> {
  const g = (await (await request.get(`/api/logic/${graphId}`)).json()).data;
  g.descriptor.nodes.hand_edit = { id: 'hand_edit', kind: 'log', position: { x: 0, y: 600 } };
  const res = await request.put(`/api/logic/${graphId}`, { data: { descriptor: g.descriptor } });
  expect(res.ok()).toBe(true);
}

async function openActionsTab(page: Page, projectId: string): Promise<void> {
  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.locator('.vs-tab-actions').click();
}

test('Actions: add from a preset, configure, badges, reset, open graph, delete (REST-verified)', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await openActionsTab(page, projectId);

  // ── add (a preset from the drawer) ────────────────────────────────────────
  await page.locator('.vs-action-drawer-mode-actions').click();
  await page.locator('.vs-action-drawer-tab-animation').click();
  await page.locator('.vs-action-drawer-search').fill('hotkey');
  await page.locator('.vs-action-card-actions-hotkey_clip .vs-action-card-new').click();
  await page.locator('.vs-action-drawer-search').fill('');
  await expect.poll(async () => (await first(request, projectId))?.settings.trigger.type).toBe('hotkey');
  const id = (await first(request, projectId))!.id as string;
  await expect.poll(async () => (await first(request, projectId))?.graphId).toBeTruthy();
  const graphId = (await first(request, projectId))!.graphId as string;
  expect(await graphKinds(request, graphId)).toEqual(expect.arrayContaining(['system_hotkey', 'start_clip']));
  // Grouped by trigger category by default.
  await expect(page.locator('.vs-action-group-category-input .vs-action-row')).toHaveCount(1);
  await page.locator('.vs-action-grouping').selectOption('stepCategory');
  await expect(page.locator('.vs-action-group-category-animation .vs-action-row')).toHaveCount(1);
  await page.locator('.vs-action-grouping').selectOption('trigger');
  await expect(page.locator('.vs-action-group-trigger-hotkey .vs-action-row')).toHaveCount(1);
  await page.locator('.vs-action-grouping').selectOption('step');
  await expect(page.locator('.vs-action-group-step-play_clip .vs-action-row')).toHaveCount(1);

  // ── enable toggle (controlled: click + poll) ───────────────────────────────
  await page.locator('.vs-action-enable').click();
  await expect.poll(async () => (await first(request, projectId))?.enabled).toBe(false);
  await page.locator('.vs-action-enable').click();
  await expect.poll(async () => (await first(request, projectId))?.enabled).toBe(true);

  // ── editor (a new action opens in the main view; a row click selects) ─────
  await expect(page.locator('.vs-action-editor .vs-action-form')).toBeVisible();
  await page.locator('.vs-action-row').click();
  await expect(page.locator('.vs-action-row')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.vs-action-editor-enable').click();
  await expect.poll(async () => (await first(request, projectId))?.enabled).toBe(false);
  await page.locator('.vs-action-editor-enable').click();
  await expect.poll(async () => (await first(request, projectId))?.enabled).toBe(true);
  await page.locator('.vs-action-name').fill('Show sign');
  await page.locator('.vs-action-name').press('Enter');
  await expect.poll(async () => (await first(request, projectId))?.name).toBe('Show sign');

  // Shortcut (value): recorded from the keyboard; the graph is untouched.
  const before = JSON.stringify((await (await request.get(`/api/logic/${graphId}`)).json()).data.descriptor);
  await page.locator('.vs-action-shortcut').click();
  await page.keyboard.press('Control+F8');
  await expect.poll(async () => (await first(request, projectId))?.settings.trigger.shortcut).toMatchObject({ key: 'F8', ctrl: true });
  await expect(page.locator('.vs-action-preview').first()).toContainText('Ctrl + F8');
  expect(JSON.stringify((await (await request.get(`/api/logic/${graphId}`)).json()).data.descriptor)).toBe(before);

  // Swap the step (shape): add the new one from the drawer, remove the old;
  // the unmodified graph rebuilds.
  const swapStep = async (type: string) => {
    await page.locator('.vs-action-add-step').click();
    await page.locator(`.vs-action-card-steps-${type} .vs-action-card-add`).click();
    await expect.poll(async () => steps(await first(request, projectId)).length).toBe(2);
    await page.locator('.vs-action-remove-step').first().click();
    await expect.poll(async () => steps(await first(request, projectId)).map((s) => s.type)).toEqual([type]);
  };
  await swapStep('set_property');
  await expect.poll(() => graphKinds(request, graphId)).toContain('set_scene_node_param');
  await page.locator('.vs-action-field-paramPath').first().selectOption('visible');
  await expect.poll(async () => steps(await first(request, projectId))[0]?.paramPath).toBe('visible');
  // A Bool property turns the value field into a checkbox (controlled: click + poll).
  await page.locator('.vs-action-field-value').first().click();
  await expect.poll(async () => steps(await first(request, projectId))[0]?.value).toBe(true);

  // Play sound / play video: collection media without placing an entity.
  await swapStep('play_sound');
  await expect.poll(() => graphKinds(request, graphId)).toContain('play_sound');
  const volume = page.locator('.vs-action-field-volume').first();
  await expect(volume).toHaveValue('1');
  await volume.focus();
  await page.keyboard.press('Home');
  await expect.poll(async () => steps(await first(request, projectId))[0]?.volume).toBe(0);
  await expect(page.locator('.vs-action-field-assetId').first()).toBeVisible();
  await swapStep('play_video');
  await expect.poll(() => graphKinds(request, graphId)).toContain('media_control');
  await expect(page.locator('.vs-action-field-target').first()).toBeVisible();

  // "Change trigger" switches the drawer to triggers; the current one's button is off.
  await page.locator('.vs-action-change-trigger').click();
  await expect(page.locator('.vs-action-card-triggers-hotkey .vs-action-card-use')).toBeDisabled();

  // Add a second step; two steps offer the step mode (shape).
  await page.locator('.vs-action-add-step').click();
  await page.locator('.vs-action-card-steps-play_clip .vs-action-card-add').click();
  await expect.poll(async () => steps(await first(request, projectId)).map((s) => s.type)).toEqual(['play_video', 'play_clip']);
  await page.locator('.vs-action-step-mode').selectOption('cycle');
  await expect.poll(() => graphKinds(request, graphId)).toContain('cycle');
  expect((await first(request, projectId))?.modified).toBe(false);

  // ── Modified badge after a graph edit; a shape edit then asks first ───────
  await editGraph(request, graphId);
  await expect(page.locator('.vs-action-row .vs-action-badge-modified')).toBeVisible();
  await expect(page.locator('.vs-action-editor .vs-action-badge-modified')).toBeVisible();
  expect((await first(request, projectId))?.modified).toBe(true);
  await page.locator('.vs-action-step-mode').selectOption('all');
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(async () => (await first(request, projectId))?.settings.stepMode).toBe('all');
  await expect.poll(async () => (await first(request, projectId))?.modified).toBe(false);
  expect(await graphKinds(request, graphId)).not.toContain('log');

  // Remove a step (shape): the remaining one moves up.
  await page.locator('.vs-action-remove-step').first().click();
  await expect.poll(async () => steps(await first(request, projectId)).map((s) => s.type)).toEqual(['play_clip']);

  // ── Template update: a REST shape change keeps a modified graph ───────────
  await editGraph(request, graphId);
  await expect.poll(async () => (await first(request, projectId))?.modified).toBe(true);
  await request.put(`/api/actions/${id}`, { data: { settings: { steps: { '0': { type: 'spawn_clip' } } } } });
  await expect(page.locator('.vs-action-editor .vs-action-badge-template')).toBeVisible();
  expect((await first(request, projectId))?.templateUpdateAvailable).toBe(true);

  // ── Reset (confirmed) clears both ──────────────────────────────────────────
  await page.locator('.vs-action-reset').click();
  await page.locator('.vs-dialog-confirm').click();
  await expect
    .poll(async () => {
      const a = await first(request, projectId);
      return [a?.modified, a?.templateUpdateAvailable];
    })
    .toEqual([false, false]);
  await expect(page.locator('.vs-action-badge-modified')).toHaveCount(0);

  // ── Missing graph → Reset recreates it ─────────────────────────────────────
  await request.delete(`/api/logic/${graphId}`);
  await expect(page.locator('.vs-action-editor .vs-action-badge-missing')).toBeVisible();
  await page.locator('.vs-action-reset').click();
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(async () => (await first(request, projectId))?.missingGraph).toBe(false);

  // ── Open graph → the Logic tab shows it ────────────────────────────────────
  await page.locator('.vs-action-open-graph').click();
  await expect(page.getByText('Show sign').first()).toBeVisible();
  await page.waitForTimeout(1_000);
  expect((await first(request, projectId))?.modified).toBe(false); // opening is not a modification
  await expect(page.locator('.vs-logic-action-row')).toHaveCount(1);
  await expect(page.locator('.vs-logic-action-row')).toContainText('Show sign');
  await page.locator('.vs-logic-action-enable').click();
  await expect.poll(async () => (await first(request, projectId))?.enabled).toBe(false);
  await page.locator('.vs-logic-action-enable').click();
  await expect.poll(async () => (await first(request, projectId))?.enabled).toBe(true);
  await page.locator('.vs-tab-actions').click();

  // ── Delete takes the graph along ───────────────────────────────────────────
  await page.locator('.vs-action-row').click();
  await page.locator('.vs-action-delete').click();
  await expect.poll(async () => (await actionsOf(request, projectId)).length).toBe(0);
  expect((await request.get(`/api/logic/${graphId}`)).status()).toBe(404);
  await expect(page.locator('.vs-action-editor-empty')).toBeVisible();
});

test('Actions: Turn behavior on/off step switches a saved behavior (REST-verified)', async ({ page, request }) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'Avatar');
  const res = await request.post(`/api/scene-nodes/${nodeId}/behaviors`, { data: { kind: 'breathing' } });
  const behaviorId = (await res.json()).data.id as string;
  const behaviorEnabled = async () => {
    const list = (await (await request.get(`/api/scene-nodes/${nodeId}/behaviors`)).json()).data as Json[];
    return Boolean(list.find((b) => b.id === behaviorId)?.enabled);
  };
  await openActionsTab(page, projectId);

  // A hotkey action from the drawer, its step swapped for the new one.
  await page.locator('.vs-action-drawer-mode-actions').click();
  await page.locator('.vs-action-drawer-search').fill('hotkey');
  await page.locator('.vs-action-card-actions-hotkey_clip .vs-action-card-new').click();
  await page.locator('.vs-action-drawer-search').fill('');
  await expect.poll(async () => (await first(request, projectId))?.graphId).toBeTruthy();
  const graphId = (await first(request, projectId))!.graphId as string;
  await page.locator('.vs-action-add-step').click();
  await page.locator('.vs-action-card-steps-set_behavior_enabled .vs-action-card-add').click();
  await expect.poll(async () => steps(await first(request, projectId)).length).toBe(2);
  await page.locator('.vs-action-remove-step').first().click();
  await expect.poll(async () => steps(await first(request, projectId)).map((s) => s.type)).toEqual(['set_behavior_enabled']);
  await expect.poll(() => graphKinds(request, graphId)).toContain('set_behavior_enabled');

  // The picker lists the behavior as "<object> — <behavior>".
  const picker = page.locator('.vs-action-field-behaviorId').first();
  await expect(picker.locator('option', { hasText: 'Avatar' })).toHaveCount(1);
  await picker.selectOption(behaviorId);
  await expect.poll(async () => steps(await first(request, projectId))[0]?.behaviorId).toBe(behaviorId);
  await page.locator('.vs-action-field-mode').first().selectOption('off');
  await expect.poll(async () => steps(await first(request, projectId))[0]?.mode).toBe('off');
  await expect(page.locator('.vs-action-preview').first()).toContainText('Avatar');

  // Running it (the Logic panel's test fire) is covered by the backend node
  // test; here the saved flag must still be on — configuring doesn't fire.
  expect(await behaviorEnabled()).toBe(true);
});
