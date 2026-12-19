/**
 * vs-looks-look multi-select (plan: dev-notes/plans/multi-select.md, step 9):
 * Ctrl-click two built-in looks, "Duplicate 2 looks" copies both into the
 * project's own theme, select the copies, "Delete 2 looks" asks once and
 * removes both, and one undo brings both back. Looks are mesh documents
 * without a REST read-back, so the Looks dock itself is checked.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

test('cov-looks-multiselect: duplicate, delete and undo several looks', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-tab-looks').click();
  const chips = page.locator('.vs-looks-look');
  await expect(chips.first()).toBeVisible({ timeout: 30_000 });

  // With no theme yet, every chip is a built-in look.
  const a = chips.nth(0);
  const b = chips.nth(1);
  const [nameA, nameB] = [await a.innerText(), await b.innerText()];
  await a.click({ modifiers: ['ControlOrMeta'] });
  await b.click({ modifiers: ['ControlOrMeta'] });
  await expect(page.getByRole('status')).toContainText('2 selected');
  await b.click({ button: 'right' });
  await page.getByText('Duplicate 2 looks').click();

  const copyA = chips.filter({ hasText: `${nameA} (copy)` });
  const copyB = chips.filter({ hasText: `${nameB} (copy)` });
  await expect(copyA).toBeVisible();
  await expect(copyB).toBeVisible();
  await expect(
    page.locator('.vs-looks-theme', { hasText: 'My looks' })
  ).toBeVisible();

  await copyA.click({ modifiers: ['ControlOrMeta'] });
  await copyB.click({ modifiers: ['ControlOrMeta'] });
  await copyA.click({ button: 'right' });
  await page.getByText('Delete 2 looks').click();
  await expect(page.getByText('Delete 2 looks?')).toBeVisible();
  await page.locator('.vs-dialog-confirm').click();
  await expect(copyA).toHaveCount(0);
  await expect(copyB).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(copyA).toBeVisible();
  await expect(copyB).toBeVisible();
});
