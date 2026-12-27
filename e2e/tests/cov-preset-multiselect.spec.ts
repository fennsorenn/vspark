/**
 * vs-preset-card multi-select (plan: dev-notes/plans/multi-select.md, step 9):
 * Ctrl-click three project presets, "Add 3 presets to the scene" from the card
 * menu places all three, Esc clears, Ctrl+A selects all, "Delete 3 presets" asks once and
 * deletes them. Seeded and read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode, listNodes } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

const presetNames = async (request: APIRequestContext, projectId: string) =>
  (
    ((await (await request.get(`/api/projects/${projectId}/presets`)).json())
      .data ?? []) as { name: string }[]
  )
    .map((p) => p.name)
    .sort();

test('cov-preset-multiselect: use and delete several presets', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const box = await seedNode(request, sceneId, 'Box', 'group');
  for (const name of ['Alpha', 'Beta', 'Gamma'])
    await request.post(`/api/projects/${projectId}/presets`, {
      data: { name, rootKind: 'scene_node', rootId: box },
    });

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Presets', exact: true }).click();
  const card = (name: string) =>
    page.locator('.vs-preset-card').filter({ hasText: name });
  await expect(card('Gamma')).toBeVisible();

  await card('Alpha').click();
  await card('Beta').click({ modifiers: ['ControlOrMeta'] });
  await card('Gamma').click({ modifiers: ['ControlOrMeta'] });
  await expect(page.getByRole('status')).toContainText('3 selected');
  for (const n of ['Alpha', 'Beta', 'Gamma'])
    await expect(card(n)).toHaveAttribute('aria-selected', 'true');

  await card('Beta').click({ button: 'right' });
  await page.getByText('Add 3 presets to the scene').click();
  await expect
    .poll(
      async () =>
        (await listNodes(request, sceneId)).filter((n) => n.name === 'Box')
          .length
    )
    .toBe(4);

  await page.keyboard.press('Escape');
  await card('Alpha').click();
  await page.locator('.vs-preset-grid').press('Escape');
  await expect(card('Alpha')).toHaveAttribute('aria-selected', 'false');
  await card('Alpha').click();
  // Ctrl+A selects every card, built-ins included; deleting skips those.
  await page.locator('.vs-preset-grid').press('ControlOrMeta+a');
  const builtins = await page.locator('.vs-preset-builtin-card').count();
  await expect(page.getByRole('status')).toContainText(
    `${3 + builtins} selected`
  );

  await card('Gamma').click({ button: 'right' });
  await page.getByText('Delete 3 presets').click();
  await expect(page.getByText('Delete 3 presets?')).toBeVisible();
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(() => presetNames(request, projectId)).toEqual([]);
});
