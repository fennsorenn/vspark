/**
 * Names edit in place (user decision 2026-12-27): a logic graph and a scene
 * rename in their tree row, started by a click on the open row's name, the
 * row menu's Rename… or F2; the Home card's name and description edit on the
 * card. Stage nodes and compose layers rename the same three ways (a click on
 * the selected row's name, Rename…, F2). Seeded and read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { listNodes, seedNode, seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

const graphNames = async (request: APIRequestContext, projectId: string) =>
  (
    ((await (await request.get(`/api/projects/${projectId}/logic`)).json())
      .data ?? []) as { name: string }[]
  )
    .map((g) => g.name)
    .sort();

const sceneNames = async (request: APIRequestContext, projectId: string) =>
  (
    (await (await request.get(`/api/projects/${projectId}/scenes`)).json()).data
      .scenes as { name: string }[]
  ).map((s) => s.name);

test('cov-inline-rename: logic graphs and scenes rename in their row', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  await request.post(`/api/projects/${projectId}/logic`, {
    data: { name: 'Untitled Logic' },
  });

  await page.goto(`/editor/${projectId}`);
  const sceneName = page.locator('.vs-scene-name', { hasText: 'Scene' });
  await expect(sceneName).toBeVisible({ timeout: 30_000 });

  // Scene: the first click selects it, the second edits the name.
  await sceneName.click();
  await page.waitForTimeout(400); // not a double click
  await sceneName.click();
  const sceneField = page.locator('.vs-scene-name-input');
  await expect(sceneField).toBeFocused();
  await sceneField.fill('Studio');
  await sceneField.press('Enter');
  await expect.poll(() => sceneNames(request, projectId)).toEqual(['Studio']);

  // The scene is still selected: F2 edits it again; Escape keeps the name.
  await page.keyboard.press('F2');
  await expect(sceneField).toBeFocused();
  await sceneField.fill('Never');
  await sceneField.press('Escape');
  await expect(sceneField).toHaveCount(0);
  expect(await sceneNames(request, projectId)).toEqual(['Studio']);

  // Logic: open the graph, then a click on its name renames it.
  await page.locator('.vs-tab-logic').click();
  const row = page.locator('.vs-logic-row', { hasText: 'Untitled Logic' });
  await row.click();
  await page.waitForTimeout(400);
  await row.locator('.vs-logic-name').click();
  const logicField = page.locator('.vs-logic-name-input');
  await logicField.fill('Raid alert');
  await logicField.press('Enter');
  await expect
    .poll(() => graphNames(request, projectId))
    .toEqual(['Raid alert']);
  // Menu entry, then F2 on the open graph.
  await page
    .locator('.vs-logic-row', { hasText: 'Raid alert' })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  await logicField.fill('Raid alert 2');
  await logicField.press('Enter');
  await expect
    .poll(() => graphNames(request, projectId))
    .toEqual(['Raid alert 2']);
  // F2 works only on the open graph, so this also shows the name clicks
  // above renamed it rather than closing it.
  await page.keyboard.press('F2');
  await logicField.fill('Raid alert 3');
  await logicField.blur();
  await expect
    .poll(() => graphNames(request, projectId))
    .toEqual(['Raid alert 3']);
});

test('cov-inline-rename: the Home card edits name and description in place', async ({
  page,
  request,
}) => {
  const name = `Card ${Date.now()}`;
  const { projectId } = await seedProjectScene(request, { projectName: name });
  await page.goto('/');
  // Pin the card by position: while its name is a field, the card no longer
  // contains the name as text.
  const cards = page.locator('.vs-project-card');
  await expect(cards.filter({ hasText: name })).toHaveCount(1);
  const texts = await cards.allTextContents();
  const card = cards.nth(texts.findIndex((t) => t.includes(name)));
  await card.locator('.vs-project-name').click();
  const field = card.locator('.vs-project-edit-name');
  await field.fill(`${name} renamed`);
  await field.press('Enter');
  await card.locator('.vs-project-description').click();
  await card.locator('.vs-project-edit-description').fill('About it');
  await card.locator('.vs-project-edit-description').press('Control+Enter');
  await expect
    .poll(async () => {
      const all = (await (await request.get('/api/projects')).json()).data as {
        id: string;
        name: string;
        description: string;
      }[];
      const p = all.find((x) => x.id === projectId);
      return `${p?.name} | ${p?.description}`;
    })
    .toBe(`${name} renamed | About it`);
  // Rename… in the card's ⋯ menu starts the same in-place edit.
  await card.locator('.vs-project-menu').click();
  await card.locator('.vs-project-menu-rename').click();
  await expect(card.locator('.vs-project-edit-name')).toBeFocused();
  await card.locator('.vs-project-edit-name').press('Escape');
});

test('cov-inline-rename: stage nodes and compose layers rename in their row', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'Prop');
  const nodeName = async () =>
    (await listNodes(request, sceneId)).find((n) => n.id === nodeId)?.name;
  const composeId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'RenameScene' },
      })
    ).json()
  ).data.id as string;
  await request.post(`/api/compose-scenes/${composeId}/layers`, {
    data: { name: 'Title', kind: 'group', x: 0, y: 0, width: 100, height: 100 },
  });
  const layerNames = async () =>
    (
      ((
        await (
          await request.get(`/api/compose-scenes/${composeId}/layers`)
        ).json()
      ).data ?? []) as { name: string }[]
    ).map((l) => l.name);

  await page.goto(`/editor/${projectId}`);
  const nodeRow = page.locator(`.vs-node-row[data-attach-id="${nodeId}"]`);
  await expect(nodeRow).toBeVisible({ timeout: 30_000 });
  const nodeField = page.locator('.vs-node-name-input');

  // Node: the first click selects it, the second edits the name.
  await nodeRow.locator('.sg-name').click();
  await expect(nodeRow).toHaveAttribute('aria-selected', 'true');
  await expect(nodeField).toHaveCount(0);
  await page.waitForTimeout(400); // not a double click
  await nodeRow.locator('.sg-name').click();
  await expect(nodeField).toBeFocused();
  await nodeField.fill('Lamp');
  await nodeField.press('Enter');
  await expect.poll(nodeName).toBe('Lamp');
  // F2 on the selected node, then the menu entry.
  await page.keyboard.press('F2');
  await expect(nodeField).toBeFocused();
  await nodeField.fill('Lamp 2');
  await nodeField.press('Enter');
  await expect.poll(nodeName).toBe('Lamp 2');
  await nodeRow.click({ button: 'right' });
  await page.locator('.vs-node-ctx-rename').click();
  await expect(nodeField).toBeFocused();
  await nodeField.fill('Lamp 3');
  await nodeField.press('Enter');
  await expect.poll(nodeName).toBe('Lamp 3');

  // Compose layer: the same click on the selected row's name.
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'RenameScene' })
    .first()
    .click();
  const layerName = page
    .locator('.vs-layer-row')
    .filter({ hasText: 'Title' })
    .locator('.vs-layer-name-label');
  await layerName.click();
  await page.waitForTimeout(400);
  await layerName.click();
  const layerField = page.locator('.vs-layer-name-input');
  await expect(layerField).toBeFocused();
  await layerField.fill('Headline');
  await layerField.press('Enter');
  await expect.poll(layerNames).toEqual(['Headline']);
});
