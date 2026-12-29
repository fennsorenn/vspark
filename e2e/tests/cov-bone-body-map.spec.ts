import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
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
 *   vs-bone-zoom            — the magnifier by the head / a hand (detail view)
 *   vs-bone-map-back        — a detail view's back arrow
 *   vs-bone-all-toggle      — "All bones (n)"
 *   vs-bone-all-row         — a bone in the All bones list
 *
 * The avatar uses a bundled sample VRM uploaded through REST, so its bones
 * come from the asset's metadata (no model has to load in the viewport).
 * The All bones list and the non-VRM models (tiny GLBs built below) need the
 * model loaded in the 3D view: their skeleton comes from the live load.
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

/**
 * Dispatch an HTML5 drag event at a viewport point, on the element under it,
 * the way the browser would. Playwright's mouse-driven drag in Chromium
 * delivers dragstart/dragenter but no dragover, while a real browser repeats
 * dragover every few tens of ms while the drag is held still, which is what
 * the avatar row's "hold to open the map" delay relies on. So the drag is
 * dispatched directly; one DataTransfer is shared across the whole gesture.
 */
async function dragEventAt(page: Page, type: string, x: number, y: number) {
  await page.evaluate(
    ([evType, cx, cy]) => {
      const el = document.elementFromPoint(cx, cy);
      if (!el) throw new Error(`nothing at ${cx},${cy}`);
      const w = window as unknown as { __dndTransfer?: DataTransfer };
      if (evType === 'dragstart') w.__dndTransfer = new DataTransfer();
      el.dispatchEvent(
        new DragEvent(evType, {
          bubbles: true,
          cancelable: true,
          clientX: cx,
          clientY: cy,
          dataTransfer: w.__dndTransfer,
        })
      );
    },
    [type, x, y] as const
  );
}

const centerOf = async (loc: Locator) => {
  const b = (await loc.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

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

  const from = await centerOf(swordRow);
  await dragEventAt(page, 'dragstart', from.x, from.y);
  // Let React commit the dragged id before the row's handlers read it.
  await page.waitForTimeout(100);

  // Hold the drag over the avatar row: the map opens under it.
  const map = page.locator('.vs-bone-map');
  const over = await centerOf(avatarRow);
  await dragEventAt(page, 'dragenter', over.x, over.y);
  for (let i = 0; i < 6; i++) {
    await dragEventAt(page, 'dragover', over.x, over.y);
    await page.waitForTimeout(100);
  }
  await expect(map).toBeVisible();

  // Release over the right hand's dot.
  const dot = await centerOf(map.locator('.vs-bone-dot[title="Right hand"]'));
  await dragEventAt(page, 'dragenter', dot.x, dot.y);
  await dragEventAt(page, 'dragover', dot.x, dot.y);
  await page.waitForTimeout(50);
  await dragEventAt(page, 'drop', dot.x, dot.y);
  await dragEventAt(page, 'dragend', from.x, from.y);
  await expect
    .poll(async () => {
      const n = await nodeOf(request, sceneId, swordId);
      return [n?.parent_id, n?.bone_attachment];
    })
    .toEqual([avatarId, 'rightHand']);
  await expect(map).toHaveCount(0);
});

