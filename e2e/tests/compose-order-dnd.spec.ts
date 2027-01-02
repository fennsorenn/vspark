import { test, expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Compose tree drag and drop: reordering layers (also after a reload), and
 * dropping a drawer asset onto a layer (replace) or with Shift (add). Driven by dispatched HTML5 drag events (Playwright's dragTo doesn't
 * drive HTML5 DnD in Chromium); asserted by REST read-back.
 */

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000a49444154789c6260000000020001e221bc330000000049454e44ae426082',
  'hex'
);

interface Layer {
  id: string;
  name: string;
  kind: string;
  assetId: string | null;
  orderKey: string;
  parentId: string | null;
}

const layersOf = async (request: APIRequestContext, sceneId: string) =>
  ((await (await request.get(`/api/compose-scenes/${sceneId}/layers`)).json())
    .data ?? []) as Layer[];

/** Names in paint order, back → front: (orderKey, id) in BYTE order. */
const paintOrder = (layers: Layer[]) =>
  [...layers]
    .sort((a, b) =>
      a.orderKey < b.orderKey
        ? -1
        : a.orderKey > b.orderKey
          ? 1
          : a.id < b.id
            ? -1
            : 1
    )
    .map((l) => l.name);

/** Dispatch dragstart on `from` (or a payload) and drop on the tree row named
 *  `to`, at a vertical fraction of the row (0.1 = top edge → before, 0.5 =
 *  middle → inside). */
async function dropOnRow(
  page: Page,
  to: string,
  frac: number,
  payload: { type: string; value: string },
  shift = false
) {
  await page.evaluate(
    ([label, f, type, value, sh]) => {
      const row = Array.from(document.querySelectorAll('.vs-layer-row')).find(
        (r) => r.textContent?.includes(label as string)
      ) as HTMLElement | undefined;
      if (!row) throw new Error(`row ${label} not found`);
      const rect = row.getBoundingClientRect();
      const dt = new DataTransfer();
      dt.setData(type as string, value as string);
      const ev = (t: string) =>
        new DragEvent(t, {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
          clientX: rect.left + 10,
          clientY: rect.top + rect.height * (f as number),
          shiftKey: sh as boolean,
        });
      row.dispatchEvent(ev('dragover'));
      row.dispatchEvent(ev('drop'));
    },
    [to, frac, payload.type, payload.value, shift] as const
  );
}

async function openCompose(page: Page, projectId: string, sceneName: string) {
  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: sceneName })
    .first()
    .click();
}

test('reorders layers, and keeps the order over a reload', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'OrderScene' },
      })
    ).json()
  ).data.id as string;
  // Each new layer goes in front of the others.
  for (const name of ['Back', 'Mid', 'Upper', 'Front'])
    await request.post(`/api/compose-scenes/${sceneId}/layers`, {
      data: { name, kind: 'group' },
    });
  expect(paintOrder(await layersOf(request, sceneId))).toEqual([
    'Back',
    'Mid',
    'Upper',
    'Front',
  ]);

  await openCompose(page, projectId, 'OrderScene');
  await expect(page.locator('.vs-layer-row').first()).toContainText('Front');

  // Drag "Mid" above "Front" (top edge of Front's row → in front of it).
  const mid = (await layersOf(request, sceneId)).find((l) => l.name === 'Mid')!;
  await dropOnRow(page, 'Front', 0.1, {
    type: 'text/compose-layer',
    value: mid.id,
  });
  await expect
    .poll(async () => paintOrder(await layersOf(request, sceneId)))
    .toEqual(['Back', 'Upper', 'Front', 'Mid']);

  await page.reload();
  await openCompose(page, projectId, 'OrderScene');
  const rows = page.locator('.vs-layer-row');
  for (const [i, name] of ['Mid', 'Front', 'Upper', 'Back'].entries())
    await expect(rows.nth(i)).toContainText(name);
});

test('a drawer asset replaces a matching layer, or adds with Shift', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'DropScene' },
      })
    ).json()
  ).data.id as string;
  const assetId = (
    await (
      await request.post(`/api/projects/${projectId}/assets`, {
        data: {
          // the editor derives an asset's kind from its extension
          name: 'Logo.png',
          mimeType: 'image/png',
          data: TINY_PNG.toString('base64'),
        },
      })
    ).json()
  ).data.id as string;
  const pic = (
    await (
      await request.post(`/api/compose-scenes/${sceneId}/layers`, {
        data: { name: 'Picture', kind: 'image' },
      })
    ).json()
  ).data as Layer;

  await openCompose(page, projectId, 'DropScene');
  await expect(page.locator('.vs-layer-row').first()).toContainText('Picture');

  const asset = { type: 'application/x-vspark-asset', value: assetId };
  await dropOnRow(page, 'Picture', 0.5, asset);
  await expect
    .poll(async () =>
      (await layersOf(request, sceneId)).map((l) => [l.name, l.assetId])
    )
    .toEqual([['Picture', assetId]]);
  expect(pic.assetId).toBeNull();

  await dropOnRow(page, 'Picture', 0.5, asset, true);
  await expect
    .poll(async () => (await layersOf(request, sceneId)).length)
    .toBe(2);
  const added = (await layersOf(request, sceneId)).find(
    (l) => l.id !== pic.id
  )!;
  expect(added).toMatchObject({ kind: 'image', assetId });
});
