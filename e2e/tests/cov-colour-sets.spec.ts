/**
 * vs-colour-set-* / vs-layer-colour-set / vs-layer-colours-single /
 * vs-look-colour-set / vs-theme-default-colours* — colour sets (colour sets
 * plan, user decisions 2026-12-21): a theme's harmonic set recolours a
 * built-in look; an element picks another set and changes one of its
 * colours; a set following the element's picture takes the picture's hue.
 * Element choices are read back over REST, colours from the stage.
 */
import { chooseLook, chosenLook } from '../fixtures/lookChooser';
import { test, expect } from '../fixtures/controlCoverage';
import { sidewaysOverflow } from '../fixtures/layout';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

type Layer = { id: string; config: Record<string, unknown> };

// Mostly blue, a red band: the main colour is blue.
const PICTURE =
  "<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48'><rect width='48' height='48' fill='#1e3ca0'/><rect width='48' height='14' fill='#dc2828'/></svg>";

async function layerConfig(
  request: APIRequestContext,
  sceneId: string,
  id: string
) {
  const res = await request.get(`/api/compose-scenes/${sceneId}/layers`);
  return ((await res.json()).data as Layer[]).find((l) => l.id === id)!.config;
}

async function answerPrompt(page: Page, text: string) {
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.locator('.vs-dialog-confirm').click();
}

/** A look value as drawn (the innermost look root's custom property). */
const drawn = (page: Page, id: string, prop: string) =>
  page
    .locator(`[data-compose-layer-id="${id}"] [data-look-scope]`)
    .last()
    .evaluate((e, p) => getComputedStyle(e).getPropertyValue(p).trim(), prop);

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
const reddish = (hex: string) => {
  const [r, , b] = rgb(hex);
  return r > 150 && r > b + 40;
};
const bluish = (hex: string) => {
  const [r, , b] = rgb(hex);
  return b > r + 40;
};

/** Clicks the colour wheel at the top (hue 0, red) or bottom (180). */
async function wheel(page: Page, at: 'top' | 'bottom') {
  const w = page.locator('.vs-colour-set-wheel');
  const box = (await w.boundingBox())!;
  await w.click({
    position: { x: box.width / 2, y: at === 'top' ? 4 : box.height - 4 },
  });
}

