/**
 * The compose layer menu (B10): a right-click on the preview canvas opens the
 * same menu as the layer's tree row. Exercises vs-layer-menu-rename,
 * vs-layer-name-input, vs-layer-menu-front, vs-layer-menu-back,
 * vs-layer-menu-lock, vs-layer-menu-lock3d and vs-layer-menu-hide, from the
 * canvas and from the tree, for one layer and for a multi-selection. Results
 * are read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Layer = {
  id: string;
  name: string;
  orderKey: string;
  visible: boolean;
  config: Record<string, unknown>;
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

test('cov-compose-layer-menu: canvas and tree layer menu entries', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'MenuScene' },
      })
    ).json()
  ).data.id as string;
  // A at 0–100, B at 450–550, both 100 high at the top; a camera view
  // further down, away from them.
  for (const [name, kind, x, y, orderKey] of [
    ['Alpha', 'group', 0, 0, 'F'],
    ['Bravo', 'group', 450, 0, 'V'],
    ['Cam', 'camera_view', 0, 600, 'k'],
  ] as const)
    await request.post(`/api/compose-scenes/${sceneId}/layers`, {
      data: { name, kind, x, y, width: 100, height: 100, orderKey },
    });
  const layers = () => byName(request, sceneId);

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'MenuScene' })
    .first()
    .click();
  const row = (name: string) =>
    page.locator('.vs-layer-row').filter({ hasText: name });

  // Select Alpha and Bravo: the dashed box around both (0–550 × 0–100 on
  // the stage) maps stage points to the screen.
  await row('Alpha').click();
  await row('Bravo').click({ modifiers: ['ControlOrMeta'] });
  const box = page.locator('.vs-compose-group-box');
  await expect(box).toBeVisible();
  const b = (await box.boundingBox())!;
  const at = (x: number, y: number) => ({
    x: b.x + (x / 550) * b.width,
    y: b.y + (y / 100) * b.height,
  });
  const alpha = at(50, 50);
  const rightClick = (p: { x: number; y: number }) =>
    page.mouse.click(p.x, p.y, { button: 'right' });

  // ── Several selected: Lock and Unlock all from the canvas ──
  await rightClick(alpha);
  await page.locator('.vs-layer-menu-lock').click();
  await expect
    .poll(async () => {
      const l = await layers();
      return [l.Alpha?.config.locked, l.Bravo?.config.locked];
    })
    .toEqual([true, true]);
  await rightClick(alpha);
  await expect(page.locator('.vs-layer-menu-lock')).toHaveText('Unlock');
  await page.locator('.vs-layer-menu-lock').click();
  await expect
    .poll(async () => (await layers()).Alpha?.config.locked)
    .toBe(false);

  // ── One layer, from the canvas: front, back, rename ──
  await page.keyboard.press('Escape');
  await expect(page.locator('.vs-layer-row[aria-selected="true"]')).toHaveCount(
    0
  );
  await rightClick(alpha);
  await expect(row('Alpha')).toHaveAttribute('aria-selected', 'true');
  await page.locator('.vs-layer-menu-front').click();
  await expect
    .poll(async () => {
      const l = await layers();
      return l.Alpha!.orderKey > l.Cam!.orderKey;
    })
    .toBe(true);
  await rightClick(alpha);
  await page.locator('.vs-layer-menu-back').click();
  await expect
    .poll(async () => {
      const l = await layers();
      return l.Alpha!.orderKey < l.Bravo!.orderKey;
    })
    .toBe(true);

  await rightClick(alpha);
  await page.locator('.vs-layer-menu-rename').click();
  const input = page.locator('.vs-layer-name-input');
  await expect(input).toBeFocused();
  await input.fill('Renamed');
  await input.press('Enter');
  await expect.poll(async () => !!(await layers()).Renamed).toBe(true);

  // ── From the tree: hide / show, lock 3D on the camera view ──
  await row('Bravo').click({ button: 'right' });
  await page.locator('.vs-layer-menu-hide').click();
  await expect.poll(async () => (await layers()).Bravo?.visible).toBe(false);
  await row('Bravo').click({ button: 'right' });
  await expect(page.locator('.vs-layer-menu-hide')).toHaveText('Show');
  await page.locator('.vs-layer-menu-hide').click();
  await expect.poll(async () => (await layers()).Bravo?.visible).toBe(true);

  await row('Cam').click({ button: 'right' });
  await page.locator('.vs-layer-menu-lock3d').click();
  await expect
    .poll(async () => (await layers()).Cam?.config.locked3d)
    .toBe(true);

  // F2 renames the selected layer in its row too.
  await row('Cam').click();
  await page.keyboard.press('F2');
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(input).toHaveCount(0);
});
