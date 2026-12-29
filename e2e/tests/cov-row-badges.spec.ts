/**
 * Clip and logic icons on tree rows: a stage node and a compose layer with a
 * track clip or a logic graph show vs-row-clips-badge / vs-row-logic-badge
 * after their name while unselected; the selected row spells them out as
 * links (vs-node-clips-link, vs-node-logic-link). A click selects the row: on the Stage
 * tab it opens the section under the node, on the Compose tab Properties
 * scrolls to the layer's section. Seeded over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedNode, seedProjectScene } from '../fixtures/seed';

test('cov-row-badges: clip and logic icons on stage and compose rows', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'Clippy');
  await request.post(`/api/scene-nodes/${nodeId}/track-clips`, {
    data: { name: 'Wave', duration: 2 },
  });
  await request.post(`/api/scene-nodes/${nodeId}/logic`, {
    data: { name: 'Brain' },
  });
  const composeId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'BadgeScene' },
      })
    ).json()
  ).data.id as string;
  const layerId = (
    await (
      await request.post(`/api/compose-scenes/${composeId}/layers`, {
        data: { name: 'Alert', kind: 'group', x: 0, y: 0 },
      })
    ).json()
  ).data.id as string;
  await request.post(`/api/compose-layers/${layerId}/logic`, {
    data: { name: 'On raid' },
  });

  await page.goto(`/editor/${projectId}`);
  const nodeRow = page.locator(`.vs-node-row[data-attach-id="${nodeId}"]`);
  await expect(nodeRow).toBeVisible({ timeout: 30_000 });
  await expect(nodeRow).toHaveAttribute('aria-selected', 'false');
  const clipBadge = nodeRow.locator('.vs-row-clips-badge');
  await expect(clipBadge).toHaveAttribute('title', '1 clip');
  await expect(nodeRow.locator('.vs-row-logic-badge')).toHaveAttribute(
    'title',
    '1 logic graph'
  );
  await clipBadge.click();
  await expect(nodeRow).toHaveAttribute('aria-selected', 'true');
  // Selected, the row spells the counts out instead (vs-node-clips-link).
  await expect(nodeRow.locator('.sg-badges')).toHaveCount(0);
  await expect(page.locator('.vs-node-clips-link')).toHaveText('1 clip');
  await expect(page.locator('.vs-node-logic-link')).toHaveText('1 logic graph');
  await page.locator('.vs-node-logic-link').click();
  await expect(nodeRow.locator('.vs-node-components-toggle')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'BadgeScene' })
    .first()
    .click();
  const layerRow = page.locator(`.vs-layer-row[data-attach-id="${layerId}"]`);
  await expect(layerRow.locator('.vs-row-clips-badge')).toHaveCount(0);
  await layerRow.locator('.vs-row-logic-badge').click();
  await expect(layerRow).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.compose-layer-logic')).toBeInViewport();
});