test('cov-colour-sets: sets, choices, single colours, a picture', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const asset = (
    await (
      await request.post(`/api/projects/${projectId}/assets`, {
        data: {
          name: 'cover.svg',
          mimeType: 'image/svg+xml',
          data: Buffer.from(PICTURE).toString('base64'),
        },
      })
    ).json()
  ).data as { id: string };
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'Sets' },
      })
    ).json()
  ).data.id as string;
  const layer = async (data: Record<string, unknown>) =>
    (
      await (
        await request.post(`/api/compose-scenes/${sceneId}/layers`, { data })
      ).json()
    ).data.id as string;
  const bannerId = await layer({
    name: 'Banner',
    kind: 'text',
    width: 300,
    height: 60,
    config: {
      content: 'Banner',
      look: { id: 'builtin:text.banner', vars: {} },
    },
  });
  // The Mask look fills the image's shape with the accent.
  const coverId = await layer({
    name: 'Cover',
    kind: 'image',
    assetId: asset.id,
    y: 120,
    width: 120,
    height: 120,
    config: { look: { id: 'builtin:image.mask', vars: {} } },
  });

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'Sets' })
    .first()
    .click();
  await expect
    .poll(() => drawn(page, bannerId, '--background'))
    .toBe('#9146ff');

  // ── A theme with two harmonic sets ──
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-new-theme').click();
  await answerPrompt(page, 'Sets');
  const name = page.locator('.vs-look-name');
  const newSet = async (label: string) => {
    await page.locator('.vs-looks-add-look').first().selectOption('colours');
    await expect(page.locator('.vs-colour-set-editor')).toBeVisible();
    // The mode buttons wrap instead of widening the panel.
    expect(await sidewaysOverflow(page.locator('.vs-colour-set-editor'))).toBe(
      0
    );
    await name.fill(label);
    await name.blur();
    await expect(
      page.locator('.vs-looks-look', { hasText: label })
    ).toBeVisible();
  };
  await newSet('Red');
  await page.locator('.vs-colour-set-harmony').selectOption('two-opposite');
  await page.locator('.vs-colour-set-harmony').selectOption('adjacent');
  await page.locator('.vs-colour-set-spread').focus();
  await page.keyboard.press('ArrowRight');
  await page.locator('.vs-colour-set-hue').focus();
  await page.keyboard.press('ArrowLeft');
  await wheel(page, 'top');
  await page.locator('.vs-colour-set-preset-vibrant').click();
  await page.locator('.vs-colour-set-dark').click();
  await page.locator('.vs-colour-set-dark').click();
  await page.locator('.vs-colour-set-light-accent').focus();
  await page.keyboard.press('ArrowLeft');
  await page.locator('.vs-colour-set-strength-accent').focus();
  await page.keyboard.press('ArrowRight');

  await newSet('Blue');
  await wheel(page, 'bottom');
  await page.locator('.vs-colour-set-mode-explicit').click();
  await page.locator('.vs-colour-set-mode-harmonic').click();

  // ── The theme's default: the built-in banner turns red ──
  await page.locator('.vs-looks-theme', { hasText: 'Sets' }).first().click();
  await chooseLook(page, '.vs-theme-default-colours', 'Red');
  await chooseLook(page, '.vs-theme-default-colours_fallback', 'Blue');
  // "Edit ›" opens the theme's default set; ← comes back (LOOKS-3).
  await page.locator('.vs-theme-colours-edit').click();
  await expect(page.locator('.vs-look-editing-kind')).toHaveText(
    'Editing colour set'
  );
  await page.locator('.vs-look-editor-back').click();
  await expect(page.locator('.vs-theme-default-colours')).toBeVisible();
  await expect
    .poll(async () => reddish(await drawn(page, bannerId, '--background')), {
      timeout: 10_000,
    })
    .toBe(true);

  // ── A look names its set ──
  await page.locator('.vs-looks-add-look').first().selectOption('text');
  // The chooser: search narrows the tiles, close leaves the choice.
  await page.locator('.vs-look-colour-set').click();
  const chooser = page.locator('.vs-look-chooser');
  await chooser.locator('.vs-look-chooser-search').fill('blu');
  await expect(chooser.locator('.vs-look-chooser-tile')).toHaveCount(1);
  await chooser.locator('.vs-look-chooser-close').click();
  await expect(chooser).toHaveCount(0);
  // Inherited shows the set it stands for now (LOOKS-8).
  await expect(chosenLook(page, '.vs-look-colour-set')).toHaveText(
    /^Inherited now \S/
  );
  await chooseLook(page, '.vs-look-colour-set', 'Blue');
  await expect(chosenLook(page, '.vs-look-colour-set')).toHaveText('Blue');
  // "Edit ›" opens the named set on the trail; its crumb leads back.
  await page.locator('.vs-look-colour-set-edit').click();
  await expect(page.locator('.vs-look-trail [aria-current="page"]')).toHaveText(
    'Blue'
  );
  await page.locator('.vs-look-trail-crumb').last().click();
  await expect(chosenLook(page, '.vs-look-colour-set')).toHaveText('Blue');
  // The look's Frame folds, saying what it is (LOOKS-4).
  await expect(page.locator('.vs-look-frame-fold')).toContainText(
    'No preference'
  );
  await page.locator('.vs-look-frame-fold').click();
  await expect(page.locator('.vs-look-frame')).toBeVisible();

  // ── The element picks Blue, then changes its accent ──
  await page.locator('.vs-layer-row', { hasText: 'Banner' }).first().click();
  const pick = page.locator('.vs-layer-colour-set');
  await expect(chosenLook(page, pick)).toHaveText(/^Inherited now \S/);
  await chooseLook(page, pick, 'Blue');
  await expect
    .poll(async () => bluish(await drawn(page, bannerId, '--background')), {
      timeout: 10_000,
    })
    .toBe(true);
  let blueId = '';
  await expect
    .poll(async () => {
      const c = (await layerConfig(request, sceneId, bannerId)).colours as
        | { id?: string }
        | undefined;
      blueId = c?.id ?? '';
      return blueId;
    })
    .not.toBe('');
  await page.locator('.vs-layer-colours-single').click();
  await page.locator('.vs-look-var-accent').click();
  const hex = page.locator('.vs-color-picker-hex');
  await hex.fill('#00ff00');
  await hex.press('Enter');
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await layerConfig(request, sceneId, bannerId)).colours)
    .toEqual({ id: blueId, vars: { accent: '#00ff00' } });
  await expect
    .poll(() => drawn(page, bannerId, '--background'), { timeout: 10_000 })
    .toBe('#00ff00');

  // ── Red goes dynamic, following the element's picture: the cover turns blue ──
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-look', { hasText: 'Red' }).first().click();
  await page.locator('.vs-colour-set-mode-dynamic').click();
  await expect(page.locator('.vs-colour-set-wheel')).toBeVisible();
  await page.locator('.vs-colour-set-source').selectOption('picture');
  await chooseLook(page, '.vs-colour-set-fallback', 'Blue');
  await expect
    .poll(async () => bluish(await drawn(page, coverId, '--color')), {
      timeout: 10_000,
    })
    .toBe(true);

  // ── "+ New colour set…" on the element: made, picked (its single colours
  // kept) and opened from the element, as one step (LOOKS-9) ──
  await page.locator('.vs-layer-row', { hasText: 'Banner' }).first().click();
  await page.locator('.vs-layer-colour-set').first().click();
  await page.locator('.vs-look-chooser .vs-colour-set-new').click();
  await expect(page.locator('.vs-look-editing-kind')).toHaveText(
    'Editing colour set'
  );
  await expect(page.locator('.vs-look-used-by')).toHaveText(
    'Used by 1 element'
  );
  await expect
    .poll(async () => {
      const c = (await layerConfig(request, sceneId, bannerId)).colours as
        | { id?: string; vars?: Record<string, string> }
        | undefined;
      return !!c?.id && c.id !== blueId && c.vars?.accent === '#00ff00';
    })
    .toBe(true);
});
