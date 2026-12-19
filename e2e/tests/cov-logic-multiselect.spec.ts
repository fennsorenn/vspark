/**
 * vs-logic-row multi-select (plan: dev-notes/plans/multi-select.md, step 9):
 * in the Logic tab, Ctrl-click two of three project graphs, "Copy 2 graphs"
 * then paste adds both, "Disable 2 graphs" turns both off, "Delete 2 graphs"
 * asks once and deletes both, one undo brings them back. Seeded and read
 * back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Graph = { name: string; enabled: boolean };
const graphs = async (request: APIRequestContext, projectId: string) =>
  (
    ((await (await request.get(`/api/projects/${projectId}/logic`)).json())
      .data ?? []) as Graph[]
  )
    .map((g) => `${g.name}${g.enabled ? '' : ' (off)'}`)
    .sort();

test('cov-logic-multiselect: copy, disable and delete several graphs', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  for (const name of ['Alpha', 'Beta', 'Gamma'])
    await request.post(`/api/projects/${projectId}/logic`, { data: { name } });

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.locator('.vs-tab-logic').click();
  const row = (name: string) =>
    page.locator('.vs-logic-row').filter({ hasText: name });
  await expect(row('Gamma')).toBeVisible();

  await row('Alpha').click({ modifiers: ['ControlOrMeta'] });
  await row('Beta').click({ modifiers: ['ControlOrMeta'] });
  await expect(row('Alpha')).toHaveAttribute('aria-selected', 'true');
  await expect(row('Gamma')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('status')).toContainText('2 selected');

  await row('Beta').click({ button: 'right' });
  await page.getByText('Copy 2 graphs').click();
  await page.getByTitle('Paste logic from clipboard as a global logic').click();
  await expect
    .poll(() => graphs(request, projectId))
    .toEqual(['Alpha', 'Alpha', 'Beta', 'Beta', 'Gamma']);

  await page.locator('.vs-logic-list').press('Escape');
  await row('Gamma').click({ modifiers: ['ControlOrMeta'] });
  await row('Alpha')
    .first()
    .click({ modifiers: ['ControlOrMeta'] });
  await row('Gamma').click({ button: 'right' });
  await page.getByText('Disable 2 graphs').click();
  await expect
    .poll(() => graphs(request, projectId))
    .toEqual(['Alpha', 'Alpha (off)', 'Beta', 'Beta', 'Gamma (off)']);

  await row('Gamma').click({ button: 'right' });
  await page.getByText('Delete 2 graphs').click();
  await expect(page.getByText('Delete 2 graphs?')).toBeVisible();
  await page.locator('.vs-dialog-confirm').click();
  await expect
    .poll(() => graphs(request, projectId))
    .toEqual(['Alpha', 'Beta', 'Beta']);

  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => graphs(request, projectId))
    .toEqual(['Alpha', 'Alpha (off)', 'Beta', 'Beta', 'Gamma (off)']);
});
