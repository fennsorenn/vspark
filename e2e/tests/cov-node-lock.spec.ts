/**
 * Locking 3D scene nodes: the Stage row's lock button (vs-node-lock), the
 * node menu's Lock / Lock with children / Unlock with children
 * (vs-node-ctx-lock, vs-node-ctx-lock-tree, vs-node-ctx-unlock-tree), the
 * scene menu's Lock all / Unlock all nodes (vs-scene-ctx-lock-all,
 * vs-scene-ctx-unlock-all) and the Properties checkbox
 * (vs-node-lock-checkbox). The flag is read back over REST
 * (`properties.locked`).
 */
import { test, expect } from '../fixtures/controlCoverage';
import { listNodes, seedProjectScene } from '../fixtures/seed';

test('cov-node-lock: lock nodes from the row, the menus and Properties', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const make = async (name: string, parentId: string | null) =>
    (
      await (
        await request.post(`/api/scenes/${sceneId}/nodes`, {
          data: { name, kind: 'group', parentId },
        })
      ).json()
    ).data.id as string;
  const parent = await make('Rig', null);
  const child = await make('Hat', parent);
  const lone = await make('Lamp', null);
  // REST serves the scene_nodes row: `properties` is its JSON string.
  const lockedOf = async () => {
    const all = (await listNodes(request, sceneId)) as unknown as {
      id: string;
      properties?: string | { locked?: boolean };
    }[];
    const of = (id: string) => {
      const p = all.find((n) => n.id === id)?.properties;
      const props = typeof p === 'string' ? JSON.parse(p) : p;
      return (props as { locked?: boolean } | undefined)?.locked === true;
    };
    return [of(parent), of(child), of(lone)];
  };

  await page.goto(`/editor/${projectId}`);
  const row = (id: string) =>
    page.locator(`.vs-node-row[data-attach-id="${id}"]`);
  await expect(row(lone)).toBeVisible({ timeout: 30_000 });

  // Row button: shows on hover, stays in view while locked.
  await row(lone).hover();
  await row(lone).locator('.vs-node-lock').click();
  await expect.poll(lockedOf).toEqual([false, false, true]);
  await page.mouse.move(800, 400);
  await expect(row(lone).locator('.vs-node-lock')).toBeVisible();
  await expect(row(lone).locator('.vs-node-lock')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  // Node menu: with children, then unlock with children.
  await row(parent).click({ button: 'right' });
  await page.locator('.vs-node-ctx-lock-tree').click();
  await expect.poll(lockedOf).toEqual([true, true, true]);
  await row(parent).click({ button: 'right' });
  await page.locator('.vs-node-ctx-unlock-tree').click();
  await expect.poll(lockedOf).toEqual([false, false, true]);
  await row(child).click({ button: 'right' });
  await page.locator('.vs-node-ctx-lock').click();
  await expect.poll(lockedOf).toEqual([false, true, true]);

  // Scene menu: unlock all, lock all.
  const sceneRow = page.locator('.vs-scene-row').first();
  await sceneRow.click({ button: 'right' });
  await page.locator('.vs-scene-ctx-unlock-all').click();
  await expect.poll(lockedOf).toEqual([false, false, false]);
  await sceneRow.click({ button: 'right' });
  await page.locator('.vs-scene-ctx-lock-all').click();
  await expect.poll(lockedOf).toEqual([true, true, true]);

  // Properties: a locked node can still be selected and unlocked there.
  await row(lone).locator('.sg-name').click();
  const box = page.locator('.vs-node-lock-checkbox');
  await expect(box).toBeChecked();
  await box.click();
  await expect.poll(lockedOf).toEqual([true, true, false]);
});
