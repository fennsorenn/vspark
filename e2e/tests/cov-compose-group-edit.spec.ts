/**
 * Several compose layers on the canvas and in the Properties panel (plan:
 * dev-notes/plans/multi-select.md, step 7). With two layers selected, one
 * dashed box surrounds them, a drag on the canvas moves both (one undo step),
 * and a change in the Properties panel goes to both because they are the
 * same kind; the shared position field shows "mixed" until a typed value
 * puts both at the same place. Results are read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

interface Layer {
  id: string;
  name: string;
  x: number;
  y: number;
  visible: boolean;
}

const layersOf = async (request: APIRequestContext, sceneId: string) =>
  ((await (await request.get(`/api/compose-scenes/${sceneId}/layers`)).json())
    .data ?? []) as Layer[];

const pick = async (
  request: APIRequestContext,
  sceneId: string,
  field: 'x' | 'y' | 'visible'
) =>
  Object.fromEntries(
    (await layersOf(request, sceneId))
      .filter((l) => l.name === 'Left' || l.name === 'Right')
      .map((l) => [l.name, l[field]])
  );

test('cov-compose-group-edit: move two layers together and edit both', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'GroupScene' },
      })
    ).json()
  ).data.id as string;
  for (const [name, x] of [
    ['Left', 100],
    ['Right', 600],
  ] as const)
    await request.post(`/api/compose-scenes/${sceneId}/layers`, {
      data: { name, kind: 'group', x, y: 100, width: 300, height: 200 },
    });

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'GroupScene' })
    .first()
    .click();

  const row = (name: string) =>
    page.locator('.vs-layer-row').filter({ hasText: name });
  await row('Left').click();
  await row('Right').click({ modifiers: ['ControlOrMeta'] });
  // One kind selected: its settings are open at once.
  await expect(page.getByRole('status')).toContainText('2 selected');
  await expect(page.locator('.vs-multi-kind')).toHaveText('2 Groups');
  await expect(page.getByText('Changes here go to all 2')).toBeVisible();

  // ── One box around both; a drag on the canvas moves both ──
  const box = page.locator('.vs-compose-group-box');
  await expect(box).toBeVisible();
  const b = (await box.boundingBox())!;
  const sx = b.x + b.width / 2;
  const sy = b.y + b.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(sx, sy + i * 8);
  await page.mouse.up();
  await expect
    .poll(async () => {
      const y = (await pick(request, sceneId, 'y')) as Record<string, number>;
      return y.Left! > 100 && y.Left === y.Right;
    })
    .toBe(true);
  expect(await pick(request, sceneId, 'x')).toEqual({ Left: 100, Right: 600 });

  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => pick(request, sceneId, 'y'))
    .toEqual({ Left: 100, Right: 100 });

  // ── A change in the Properties panel goes to both ──
  await page.locator('.vs-layer-visible').click();
  await expect
    .poll(() => pick(request, sceneId, 'visible'))
    .toEqual({ Left: false, Right: false });

  // ── The shared X shows "mixed"; a typed value goes to both ──
  const x = page.locator('.vs-multi-position input').first();
  await expect(x).toHaveAttribute('placeholder', 'mixed');
  await x.fill('50');
  await x.press('Enter');
  await expect
    .poll(() => pick(request, sceneId, 'x'))
    .toEqual({ Left: 50, Right: 50 });
  await expect(x).toHaveValue('50');
});
