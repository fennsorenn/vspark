/**
 * vs-node-row — several scene nodes at once (plan:
 * dev-notes/plans/multi-select.md, step 4). Ctrl-click and Shift-click select
 * in the scene tree, a click on a selected row keeps it, dragging a selected
 * row reparents the selection (one undo step), Delete removes them after one
 * question (one undo step), the row menu offers only "Delete N nodes", Esc
 * clears. Drags are dispatched HTML5 events; results are read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

type Row = { id: string; name: string; parentId?: string | null };

async function rows(request: APIRequestContext, sceneId: string) {
  const res = await request.get(`/api/scenes/${sceneId}/nodes`);
  return ((await res.json()).data ?? []) as (Row & {
    parent_id?: string | null;
  })[];
}

const parentOf = async (
  request: APIRequestContext,
  sceneId: string,
  name: string
) => {
  const r = (await rows(request, sceneId)).find((n) => n.name === name);
  return r ? (r.parentId ?? r.parent_id ?? null) : undefined;
};

const names = async (request: APIRequestContext, sceneId: string) =>
  (await rows(request, sceneId)).map((n) => n.name).sort();

/** Drag the row `from` (dragstart through the app) into the middle of row
 *  `to` (→ inside it). The tree keeps the dragged row in React state, so the
 *  drop waits for that to commit. */
async function dragInto(page: Page, from: string, to: string) {
  const dispatch = (label: string, types: string[]) =>
    page.evaluate(
      ([l, ts]) => {
        const r = document.querySelector(
          `.vs-node-row[data-attach-name="${l as string}"]`
        ) as HTMLElement | null;
        if (!r) throw new Error(`row ${l as string} not found`);
        const w = window as unknown as { __dnd?: DataTransfer };
        const rect = r.getBoundingClientRect();
        for (const t of ts as string[]) {
          if (t === 'dragstart') w.__dnd = new DataTransfer();
          r.dispatchEvent(
            new DragEvent(t, {
              bubbles: true,
              cancelable: true,
              dataTransfer: w.__dnd,
              clientX: rect.left + 10,
              clientY: rect.top + rect.height / 2,
            })
          );
        }
      },
      [label, types] as const
    );
  await dispatch(from, ['dragstart']);
  await page.waitForTimeout(100);
  await dispatch(to, ['dragover']);
  await page.waitForTimeout(100);
  await dispatch(to, ['drop']);
}

test('cov-scene-multiselect: select, reparent, delete and undo several nodes', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  for (const n of ['Target', 'One', 'Two', 'Three'])
    await seedNode(request, sceneId, n, 'group');

  await page.goto(`/editor/${projectId}`);
  const row = (name: string) =>
    page.locator(`.vs-node-row[data-attach-name="${name}"]`);
  await expect(row('Three')).toBeVisible({ timeout: 30_000 });
  const selected = page.locator('.vs-node-row[aria-selected="true"]');

  // ── Click, Ctrl-click; a click on a selected row keeps it ──
  await row('One').click();
  await row('One').click();
  await expect(selected).toHaveCount(1);
  await row('Two').click({ modifiers: ['ControlOrMeta'] });
  await expect(selected).toHaveCount(2);
  await expect(page.getByRole('status')).toContainText('2 selected');

  // ── Drag the selection into Target; one undo brings both back ──
  await dragInto(page, 'Two', 'Target');
  await expect
    .poll(async () => [
      await parentOf(request, sceneId, 'One'),
      await parentOf(request, sceneId, 'Two'),
    ])
    .toEqual([expect.any(String), expect.any(String)]);
  const targetId = (await rows(request, sceneId)).find(
    (n) => n.name === 'Target'
  )!.id;
  expect(await parentOf(request, sceneId, 'One')).toBe(targetId);
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(async () => [
      await parentOf(request, sceneId, 'One'),
      await parentOf(request, sceneId, 'Two'),
    ])
    .toEqual([null, null]);

  // ── Shift-click selects the range; the menu offers only Delete N ──
  await row('Target').click();
  await row('Three').click({ modifiers: ['Shift'] });
  await expect(selected).toHaveCount(4);
  await row('One').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete 4 nodes' }).click();
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(() => names(request, sceneId)).toEqual([]);

  // ── One undo brings all four back ──
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => names(request, sceneId))
    .toEqual(['One', 'Target', 'Three', 'Two']);

  // ── Esc clears; the Delete key works on the selection ──
  await row('One').click();
  await row('Two').click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('Escape');
  await expect(selected).toHaveCount(0);
  await row('One').click();
  await row('Two').click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('Delete');
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(() => names(request, sceneId)).toEqual(['Target', 'Three']);
});
