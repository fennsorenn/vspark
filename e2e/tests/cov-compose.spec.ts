import { chooseLook, chosenLook } from '../fixtures/lookChooser';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

/**
 * Control-coverage E2E (Phase 4a): Compose panel — instruments and exercises
 * the interactive controls in ComposeTree.tsx and ComposeLayerProperties.tsx
 * that carry `vs-` targeting handles.
 *
 * Test plan:
 *   1. Seed project + scene via API.
 *   2. Create a compose scene via API.
 *   3. Create an image layer inside it via API.
 *   4. Open the editor, switch to Compose tab, select the layer.
 *   5. Exercise layer-property controls (name, visibility, opacity, position,
 *      size, rotation, anchor, blend mode).
 *   6. Assert REST persistence where state mutates (GET layer after each write).
 */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface ComposeLayer {
  id: string;
  name: string;
  kind: string;
  visible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  sceneOrder: number;
  cameraOrder: number;
  anchorH: string;
  anchorV: string;
  assetId?: string | null;
  config: Record<string, unknown>;
}

async function listComposeLayers(
  request: APIRequestContext,
  composeSceneId: string
): Promise<ComposeLayer[]> {
  const res = await request.get(`/api/compose-scenes/${composeSceneId}/layers`);
  const json = await res.json();
  return (json.data ?? []) as ComposeLayer[];
}

async function getComposeLayer(
  request: APIRequestContext,
  layerId: string,
  composeSceneId: string
): Promise<ComposeLayer | undefined> {
  const layers = await listComposeLayers(request, composeSceneId);
  return layers.find((l) => l.id === layerId);
}

// ---------------------------------------------------------------------------
// Test: Seed a compose scene + layer, navigate to it, exercise controls.
// ---------------------------------------------------------------------------

