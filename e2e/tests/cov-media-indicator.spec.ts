import { test, expect } from '../fixtures/controlCoverage';
import { seedMediaBehavior, seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec (UX B3b): the top bar's Media capture indicator.
 *   - MediaButton.tsx: vs-topbar-media, vs-topbar-media-popover-window,
 *     vs-topbar-media-stop-all
 *
 * Media only shows while the project has an enabled Lipsync or MediaPipe
 * Tracking behavior. While this tab's microphone runs, Media carries a red
 * dot and opens a popover (Show / Hide window, Stop all) instead of
 * toggling the window. Chromium's fake devices stand in for a microphone.
 */
test.use({
  permissions: ['microphone', 'camera'],
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
    ],
  },
});

async function waitForEditor(page: import('@playwright/test').Page) {
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
}

test('Media is hidden until the project has a lip sync behavior', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);
  await expect(page.locator('.vs-topbar-media')).toHaveCount(0);

  await seedMediaBehavior(request, sceneId);
  await expect(page.locator('.vs-topbar-media')).toBeVisible({
    timeout: 10_000,
  });
});

test('red dot while the mic runs; popover shows the window and stops all', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  await seedMediaBehavior(request, sceneId);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  const media = page.locator('.vs-topbar-media');
  const dot = media.getByRole('img', {
    name: 'Microphone or camera is running',
  });
  const win = page.locator('.vs-media-window');
  const popover = page.getByRole('dialog', { name: 'Media is running' });

  // Nothing runs: Media toggles the window directly.
  await expect(dot).toHaveCount(0);
  await media.click();
  await expect(win).toBeVisible();

  // Start the microphone, then hide the window: capture keeps running.
  await win.getByRole('button', { name: '● Start' }).first().click();
  await expect(dot).toBeVisible({ timeout: 10_000 });
  await win.locator('.vs-media-close').click();
  await expect(win).toBeHidden();
  await expect(dot).toBeVisible();

  // Media now opens the popover; Show window brings the window back.
  await media.click();
  await expect(popover).toBeVisible();
  const toggle = popover.locator('.vs-topbar-media-popover-window');
  await expect(toggle).toHaveText('Show window');
  await toggle.click();
  await expect(win).toBeVisible();
  await expect(popover).toBeHidden();

  // Stop all stops the microphone; the dot and the popover go.
  await media.click();
  await expect(toggle).toHaveText('Hide window');
  await popover.locator('.vs-topbar-media-stop-all').click();
  await expect(dot).toHaveCount(0);
  await expect(popover).toBeHidden();
  await expect(win.getByRole('button', { name: '● Start' })).toHaveCount(2);
});