test('Attached to: finger close-up, back arrow and All bones', async ({
  page,
  request,
}) => {
  const { projectId, sceneId, hatId } = await seedAvatarWithHat(request);
  await page.goto(`/editor/${projectId}`);
  const hatRow = page.locator(`.vs-node-row[data-attach-id="${hatId}"]`);
  await expect(hatRow).toBeVisible({ timeout: 30_000 });
  await hatRow.click();
  const attached = page.locator('.vs-attached-to');
  const map = page.locator('.vs-bone-map');

  // The magnifier by the left hand opens its fingers.
  await attached.click();
  const leftZoom = map
    .locator('.vs-bone-dot[aria-label="Left hand"] + .vs-bone-zoom')
    .first();
  await leftZoom.click();
  await map
    .locator('.vs-bone-dot[aria-label="Left index finger (tip)"]')
    .click();
  await expect
    .poll(async () => (await nodeOf(request, sceneId, hatId))?.bone_attachment)
    .toBe('leftIndexDistal');

  // Reopened, it shows the finger's hand; the arrow goes back to the body.
  await attached.click();
  await expect(map.locator('.vs-bone-map-back')).toBeVisible();
  await map.locator('.vs-bone-map-back').click();
  await expect(map.locator('.vs-bone-dot[aria-label="Hips"]')).toBeVisible();

  // All bones (once the VRM has loaded in the 3D view): a bone with no body
  // part is stored by its own name.
  const toggle = map.locator('.vs-bone-all-toggle');
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await toggle.click();
  const rawRow = map
    .locator('button.vs-bone-all-row')
    .filter({ hasNot: page.locator('.bbm-tree-human') })
    .first();
  const rawName = (await rawRow.locator('.bbm-tree-name').textContent())!;
  await rawRow.click();
  await expect
    .poll(async () => (await nodeOf(request, sceneId, hatId))?.bone_attachment)
    .toBe(`raw:${rawName}`);
  await expect(hatRow.locator('.sg-bone-note')).toHaveText(`on ${rawName}`);
});

test('holding a drag on a hand opens its fingers to drop on', async ({
  page,
  request,
}) => {
  const { projectId, sceneId, avatarId } = await seedAvatarWithHat(request);
  const prop = await request.post(`/api/scenes/${sceneId}/nodes`, {
    data: { name: 'Ring', kind: 'group' },
  });
  const ringId = (await prop.json()).data.id as string;
  await page.goto(`/editor/${projectId}`);
  const ringRow = page.locator(`.vs-node-row[data-attach-id="${ringId}"]`);
  const avatarRow = page.locator(`.vs-node-row[data-attach-id="${avatarId}"]`);
  await expect(ringRow).toBeVisible({ timeout: 30_000 });

  const from = await centerOf(ringRow);
  await dragEventAt(page, 'dragstart', from.x, from.y);
  await page.waitForTimeout(100);
  const map = page.locator('.vs-bone-map');
  const over = await centerOf(avatarRow);
  await dragEventAt(page, 'dragenter', over.x, over.y);
  const hold = async (x: number, y: number, ms: number) => {
    for (let t = 0; t < ms; t += 100) {
      await dragEventAt(page, 'dragover', x, y);
      await page.waitForTimeout(100);
    }
  };
  await hold(over.x, over.y, 600);
  await expect(map).toBeVisible();

  // Held over the left hand for over a second: the hand close-up.
  const hand = await centerOf(map.locator('.vs-bone-dot[title="Left hand"]'));
  await dragEventAt(page, 'dragenter', hand.x, hand.y);
  await hold(hand.x, hand.y, 1400);
  const back = map.locator('.vs-bone-map-back');
  await expect(back).toBeVisible();

  // Held on the back arrow: the body again; then into the hand once more.
  const arrow = await centerOf(back);
  await hold(arrow.x, arrow.y, 900);
  await expect(back).toHaveCount(0);
  await hold(hand.x, hand.y, 1400);
  await expect(back).toBeVisible();

  const tip = await centerOf(
    map.locator('.vs-bone-dot[title="Left ring finger (tip)"]')
  );
  await dragEventAt(page, 'dragover', tip.x, tip.y);
  await page.waitForTimeout(50);
  await dragEventAt(page, 'drop', tip.x, tip.y);
  await dragEventAt(page, 'dragend', from.x, from.y);
  await expect
    .poll(async () => {
      const n = await nodeOf(request, sceneId, ringId);
      return [n?.parent_id, n?.bone_attachment];
    })
    .toEqual([avatarId, 'leftRingDistal']);
});

/** A GLB with only a skeleton: nodes named `names` (each the child of the
 *  one `parents` gives, -1 for a root) and one skin over all of them, so the
 *  glTF loader makes them bones. No mesh, no binary chunk. */
