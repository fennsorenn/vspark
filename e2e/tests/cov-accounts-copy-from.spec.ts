import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

/**
 * The Twitch-app walkthrough's "copy from another project" picker lists the
 * other projects (from the `project` documents) and copies the chosen one's
 * app credentials. Outcome read back over REST.
 */

const apps = async (request: APIRequestContext, projectId: string) =>
  (
    await (
      await request.get(`/api/projects/${projectId}/overlive-app-credentials`)
    ).json()
  ).data as { label: string }[];

test('copies a Twitch app from a project picked by name', async ({
  page,
  request,
}) => {
  const source = `E2E Source ${Date.now()}`;
  const { projectId: sourceId } = await seedProjectScene(request, {
    projectName: source,
  });
  const created = await request.post(
    `/api/projects/${sourceId}/overlive-app-credentials`,
    {
      data: {
        label: 'Shared App',
        clientId: 'cid',
        clientSecret: 'secret',
        redirectUri: 'http://localhost:3001/api/overlive/callback',
      },
    }
  );
  expect(created.ok()).toBe(true);
  const { projectId: targetId } = await seedProjectScene(request);

  await page.goto(`/editor/${targetId}`);
  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-accounts').click();
  await page.getByRole('button', { name: '+ Register App' }).click();

  const picker = page.locator('select', {
    has: page.locator('option', { hasText: source }),
  });
  await picker.selectOption({ label: source });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect
    .poll(async () => (await apps(request, targetId)).map((a) => a.label))
    .toEqual(['Shared App']);
});
