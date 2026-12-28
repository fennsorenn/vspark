/**
 * vs-looks-* / vs-theme-* / vs-look-* — the Looks dock and the look editor
 * (themes plan, phase 2): create and rename a theme, give it a value, add a
 * look that follows it, make it the frame default, use it on a frame, save the
 * frame's look as a new one, reorder themes, duplicate a built-in look, and
 * remove looks in use (keep as custom). Themes and looks are mesh documents
 * with no REST route, so they are checked in the UI; the frame's config is
 * read back over REST.
 */
import { chooseLook, chosenLook } from '../fixtures/lookChooser';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

type Layer = { id: string; config: Record<string, unknown> };
type LookCfg = { id: string | null; vars?: Record<string, unknown> };

async function layerConfig(
  request: APIRequestContext,
  sceneId: string,
  layerId: string
) {
  const res = await request.get(`/api/compose-scenes/${sceneId}/layers`);
  const layers = ((await res.json()).data ?? []) as Layer[];
  return layers.find((l) => l.id === layerId)!.config;
}

async function answerPrompt(page: Page, text: string) {
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.locator('.vs-dialog-confirm').click();
}

async function setHex(page: Page, swatch: string, hex: string) {
  await page.locator(swatch).click();
  const field = page.locator('.vs-color-picker-hex');
  await field.fill(hex);
  await field.press('Enter');
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
}

