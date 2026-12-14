import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

/**
 * Active and inactive projects: the switch on a Home card turns a project
 * off, the editor of an inactive project shows a strip whose Activate button
 * turns it back on. Outcomes are read back over REST.
 */

const activeOf = async (request: APIRequestContext, id: string) =>
  (
    (await (await request.get('/api/projects')).json()).data as {
      id: string;
      active: number;
    }[]
  ).find((p) => p.id === id)?.active;

test('a project switched off on Home is activated from the editor', async ({
  page,
  request,
}) => {
  const name = `E2E Active ${Date.now()}`;
  const { projectId } = await seedProjectScene(request, { projectName: name });
  expect(await activeOf(request, projectId)).toBe(1);

  await page.goto('/');
  const card = page.locator('.vs-project-card').filter({ hasText: name });
  const toggle = card.locator('.vs-project-active');
  await expect(toggle).toBeChecked();
  // Controlled by the document: click, then poll the backend.
  await toggle.click();
  await expect.poll(() => activeOf(request, projectId)).toBe(0);
  await expect(toggle).not.toBeChecked();

  await card.locator('.vs-project-open').click();
  const banner = page.locator('.vs-inactive-project-banner');
  await expect(banner).toBeVisible();
  await banner.locator('.vs-project-activate').click();
  await expect.poll(() => activeOf(request, projectId)).toBe(1);
  await expect(banner).toBeHidden();
});

test('the REST switch reaches an open editor', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  const banner = page.locator('.vs-inactive-project-banner');
  await expect(banner).toBeHidden();
  await request.put(`/api/projects/${projectId}`, { data: { active: false } });
  await expect(banner).toBeVisible();
});
