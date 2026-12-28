import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec (UX B22): the Getting started card over the 3D view
 * of a new project.
 *   - GettingStartedCard.tsx: vs-getting-started, vs-getting-started-hide,
 *     vs-getting-started-show-{avatar,model,tracking,obs}
 *
 * A freshly seeded project is new, so the card shows with no step done (the
 * seed adds only a camera and lights; the e2e stack has no OBS). Step
 * derivation and "done for good" are covered by the Vitest suite
 * (gettingStartedCard.test.tsx).
 */

async function waitForEditor(page: import('@playwright/test').Page) {
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
}

test('Getting started card: Show me per step, Hide is remembered', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  const card = page.locator('.vs-getting-started');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Getting started');
  await expect(card).toContainText('Add the output to OBS');

  // Show me on the model step opens the Models tab and the avatar help.
  await card.locator('.vs-getting-started-show-model').click();
  await expect(page.locator('.vs-upload-model')).toBeVisible();
  await card.locator('.vs-getting-started-show-avatar').click();
  await card.locator('.vs-getting-started-show-tracking').click();
  await card.locator('.vs-getting-started-show-obs').click();
  await expect(page.locator('.vs-topbar-output')).toBeVisible();

  await card.locator('.vs-getting-started-hide').click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await waitForEditor(page);
  await expect(page.locator('.vs-getting-started')).toHaveCount(0);
});
