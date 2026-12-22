/**
 * vs-image-look — image looks: an image layer (an SVG) picks the built-in
 * Mask look, which draws the image's shape filled with a colour (the image as
 * a CSS mask), and goes back to no look. Read back over REST and from the
 * drawn stage.
 */
import { chooseLook, chosenLook } from '../fixtures/lookChooser';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Layer = { id: string; config: Record<string, unknown> };
type Look = { id: string | null; vars?: Record<string, unknown> } | null;

const HEART =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M12 21L3 12a5 5 0 0 1 9-6 5 5 0 0 1 9 6z' fill='black'/></svg>";

async function layerConfig(
  request: APIRequestContext,
  sceneId: string,
  id: string
) {
  const res = await request.get(`/api/compose-scenes/${sceneId}/layers`);
  return ((await res.json()).data as Layer[]).find((l) => l.id === id)!.config;
}

test('cov-image-looks: an image layer takes the Mask look', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const asset = (
    await (
      await request.post(`/api/projects/${projectId}/assets`, {
        data: {
          name: 'heart.svg',
          mimeType: 'image/svg+xml',
          data: Buffer.from(HEART).toString('base64'),
        },
      })
    ).json()
  ).data as { id: string };
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'IconScene' },
      })
    ).json()
  ).data.id as string;
  const layerId = (
    await (
      await request.post(`/api/compose-scenes/${sceneId}/layers`, {
        data: {
          name: 'Heart',
          kind: 'image',
          assetId: asset.id,
          width: 200,
          height: 200,
          config: { objectFit: 'contain' },
        },
      })
    ).json()
  ).data.id as string;
  const cfg = () => layerConfig(request, sceneId, layerId);

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'IconScene' })
    .first()
    .click();
  await page.locator('.vs-layer-row', { hasText: 'Heart' }).first().click();

  // ── The Mask look: the SVG becomes the mask of a filled box ──
  const picker = page.locator('.vs-image-look');
  await expect(picker).toBeVisible();
  await chooseLook(page, picker, 'Mask (colour)');
  await expect
    .poll(async () => ((await cfg()).look as Look)?.id)
    .toBe('builtin:image.mask');
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>('[data-look-scope]')
        ).some(
          (el) =>
            el.querySelector('img') !== null &&
            getComputedStyle(el).maskImage.startsWith('url(')
        )
      )
    )
    .toBe(true);

  // ── No look: the image as it is ──
  await chooseLook(page, picker, 'None');
  await expect.poll(async () => (await cfg()).look ?? null).toBeNull();
});
