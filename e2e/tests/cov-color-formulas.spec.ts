/**
 * vs-look-var-fx / -formula / -adjust / vs-color-adjust-* /
 * vs-color-formula-window / -close — derived colours
 * (colour-sources plan, step 1; user decision 2026-12-21): a theme colour
 * written as a CSS formula over another theme value with the Adjust helper,
 * a bad formula explained, back to a plain colour; and an element's colour
 * as a formula, read back over REST (themes are mesh documents, checked in
 * the UI).
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { Page } from '@playwright/test';

async function answerPrompt(page: Page, text: string) {
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.locator('.vs-dialog-confirm').click();
}

async function addColor(page: Page, key: string) {
  await page.locator('.vs-look-var-new-key').fill(key);
  await page.locator('.vs-look-var-new-type').selectOption('color');
  await page.locator('.vs-look-var-add').click();
  await expect(page.locator(`.vs-look-var-${key}`).first()).toBeVisible();
}

test('cov-color-formulas: colours derived from other colours', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'Formulas' },
      })
    ).json()
  ).data.id as string;
  const layerId = (
    await (
      await request.post(`/api/compose-scenes/${sceneId}/layers`, {
        data: {
          name: 'FxFrame',
          kind: 'frame',
          config: { look: { id: 'builtin:frame.solid', vars: {} } },
        },
      })
    ).json()
  ).data.id as string;

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-new-theme').click();
  await answerPrompt(page, 'Derived');
  await expect(page.locator('.vs-theme-name')).toHaveValue('Derived');
  // "How restyling works" opens the help (plan decision 52).
  await page.locator('.vs-theme-restyling-help').click();
  await expect(page.locator('.vs-help-window #restyling')).toBeVisible();
  await page.locator('.vs-help-close').click();
  await addColor(page, 'brand');
  await addColor(page, 'edge');

  // ── The theme's edge: the brand colour, adjusted ──
  // The value's row (the standard colours are listed too).
  const edge = page.locator('span[title="edge"]').locator('xpath=../..');
  await edge.locator('.vs-look-var-fx').click();
  const panel = page.locator('.vs-color-adjust');
  await expect(panel).toBeVisible();
  await panel.locator('.vs-color-adjust-base').selectOption('var(--brand)');
  await panel.locator('.vs-color-adjust-saturation').fill('120');
  await panel.locator('.vs-color-adjust-hue').fill('30');
  await panel.locator('.vs-color-adjust-opacity').fill('80');
  await panel.locator('.vs-color-adjust-mix').selectOption('var(--brand)');
  await panel.locator('.vs-color-adjust-mix-amount').fill('40');
  await panel.locator('.vs-color-adjust-reset').click();
  await panel.locator('.vs-color-adjust-cancel').click();
  await expect(panel).toHaveCount(0);
  // The formula window: before/after, the formula text, ✕ cancels.
  await edge.locator('.vs-look-var-adjust').click();
  const win = page.locator('.vs-color-formula-window');
  await expect(win).toContainText('edge');
  await expect(win.locator('.vs-color-adjust-before')).toBeVisible();
  await expect(win.locator('.vs-color-adjust-after')).toBeVisible();
  await win.locator('.vs-color-adjust-formula').fill('var(--nope)');
  await expect(win.locator('.vs-color-adjust-error')).toContainText('nope');
  await win.locator('.vs-color-formula-close').click();
  await expect(win).toHaveCount(0);
  await edge.locator('.vs-look-var-adjust').click();
  await panel.locator('.vs-color-adjust-base').selectOption('var(--brand)');
  await panel.locator('.vs-color-adjust-lightness').fill('-10');
  await expect(panel.locator('.vs-color-adjust-formula')).toHaveValue(
    'oklch(from var(--brand) calc(l - 0.1) c h)'
  );
  await panel.locator('.vs-color-adjust-apply').click();
  const formula = edge.locator('.vs-look-var-formula');
  await expect(formula).toHaveValue(
    'oklch(from var(--brand) calc(l - 0.1) c h)'
  );
  await expect(edge.locator('.vs-look-var-result')).toHaveAttribute(
    'title',
    /^#[0-9a-f]{6}$/
  );

  // A formula that can't be worked out says why.
  await formula.fill('var(--nope)');
  await formula.press('Enter');
  await expect(edge.locator('.vs-look-var-error')).toContainText('nope');
  await formula.fill('contrast-color(var(--brand))');
  await formula.press('Enter');
  await expect(edge.locator('.vs-look-var-error')).toHaveCount(0);
  await expect(edge.locator('.vs-look-var-result')).toHaveAttribute(
    'title',
    /^#(000000|ffffff)$/
  );
  // Back to a plain colour: the one it shows.
  await edge.locator('.vs-look-var-fx').click();
  await expect(formula).toHaveCount(0);

  // ── An element's colour as a formula (read back over REST) ──
  await page
    .locator('.vs-compose-scene-row', { hasText: 'Formulas' })
    .first()
    .click();
  await page.locator('.vs-layer-row', { hasText: 'FxFrame' }).first().click();
  await page.locator('.vs-look-var-fx').first().click();
  await page.locator('.vs-color-adjust-cancel').click();
  const own = page.locator('.vs-look-var-formula');
  await own.fill('oklch(from #ff8800 calc(l - 0.1) c h)');
  await own.press('Enter');
  await expect
    .poll(async () => {
      const layers = (
        await (
          await request.get(`/api/compose-scenes/${sceneId}/layers`)
        ).json()
      ).data as {
        id: string;
        config: { look?: { vars?: Record<string, unknown> } };
      }[];
      return layers.find((l) => l.id === layerId)?.config.look?.vars?.color;
    })
    .toBe('oklch(from #ff8800 calc(l - 0.1) c h)');
});
