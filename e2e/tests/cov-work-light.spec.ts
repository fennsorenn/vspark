import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec: the editor viewport's work-light toggle.
 *
 * Controls targeted:
 *   vs-work-light — lights the 3D view with the default light on top of the
 *                   scene's own (a browser preference, kept in localStorage;
 *                   nothing goes to the server, so it is read back from the
 *                   button state and the stored preference).
 */
test('cov-work-light: the toggle switches the work light and is remembered', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);

  const toggle = page.locator('.vs-work-light');
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(
    await page.evaluate(() => localStorage.getItem('vspark.workLight'))
  ).toBe('1');

  // Remembered across a reload.
  await page.reload();
  await expect(page.locator('.vs-work-light')).toHaveAttribute(
    'aria-pressed',
    'true',
    { timeout: 30_000 }
  );

  await page.locator('.vs-work-light').click();
  await expect(page.locator('.vs-work-light')).toHaveAttribute(
    'aria-pressed',
    'false'
  );
});