test('cov-compose: exercise ComposeTree and layer-property controls', async ({
  page,
  request,
}) => {
  // ---- 1. Seed backing data via REST ----------------------------------------
  const { projectId } = await seedProjectScene(request);

  // Create a compose scene.
  const sceneRes = await request.post(
    `/api/projects/${projectId}/compose-scenes`,
    { data: { name: 'CovScene' } }
  );
  expect(sceneRes.status()).toBe(201);
  const composeSceneId = (await sceneRes.json()).data.id as string;

  // Create an image layer inside the compose scene.
  const layerRes = await request.post(
    `/api/compose-scenes/${composeSceneId}/layers`,
    { data: { name: 'CovLayer', kind: 'group' } }
  );
  expect(layerRes.status()).toBe(201);
  const layerId = (await layerRes.json()).data.id as string;

  // A child inside the group, so the group row has a fold arrow.
  const childRes = await request.post(
    `/api/compose-scenes/${composeSceneId}/layers`,
    { data: { name: 'CovChild', kind: 'text', parentId: layerId } }
  );
  expect(childRes.status()).toBe(201);

  // ---- 2. Navigate to editor, switch to Compose tab -------------------------
  await page.goto(`/editor/${projectId}`);

  // Wait for editor to be ready.
  await expect(
    page.getByRole('button', { name: 'Compose', exact: true })
  ).toBeVisible({ timeout: 30_000 });

  // Switch to Compose tab.
  await page.getByRole('button', { name: 'Compose', exact: true }).click();

  // The compose tree header must appear.
  await expect(page.getByText('Compose Scenes', { exact: true })).toBeVisible({
    timeout: 5_000,
  });

  // The seeded compose scene must appear in the tree.
  await expect(page.getByText('CovScene', { exact: true }).first()).toBeVisible(
    { timeout: 10_000 }
  );

  // ---- 3. Exercise ComposeTree controls -------------------------------------

  // Exercise vs-compose-scene-row — click to select/activate compose scene.
  await page.locator('.vs-compose-scene-row').first().click();

  // Exercise vs-compose-scene-collapse — collapse/expand the scene tree.
  const collapseBtn = page.locator('.vs-compose-scene-collapse').first();
  if (await collapseBtn.isVisible()) {
    await collapseBtn.click();
    await collapseBtn.click(); // expand back
  }

  // vs-compose-obs-window — the compose scene (no layer selected) shows its
  // settings; toggle OBS window capture on, assert it persisted, then off again
  // so the backend closes the output window it opened.
  const obsWindow = page.locator('.vs-compose-obs-window');
  await expect(obsWindow).toBeVisible({ timeout: 5_000 });
  const sceneConfig = async () => {
    const res = await request.get(`/api/projects/${projectId}/compose-scenes`);
    const scenes = ((await res.json()).data ?? []) as ComposeLayer[];
    return scenes.find((s) => s.id === composeSceneId)?.config ?? {};
  };
  await obsWindow.click();
  await expect
    .poll(async () => (await sceneConfig()).obsWindowCapture)
    .toBe(true);
  await obsWindow.click();
  await expect
    .poll(async () => (await sceneConfig()).obsWindowCapture)
    .toBe(false);

  // vs-compose-scene-name — rename the compose scene from its settings.
  const sceneName = page.locator('.vs-compose-scene-name');
  await sceneName.fill('CovSceneRenamed');
  await sceneName.blur();
  await expect
    .poll(async () => {
      const res = await request.get(
        `/api/projects/${projectId}/compose-scenes`
      );
      const scenes = ((await res.json()).data ?? []) as ComposeLayer[];
      return scenes.find((s) => s.id === composeSceneId)?.name;
    })
    .toBe('CovSceneRenamed');

  // ---- 4. Select the layer to show its properties --------------------------

  // Click on the layer row to select it.
  const groupRow = page
    .locator('.vs-layer-row')
    .filter({ hasText: 'CovLayer' });
  await groupRow.click();

  // Wait for the properties panel to show the layer name field.
  await expect(page.locator('.vs-layer-name')).toBeVisible({ timeout: 5_000 });

  // ---- 5. Exercise layer row controls (ComposeTree) -------------------------

  // Lock, eye and trash show on hover, focus or selection (B8): hover the
  // row first.
  await groupRow.hover();

  // vs-layer-visibility — toggle layer visibility.
  await groupRow.locator('.vs-layer-visibility').click();
  await expect
    .poll(
      async () =>
        (await getComposeLayer(request, layerId, composeSceneId))?.visible
    )
    .toBe(false);
  // Toggle back.
  await groupRow.locator('.vs-layer-visibility').click();

  // vs-layer-lock — toggle lock.
  await groupRow.locator('.vs-layer-lock').click();
  await expect
    .poll(
      async () =>
        (await getComposeLayer(request, layerId, composeSceneId))?.config.locked
    )
    .toBe(true);
  // Toggle back.
  await groupRow.locator('.vs-layer-lock').click();

  // The second line names the kind and the child count.
  await expect(groupRow).toContainText('Group · 1 layer');

  // vs-layer-collapse — fold the group away and back.
  const childRow = page
    .locator('.vs-layer-row')
    .filter({ hasText: 'CovChild' });
  await expect(childRow).toBeVisible();
  await groupRow.locator('.vs-layer-collapse').click();
  await expect(childRow).toHaveCount(0);
  await groupRow.locator('.vs-layer-collapse').click();
  await expect(childRow).toBeVisible();

  // vs-layer-clips-link / vs-layer-logic-link — the selected row links to
  // the layer's Clips and Logic sections in Properties (TREE-15).
  await groupRow.locator('.vs-layer-clips-link').click();
  await expect(page.locator('.compose-layer-clips')).toBeInViewport();
  await groupRow.locator('.vs-layer-logic-link').click();
  await expect(page.locator('.compose-layer-logic')).toBeInViewport();

  // ---- 6. Exercise layer-property controls (ComposeLayerProperties) ---------

  // vs-layer-name — update the layer name.
  const nameInput = page.locator('.vs-layer-name');
  await nameInput.fill('CovLayerRenamed');
  await nameInput.blur();

  // Wait for persistence (poll until the backend has the new name).
  await expect
    .poll(
      async () => {
        const layer = await getComposeLayer(request, layerId, composeSceneId);
        return layer?.name;
      },
      { timeout: 10_000 }
    )
    .toBe('CovLayerRenamed');

  // vs-layer-position — interact with the X/Y position VecInput.
  const posInput = page.locator('.vs-layer-position');
  await expect(posInput).toBeVisible();
  // Click the first inner input (X axis) and set a value.
  const xInput = posInput.locator('input').first();
  await xInput.fill('100');
  await xInput.blur();

  // Wait for X to persist.
  await expect
    .poll(
      async () => {
        const layer = await getComposeLayer(request, layerId, composeSceneId);
        return layer?.x;
      },
      { timeout: 10_000 }
    )
    .toBe(100);

  // vs-layer-size — interact with the W/H size VecInput.
  const sizeInput = page.locator('.vs-layer-size');
  await expect(sizeInput).toBeVisible();
  const wInput = sizeInput.locator('input').first();
  await wInput.fill('500');
  await wInput.blur();

  await expect
    .poll(
      async () => {
        const layer = await getComposeLayer(request, layerId, composeSceneId);
        return layer?.width;
      },
      { timeout: 10_000 }
    )
    .toBe(500);

  // vs-layer-rotation — interact with the rotation NumInput.
  const rotInput = page.locator('.vs-layer-rotation');
  await expect(rotInput).toBeVisible();
  const rotNumberInput = rotInput.locator('input');
  await rotNumberInput.fill('45');
  await rotNumberInput.blur();

  await expect
    .poll(
      async () => {
        const layer = await getComposeLayer(request, layerId, composeSceneId);
        return layer?.rotation;
      },
      { timeout: 10_000 }
    )
    .toBe(45);

  // vs-layer-visible (checkbox label) — exercise visibility checkbox.
  const visibleLabel = page.locator('.vs-layer-visible');
  await expect(visibleLabel).toBeVisible();
  await visibleLabel.click();
  // Click again to restore.
  await visibleLabel.click();

  // vs-layer-opacity — interact with the opacity slider.
  const opacitySlider = page.locator('.vs-layer-opacity');
  await expect(opacitySlider).toBeVisible();
  // Interact with the underlying range input.
  const rangeInput = opacitySlider.locator('input[type="range"]');
  await rangeInput.fill('0.5');
  await rangeInput.dispatchEvent('pointerup');

  // vs-layer-blend — interact with the blend mode select.
  const blendSelect = page.locator('.vs-layer-blend');
  await expect(blendSelect).toBeVisible();
  await blendSelect.selectOption('multiply');
  // Reset to normal.
  await blendSelect.selectOption('normal');

  // Anchor is a 2×2 grid of corner buttons; each corner sets both axes at once.
  // vs-layer-anchor-right-bottom — pick the bottom-right corner.
  const anchorBR = page.locator('.vs-layer-anchor-right-bottom');
  await expect(anchorBR).toBeVisible();
  await anchorBR.click();
  // vs-layer-anchor-left-top — reset back to the top-left corner.
  const anchorTL = page.locator('.vs-layer-anchor-left-top');
  await expect(anchorTL).toBeVisible();
  await anchorTL.click();

  // vs-layer-x-unit — X position unit select (inline in the value row).
  const xUnit = page.locator('.vs-layer-x-unit');
  await expect(xUnit).toBeVisible();
  await xUnit.selectOption('%');
  // Reset.
  await xUnit.selectOption('px');

  // Stack order is a fractional key now, so it's driven by these four buttons
  // rather than typing an integer. With a single layer in the group there is
  // nowhere to move, so they are all disabled — assert that, then exercise the
  // enabled path below once a second layer exists.
  await expect(page.locator('.vs-layer-order-back')).toBeDisabled();
  await expect(page.locator('.vs-layer-order-front')).toBeDisabled();
});

