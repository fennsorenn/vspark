import { test, expect } from '../fixtures/controlCoverage';
import type { APIRequestContext } from '@playwright/test';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec: the node inspector and the Detailed / Compact view of
 * bundle B18 (dev-notes/plans/ux-layout-b-bundles.md). A node selected on the
 * canvas shows in Properties with its kind id and a field per typed input; a
 * field edited there is REST-verified in the node's defaultConfig, and the
 * card's own field follows.
 *
 * Controls targeted:
 *   vs-logic-view-compact   — Compact cards
 *   vs-logic-view-detailed  — back to Detailed
 * Markers asserted: vs-signal-inspector, vs-signal-inspector-kind,
 *   vs-signal-inspector-field, vs-signal-node-compact.
 */

type Json = Record<string, any>;

const graphOf = async (request: APIRequestContext, graphId: string) =>
  (await (await request.get(`/api/logic/${graphId}`)).json()).data as Json;
const nodesOf = (d: Json): Json[] =>
  Array.isArray(d.descriptor.nodes)
    ? d.descriptor.nodes
    : (Object.values(d.descriptor.nodes as object).filter(Boolean) as Json[]);

test('cov-node-inspector: inspect a node, edit a field there, Compact view', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const created = await request.post(`/api/projects/${projectId}/logic`, {
    data: { name: `Inspector ${Date.now()}` },
  });
  const graphId = ((await created.json()) as { data: { id: string } }).data.id;

  await page.goto(`/editor/${projectId}`);
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Logic', exact: true }).click();
  await page.locator('.vs-logic-row').filter({ hasText: 'Inspector' }).click();

  // ── Place a Cooldown from the palette ──
  await page.getByPlaceholder('Search nodes…').fill('cooldown');
  await page.locator('.vs-palette-card').first().click();
  await expect
    .poll(async () => nodesOf(await graphOf(request, graphId)).length)
    .toBe(1);

  // ── Nothing selected: the hint ──
  await expect(
    page.getByText('Editing a graph — select nodes on the canvas.')
  ).toBeVisible();

  // ── Select it: the inspector ──
  await page.locator('.react-flow__node').first().click();
  const inspector = page.locator('.vs-signal-inspector');
  await expect(inspector).toBeVisible();
  await expect(inspector.locator('.vs-signal-inspector-kind')).toContainText(
    'cooldown'
  );
  const seconds = inspector
    .locator('.vs-signal-inspector-field')
    .filter({ hasText: 'Seconds' })
    .locator('input');
  await seconds.fill('12');
  await seconds.press('Enter');
  await expect
    .poll(
      async () =>
        nodesOf(await graphOf(request, graphId))[0]?.defaultConfig?.seconds
    )
    .toBe(12);
  // The card's field shows the same value.
  await expect(
    page.locator('.react-flow__node input[type=number]').first()
  ).toHaveValue('12');

  // ── Compact: an unselected node folds to its summary ──
  await page.locator('.vs-logic-view-compact').click();
  await expect(page.locator('.vs-logic-view-compact')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  // Selected: it still shows everything.
  await expect(page.locator('.vs-signal-node-compact')).toHaveCount(0);
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.vs-signal-node-compact')).toHaveCount(1);
  await expect(inspector).toHaveCount(0);
  await page.locator('.vs-logic-view-detailed').click();
  await expect(page.locator('.vs-signal-node-compact')).toHaveCount(0);
});
