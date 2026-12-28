/** Properties-panel sections (PropSection): open one by its fold name. The
 *  header remembers its state, so it is clicked only while closed. */
import { expect, type Page } from '@playwright/test';

export async function openSection(page: Page, fold: string): Promise<void> {
  const header = page
    .locator(`.vs-section-${fold.replace(/[^a-zA-Z0-9]+/g, '-')}`)
    .first();
  await expect(header).toBeVisible({ timeout: 10_000 });
  if ((await header.getAttribute('aria-expanded')) !== 'true')
    await header.click();
  await expect(header).toHaveAttribute('aria-expanded', 'true');
}