test('cov-looks: themes, looks, defaults and removal', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'LooksScene' },
      })
    ).json()
  ).data.id as string;
  const layerId = (
    await (
      await request.post(`/api/compose-scenes/${sceneId}/layers`, {
        data: {
          name: 'MyFrame',
          kind: 'frame',
          config: { look: { id: 'builtin:frame.solid', vars: {} } },
        },
      })
    ).json()
  ).data.id as string;
  const look = async () =>
    (await layerConfig(request, sceneId, layerId)).look as LookCfg;

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.locator('.vs-tab-looks').click();

  // ── A theme with a value ──
  await page.locator('.vs-looks-new-theme').click();
  await answerPrompt(page, 'Cozy');
  const editor = page.locator('.vs-look-editor');
  await expect(editor).toBeVisible();
  const themeName = page.locator('.vs-theme-name');
  await expect(themeName).toHaveValue('Cozy');
  await themeName.fill('Cozy Stream');
  await themeName.blur();
  await expect(
    page.locator('.vs-looks-theme', { hasText: 'Cozy Stream' })
  ).toBeVisible();

  await page.locator('.vs-look-var-new-key').fill('accent');
  await page.locator('.vs-look-var-new-type').selectOption('color');
  await page.locator('.vs-look-var-add').click();
  await setHex(page, '.vs-look-var-accent', '#ff8800');
  // A second value, removed again.
  await page.locator('.vs-look-var-new-key').fill('spare');
  await page.locator('.vs-look-var-new-type').selectOption('text');
  await page.locator('.vs-look-var-add').click();
  await expect(page.locator('.vs-look-var-spare')).toBeVisible();
  await page.locator('.vs-theme-var-remove').last().click();
  await expect(page.locator('.vs-look-var-spare')).toHaveCount(0);
  // The standard colours past the first nine fold away (LOOKS-5); own
  // values fold too.
  await expect(page.locator('.vs-look-var-track')).toHaveCount(0);
  await page.locator('.vs-theme-more-slots').click();
  await expect(page.locator('.vs-look-var-track')).toBeVisible();
  await page.locator('.vs-theme-own-vars').click();
  await expect(page.locator('.vs-look-var-new-key')).toHaveCount(0);
  await page.locator('.vs-theme-own-vars').click();
  // The theme's sections fold and open again.
  for (const fold of [
    '.vs-theme-values-fold',
    '.vs-theme-colours-fold',
    '.vs-theme-defaults-fold',
  ]) {
    await page.locator(fold).click();
    await expect(page.locator(fold)).toHaveAttribute('aria-expanded', 'false');
    await page.locator(fold).click();
  }

  // ── A look of the theme following its accent ──
  await page.locator('.vs-looks-add-look').first().selectOption('frame');
  const lookName = page.locator('.vs-look-name');
  await expect(lookName).toBeVisible();
  await lookName.fill('Wood');
  await lookName.blur();
  await expect(
    page.locator('.vs-looks-look', { hasText: 'Wood' })
  ).toBeVisible();

  await page.locator('.vs-look-decls-toggle').click();
  // The colour variable follows the theme's accent.
  await page.locator('.vs-look-var-ref').first().selectOption('accent');
  await expect(page.locator('.vs-look-var-source').first()).toHaveAttribute(
    'title',
    /Cozy Stream/
  );
  // A spare variable: type changed, then removed.
  await page.locator('.vs-look-var-new-key').fill('extra');
  await page.locator('.vs-look-var-add').click();
  await page.locator('.vs-look-var-type').last().selectOption('number');
  await page.locator('.vs-look-var-remove').last().click();
  await expect(page.locator('.vs-look-var-extra')).toHaveCount(0);

  // The look's own value, then back to its default with the source icon.
  const thickness = page.locator('.vs-look-var-thickness');
  await thickness.fill('12');
  await thickness.blur();
  await expect(thickness).toHaveValue('12px');
  await page.locator('.vs-look-var-source').nth(1).click();
  await expect(thickness).toHaveValue('8px');

  // Code is folded until opened (LOOKS-4).
  await page.locator('.vs-look-code-fold').click();
  const css = page.locator('.vs-look-editor-css');
  await css.fill(
    ':scope { --spark: 3px; border: var(--thickness) dotted var(--color); }'
  );
  await css.blur();
  // A variable only used in the code: declared from the list.
  await expect(page.locator('.vs-look-var-declare')).toHaveCount(1);
  await page.locator('.vs-look-var-declare').click();
  await expect(page.locator('.vs-look-var-declare')).toHaveCount(0);
  await page.locator('.vs-look-editor-template').fill('');
  await page.locator('.vs-look-editor-template').blur();
  await expect(css).toHaveValue(/dotted/);

  // ── "Edit ›" walks the trail: the look's theme, back with ← ──
  await page.locator('.vs-look-theme-edit').click();
  await expect(themeName).toHaveValue('Cozy Stream');
  await page.locator('.vs-look-editor-back').click();
  await expect(lookName).toHaveValue('Wood');
  // The look's sections fold.
  await page.locator('.vs-look-values-fold').click();
  await page.locator('.vs-look-values-fold').click();
  await page.locator('.vs-look-colours-fold').click();
  await expect(page.locator('.vs-look-colour-set')).toHaveCount(0);
  await page.locator('.vs-look-colours-fold').click();

  // ── The theme's frame default ──
  await page.locator('.vs-looks-theme', { hasText: 'Cozy Stream' }).click();
  // Defaults sit in folded groups (LOOKS-7).
  await page.locator('.vs-theme-defaults-layers').click();
  await chooseLook(page, '.vs-theme-default-frame', 'Wood');
  await expect(chosenLook(page, '.vs-theme-default-frame')).toHaveText('Wood');

  // ── Use it on the frame ──
  await page.locator('.vs-layer-row', { hasText: 'MyFrame' }).first().click();
  await expect(editor).toHaveCount(0);
  // "Edit look" opens the element's look, with the element first on the
  // trail (LOOKS-1/2); its crumb goes back to the element.
  await page.locator('.vs-frame-edit-look').click();
  await expect(editor).toBeVisible();
  await expect(page.locator('.vs-look-trail-origin')).toHaveText('MyFrame');
  await page.locator('.vs-look-trail-origin').click();
  await expect(editor).toHaveCount(0);
  await chooseLook(page, '.vs-frame-look', 'Wood');
  await expect
    .poll(async () => (await look()).id)
    .not.toBe('builtin:frame.solid');
  const woodId = (await look()).id;
  await setHex(page, '.vs-look-var-color', '#00ff00');
  await expect.poll(async () => (await look()).vars?.color).toBe('#00ff00');

  // Save as look: a new look in the project's own theme, used by the frame.
  await page.locator('.vs-look-save-as').click();
  await expect.poll(async () => (await look()).id).not.toBe(woodId);
  await expect(
    page.locator('.vs-looks-theme', { hasText: 'My looks' })
  ).toBeVisible();

  // ── Order: the own theme went on top; move it down and up again ──
  const first = page.locator('.vs-looks-theme').first();
  await expect(first).toHaveText('My looks');
  await page.locator('.vs-looks-theme-down').first().click();
  await expect(first).toHaveText('Cozy Stream');
  await page.locator('.vs-looks-theme-up').nth(1).click();
  await expect(first).toHaveText('My looks');

  // ── A built-in look duplicated into the own theme, then moved ──
  await page.locator('.vs-looks-look', { hasText: 'Glow' }).last().click();
  await page.locator('.vs-look-duplicate').click();
  await expect(page.locator('.vs-look-name')).toHaveValue('Glow (copy)');
  await page.locator('.vs-look-theme').selectOption({ label: 'Cozy Stream' });

  // ── Removing the own theme the frame uses: keep as custom ──
  await page.locator('.vs-looks-theme', { hasText: 'My looks' }).click();
  await page.locator('.vs-theme-delete').click();
  await page.locator('.vs-dialog-choice-keep').click();
  await expect.poll(async () => (await look()).id).toBeNull();
  expect(
    (await layerConfig(request, sceneId, layerId)).css as string
  ).toContain('dotted');
  await expect(
    page.locator('.vs-looks-theme', { hasText: 'My looks' })
  ).toHaveCount(0);

  // ── Deleting an unused look, closing the editor ──
  await page.locator('.vs-looks-look', { hasText: 'Wood' }).click();
  await page.locator('.vs-look-delete').click();
  // Nothing uses it, so a plain confirm asks first (U116).
  await page.locator('.vs-dialog-confirm').click();
  await expect(page.locator('.vs-looks-look', { hasText: 'Wood' })).toHaveCount(
    0
  );
  await page.locator('.vs-looks-look', { hasText: 'Glow (copy)' }).click();
  await page.locator('.vs-look-editor-close').click();
  await expect(editor).toHaveCount(0);
});
