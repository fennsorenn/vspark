/**
 * vs-looks-colour-source-* / vs-layer-colours-* — colour sources
 * (colour-sources plan step 4; user decision 2026-12-21): the project's
 * theme colours follow an image layer's picture (picked in the Looks dock,
 * with a scheme), so a banner text look's accent background takes the
 * picture's colour; an element set to keep the theme's colours does not.
 * The element setting is read back over REST, the colours from the stage.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

type Layer = { id: string; config: Record<string, unknown> };

// Mostly blue, a red band: the accent comes out red.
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

/** A look value as drawn (the look root's custom property). */
const drawn = (page: Page, id: string, prop: string) =>
  page
    .locator(`[data-compose-layer-id="${id}"] [data-look-scope]`)
    // The innermost: an element's frame root is around its own look's.
    .last()
    .evaluate((e, p) => getComputedStyle(e).getPropertyValue(p).trim(), prop);

/** Red clearly over blue. */
const reddish = (hex: string) => {
  const [r, , b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r! > 150 && r! > b! + 60;
};

test('cov-colour-sources: theme colours follow a picture', async ({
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
        data: { name: 'Sources' },
      })
    ).json()
  ).data.id as string;
  const layer = async (data: Record<string, unknown>) =>
    (
      await (
        await request.post(`/api/compose-scenes/${sceneId}/layers`, { data })
      ).json()
    ).data.id as string;
  const coverId = await layer({
    name: 'Cover',
    kind: 'image',
    assetId: asset.id,
    width: 120,
    height: 120,
  });
  const followsId = await layer({
    name: 'Follows',
    kind: 'text',
    y: 150,
    width: 300,
    height: 60,
    config: {
      content: 'Follows',
      look: { id: 'builtin:text.banner', vars: {} },
    },
  });
  // The Mask look fills the image's shape with the accent.
  const keepsId = await layer({
    name: 'Keeps',
    kind: 'image',
    assetId: asset.id,
    y: 250,
    width: 120,
    height: 120,
    config: { look: { id: 'builtin:image.mask', vars: {} } },
  });

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'Sources' })
    .first()
    .click();
  // The built-in accent before any source.
  await expect
    .poll(() => drawn(page, followsId, '--background'))
    .toBe('#9146ff');

  // ── One element keeps the theme's colours ──
  // A text layer has no frame of its own: it follows the project.
  await page.locator('.vs-layer-row', { hasText: 'Follows' }).first().click();
  await expect(page.locator('.vs-text-look')).toBeVisible();
  await expect(page.locator('.vs-layer-colours-follow')).toHaveCount(0);
  await page.locator('.vs-layer-row', { hasText: 'Keeps' }).first().click();
  const follow = page.locator('.vs-layer-colours-follow');
  await expect(follow).toHaveValue('project');
  await follow.selectOption('theme');
  await expect
    .poll(
      async () =>
        (
          (await layerConfig(request, sceneId, keepsId)).colours as {
            follow?: string;
          }
        )?.follow
    )
    .toBe('theme');

  // ── The project follows the cover ──
  await page.locator('.vs-tab-looks').click();
  const source = page.locator('.vs-looks-colour-source-element');
  await expect(source).toHaveValue('');
  await source.selectOption(coverId);
  await expect(source).toHaveValue(coverId);
  await expect
    .poll(async () => reddish(await drawn(page, followsId, '--background')), {
      timeout: 10_000,
    })
    .toBe(true);
  await expect.poll(() => drawn(page, keepsId, '--color')).toBe('#ffffff');

  // ── Another scheme: monochrome takes the main (blue) colour ──
  const scheme = page.locator('.vs-looks-colour-source-scheme');
  await expect(scheme).toHaveValue('two-colours');
  await scheme.selectOption('monochrome');
  await expect
    .poll(async () => reddish(await drawn(page, followsId, '--background')), {
      timeout: 10_000,
    })
    .toBe(false);

  // ── The image follows its own picture ──
  await page.locator('.vs-layer-row', { hasText: 'Cover' }).first().click();
  await page.locator('.vs-layer-colours-follow').selectOption('own');
  await expect(page.locator('.vs-layer-colours-scheme')).toBeVisible();
  await page.locator('.vs-layer-colours-scheme').selectOption('soft');
  await expect
    .poll(async () => (await layerConfig(request, sceneId, coverId)).colours)
    .toEqual({ follow: 'own', scheme: 'soft' });

  // ── Back to nothing: the theme's own colours again ──
  await page.locator('.vs-tab-looks').click();
  await source.selectOption('');
  await expect
    .poll(() => drawn(page, followsId, '--background'), { timeout: 10_000 })
    .toBe('#9146ff');
});
