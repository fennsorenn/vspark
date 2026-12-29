import { openNodeComponents } from '../fixtures/sections';
import { test, expect } from '../fixtures/controlCoverage';
import type { APIRequestContext } from '@playwright/test';
import { seedProjectScene, seedNode } from '../fixtures/seed';

/**
 * Control-coverage spec: the logic canvas of bundle B16
 * (dev-notes/plans/ux-layout-b-bundles.md) — the header over the canvas, the
 * empty-graph start prompt, click-to-place from the palette and the legend.
 * Every write is REST-verified.
 *
 * Controls targeted:
 *   vs-logic-start-trigger      — places a starter trigger on an empty graph
 *   vs-palette-card             — a click places that node
 *   vs-logic-header-name        — click to rename the open graph
 *   vs-logic-header-name-input  — the field
 *   vs-logic-header-enable      — the graph's on/off
 *   vs-logic-legend-toggle      — folds the legend
 *   vs-logic-header-reset       — a behavior graph's Reset graph (confirmed)
 * Markers asserted: vs-logic-header-badge-modified.
 */

type Json = Record<string, any>;

const graphOf = async (request: APIRequestContext, graphId: string) =>
  (await (await request.get(`/api/logic/${graphId}`)).json()).data as Json;
const nodeCount = (d: Json) =>
  Array.isArray(d.descriptor.nodes)
    ? d.descriptor.nodes.length
    : Object.values(d.descriptor.nodes as object).filter(Boolean).length;

test('cov-logic-canvas: start prompt, click to place, header rename and on/off, legend', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const created = await request.post(`/api/projects/${projectId}/logic`, {
    data: { name: `Canvas ${Date.now()}` },
  });
  const graphId = ((await created.json()) as { data: { id: string } }).data.id;

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Logic', exact: true }).click();
  await page.locator('.vs-logic-row').filter({ hasText: 'Canvas' }).click();

  // ── Empty graph: a starter trigger places a node ──
  const starter = page.locator('.vs-logic-start-trigger').first();
  await expect(starter).toBeVisible({ timeout: 15_000 });
  await starter.click();
  await expect
    .poll(async () => nodeCount(await graphOf(request, graphId)))
    .toBe(1);
  await expect(page.locator('.vs-logic-start-trigger')).toHaveCount(0);

  // ── A palette card click places another ──
  await page.getByPlaceholder('Search nodes…').fill('clock');
  await page.locator('.vs-palette-card').first().click();
  await expect
    .poll(async () => nodeCount(await graphOf(request, graphId)))
    .toBe(2);

  // ── Header: rename in place, switch off ──
  await page.locator('.vs-logic-header-name').click();
  const field = page.locator('.vs-logic-header-name-input');
  await expect(field).toBeFocused();
  await field.fill('Hug command');
  await field.press('Enter');
  await expect
    .poll(async () => (await graphOf(request, graphId)).name)
    .toBe('Hug command');
  await page.locator('.vs-logic-header-enable').click();
  await expect
    .poll(async () => (await graphOf(request, graphId)).enabled)
    .toBe(false);

  // ── Legend folds ──
  const toggle = page.locator('.vs-logic-legend-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

test('cov-logic-canvas: a behavior graph’s header shows Modified and resets', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'HeaderAvatar', 'avatar');
  const created = await request.post(`/api/scene-nodes/${nodeId}/behaviors`, {
    data: { kind: 'breathing' },
  });
  expect(created.ok()).toBe(true);
  const behaviorId = (await created.json()).data.id as string;
  const status = async () =>
    (await (await request.get(`/api/behaviors/${behaviorId}/graph`)).json())
      .data as Json;
  const { graphId } = await status();

  // Hand-edit the graph over REST: a modification.
  const g = await graphOf(request, graphId);
  g.descriptor.nodes.hand_edit = {
    id: 'hand_edit',
    kind: 'behavior_id',
    position: { x: 0, y: 600 },
  };
  expect(
    (
      await request.put(`/api/logic/${graphId}`, {
        data: { descriptor: g.descriptor },
      })
    ).ok()
  ).toBe(true);
  await expect.poll(async () => (await status()).modified).toBe(true);

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('HeaderAvatar', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  // Open it from the behavior's Properties (Open graph).
  // Open the section under the node: the ⚙ toggle shows on row hover.
  {
    const nodeRow = page.locator('.vs-node-row').first();
    await openNodeComponents(nodeRow);
  }
  await page.getByText('Breathing', { exact: true }).first().click();
  await page.locator('.vs-behavior-open-graph').click();

  await expect(page.locator('.vs-logic-header-badge-modified')).toBeVisible({
    timeout: 15_000,
  });
  await page.locator('.vs-logic-header-reset').click();
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(async () => (await status()).modified).toBe(false);
  await expect(page.locator('.vs-logic-header-badge-modified')).toHaveCount(0);
});
