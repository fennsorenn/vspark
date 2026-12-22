/**
 * vs-text-look / vs-text3d-look — text looks (themes plan, phase 7): a text
 * layer picks a text look, sets one of its values, follows the look again
 * for its own colour, and goes back to no look; a 3D text node picks one.
 * Read back over REST.
 */
import { chooseLook, chosenLook } from '../fixtures/lookChooser';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Layer = { id: string; config: Record<string, unknown> };
type Look = { id: string | null; vars?: Record<string, unknown> } | null;

async function layerConfig(
  request: APIRequestContext,
  sceneId: string,
  id: string
) {
  const res = await request.get(`/api/compose-scenes/${sceneId}/layers`);
  return ((await res.json()).data as Layer[]).find((l) => l.id === id)!.config;
}

test('cov-text-looks: text layers and 3D text take text looks', async ({
  page,
  request,
}) => {
  const { projectId, sceneId: scene3d } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'TextScene' },
      })
    ).json()
  ).data.id as string;
  const textId = (
    await (
      await request.post(`/api/compose-scenes/${sceneId}/layers`, {
        data: {
          name: 'Title',
          kind: 'text',
          config: {
            content: 'Hello',
            color: '#ff0000',
            look: { id: 'builtin:text.plain', vars: {} },
          },
        },
      })
    ).json()
  ).data.id as string;
  const cfg = () => layerConfig(request, sceneId, textId);

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'TextScene' })
    .first()
    .click();
  await page.locator('.vs-layer-row', { hasText: 'Title' }).first().click();

  // ── A text look and one of its values ──
  const picker = page.locator('.vs-text-look');
  await expect(picker).toBeVisible();
  // With a look the colour is a value of the look, not a separate field.
  await expect(page.locator('.vs-text-color')).toHaveCount(0);
  await chooseLook(page, picker, 'Outline');
  await expect
    .poll(async () => ((await cfg()).look as Look)?.id)
    .toBe('builtin:text.outline');
  const outline = page.locator('.vs-look-var-outline-width');
  await outline.fill('5');
  await outline.blur();
  await expect
    .poll(
      async () => ((await cfg()).look as Look)?.vars?.['outline-width'] ?? null
    )
    .toBe('5px');

  // ── The layer's own colour: follow the look again ──
  const ownColor = page.locator('.vs-look-var-source:not([disabled])').first();
  await expect(ownColor).toBeVisible();
  // The first own value in order is the colour (font is not set).
  await ownColor.click();
  await expect.poll(async () => (await cfg()).color ?? null).toBeNull();

  // ── No look: drawn as before, the colour field is back ──
  await chooseLook(page, picker, 'None');
  await expect.poll(async () => (await cfg()).look ?? null).toBeNull();
  await expect(page.locator('.vs-text-color')).toBeVisible();

  // ── 3D text ──
  const nodeId = (
    await (
      await request.post(`/api/scenes/${scene3d}/nodes`, {
        data: {
          name: 'Sign',
          kind: 'text_canvas',
          components: {
            text: {
              type: 'text',
              content: 'Sign',
              fontSize: 48,
              color: '#ffffff',
              width: 2,
              height: 0.5,
              billboard: true,
              facing: 'screen',
            },
          },
        },
      })
    ).json()
  ).data.id as string;
  await page.getByRole('button', { name: 'Stage', exact: true }).click();
  await page.locator('.vs-node-row', { hasText: 'Sign' }).first().click();
  const picker3d = page.locator('.vs-text3d-look');
  await expect(picker3d).toBeVisible();
  await chooseLook(page, picker3d, 'Shadow');
  await expect
    .poll(async () => {
      const res = await request.get(`/api/scenes/${scene3d}/nodes`);
      const n = (
        (await res.json()).data as {
          id: string;
          components: unknown;
        }[]
      ).find((x) => x.id === nodeId)!;
      const comps =
        typeof n.components === 'string'
          ? JSON.parse(n.components)
          : n.components;
      return comps?.text?.look?.id ?? null;
    })
    .toBe('builtin:text.shadow');
});
