/**
 * vs-behavior-row multi-select across nodes (plan:
 * dev-notes/plans/multi-select.md, step 9): Ctrl-click the Breathing
 * behavior on two nodes, "Disable 2 behaviors", "Copy 2 behaviors" and
 * "Paste 2 behaviors" from a third node's "+ Add…" menu, then "Remove 2
 * behaviors" asks once; one undo brings them back. Seeded and read back over
 * REST. The Delete key on a clicked row removes the behavior, not the node.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type B = { kind: string; enabled: boolean };
const behaviorsOf = async (request: APIRequestContext, nodeId: string) =>
  (
    ((await (await request.get(`/api/scene-nodes/${nodeId}/behaviors`)).json())
      .data ?? []) as B[]
  ).map((b) => `${b.kind}${b.enabled ? '' : ' (off)'}`);

test('cov-behavior-multiselect: several behaviors across nodes', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const a = await seedNode(request, sceneId, 'Ava', 'group');
  const b = await seedNode(request, sceneId, 'Bea', 'group');
  const c = await seedNode(request, sceneId, 'Cid', 'group');
  for (const id of [a, b])
    await request.post(`/api/scene-nodes/${id}/behaviors`, {
      data: { kind: 'breathing' },
    });

  await page.goto(`/editor/${projectId}`);
  const node = (name: string) =>
    page.locator(`.vs-node-row[data-attach-name="${name}"]`);
  await expect(node('Cid')).toBeVisible({ timeout: 30_000 });
  for (const name of ['Ava', 'Bea', 'Cid']) {
    // An empty pill (Cid) only shows while the row is hovered.
    await node(name).hover();
    await node(name).locator('.vs-node-components-toggle').click();
  }
  const rows = page.locator('.vs-behavior-row');
  await expect(rows).toHaveCount(2);

  await rows.nth(0).click({ modifiers: ['ControlOrMeta'] });
  await rows.nth(1).click({ modifiers: ['ControlOrMeta'] });
  await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');

  await rows.nth(1).click({ button: 'right' });
  await page.getByText('Disable 2 behaviors').click();
  await expect
    .poll(async () => [
      ...(await behaviorsOf(request, a)),
      ...(await behaviorsOf(request, b)),
    ])
    .toEqual(['breathing (off)', 'breathing (off)']);

  await rows.nth(0).click({ button: 'right' });
  await page.getByText('Copy 2 behaviors').click();
  await page.locator('.vs-merged-add').last().click();
  await page.getByText('Paste 2 behaviors').click();
  await expect
    .poll(() => behaviorsOf(request, c))
    .toEqual(['breathing (off)', 'breathing (off)']);

  await rows.nth(0).click({ button: 'right' });
  await page.getByText('Remove 2 behaviors').click();
  await expect(page.getByText('Remove 2 behaviors?')).toBeVisible();
  await page.locator('.vs-dialog-confirm').click();
  await expect
    .poll(async () => [
      ...(await behaviorsOf(request, a)),
      ...(await behaviorsOf(request, b)),
    ])
    .toEqual([]);

  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(async () => [
      ...(await behaviorsOf(request, a)),
      ...(await behaviorsOf(request, b)),
    ])
    .toEqual(['breathing (off)', 'breathing (off)']);

  // The Delete key on a clicked row removes that behavior, not the node.
  await rows.nth(0).click();
  await rows.nth(0).press('Delete');
  await expect
    .poll(async () => [
      ...(await behaviorsOf(request, a)),
      ...(await behaviorsOf(request, b)),
    ])
    .toEqual(['breathing (off)']);
  await expect(node('Ava')).toBeVisible();
  await expect(node('Bea')).toBeVisible();
});
