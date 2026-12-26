/**
 * The Arrange submenu of the compose layer menus (several layers selected):
 * vs-compose-arrange, vs-compose-arrange-gapsH, -gapsV, -centresH, -centresV,
 * -sameWidth, -sameHeight. Results are read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Layer = {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

const byName = async (request: APIRequestContext, sceneId: string) =>
  Object.fromEntries(
    (
      ((
        await (
          await request.get(`/api/compose-scenes/${sceneId}/layers`)
        ).json()
      ).data ?? []) as Layer[]
    ).map((l) => [l.name, l])
  ) as Record<string, Layer>;

test('cov-compose-arrange: space evenly and match sizes from the layer menu', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'ArrangeScene' },
      })
    ).json()
  ).data.id as string;
  // A 0–100, B 150–350, C 500–550 (all at the top, 100 high).
  for (const [name, x, width, height, orderKey] of [
    ['A', 0, 100, 100, 'F'],
    ['B', 150, 200, 50, 'V'],
    ['C', 500, 50, 150, 'k'],
  ] as const)
    await request.post(`/api/compose-scenes/${sceneId}/layers`, {
      data: { name, kind: 'group', x, y: 0, width, height, orderKey },
    });

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'ArrangeScene' })
    .first()
    .click();
  const row = (name: string) =>
    page.locator('.vs-layer-row').filter({ hasText: name });
  await row('A').click();
  await row('B').click({ modifiers: ['ControlOrMeta'] });
  await row('C').click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('.vs-layer-row[aria-selected="true"]')).toHaveCount(
    3
  );

  const arrange = async (mode: string) => {
    await row('B').click({ button: 'right' });
    await page.locator('.vs-compose-arrange').hover();
    await page.locator(`.vs-compose-arrange-${mode}`).click();
  };

  // Equal gaps: widths 350 over 0–550 → gaps of 100, B at 200.
  await arrange('gapsH');
  await expect
    .poll(async () => (await byName(request, sceneId)).B?.x)
    .toBe(200);
  // Equal centres: 50 … 525 → B's centre at 287.5, x 187.5.
  await arrange('centresH');
  await expect
    .poll(async () => (await byName(request, sceneId)).B?.x)
    .toBe(187.5);
  // Vertically all start at the top: heights 100 / 50 / 150.
  await arrange('centresV');
  await arrange('gapsV');
  await expect
    .poll(async () => (await byName(request, sceneId)).A?.height)
    .toBe(100);
  // Average width 116.67 and height 100.
  await arrange('sameWidth');
  await expect
    .poll(async () =>
      Math.round((await byName(request, sceneId)).C?.width ?? 0)
    )
    .toBe(117);
  await arrange('sameHeight');
  await expect
    .poll(async () => (await byName(request, sceneId)).B?.height)
    .toBe(100);
  // One undo step per arrangement.
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(async () => (await byName(request, sceneId)).B?.height)
    .toBe(50);
});
