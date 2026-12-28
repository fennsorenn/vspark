import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

/**
 * Duplicate in the Home card's ⋯ menu (HOME-3): the server copies the
 * project next to the original as "<name> (copy)", switched off; Home stays
 * put and its notice opens the copy. Outcomes are read back over REST.
 */

type Project = { id: string; name: string; active: number };
const projects = async (request: APIRequestContext) =>
  (await (await request.get('/api/projects')).json()).data as Project[];

const scenesOf = async (request: APIRequestContext, projectId: string) =>
  (
    (await (await request.get(`/api/projects/${projectId}/scenes`)).json()).data
      .scenes as unknown[]
  ).length;

test('cov-project-duplicate: Duplicate makes an inactive copy', async ({
  page,
  request,
}) => {
  const name = `E2E Duplicate ${Date.now()}`;
  const { projectId } = await seedProjectScene(request, { projectName: name });
  await page.goto('/');
  const card = page.locator('.vs-project-card').filter({
    has: page.locator('.vs-project-name', { hasText: new RegExp(`^${name}$`) }),
  });

  await card.locator('.vs-project-menu').click();
  await card.locator('.vs-project-menu-duplicate').click();

  const notice = page.locator('.vs-project-notice');
  await expect(notice).toContainText(`${name} (copy)`, { timeout: 60_000 });
  const copy = (await projects(request)).find(
    (p) => p.name === `${name} (copy)`
  );
  expect(copy).toBeTruthy();
  expect(copy!.id).not.toBe(projectId);
  expect(copy!.active).toBe(0);
  const originalScenes = await scenesOf(request, projectId);
  expect(originalScenes).toBeGreaterThan(0);
  expect(await scenesOf(request, copy!.id)).toBe(originalScenes);
  // The original is untouched.
  expect(
    (await projects(request)).find((p) => p.id === projectId)
  ).toMatchObject({ name, active: 1 });

  await notice.locator('.vs-project-notice-open').click();
  await expect(page).toHaveURL(new RegExp(`/editor/${copy!.id}$`));
});
