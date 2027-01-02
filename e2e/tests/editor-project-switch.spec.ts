import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/controlCoverage';
import { seedNode, seedProjectScene } from '../fixtures/seed';

/**
 * A tab holds the project it has open and nothing of the others (mesh 0.4, V3):
 * opening another one without reloading the page brings its scenes, and the
 * one before goes, with the undo steps made in it.
 */

const row = (page: Page, name: string) =>
  page.locator('.vs-node-row', { hasText: name });

test('switching projects swaps the content and starts undo afresh', async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const names = [`Switch A ${stamp}`, `Switch B ${stamp}`];
  const [a, b] = [
    await seedProjectScene(request, { projectName: names[0] }),
    await seedProjectScene(request, { projectName: names[1] }),
  ];
  const nodeA = await seedNode(request, a.sceneId, 'OnlyInA');
  await seedNode(request, b.sceneId, 'OnlyInB');

  await page.goto(`/editor/${a.projectId}`);
  await expect(row(page, 'OnlyInA')).toBeVisible({ timeout: 30_000 });
  await expect(row(page, 'OnlyInB')).toHaveCount(0);

  // An edit in A, so that there is something to undo.
  const undo = page.locator('.vs-topbar-undo');
  await row(page, 'OnlyInA').hover();
  await row(page, 'OnlyInA').locator('.vs-node-visibility').click();
  await expect(undo).toBeEnabled();

  // To B by way of the project list: the page is never loaded again.
  await page.evaluate(() => ((window as { stays?: boolean }).stays = true));
  await page.getByRole('button', { name: '← vspark' }).click();
  await page
    .locator('.vs-project-card', { hasText: names[1]! })
    .locator('.vs-project-open')
    .click();
  await expect(row(page, 'OnlyInB')).toBeVisible();
  await expect(row(page, 'OnlyInA')).toHaveCount(0);
  await expect(undo).toBeDisabled();

  // And back: A is there again, as it was left, and live.
  await page.goBack();
  await page.goBack();
  await expect(row(page, 'OnlyInA')).toBeVisible();
  await expect(row(page, 'OnlyInB')).toHaveCount(0);
  await request.put(`/api/scene-nodes/${nodeA}`, {
    data: { name: 'StillLive' },
  });
  await expect(row(page, 'StillLive')).toBeVisible();
  expect(await page.evaluate(() => (window as { stays?: boolean }).stays)).toBe(
    true
  );
});
