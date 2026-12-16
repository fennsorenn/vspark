/**
 * Cut-out layers: placed from the Create palette, a cut-out shows its hint,
 * starts with the theme-free default (no frame), and in the output viewer
 * the layer below it is masked across its box while the layer above is not.
 * Read back over REST and the viewer DOM.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Layer = {
  id: string;
  kind: string;
  config: Record<string, unknown>;
};

async function layersOf(request: APIRequestContext, sceneId: string) {
  const res = await request.get(`/api/compose-scenes/${sceneId}/layers`);
  return (await res.json()).data as Layer[];
}

test('cov-cutout: a cut-out makes the layers below it see-through', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'CutScene' },
      })
    ).json()
  ).data.id as string;
  // A full-size background below.
  await request.post(`/api/compose-scenes/${sceneId}/layers`, {
    data: {
      name: 'Background',
      kind: 'frame',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      config: { look: { id: 'builtin:frame.solid', vars: {} } },
    },
  });

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'CutScene' })
    .first()
    .click();
  await page.locator('.vs-tab-create').click();
  await page.getByText('Cut-out', { exact: true }).click();

  let cut: Layer | undefined;
  await expect
    .poll(async () => {
      cut = (await layersOf(request, sceneId)).find((l) => l.kind === 'cutout');
      return !!cut;
    })
    .toBe(true);
  // Placing selects it: its hint is shown.
  await expect(page.getByText(/see-through inside its box/)).toBeVisible();

  // Put it at a known spot, then add a layer above it.
  await request.put(`/api/compose-layers/${cut!.id}`, {
    data: { x: 100, y: 200, width: 640, height: 360 },
  });
  await request.post(`/api/compose-scenes/${sceneId}/layers`, {
    data: {
      name: 'Above',
      kind: 'text',
      x: 0,
      y: 0,
      width: 400,
      height: 80,
      config: { content: 'on top' },
    },
  });

  await page.goto(`/viewer/${projectId}/compose/${sceneId}`);
  const masks = async () =>
    page.evaluate(() => {
      const out: Record<string, string> = {};
      for (const el of Array.from(
        document.querySelectorAll('[data-compose-layer-id]')
      )) {
        const host = el.parentElement as HTMLElement;
        out[(el as HTMLElement).dataset.composeLayerId!] =
          host.style.maskPosition || host.style.webkitMaskPosition || '';
      }
      return out;
    });
  await expect
    .poll(async () => Object.keys(await masks()).length)
    .toBeGreaterThanOrEqual(3);
  const all = await masks();
  const layers = await layersOf(request, sceneId);
  const id = (name: string) =>
    layers.find((l) => (l as unknown as { name: string }).name === name)!.id;
  expect(all[id('Background')]).toContain('calc(0% + 100px)');
  expect(all[id('Background')]).toContain('calc(0% + 200px)');
  expect(all[id('Above')]).toBe('');
  expect(all[cut!.id]).toBe('');
});