test('cov-compose: duplicate a compose scene from its context menu', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneRes = await request.post(
    `/api/projects/${projectId}/compose-scenes`,
    { data: { name: 'DupScene' } }
  );
  const composeSceneId = (await sceneRes.json()).data.id as string;
  await request.post(`/api/compose-scenes/${composeSceneId}/layers`, {
    data: { name: 'DupLayer', kind: 'group' },
  });

  await page.goto(`/editor/${projectId}`);
  const composeTab = page.getByRole('button', { name: 'Compose', exact: true });
  await expect(composeTab).toBeVisible({ timeout: 30_000 });
  await composeTab.click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'DupScene' })
    .first()
    .click({ button: 'right' });
  await page.getByText('Duplicate scene', { exact: true }).click();

  // REST read-back: a second scene named "… (copy)" with its own copy of the layer.
  const scenes = async () =>
    ((
      await (
        await request.get(`/api/projects/${projectId}/compose-scenes`)
      ).json()
    ).data ?? []) as ComposeLayer[];
  await expect
    .poll(async () => (await scenes()).map((s) => s.name).sort())
    .toEqual(['DupScene', 'DupScene (copy)']);
  const copy = (await scenes()).find((s) => s.name === 'DupScene (copy)')!;
  const layers = (
    await (await request.get(`/api/compose-scenes/${copy.id}/layers`)).json()
  ).data as ComposeLayer[];
  expect(layers.map((l) => l.name)).toContain('DupLayer');
  await expect(
    page.getByText('DupScene (copy)', { exact: true }).first()
  ).toBeVisible();
});

