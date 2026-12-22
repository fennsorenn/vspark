/**
 * Copying several scene nodes at once (plan: dev-notes/plans/multi-select.md,
 * step 5). Two selected nodes go to the clipboard as one preset through the
 * row menu's "Copy 2 nodes"; "Paste node as child" on another node puts both
 * under it as siblings. Results are read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Row = {
  id: string;
  name: string;
  parentId?: string | null;
  parent_id?: string | null;
};

async function rows(request: APIRequestContext, sceneId: string) {
  const res = await request.get(`/api/scenes/${sceneId}/nodes`);
  return ((await res.json()).data ?? []) as Row[];
}

test('cov-multi-copy: copy two nodes and paste them under a third', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  for (const n of ['Target', 'One', 'Two'])
    await seedNode(request, sceneId, n, 'group');

  await page.goto(`/editor/${projectId}`);
  const row = (name: string) =>
    page.locator(`.vs-node-row[data-attach-name="${name}"]`).first();
  await expect(row('Two')).toBeVisible({ timeout: 30_000 });

  await row('One').click();
  await row('Two').click({ modifiers: ['ControlOrMeta'] });
  await row('Two').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy 2 nodes' }).click();

  await row('Target').click();
  await row('Target').click({ button: 'right' });
  await page.getByText('Paste node as child', { exact: true }).click();

  await expect
    .poll(async () => {
      const all = await rows(request, sceneId);
      const target = all.find((n) => n.name === 'Target')!;
      return all
        .filter((n) => (n.parentId ?? n.parent_id) === target.id)
        .map((n) => n.name)
        .sort();
    })
    .toEqual(['One', 'Two']);
  // The originals stay at the top level.
  const top = (await rows(request, sceneId))
    .filter((n) => !(n.parentId ?? n.parent_id))
    .map((n) => n.name)
    .sort();
  expect(top).toEqual(['One', 'Target', 'Two']);
});

test('cov-multi-copy: duplicate two nodes with Ctrl+D and one from the menu', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  for (const n of ['Parent', 'One', 'Two'])
    await seedNode(request, sceneId, n, 'group');

  await page.goto(`/editor/${projectId}`);
  const row = (name: string) =>
    page.locator(`.vs-node-row[data-attach-name="${name}"]`).first();
  await expect(row('Two')).toBeVisible({ timeout: 30_000 });

  const topNames = async () =>
    (await rows(request, sceneId))
      .filter((n) => !(n.parentId ?? n.parent_id))
      .map((n) => n.name)
      .sort();

  await row('One').click();
  await row('Two').click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(topNames).toEqual(['One', 'One', 'Parent', 'Two', 'Two']);
  // The copies are what's selected now.
  await expect(page.locator('.vs-node-row[aria-selected="true"]')).toHaveCount(
    2
  );

  await row('Parent').click();
  await row('Parent').click({ button: 'right' });
  await page.locator('.vs-node-ctx-duplicate').click();
  await expect
    .poll(topNames)
    .toEqual(['One', 'One', 'Parent', 'Parent', 'Two', 'Two']);
});
