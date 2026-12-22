/**
 * vs-theme-section / vs-project-section / vs-theme-preset-card /
 * vs-preset-card — theme assets (theme assets plan): while a theme is being
 * edited, its section in the Assets dock and the preset library takes drops.
 * A drop moves a file or preset into the theme, a Ctrl-drop copies it, a drop
 * on the project section moves it back. Deleting the theme asks whether what
 * it owns stays in the project or goes with it. Themes are mesh documents
 * with no REST route; files and project presets are read back over REST.
 *
 * Drags are synthetic (DragEvent with a DataTransfer carrying the app's own
 * payload), as in compose-order-dnd.spec.ts.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

const DND_ASSET = 'application/x-vspark-asset';
const DND_PRESET = 'application/x-vspark-preset';

/** Tiny valid 1×1 PNG. */
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000a49444154789c6260000000020001e221bc330000000049454e44ae426082',
  'hex'
);

type AssetRow = { id: string; original_name: string };

async function assets(request: APIRequestContext, projectId: string) {
  const res = await request.get(`/api/projects/${projectId}/assets`);
  return ((await res.json()).data ?? []) as AssetRow[];
}

async function presets(request: APIRequestContext, projectId: string) {
  const res = await request.get(`/api/projects/${projectId}/presets`);
  return ((await res.json()).data ?? []) as { id: string; name: string }[];
}

async function uploadPng(
  request: APIRequestContext,
  projectId: string,
  name: string
) {
  const res = await request.post(`/api/projects/${projectId}/assets`, {
    data: { name, mimeType: 'image/png', data: TINY_PNG.toString('base64') },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()).data as { id: string }).id;
}

async function answerPrompt(page: Page, text: string) {
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.locator('.vs-dialog-confirm').click();
}

/** Drop a payload onto a section, optionally with Ctrl held (a copy). */
async function drop(
  target: Locator,
  type: string,
  value: string,
  ctrl = false
) {
  await target.evaluate(
    (el, [t, v, c]) => {
      const dt = new DataTransfer();
      dt.setData(t as string, v as string);
      const ev = (name: string) =>
        new DragEvent(name, {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
          ctrlKey: c as boolean,
        });
      el.dispatchEvent(ev('dragenter'));
      el.dispatchEvent(ev('dragover'));
      el.dispatchEvent(ev('drop'));
    },
    [type, value, ctrl] as const
  );
}

async function newTheme(page: Page, name: string) {
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-new-theme').click();
  await answerPrompt(page, name);
  await expect(page.locator('.vs-theme-name')).toHaveValue(name);
}

test('cov-theme-assets: move, copy and release files and presets', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  const moved = await uploadPng(request, projectId, 'moved.png');
  const copied = await uploadPng(request, projectId, 'copied.png');
  const presetLayer = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'S' },
      })
    ).json()
  ).data.id as string;
  const layer = (
    await (
      await request.post(`/api/compose-scenes/${presetLayer}/layers`, {
        data: { name: 'Badge', kind: 'frame', config: {} },
      })
    ).json()
  ).data.id as string;
  await request.post(`/api/projects/${projectId}/presets`, {
    data: { name: 'Badge', rootKind: 'compose_layer', rootId: layer },
  });

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await newTheme(page, 'Cozy');

  // ── Files: the edited theme's section shows even while empty ──
  await page.locator('.vs-tab-images').click();
  const themeFiles = page.locator('.vs-theme-section');
  const projectFiles = page.locator('.vs-project-section');
  await expect(themeFiles).toHaveCount(1);
  await expect(themeFiles).not.toContainText('moved.png');

  await drop(themeFiles, DND_ASSET, moved);
  await expect(themeFiles).toContainText('moved.png');
  await expect(projectFiles).not.toContainText('moved.png');

  // Ctrl-drop: a copy goes to the theme, the original stays.
  await drop(themeFiles, DND_ASSET, copied, true);
  await expect(themeFiles).toContainText('copied.png');
  await expect(projectFiles).toContainText('copied.png');
  await expect
    .poll(async () => (await assets(request, projectId)).length)
    .toBe(3);

  // Back to the project and into the theme again.
  await drop(projectFiles, DND_ASSET, moved);
  await expect(projectFiles).toContainText('moved.png');
  await expect(themeFiles).not.toContainText('moved.png');
  await drop(themeFiles, DND_ASSET, moved);
  await expect(themeFiles).toContainText('moved.png');

  // The context menu: out to the project and back in.
  await themeFiles.getByText('moved.png').click({ button: 'right' });
  await page.getByText('Move to', { exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Project', exact: true }).click();
  await expect(projectFiles).toContainText('moved.png');
  await projectFiles.getByText('moved.png').click({ button: 'right' });
  await page.getByText('Move to', { exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Cozy', exact: true }).click();
  await expect(themeFiles).toContainText('moved.png');

  // Folding the theme's section away and back.
  const toggle = themeFiles.locator('.vs-section-toggle');
  await toggle.click();
  await expect(themeFiles).not.toContainText('moved.png');
  await expect(toggle).toContainText('(2)');
  await toggle.click();
  await expect(themeFiles).toContainText('moved.png');

  // ── Presets: moving takes the project preset away ──
  await page.locator('.vs-tab-presets').click();
  const projectCard = page.locator('.vs-preset-card', { hasText: 'Badge' });
  await expect(projectCard).toHaveCount(1);
  const presetId = (await presets(request, projectId))[0]!.id;
  await drop(
    page.locator('.vs-theme-section'),
    DND_PRESET,
    JSON.stringify({ kind: 'project', id: presetId })
  );
  await expect(
    page.locator('.vs-theme-preset-card', { hasText: 'Badge' })
  ).toHaveCount(1);
  await expect
    .poll(async () => (await presets(request, projectId)).length)
    .toBe(0);

  // ── Delete the theme, keeping what it owns ──
  await page.locator('.vs-theme-delete').click();
  await page.locator('.vs-dialog-choice-keep').click();
  await expect(
    page.locator('.vs-looks-theme', { hasText: 'Cozy' })
  ).toHaveCount(0);
  await expect
    .poll(async () => (await assets(request, projectId)).length)
    .toBe(3);
  await expect
    .poll(async () => (await presets(request, projectId)).map((p) => p.name))
    .toEqual(['Badge']);
  await page.locator('.vs-tab-images').click();
  await expect(page.locator('.vs-theme-section')).toHaveCount(0);

  // ── A second theme, deleted together with its copy ──
  await newTheme(page, 'Gone');
  await page.locator('.vs-tab-images').click();
  await drop(page.locator('.vs-theme-section'), DND_ASSET, moved, true);
  await expect
    .poll(async () => (await assets(request, projectId)).length)
    .toBe(4);
  await page.locator('.vs-theme-delete').click();
  await page.locator('.vs-dialog-choice-delete').click();
  await expect
    .poll(async () => (await assets(request, projectId)).length)
    .toBe(3);
  expect((await assets(request, projectId)).map((a) => a.id)).toContain(moved);
});