function skeletonGlb(names: string[], parents: number[]): string {
  const nodes = names.map((name, i) => ({
    name,
    translation: [0, 0.1 * (i + 1), 0],
    children: parents.flatMap((p, j) => (p === i ? [j] : [])),
  }));
  const roots = parents.flatMap((p, i) => (p < 0 ? [i] : []));
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: roots }],
    nodes: nodes.map((n) =>
      n.children.length ? n : { ...n, children: undefined }
    ),
    skins: [{ joints: names.map((_, i) => i) }],
  });
  const pad = (4 - (Buffer.byteLength(json) % 4)) % 4;
  const chunk = Buffer.from(json + ' '.repeat(pad));
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + chunk.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16); // "JSON"
  return Buffer.concat([header, chunk]).toString('base64');
}

async function seedModel(
  request: APIRequestContext,
  projectId: string,
  sceneId: string,
  file: string,
  glb: string
) {
  const up = await request.post(`/api/projects/${projectId}/assets`, {
    data: { name: file, mimeType: 'model/gltf-binary', data: glb },
  });
  expect(up.status()).toBe(201);
  const filePath = (await up.json()).data.stored_path as string;
  const m = await request.post(`/api/scenes/${sceneId}/nodes`, {
    data: { name: file, kind: 'model', filePath },
  });
  return (await m.json()).data.id as string;
}

test('a non-VRM model: Mixamo bones map to the body, a tail rig lists', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  const mixamo = [
    'mixamorig:Hips',
    'mixamorig:Spine',
    'mixamorig:Neck',
    'mixamorig:Head',
    'Ponytail',
    'mixamorig:LeftArm',
    'mixamorig:RightArm',
    'mixamorig:LeftUpLeg',
    'mixamorig:RightUpLeg',
  ];
  const humanId = await seedModel(
    request,
    projectId,
    sceneId,
    'Rigged.glb',
    skeletonGlb(mixamo, [-1, 0, 1, 2, 3, 1, 1, 0, 0])
  );
  const tailId = await seedModel(
    request,
    projectId,
    sceneId,
    'Tail.glb',
    skeletonGlb(['Root', 'Tail_01', 'Tail_02'], [-1, 0, 1])
  );
  const seedChild = async (name: string, parentId: string, bone: string) =>
    (
      await (
        await request.post(`/api/scenes/${sceneId}/nodes`, {
          data: { name, kind: 'group', parentId, boneAttachment: bone },
        })
      ).json()
    ).data.id as string;
  const capId = await seedChild('Cap', humanId, 'head');
  const bowId = await seedChild('Bow', tailId, 'raw:Tail_01');
  await page.goto(`/editor/${projectId}`);

  const capRow = page.locator(`.vs-node-row[data-attach-id="${capId}"]`);
  await expect(capRow).toBeVisible({ timeout: 30_000 });
  await capRow.click();
  const attached = page.locator('.vs-attached-to');
  await expect(attached).toHaveText('Head');
  // Enabled once the model's skeleton has loaded.
  await expect(attached).toBeEnabled({ timeout: 30_000 });
  await attached.click();
  const map = page.locator('.vs-bone-map');
  await map.locator('.vs-bone-dot[aria-label="Hips"]').click();
  await expect
    .poll(async () => (await nodeOf(request, sceneId, capId))?.bone_attachment)
    .toBe('hips');
  await attached.click();
  await map.locator('.vs-bone-all-toggle').click();
  await map.locator('.vs-bone-all-row', { hasText: 'Ponytail' }).click();
  await expect
    .poll(async () => (await nodeOf(request, sceneId, capId))?.bone_attachment)
    .toBe('raw:Ponytail');

  // The tail rig: no body map, the list only.
  const bowRow = page.locator(`.vs-node-row[data-attach-id="${bowId}"]`);
  await bowRow.click();
  await expect(attached).toHaveText('Tail_01');
  await expect(attached).toBeEnabled({ timeout: 30_000 });
  await attached.click();
  await expect(map.locator('.bbm-map')).toHaveCount(0);
  await map.locator('.vs-bone-all-row', { hasText: 'Tail_02' }).click();
  await expect
    .poll(async () => (await nodeOf(request, sceneId, bowId))?.bone_attachment)
    .toBe('raw:Tail_02');
});
