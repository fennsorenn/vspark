import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { Page } from '@playwright/test';

/**
 * Settings → Video, "slow down scenes that are not on air": the switch and
 * rate persist (read back after a reload; the settings are a mesh document
 * with no REST route), and a compose viewer posing as an OBS browser source
 * is listed as slowed while its own OBS event says it is hidden — the
 * fallback when no obs-websocket connection is set up.
 */

async function openVideoTab(page: Page, projectId: string) {
  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-video').click();
  await expect(page.locator('.vs-video-panel')).toBeVisible();
}

test('off-air slowdown persists and follows an OBS browser source', async ({
  page,
  browser,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'Main' },
      })
    ).json()
  ).data.id as string;

  await openVideoTab(page, projectId);
  const box = page.locator('.vs-video-off-air');
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
  const fps = page.locator('.vs-video-off-air-fps input');
  await fps.fill('5');
  await fps.press('Enter');

  // Persisted by the backend: still there after a reload.
  await openVideoTab(page, projectId);
  await expect(page.locator('.vs-video-off-air')).toBeChecked();
  await expect(page.locator('.vs-video-off-air-fps input')).toHaveValue('5');

  // A viewer that is an OBS browser source.
  const ctx = await browser.newContext();
  const viewer = await ctx.newPage();
  await viewer.addInitScript(() => {
    (window as unknown as { obsstudio: object }).obsstudio = {};
  });
  await viewer.goto(`/viewer/${projectId}/compose/${sceneId}`);
  const status = page.locator('.vs-video-off-air-status');
  await expect(status).toContainText('0 of 1');

  const setActive = (active: boolean) =>
    viewer.evaluate(
      (a) =>
        window.dispatchEvent(
          new CustomEvent('obsSourceActiveChanged', { detail: { active: a } })
        ),
      active
    );
  await setActive(false);
  await expect(status).toContainText('1 of 1');
  await setActive(true);
  await expect(status).toContainText('0 of 1');
  await ctx.close();
});