// vs-text-fontsize-unit — switching a text layer's font size to % of its
// height converts the value so the text keeps its size (20 px in a 100 px
// layer → 20 %), and back.
test('cov-compose: text font size in % of the layer height', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneRes = await request.post(
    `/api/projects/${projectId}/compose-scenes`,
    { data: { name: 'FontScene' } }
  );
  const composeSceneId = (await sceneRes.json()).data.id as string;
  const layerRes = await request.post(
    `/api/compose-scenes/${composeSceneId}/layers`,
    {
      data: {
        name: 'FontText',
        kind: 'text',
        width: 400,
        height: 100,
        config: { content: 'Hi', fontSize: 20 },
      },
    }
  );
  expect(layerRes.status()).toBe(201);
  const layerId = (await layerRes.json()).data.id as string;
  const config = async () =>
    (await getComposeLayer(request, layerId, composeSceneId))?.config ?? {};

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.locator('.vs-layer-row', { hasText: 'FontText' }).first().click();

  const unit = page.locator('.vs-text-fontsize-unit');
  await expect(unit).toBeVisible({ timeout: 10_000 });
  await unit.selectOption('%');
  await expect
    .poll(async () => {
      const c = await config();
      return [c.fontSizeUnit, c.fontSize];
    })
    .toEqual(['%', 20]);
  // Rendered through container query units: 20 % of the 100 px layer.
  const text = page.getByText('Hi', { exact: true }).first();
  await expect
    .poll(() => text.evaluate((el) => getComputedStyle(el).fontSize))
    .toBe('20px');

  const hInput = page.locator('.vs-layer-size input').nth(1);
  await hInput.fill('50');
  await hInput.blur();
  await expect
    .poll(
      async () =>
        (await getComposeLayer(request, layerId, composeSceneId))?.height
    )
    .toBe(50);
  await unit.selectOption('px');
  await expect
    .poll(async () => {
      const c = await config();
      return [c.fontSizeUnit, c.fontSize];
    })
    .toEqual(['px', 10]);
});

