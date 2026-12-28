/**
 * The compose canvas toolbar (B9): vs-compose-zoom-in / -out / -reset / -fit,
 * vs-compose-scene-settings, vs-compose-resolution-button,
 * vs-compose-toolbar-add-to-obs and vs-compose-open-viewer. Zoom is view
 * state (read from the label); the scene-settings popover edits the scene,
 * read back over REST, while the layer selection stays.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

test('cov-compose-toolbar: zoom, scene settings popover, Add to OBS and viewer link', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'ToolbarScene' },
      })
    ).json()
  ).data.id as string;
  await request.post(`/api/compose-scenes/${sceneId}/layers`, {
    data: {
      name: 'Box',
      kind: 'group',
      x: 100,
      y: 100,
      width: 300,
      height: 200,
    },
  });

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'ToolbarScene' })
    .first()
    .click();
  await page.locator('.vs-layer-row').filter({ hasText: 'Box' }).click();
  await expect(page.locator('.vs-layer-row[aria-selected="true"]')).toHaveCount(
    1
  );

  // ---- Zoom ---------------------------------------------------------------
  const label = page.locator('.vs-compose-zoom-reset');
  const percent = async () =>
    Number((await label.textContent())?.replace('%', ''));
  const fit = await percent();
  await page.locator('.vs-compose-zoom-in').click();
  await expect.poll(percent).toBeGreaterThan(fit);
  await page.locator('.vs-compose-zoom-out').click();
  await page.locator('.vs-compose-zoom-out').click();
  await expect.poll(percent).toBeLessThan(fit);
  await label.click();
  await expect(label).toHaveText('100%');
  await page.locator('.vs-compose-zoom-fit').click();
  await expect.poll(percent).toBe(fit);

  // ---- Scene settings popover ---------------------------------------------
  await page.locator('.vs-compose-scene-settings').click();
  const pop = page.locator('.vs-compose-scene-settings-popover');
  await expect(pop).toBeVisible();
  // The layer stays selected while the scene's settings are open.
  await expect(page.locator('.vs-layer-row[aria-selected="true"]')).toHaveCount(
    1
  );
  const name = pop.locator('.vs-compose-scene-name');
  await name.fill('Renamed Toolbar Scene');
  await name.blur();
  await expect
    .poll(async () => {
      const res = await request.get(
        `/api/projects/${projectId}/compose-scenes`
      );
      const list = ((await res.json()).data ?? []) as {
        id: string;
        name: string;
      }[];
      return list.find((s) => s.id === sceneId)?.name;
    })
    .toBe('Renamed Toolbar Scene');
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();

  // The resolution opens the same settings.
  await page.locator('.vs-compose-resolution-button').click();
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();

  // ---- Add to OBS popover (no OBS connection: the set-up link shows) ------
  await page.locator('.vs-compose-toolbar-add-to-obs').click();
  const obs = page.locator('.vs-compose-add-to-obs-popover');
  await expect(obs).toBeVisible();
  await expect(obs.locator('.vs-compose-add-to-obs-setup')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(obs).toBeHidden();

  // ---- Viewer link ----------------------------------------------------------
  const viewer = page.locator('.vs-compose-open-viewer');
  await expect(viewer).toHaveAttribute(
    'href',
    `/viewer/${projectId}/compose/${sceneId}`
  );
  const [tab] = await Promise.all([
    page.context().waitForEvent('page'),
    viewer.click(),
  ]);
  await tab.close();
});
