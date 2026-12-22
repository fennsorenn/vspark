/**
 * vs-action-row multi-select (plan: dev-notes/plans/multi-select.md, step 9):
 * Ctrl-click two of three actions, "Disable 2 actions" from the row menu,
 * then "Delete 2 actions" asks once and deletes both; one undo brings them
 * back. Seeded and read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Action = { name: string; enabled: boolean };
const actionsOf = async (request: APIRequestContext, projectId: string) =>
  Object.fromEntries(
    (
      ((await (await request.get(`/api/projects/${projectId}/actions`)).json())
        .data ?? []) as Action[]
    ).map((a) => [a.name, a.enabled])
  );

test('cov-actions-multiselect: disable and delete several actions', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  for (const name of ['One', 'Two', 'Three']) {
    const res = await request.post(`/api/projects/${projectId}/actions`, {
      data: {
        kind: 'action',
        name,
        settings: { trigger: { type: 'hotkey' }, steps: {} },
      },
    });
    expect(res.ok()).toBe(true);
  }

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.locator('.vs-tab-actions').click();
  const row = (name: string) =>
    page.locator('.vs-action-row').filter({ hasText: name });
  await expect(row('Three')).toBeVisible();

  await row('One').click({ modifiers: ['ControlOrMeta'] });
  await row('Two').click({ modifiers: ['ControlOrMeta'] });
  await expect(page.getByRole('status')).toContainText('2 selected');
  await expect(row('Three')).toHaveAttribute('aria-selected', 'false');

  await row('Two').click({ button: 'right' });
  await page.getByText('Disable 2 actions').click();
  await expect
    .poll(() => actionsOf(request, projectId))
    .toEqual({ One: false, Two: false, Three: true });

  await row('One').click({ button: 'right' });
  await page.getByText('Delete 2 actions').click();
  await expect(page.getByText('Delete 2 actions?')).toBeVisible();
  await page.locator('.vs-dialog-confirm').click();
  await expect
    .poll(() => actionsOf(request, projectId))
    .toEqual({ Three: true });

  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => actionsOf(request, projectId))
    .toEqual({ One: false, Two: false, Three: true });
});