// vs-frame-* / vs-look-* — a frame layer's look: the built-in looks with their
// values and source icons, custom code, then the 9-slice image look.
test('cov-compose: frame layer settings', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  const sceneRes = await request.post(
    `/api/projects/${projectId}/compose-scenes`,
    { data: { name: 'FrameScene' } }
  );
  const composeSceneId = (await sceneRes.json()).data.id as string;
  const assetId = (
    await (
      await request.post(`/api/projects/${projectId}/assets`, {
        data: {
          name: 'Border.png',
          mimeType: 'image/png',
          data: Buffer.from(
            '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
              '0000000a49444154789c6260000000020001e221bc330000000049454e44ae426082',
            'hex'
          ).toString('base64'),
        },
      })
    ).json()
  ).data.id as string;
  const layerRes = await request.post(
    `/api/compose-scenes/${composeSceneId}/layers`,
    { data: { name: 'MyFrame', kind: 'frame', config: { mode: 'css' } } }
  );
  expect(layerRes.status()).toBe(201);
  const layerId = (await layerRes.json()).data.id as string;
  const layer = async () =>
    (await getComposeLayer(request, layerId, composeSceneId))!;
  const cfg = async () => (await layer()).config;

  // A stand-in for the browser's screen eyedropper (it would wait for a
  // real click on the screen).
  await page.addInitScript(() => {
    (window as unknown as { EyeDropper: unknown }).EyeDropper = class {
      open() {
        return Promise.resolve({ sRGBHex: '#123456' });
      }
    };
  });
  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.locator('.vs-layer-row', { hasText: 'MyFrame' }).first().click();
  type LookCfg = { id: string | null; vars?: Record<string, unknown> };
  const look = async () => (await cfg()).look as LookCfg | undefined;
  const v = async (k: string) => (await look())?.vars?.[k];

  // A frame made the old way (`mode: 'css'`) reads as the solid look; the
  // first edit stores the look shape.
  const picker = page.locator('.vs-frame-look');
  await expect(picker).toBeVisible({ timeout: 10_000 });
  await expect(chosenLook(page, picker)).toHaveText('Solid');
  await chooseLook(page, picker, 'Dashed');
  await expect
    .poll(async () => (await look())?.id)
    .toBe('builtin:frame.dashed');

  // Colour picker: hex field (Enter commits), then the eyedropper (mocked
  // above — keeps the transparency already set).
  await page.locator('.vs-look-var-color').click();
  const hex = page.locator('.vs-color-picker-hex');
  await hex.fill('#ff000080');
  await hex.press('Enter');
  await expect.poll(() => v('color')).toBe('#ff000080');
  await page.locator('.vs-color-picker-eyedropper').click();
  await expect.poll(() => v('color')).toBe('#12345680');
  await page.keyboard.press('Escape');
  await expect(hex).toHaveCount(0);

  // The source icon of an own value resets it to the look's.
  const colorRow = page.locator('.vs-look-var-source').first();
  await colorRow.click();
  await expect.poll(() => v('color')).toBeNull();

  const thickness = page.locator('.vs-look-var-thickness');
  await thickness.fill('5');
  await thickness.blur();
  await expect.poll(() => v('thickness')).toBe('5px');
  await expect(thickness).toHaveValue('5px');

  const radius = page.locator('.vs-look-var-radius');
  await radius.fill('10');
  await radius.blur();
  await expect.poll(() => v('radius')).toBe('10px');

  await chooseLook(page, picker, 'Gradient');
  await expect
    .poll(async () => (await look())?.id)
    .toBe('builtin:frame.gradient');
  // Second colour: a click in the picker area commits on release; then a hex.
  await page.locator('.vs-look-var-color2').click();
  const area = page.locator(
    '.vs-color-picker-area .react-colorful__saturation'
  );
  const box = (await area.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.75);
  await expect.poll(() => v('color2')).toMatch(/^#[0-9a-f]{6}$/);
  await hex.fill('#00ff00');
  await hex.press('Enter');
  await expect.poll(() => v('color2')).toBe('#00ff00');
  await page.keyboard.press('Escape');

  // Edit code: the frame becomes Custom, starting from the look's code.
  await page.locator('.vs-frame-edit-code').click();
  // Leaving the look asks first (U115).
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(async () => (await look())?.id).toBeNull();
  await expect
    .poll(async () => (await cfg()).css as string)
    .toContain('linear-gradient');
  const css = page.locator('.vs-frame-css');
  await css.fill(':scope { border: 3px solid blue; }');
  await css.blur();
  await expect
    .poll(async () => (await cfg()).css)
    .toBe(':scope { border: 3px solid blue; }');
  const template = page.locator('.vs-frame-template');
  await template.fill('<div className="bar">${name}</div>');
  await template.blur();
  await expect
    .poll(async () => (await cfg()).template)
    .toBe('<div className="bar">${name}</div>');
  await page.locator('.vs-frame-code-toggle').click();
  await expect(css).toHaveCount(0);

  // The 9-slice image look.
  await chooseLook(page, picker, '9-slice image');
  await expect.poll(async () => (await look())?.id).toBe('builtin:frame.image');
  await page.locator('.vs-look-var-image').selectOption(assetId);
  await expect.poll(() => v('image')).toBe(assetId);

  const slice = page.locator('.vs-look-var-slice');
  await slice.fill('12 30 30 30');
  await slice.blur();
  await expect.poll(() => v('slice')).toBe('12 30 30 30');

  const width = page.locator('.vs-look-var-width');
  await width.fill('20');
  await width.blur();
  await expect.poll(() => v('width')).toBe('20px');

  await page.locator('.vs-look-var-repeat').selectOption('round');
  await expect.poll(() => v('repeat')).toBe('round');

  await page.locator('.vs-look-var-fill').click();
  await expect.poll(() => v('fill')).toBe(true);
});

