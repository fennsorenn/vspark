/** The look chooser (a button opening preview tiles, user decision
 *  2026-12-22): pick a choice by its shown name, read the current one. */
import { expect, type Locator, type Page } from '@playwright/test';

const button = (page: Page, b: string | Locator) =>
  (typeof b === 'string' ? page.locator(b) : b).first();

/** Opens the chooser behind `b` and picks the tile named `label`. */
export async function chooseLook(
  page: Page,
  b: string | Locator,
  label: string
): Promise<void> {
  await button(page, b).click();
  const dialog = page.locator('.vs-look-chooser');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: label, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** The name the chooser behind `b` shows. */
export const chosenLook = (page: Page, b: string | Locator): Locator =>
  button(page, b).locator('.vs-look-chooser-value');
