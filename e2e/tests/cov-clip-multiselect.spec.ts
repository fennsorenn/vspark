/**
 * vs-keyframe-dot / vs-clip-row — several keyframes and clips at once (plan:
 * dev-notes/plans/multi-select.md, step 8). Ctrl-click two keyframes, Delete
 * removes both, Ctrl+Z brings both back; Ctrl-click two clips, the row menu's
 * "Delete 2 clips" removes both. Seeded and read back over REST.
 */
import { openNodeComponents } from '../fixtures/sections';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Clip = {
  id: string;
  name: string;
  lanes:
    | { id: string; keyframes: { id: string }[] }[]
    | Record<string, { id: string; keyframes: { id: string }[] }>;
};

const clipsOf = async (request: APIRequestContext, nodeId: string) =>
  ((await (await request.get(`/api/scene-nodes/${nodeId}/track-clips`)).json())
    .data ?? []) as Clip[];

test('cov-clip-multiselect: delete several keyframes and clips at once', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const nodeId = await seedNode(request, sceneId, 'ClipNode', 'group');
  const clipId = (
    await (
      await request.post(`/api/scene-nodes/${nodeId}/track-clips`, {
        data: { name: 'Anim', duration: 4 },
      })
    ).json()
  ).data.id as string;
  await request.post(`/api/scene-nodes/${nodeId}/track-clips`, {
    data: { name: 'Other', duration: 2 },
  });
  const laneId = (
    await (
      await request.post(`/api/track-clips/${clipId}/lanes`, {
        data: {
          targetKind: 'scene_node',
          targetId: nodeId,
          paramPath: 'components.transform.x',
          defaultValue: 0,
        },
      })
    ).json()
  ).data.id as string;
  const put = await request.put(`/api/track-clip-lanes/${laneId}/keyframes`, {
    data: {
      keyframes: [
        { t: 1, value: 0.3 },
        { t: 2, value: 0.5 },
        { t: 3, value: 0.7 },
      ],
    },
  });
  expect(put.ok()).toBe(true);
  // Lanes and keyframes may come back as lists or as maps by id.
  const list = <T>(v: T[] | Record<string, T> | undefined): T[] =>
    Array.isArray(v) ? v : Object.values(v ?? {});
  const kfCount = async () => {
    const clip = (await clipsOf(request, nodeId)).find((c) => c.id === clipId);
    const lane = list(clip?.lanes).find((l) => l.id === laneId);
    return list(lane?.keyframes).length;
  };

  // A taller bottom dock, so the lane rows have room beside the event lane.
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.addInitScript(() =>
    localStorage.setItem('vspark.bottomDockHeight', '420')
  );
  await page.goto(`/editor/${projectId}`);
  const node = page.getByText('ClipNode', { exact: true });
  await expect(node).toBeVisible({ timeout: 30_000 });
  await node.click();
  // The ⚙ pill only shows on hover while the section is empty.
  {
    const compRow = page.locator('.vs-node-row').first();
    await openNodeComponents(compRow);
  }
  const clipRow = (name: string) =>
    page.locator('.vs-clip-row').filter({ hasText: name });
  await clipRow('Anim').click();

  // ── Two keyframes: Ctrl-click, Delete, one undo ──
  const dots = page.locator('.vs-keyframe-dot');
  await expect(dots).toHaveCount(3, { timeout: 10_000 });
  await dots.nth(0).click();
  await dots.nth(2).click({ modifiers: ['ControlOrMeta'] });
  await expect(
    page.locator('.vs-keyframe-dot[aria-selected="true"]')
  ).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect.poll(kfCount).toBe(1);
  // The node is still there: Delete in the timeline acted on the keyframes.
  await expect(node).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(kfCount).toBe(3);

  // ── Two clips: Ctrl-click, the menu deletes both ──
  await clipRow('Anim').click();
  await clipRow('Other').click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('.vs-clip-row[aria-selected="true"]')).toHaveCount(
    2
  );
  await clipRow('Other').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete 2 clips' }).click();
  await expect
    .poll(async () => (await clipsOf(request, nodeId)).length)
    .toBe(0);
});