// Percent is relative to the parent: switching a nested layer's width to %
// converts against its group's box, not the compose frame. A centre anchor
// keeps the layer where it is (only the numbers change).
test('cov-compose: % against the parent, centre anchors', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const composeSceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'AnchorScene' },
      })
    ).json()
  ).data.id as string;
  const groupId = (
    await (
      await request.post(`/api/compose-scenes/${composeSceneId}/layers`, {
        data: {
          name: 'Box',
          kind: 'group',
          x: 100,
          y: 100,
          width: 500,
          height: 400,
        },
      })
    ).json()
  ).data.id as string;
  const childId = (
    await (
      await request.post(`/api/compose-scenes/${composeSceneId}/layers`, {
        data: {
          name: 'Inner',
          kind: 'image',
          parentId: groupId,
          x: 50,
          y: 20,
          width: 100,
          height: 80,
        },
      })
    ).json()
  ).data.id as string;
  const child = async () =>
    (await getComposeLayer(request, childId, composeSceneId))!;

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.locator('.vs-layer-row', { hasText: 'Inner' }).first().click();
  await expect(page.locator('.vs-layer-w-unit')).toBeVisible({
    timeout: 10_000,
  });

  await page.locator('.vs-layer-w-unit').selectOption('%');
  await expect
    .poll(async () => {
      const c = await child();
      return [c.config.widthUnit, c.width];
    })
    .toEqual(['%', 20]); // 100 of the group's 500 px

  // Centre: box 50..150 of 500 → centre 100, parent centre 250 → x = -150;
  // 20..100 of 400 → centre 60, parent centre 200 → y = -140.
  await page.locator('.vs-layer-anchor-center-center').click();
  await expect
    .poll(async () => {
      const c = await child();
      return [c.anchorH, c.anchorV, c.x, c.y];
    })
    .toEqual(['center', 'center', -150, -140]);

  await page.locator('.vs-layer-anchor-left-top').click();
  await expect
    .poll(async () => {
      const c = await child();
      return [c.anchorH, c.anchorV, c.x, c.y];
    })
    .toEqual(['left', 'top', 50, 20]);
});

// vs-compose-scene-more / vs-compose-scene-delete — Delete scene sits in the
// compose scene row's ⋯ menu (TREE-16) and still asks first.
test('cov-compose: delete a compose scene from its ⋯ menu', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const sceneRes = await request.post(
    `/api/projects/${projectId}/compose-scenes`,
    { data: { name: 'DoomedScene' } }
  );
  expect(sceneRes.status()).toBe(201);
  const composeSceneId = (await sceneRes.json()).data.id as string;

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  const row = page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'DoomedScene' });
  await expect(row).toBeVisible({ timeout: 10_000 });

  await row.locator('.vs-compose-scene-more').click();
  await page.locator('.vs-compose-scene-delete').click();
  await page
    .getByRole('button', { name: 'Delete compose scene', exact: true })
    .click();

  await expect
    .poll(async () => {
      const res = await request.get(
        `/api/projects/${projectId}/compose-scenes`
      );
      const scenes = ((await res.json()).data ?? []) as ComposeLayer[];
      return scenes.some((s) => s.id === composeSceneId);
    })
    .toBe(false);
});
