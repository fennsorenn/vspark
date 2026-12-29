/**
 * Tree rows give their name the room (stage and compose trees): row buttons
 * that only show on hover, focus or selection take no room while hidden, and
 * float over the row's end while shown, so the name neither truncates early
 * nor moves. On an attached row the "on Head" note gives way before the name.
 *
 * Controls exercised: vs-node-delete and vs-layer-delete (shown on hover).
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
  const del = camRow.locator('.vs-node-delete');
  await expect(del).toBeVisible();
  const row = (await camRow.boundingBox())!;
  const btn = (await del.boundingBox())!;
  expect(btn.x + btn.width).toBeLessThanOrEqual(row.x + row.width + 1);
  expect((await camName.boundingBox())!.x).toBeCloseTo(before.x, 0);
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
  await expect(row.locator('.vs-layer-delete')).toBeVisible();
});
