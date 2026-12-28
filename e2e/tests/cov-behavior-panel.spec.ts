import { test, expect } from '../fixtures/controlCoverage';
import type { APIRequestContext } from '@playwright/test';
import { sidewaysOverflow } from '../fixtures/layout';
import { seedProjectScene, seedNode } from '../fixtures/seed';

/** The node's behaviors, read back over REST. */
async function behaviorsOf(
  request: APIRequestContext,
  nodeId: string
): Promise<Array<{ id: string; enabled: boolean | number }>> {
  const res = await request.get(`/api/scene-nodes/${nodeId}/behaviors`);
  return (await res.json()).data;
}

/** Whether the behavior is on (the raw row stores it as 0 / 1), or null
 *  while it is missing. */
async function enabledOf(
  request: APIRequestContext,
  nodeId: string,
  behaviorId: string
): Promise<boolean | null> {
  const b = (await behaviorsOf(request, nodeId)).find(
    (x) => x.id === behaviorId
  );
  return b ? Boolean(b.enabled) : null;
}

/**
 * Control-coverage spec: the behavior panel (UX bundle B14). Selecting a
 * behavior replaces the Properties panel; "← <node>" goes back to the node it
 * belongs to; the avatar's Behaviors list opens a behavior; On / Off switches
 * it (REST read-back of the node's behaviors); the VMC receiver's Gaze
 * section folds open. Delete on a tree behavior row still removes it.
 *
 * Controls targeted:
 *   vs-behavior-back          — back to the owner node
 *   vs-avatar-behavior-open   — "Settings ›" in the avatar's Behaviors list
 *   vs-behavior-enabled       — the header's On / Off switch
 *   vs-section-behavior-gaze  — the VMC receiver's Gaze section header
 *   vs-section-avatar-behaviors — the avatar's Behaviors section header
 */

test('behavior panel: open from the avatar, switch off, go back (REST-verified)', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'PanelAvatar', 'avatar');
  const created = await request.post(`/api/scene-nodes/${nodeId}/behaviors`, {
    data: { kind: 'vmc_receiver' },
  });
  expect(created.ok()).toBe(true);
  const behaviorId = (await created.json()).data.id as string;

  await page.goto(`/editor/${projectId}`);
  const treeRow = page.getByText('PanelAvatar', { exact: true }).first();
  await expect(treeRow).toBeVisible({ timeout: 30_000 });
  await treeRow.click();

  // The avatar's Behaviors list → the behavior's own panel.
  await expect(page.locator('.vs-section-avatar-behaviors')).toBeVisible({
    timeout: 10_000,
  });
  await page.locator('.vs-avatar-behavior-open').first().click();
  await expect(page.locator('.vs-node-name')).toHaveCount(0);
  await expect(page.locator('.vs-behavior-back')).toHaveText('← PanelAvatar');

  // Gaze starts folded; its header opens it.
  await expect(page.locator('.vs-eye-range-enabled')).toHaveCount(0);
  await page.locator('.vs-section-behavior-gaze').click();
  await expect(page.locator('.vs-eye-range-enabled')).toBeVisible();
  // Every field fits the panel's width (no sideways scroll).
  expect(await sidewaysOverflow(page.locator('.vs-behavior-back'))).toBe(0);

  // On / Off writes `enabled` (controlled: click, then poll REST).
  await page.locator('.vs-behavior-enabled').click();
  await expect
    .poll(async () => enabledOf(request, nodeId, behaviorId))
    .toBe(false);
  await page.locator('.vs-behavior-enabled').click();
  await expect
    .poll(async () => enabledOf(request, nodeId, behaviorId))
    .toBe(true);

  // Back to the avatar.
  await page.locator('.vs-behavior-back').click();
  await expect(page.locator('.vs-node-name')).toHaveValue('PanelAvatar');
  await page.locator('.vs-section-avatar-behaviors').click();
  await page.locator('.vs-section-avatar-behaviors').click();
});

test('behavior panel: Delete on the tree row still removes the behavior', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'DelAvatar', 'avatar');
  const created = await request.post(`/api/scene-nodes/${nodeId}/behaviors`, {
    data: { kind: 'breathing' },
  });
  const behaviorId = (await created.json()).data.id as string;

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('DelAvatar', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  // Open the section under the node: the ⚙ toggle (shown on hover once the
  // one-line tree rows land, a plain button before).
  {
    const nodeRow = page.locator('.vs-node-row').first();
    await nodeRow.hover();
    await page
      .locator(
        '.vs-node-row .vs-node-components-toggle, button[title="Show components"]'
      )
      .first()
      .click();
  }
  const row = page.locator('.vs-behavior-row').first();
  await row.click();
  await expect(page.locator('.vs-behavior-enabled')).toBeVisible();
  await row.press('Delete');
  await expect
    .poll(async () =>
      (await behaviorsOf(request, nodeId)).some((b) => b.id === behaviorId)
    )
    .toBe(false);
  // The panel no longer shows the removed behavior.
  await expect(page.locator('.vs-behavior-enabled')).toHaveCount(0);
});
