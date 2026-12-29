/** Properties-panel sections (PropSection): open one by its fold name. The
 *  header remembers its state, so it is clicked only while closed. */
import { expect, type Locator, type Page } from '@playwright/test';

export async function openSection(page: Page, fold: string): Promise<void> {
  const header = page
    .locator(`.vs-section-${fold.replace(/[^a-zA-Z0-9]+/g, '-')}`)
    .first();
  await expect(header).toBeVisible({ timeout: 10_000 });
  if ((await header.getAttribute('aria-expanded')) !== 'true')
    await header.click();
  await expect(header).toHaveAttribute('aria-expanded', 'true');
}

/** Open the section under a Stage node row (behaviors, effects, clips,
 *  logic). The row's "⚙ N" pill shows only while N > 0 or the section is
 *  open; otherwise the section opens from the row's ⋯ menu. Does nothing if
 *  it is open already (the fold is remembered per browser). */
export async function openNodeComponents(row: Locator): Promise<void> {
  const page = row.page();
  const pill = row.locator('.vs-node-components-toggle');
  await expect(row).toBeVisible({ timeout: 15_000 });
  if ((await pill.count()) > 0) {
    if ((await pill.getAttribute('aria-pressed')) !== 'true')
      await pill.click();
  } else {
    await row.hover();
    await row.locator('.vs-node-more').click();
    await page.locator('.vs-node-ctx-components').click();
  }
  await expect(pill).toHaveAttribute('aria-pressed', 'true');
}
