/**
 * vs-asset-card / vs-asset-grid — several files at once in the Assets dock
 * (plan: dev-notes/plans/multi-select.md). Ctrl-click and Shift-click select,
 * the context menu moves / copies / deletes the selection, Ctrl+Z undoes a
 * batch move or copy in one step (a copy's undo deletes the copies, redo
 * makes them again), Esc clears. Files are read back over REST; theme
 * ownership is seen in the dock's sections.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

/** Tiny valid 1×1 PNG. */
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000a49444154789c6260000000020001e221bc330000000049454e44ae426082',
  'hex'
);

async function assetCount(request: APIRequestContext, projectId: string) {
  const res = await request.get(`/api/projects/${projectId}/assets`);
  return (((await res.json()).data ?? []) as unknown[]).length;
}

async function uploadPng(
  request: APIRequestContext,
  projectId: string,
  name: string
) {
  const res = await request.post(`/api/projects/${projectId}/assets`, {
    data: { name, mimeType: 'image/png', data: TINY_PNG.toString('base64') },
  });
  expect(res.status()).toBe(201);
}

async function newTheme(page: Page, name: string) {
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-new-theme').click();
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(name);
  await page.locator('.vs-dialog-confirm').click();
  await expect(page.locator('.vs-theme-name')).toHaveValue(name);
}

test('cov-asset-multiselect: select, move, copy, undo and delete files', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  for (const n of ['a.png', 'b.png', 'c.png'])
    await uploadPng(request, projectId, n);

  await page.goto(`/editor/${projectId}`);
  await newTheme(page, 'Cozy');
  await page.locator('.vs-tab-images').click();

  const themeFiles = page.locator('.vs-theme-section');
  const projectFiles = page.locator('.vs-project-section');
  const card = (name: string) =>
    projectFiles.locator('.vs-asset-card', { hasText: name });
  const selected = page.locator('.vs-asset-card-selected');

  // ── Click, Ctrl-click ──
  await card('a.png').click();
  await card('c.png').click({ modifiers: ['ControlOrMeta'] });
  await expect(selected).toHaveCount(2);
  await expect(card('b.png')).not.toHaveClass(/vs-asset-card-selected/);

  // ── Move both through the menu; one undo brings both back ──
  await card('a.png').click({ button: 'right' });
  await page.getByText('Move 2 items to', { exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Cozy', exact: true }).click();
  await expect(themeFiles).toContainText('a.png');
  await expect(themeFiles).toContainText('c.png');
  await expect(projectFiles).not.toContainText('a.png');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(projectFiles).toContainText('a.png');
  await expect(projectFiles).toContainText('c.png');
  await expect(themeFiles).not.toContainText('a.png');

  // ── A plain click replaces; Shift-click selects the range ──
  const order = await projectFiles.locator('.vs-asset-card').allInnerTexts();
  expect(order).toHaveLength(3);
  const first = projectFiles.locator('.vs-asset-card').first();
  const last = projectFiles.locator('.vs-asset-card').last();
  await first.click();
  await expect(selected).toHaveCount(1);
  await last.click({ modifiers: ['Shift'] });
  await expect(selected).toHaveCount(3);

  // ── Copy all three into the theme; undo deletes the copies, redo
  //    makes them again ──
  await first.click({ button: 'right' });
  await page.getByText('Copy 3 items to', { exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Cozy', exact: true }).click();
  await expect.poll(() => assetCount(request, projectId)).toBe(6);
  await expect(themeFiles.locator('.vs-asset-card')).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => assetCount(request, projectId)).toBe(3);
  await expect(themeFiles.locator('.vs-asset-card')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+y');
  await expect.poll(() => assetCount(request, projectId)).toBe(6);
  await expect(themeFiles.locator('.vs-asset-card')).toHaveCount(3);

  // ── Esc clears; Ctrl+A selects all shown ──
  await projectFiles.locator('.vs-asset-card').first().click();
  await page.keyboard.press('Escape');
  await expect(selected).toHaveCount(0);
  await themeFiles.locator('.vs-asset-card').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(selected).toHaveCount(6);

  // ── Delete asks first, then removes the selected copies ──
  await themeFiles.locator('.vs-asset-card').first().click();
  await themeFiles
    .locator('.vs-asset-card')
    .last()
    .click({ modifiers: ['Shift'] });
  await expect(selected).toHaveCount(3);
  await page.keyboard.press('Delete');
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(() => assetCount(request, projectId)).toBe(3);
  await expect(themeFiles.locator('.vs-asset-card')).toHaveCount(0);
  await expect(projectFiles.locator('.vs-asset-card')).toHaveCount(3);
});
