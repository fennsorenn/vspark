import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

/**
 * vs-graph-wire-remove / vs-graph-param-path — the logic canvas: a clicked
 * wire is shown in the side panel and removed from there; a property
 * setter's property box suggests the registry's paths and stores what is
 * typed. Both REST-verified.
 */

type Desc = {
  edges: unknown;
  nodes: Record<string, { defaultConfig?: Record<string, unknown> } | null>;
};
const descriptorOf = async (request: APIRequestContext, graphId: string) =>
  (
    (await (await request.get(`/api/logic/${graphId}`)).json()) as {
      data: { descriptor: Desc };
    }
  ).data.descriptor;
const countEdges = (e: unknown) =>
  Array.isArray(e)
    ? e.length
    : Object.values(e as object).filter(Boolean).length;

test('cov-graph-wires: remove a wire from the side panel; the property box', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const created = await request.post(`/api/projects/${projectId}/logic`, {
    data: { name: `Wires ${Date.now()}` },
  });
  const graphId = ((await created.json()) as { data: { id: string } }).data.id;
  await request.put(`/api/logic/${graphId}`, {
    data: {
      descriptor: {
        id: graphId,
        label: 'Wires',
        readonly: false,
        nodes: [
          { id: 'a', kind: 'math', position: { x: 40, y: 60 } },
          { id: 'b', kind: 'clamp', position: { x: 420, y: 100 } },
          {
            id: 'p',
            kind: 'set_scene_node_param',
            position: { x: 40, y: 320 },
          },
        ],
        edges: [
          { fromNodeId: 'a', fromPort: 'value', toNodeId: 'b', toPort: 'max' },
        ],
      },
    },
  });

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Logic', exact: true }).click();
  await page.getByText('Wires', { exact: false }).first().click();

  // ── Click the wire: the side panel names its ends; Remove removes it ──
  const wire = page.locator('.react-flow__edge').first();
  await expect(wire).toBeVisible({ timeout: 15_000 });
  const hit = await wire
    .locator('path.react-flow__edge-interaction')
    .boundingBox();
  if (!hit) throw new Error('wire has no hit area');
  await page.mouse.click(hit.x + hit.width / 2, hit.y + hit.height / 2);
  const remove = page.locator('.vs-graph-wire-remove');
  await expect(remove).toBeVisible();
  await remove.click();
  await expect
    .poll(async () => countEdges((await descriptorOf(request, graphId)).edges))
    .toBe(0);
  await expect(remove).toHaveCount(0);

  // ── The property box suggests paths and stores the typed one ──
  const box = page.locator(
    '.react-flow__node[data-id="p"] .vs-graph-param-path'
  );
  await expect(box).toBeVisible();
  const listId = await box.getAttribute('list');
  await expect(
    page.locator(`datalist[id="${listId}"] option[value="light.color"]`)
  ).toHaveCount(1);
  await box.fill('light.color');
  await box.press('Enter');
  await expect
    .poll(
      async () =>
        (await descriptorOf(request, graphId)).nodes.p?.defaultConfig?.paramPath
    )
    .toBe('light.color');
});
