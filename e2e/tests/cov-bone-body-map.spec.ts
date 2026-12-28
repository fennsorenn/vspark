import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, listNodes } from '../fixtures/seed';

/**
 * Control-coverage spec for the bone workflow (B23): the body map
 * (BoneBodyMap.tsx) under an avatar row and under "Attached to" in
 * Properties (properties/AttachedToRow.tsx).
 *
 * Controls targeted:
 *   vs-attached-to          — "Attached to: Head ▾" (opens the body map)
 *   vs-attached-detach      — Detach from the bone
 *   vs-bone-map             — the body map panel
 *   vs-bone-dot             — a bone's dot on the map
 *   vs-bone-search          — "Type a bone…"
 *   vs-bone-search-result   — a search hit
 *   vs-bone-map-close       — the map's ×
 *   vs-node-ctx-paste-bone  — avatar right-click "Paste onto bone…"
 *
 * The avatar uses a bundled sample VRM uploaded through REST, so its bones
 * come from the asset's metadata (no model has to load in the viewport).
 */

const SAMPLE_VRM = fileURLToPath(
  new URL(
    '../../packages/frontend/public/samples/AvatarSample_A.vrm',
    import.meta.url
  )
);

/** A node as GET /scenes/:id/nodes returns it (the row shape). */
type NodeRow = {
  id: string;
  name: string;
  parent_id: string | null;
  bone_attachment: string | null;
};

async function seedAvatarWithHat(request: APIRequestContext) {
  const { projectId, sceneId } = await seedProjectScene(request);
  const up = await request.post(`/api/projects/${projectId}/assets`, {
    data: {
      name: 'AvatarSample_A.vrm',
      mimeType: 'model/gltf-binary',
      data: readFileSync(SAMPLE_VRM).toString('base64'),
    },
  });
  expect(up.status()).toBe(201);
  const filePath = (await up.json()).data.stored_path as string;
  const av = await request.post(`/api/scenes/${sceneId}/nodes`, {
    data: { name: 'Avatar', kind: 'avatar', filePath },
  });
  const avatarId = (await av.json()).data.id as string;
  const hat = await request.post(`/api/scenes/${sceneId}/nodes`, {
    data: {
      name: 'Hat',
      kind: 'group',
      parentId: avatarId,
      boneAttachment: 'head',
    },
  });
  const hatId = (await hat.json()).data.id as string;
  return { projectId, sceneId, avatarId, hatId };
}

const nodeOf = async (
  request: APIRequestContext,
  sceneId: string,
  id: string
) =>
  ((await listNodes(request, sceneId)) as unknown as NodeRow[]).find(
    (n) => n.id === id
  );

test('Attached to: re-attach by search and by dot, close, detach', async ({
  page,
  request,
}) => {
  const { projectId, sceneId, avatarId, hatId } =
    await seedAvatarWithHat(request);
  await page.goto(`/editor/${projectId}`);

  // The attached row carries its bone in a note (no bone rows).
  const hatRow = page.locator(`.vs-node-row[data-attach-id="${hatId}"]`);
  await expect(hatRow).toBeVisible({ timeout: 30_000 });
  await expect(hatRow.locator('.sg-bone-note')).toHaveText('on Head');
  await hatRow.click();

  const attached = page.locator('.vs-attached-to');
  await expect(attached).toHaveText('Head');

  // Search: "left hand".
  await attached.click();
  await expect(page.locator('.vs-bone-map')).toBeVisible();
  await page.locator('.vs-bone-search').fill('left hand');
  await page
    .locator('.vs-bone-search-result', { hasText: 'Left hand' })
    .first()
    .click();
  await expect
    .poll(async () => (await nodeOf(request, sceneId, hatId))?.bone_attachment)
    .toBe('leftHand');
  await expect(hatRow.locator('.sg-bone-note')).toHaveText('on Left hand');

  // A dot: back to the head.
  await attached.click();
  await page.locator('.vs-bone-map .vs-bone-dot[aria-label="Head"]').click();
  await expect
    .poll(async () => (await nodeOf(request, sceneId, hatId))?.bone_attachment)
    .toBe('head');

  // The × closes the map without a change.
  await attached.click();
  await page.locator('.vs-bone-map-close').click();
  await expect(page.locator('.vs-bone-map')).toHaveCount(0);

  // Detach: to the scene's top level.
  await page.locator('.vs-attached-detach').click();
  await expect
    .poll(async () => {
      const n = await nodeOf(request, sceneId, hatId);
      return [n?.parent_id ?? null, n?.bone_attachment ?? null];
    })
    .toEqual([null, null]);
  expect(avatarId).toBeTruthy();
});

test('Paste onto bone… opens the body map on the avatar row', async ({
  page,
  request,
}) => {
  const { projectId, sceneId, avatarId, hatId } =
    await seedAvatarWithHat(request);
  await page.goto(`/editor/${projectId}`);
  const hatRow = page.locator(`.vs-node-row[data-attach-id="${hatId}"]`);
  await expect(hatRow).toBeVisible({ timeout: 30_000 });

  // Copy the hat, then paste it onto the avatar's left hand.
  await hatRow.click({ button: 'right' });
  await page.getByText('Copy node', { exact: true }).click();
  const avatarRow = page.locator(`.vs-node-row[data-attach-id="${avatarId}"]`);
  await avatarRow.click({ button: 'right' });
  await page.locator('.vs-node-ctx-paste-bone').click();
  await page
    .locator('.vs-bone-map .vs-bone-dot[aria-label="Left hand"]')
    .click();
  await expect
    .poll(async () =>
      ((await listNodes(request, sceneId)) as unknown as NodeRow[]).some(
        (n) =>
          n.id !== hatId &&
          n.parent_id === avatarId &&
          n.bone_attachment === 'leftHand'
      )
    )
    .toBe(true);
  await expect(page.locator('.vs-bone-map')).toHaveCount(0);
});

test('dragging a node onto the avatar row opens the body map to drop on', async ({
  page,
  request,
}) => {
  const { projectId, sceneId, avatarId } = await seedAvatarWithHat(request);
  const prop = await request.post(`/api/scenes/${sceneId}/nodes`, {
    data: { name: 'Sword', kind: 'group' },
  });
  const swordId = (await prop.json()).data.id as string;
  await page.goto(`/editor/${projectId}`);
  const swordRow = page.locator(`.vs-node-row[data-attach-id="${swordId}"]`);
  const avatarRow = page.locator(`.vs-node-row[data-attach-id="${avatarId}"]`);
  await expect(swordRow).toBeVisible({ timeout: 30_000 });

  // Hold the drag over the avatar row: the map opens under it.
  await swordRow.hover();
  await page.mouse.down();
  await avatarRow.hover();
  await page.waitForTimeout(150);
  await avatarRow.hover({ position: { x: 40, y: 10 } });
  await page.waitForTimeout(400);
  await avatarRow.hover({ position: { x: 44, y: 12 } });
  const map = page.locator('.vs-bone-map');
  await expect(map).toBeVisible();
  // Release over the right hand's dot.
  const dot = map.locator('.vs-bone-dot[title="Right hand"]');
  const box = (await dot.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: 4,
  });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const n = await nodeOf(request, sceneId, swordId);
      return [n?.parent_id, n?.bone_attachment];
    })
    .toEqual([avatarId, 'rightHand']);
});
