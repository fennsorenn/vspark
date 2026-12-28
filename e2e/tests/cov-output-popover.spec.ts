import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec (UX B5): the top bar's Output button and popover.
 *   - OutputPopover.tsx: vs-topbar-output, vs-output-obs-connection,
 *     vs-output-open-link, vs-output-copy-link, vs-output-add-to-obs
 *
 * The e2e stack has no OBS, so the button reads plain "Output" and Add to
 * OBS stays disabled (asserted, not clicked; a disabled button records no
 * interaction). The sending path is covered by the Vitest suite
 * (outputPopover.test.tsx).
 */

async function waitForEditor(page: import('@playwright/test').Page) {
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
}

test('Output popover lists compose scenes and cameras with their links', async ({
  page,
  context,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const composeId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'Overlay' },
      })
    ).json()
  ).data.id as string;
  const camId = (
    await (
      await request.post(`/api/scenes/${sceneId}/nodes`, {
        data: { name: 'Main Cam', kind: 'camera' },
      })
    ).json()
  ).data.id as string;
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  const button = page.locator('.vs-topbar-output');
  await expect(button).toHaveText(/^Output/);
  await expect(button).not.toContainText('OBS');
  await button.click();
  const pop = page.locator('.vs-topbar-output-popover');
  await expect(pop).toBeVisible();
  await expect(pop).toContainText('No OBS connection');

  // Compose scene row: Add to OBS is off without OBS.
  const add = pop.locator('.vs-output-add-to-obs');
  await expect(add).toHaveCount(1);
  await expect(add).toBeDisabled();

  // Open links point at the viewer pages.
  const open = pop.locator('.vs-output-open-link');
  await expect(open.nth(0)).toHaveAttribute(
    'href',
    new RegExp(`/viewer/${projectId}/compose/${composeId}$`)
  );
  await expect(open.nth(1)).toHaveAttribute(
    'href',
    new RegExp(`/viewer/${projectId}/${camId}$`)
  );
  const popup = page.waitForEvent('popup');
  await open.nth(0).click();
  const viewer = await popup;
  await expect(viewer).toHaveURL(
    new RegExp(`/viewer/${projectId}/compose/${composeId}`)
  );
  await viewer.close();

  // Copy link puts the viewer address on the clipboard.
  const copy = pop.locator('.vs-output-copy-link');
  await copy.nth(1).click();
  await expect(copy.nth(1)).toContainText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    new RegExp(`/viewer/${projectId}/${camId}$`)
  );

  // Escape closes it; the button opens it again.
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await button.click();
  await expect(pop).toBeVisible();

  // Set up… opens Settings › Accounts and closes the popover.
  await pop.locator('.vs-output-obs-connection').click();
  await expect(pop).toBeHidden();
  await expect(page.locator('.vs-settings-tab-accounts')).toHaveAttribute(
    'aria-selected',
    'true'
  );
});
