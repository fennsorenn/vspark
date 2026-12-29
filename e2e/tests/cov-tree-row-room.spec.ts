/**
 * Tree rows give their name the room (stage and compose trees): row buttons
 * that only show on hover, focus or selection take no room while hidden, and
 * float over the row's end while shown, so the name neither truncates early
 * nor moves. On an attached row the "on Head" note gives way before the name.
 *
 * Only visibility, lock and ⋯ float (delete and the camera actions are in
 * the ⋯ menu), so the bar stays clear of a camera row's name.
 *
 * Controls exercised: vs-node-more and vs-layer-more (shown on hover).
 */
import { test, expect } from '../fixtures/controlCoverage';
import { isTruncated } from '../fixtures/layout';
import { seedProjectScene, seedNode } from '../fixtures/seed';

test('stage tree: names keep their room; hover buttons float over the end', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const camId = await seedNode(request, sceneId, 'Main Camera', 'camera');
  const avatarId = await seedNode(request, sceneId, 'Avatar', 'avatar');
  const hat = await request.post(`/api/scenes/${sceneId}/nodes`, {
    data: {
      name: 'Hat',
      kind: 'group',
      parentId: avatarId,
      boneAttachment: 'head',
    },
  });
  const hatId = (await hat.json()).data.id as string;

  await page.goto(`/editor/${projectId}`);
  const camRow = page.locator(`.vs-node-row[data-attach-id="${camId}"]`);
  await expect(camRow).toBeVisible({ timeout: 30_000 });
  // Park the mouse away from the tree.
  await page.mouse.move(800, 400);

  const camName = camRow.locator('.sg-name');
  expect(await isTruncated(camName)).toBe(false);
  const hatName = page
    .locator(`.vs-node-row[data-attach-id="${hatId}"]`)
    .locator('.sg-name');
  expect(await isTruncated(hatName)).toBe(false);

  // Hover: the buttons appear inside the row, the name stays put.
  const before = (await camName.boundingBox())!;
  await camRow.hover();
  const more = camRow.locator('.vs-node-more');
  await expect(more).toBeVisible();
  const row = (await camRow.boundingBox())!;
  const btn = (await more.boundingBox())!;
  expect(btn.x + btn.width).toBeLessThanOrEqual(row.x + row.width + 1);
  const name = (await camName.boundingBox())!;
  expect(name.x).toBeCloseTo(before.x, 0);
  // The bar doesn't cover the name.
  const bar = (await camRow.locator('.sg-actions').boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(name.x + name.width);
  // ⋯ opens the row's menu, which holds delete and the camera actions.
  await more.click();
  await expect(page.locator('.vs-node-ctx-delete')).toBeVisible();
  await expect(page.locator('.vs-node-ctx-open-viewer')).toBeVisible();
  await expect(page.locator('.vs-node-ctx-preview-effects')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('compose tree: a layer name keeps its room while idle', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'Rows' },
      })
    ).json()
  ).data.id as string;
  for (const [name, orderKey] of [
    ['Background', 'B'],
    ['Overlay', 'V'],
  ] as const)
    await request.post(`/api/compose-scenes/${sceneId}/layers`, {
      data: { name, kind: 'group', width: 100, height: 100, orderKey },
    });

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'Rows' })
    .first()
    .click();
  const row = page.locator('.vs-layer-row').filter({ hasText: 'Background' });
  await expect(row).toBeVisible();
  await page.mouse.move(800, 400);
  expect(await isTruncated(row.locator('.vs-layer-name-label'))).toBe(false);

  await row.hover();
  await row.locator('.vs-layer-more').click();
  await expect(page.locator('.vs-layer-menu-delete')).toBeVisible();
  await page.keyboard.press('Escape');
});
