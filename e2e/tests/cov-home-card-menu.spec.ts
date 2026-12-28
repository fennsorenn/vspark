import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

/**
 * The Home card's ⋯ menu (HOME-2): Edit description… opens the description
 * field, Delete project… asks first and deletes on confirm. Rename… is in
 * cov-inline-rename. Outcomes are read back over REST.
 */

const project = async (request: APIRequestContext, id: string) =>
  (
    (await (await request.get('/api/projects')).json()).data as {
      id: string;
      description: string;
    }[]
  ).find((p) => p.id === id);

test('cov-home-card-menu: Edit description… and Delete project…', async ({
  page,
  request,
}) => {
  const name = `E2E Menu ${Date.now()}`;
  const { projectId } = await seedProjectScene(request, { projectName: name });
  await page.goto('/');
  const card = page.locator('.vs-project-card').filter({ hasText: name });

  await card.locator('.vs-project-menu').click();
  await card.locator('.vs-project-menu-description').click();
  const field = card.locator('.vs-project-edit-description');
  await expect(field).toBeFocused();
  await field.fill('From the menu');
  await field.press('Control+Enter');
  await expect
    .poll(async () => (await project(request, projectId))?.description)
    .toBe('From the menu');

  await card.locator('.vs-project-menu').click();
  await card.locator('.vs-project-menu-delete').click();
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(() => project(request, projectId)).toBeUndefined();
  await expect(card).toHaveCount(0);
});
