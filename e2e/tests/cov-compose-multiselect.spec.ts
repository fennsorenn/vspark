/**
 * vs-layer-row — several compose layers at once (plan:
 * dev-notes/plans/multi-select.md, step 3). Ctrl-click and Shift-click select
 * in the tree, the Properties panel says how many, dragging a selected row
 * moves the selection (one undo step), Delete removes them after one question
 * (one undo step), the row menu offers only "Delete N layers", Esc clears.
 * Drags are dispatched HTML5 events (dragstart on the row, so the app fills
 * the payload itself); results are read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

interface Layer {
  id: string;
  name: string;
  orderKey: string;
}

const layersOf = async (request: APIRequestContext, sceneId: string) =>
  ((await (await request.get(`/api/compose-scenes/${sceneId}/layers`)).json())
    .data ?? []) as Layer[];

/** Names back → front: orderKey in byte order. */
const paintOrder = async (request: APIRequestContext, sceneId: string) =>
  (await layersOf(request, sceneId))
    .sort((a, b) =>
      a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : 0
    )
    .map((l) => l.name);

/** Drag the row `from` (dragstart through the app) and drop it on row `to`
 *  at a vertical fraction (0.9 = bottom edge → after it). */
async function dragRow(page: Page, from: string, to: string, frac: number) {
  await page.evaluate(
    ([a, b, f]) => {
      const row = (label: string) => {
        const r = Array.from(document.querySelectorAll('.vs-layer-row')).find(
          (el) => el.textContent?.includes(label)
        ) as HTMLElement | undefined;
        if (!r) throw new Error(`row ${label} not found`);
        return r;
      };
      const src = row(a as string);
      const dst = row(b as string);
      const rect = dst.getBoundingClientRect();
      const dt = new DataTransfer();
      const ev = (t: string) =>
        new DragEvent(t, {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
          clientX: rect.left + 10,
          clientY: rect.top + rect.height * (f as number),
        });
      src.dispatchEvent(ev('dragstart'));
      dst.dispatchEvent(ev('dragover'));
      dst.dispatchEvent(ev('drop'));
      src.dispatchEvent(ev('dragend'));
    },
    [from, to, frac] as const
  );
}

test('cov-compose-multiselect: select, move, delete and undo several layers', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'MultiScene' },
      })
    ).json()
  ).data.id as string;
  for (const [name, orderKey] of [
    ['Back', 'F'],
    ['Mid', 'V'],
    ['Upper', 'k'],
    ['Front', 's'],
  ] as const)
    await request.post(`/api/compose-scenes/${sceneId}/layers`, {
      data: { name, kind: 'group', orderKey },
    });

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'MultiScene' })
    .first()
    .click();

  const row = (name: string) =>
    page.locator('.vs-layer-row').filter({ hasText: name });
  const selected = page.locator('.vs-layer-row[aria-selected="true"]');

  // ── Click, Ctrl-click; the Properties panel shows the kinds ──
  await row('Front').click();
  await row('Mid').click({ modifiers: ['ControlOrMeta'] });
  await expect(selected).toHaveCount(2);
  await expect(page.getByRole('status')).toContainText('2 selected');
  await expect(page.locator('.vs-multi-kind')).toHaveText('2 Groups');

  // ── Drag the selection behind Back, keeping its order; one undo ──
  await dragRow(page, 'Mid', 'Back', 0.9);
  await expect
    .poll(() => paintOrder(request, sceneId))
    .toEqual(['Mid', 'Front', 'Back', 'Upper']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => paintOrder(request, sceneId))
    .toEqual(['Back', 'Mid', 'Upper', 'Front']);

  // ── Shift-click selects the range as the tree lists it ──
  await row('Front').click();
  await row('Mid').click({ modifiers: ['Shift'] });
  await expect(selected).toHaveCount(3);

  // ── The row menu offers only what acts on all of them ──
  await row('Upper').click({ button: 'right' });
  await expect(
    page.getByRole('menuitem', { name: 'Delete 3 layers', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'Copy layer', exact: true })
  ).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Delete 3 layers' }).click();
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(() => paintOrder(request, sceneId)).toEqual(['Back']);

  // ── One undo brings all three back ──
  await row('Back').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => paintOrder(request, sceneId))
    .toEqual(['Back', 'Mid', 'Upper', 'Front']);

  // ── The Delete key works on the selection too; Esc clears ──
  await row('Front').click();
  await row('Back').click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('Escape');
  await expect(selected).toHaveCount(0);
  await row('Front').click();
  await row('Back').click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('Delete');
  await page.locator('.vs-dialog-confirm').click();
  await expect
    .poll(() => paintOrder(request, sceneId))
    .toEqual(['Mid', 'Upper']);
});
