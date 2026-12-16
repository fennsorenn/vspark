/**
 * vs-looks-from-elements / vs-theme-from-* / vs-preset-add-to-theme /
 * vs-theme-preset-* / vs-theme-version / vs-theme-export /
 * vs-looks-import-* — theme files (themes plan, phase 6): make a theme from a
 * customized frame, give it a preset, export it, read it into another
 * project (a new theme, its preset with it), and read it again (an update in
 * place, not a second theme). Themes are mesh documents with no REST route,
 * so they are checked in the UI; layers are read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

type Layer = { id: string; name: string; config: Record<string, unknown> };

async function layers(request: APIRequestContext, sceneId: string) {
  const res = await request.get(`/api/compose-scenes/${sceneId}/layers`);
  return ((await res.json()).data ?? []) as Layer[];
}

async function composeScene(request: APIRequestContext, projectId: string) {
  return (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'ThemeScene' },
      })
    ).json()
  ).data.id as string;
}

async function openLooks(page: Page, projectId: string) {
  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.locator('.vs-tab-looks').click();
}

test('cov-theme-files: from elements, presets, export, import, update', async ({
  page,
  request,
}, testInfo) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = await composeScene(request, projectId);
  const custom = (
    await (
      await request.post(`/api/compose-scenes/${sceneId}/layers`, {
        data: {
          name: 'RedFrame',
          kind: 'frame',
          config: {
            look: { id: null, vars: {} },
            template: '',
            css: ':scope { border: 3px solid red; }',
          },
        },
      })
    ).json()
  ).data.id as string;
  // On the usual look, nothing of its own: not customized.
  await request.post(`/api/compose-scenes/${sceneId}/layers`, {
    data: {
      name: 'PlainFrame',
      kind: 'frame',
      config: { look: { id: 'builtin:frame.solid', vars: {} } },
    },
  });

  await openLooks(page, projectId);

  // ── A theme from the customized elements ──
  await page.locator('.vs-looks-from-elements').click();
  const picks = page.locator('.vs-theme-from-pick');
  await expect(picks).toHaveCount(1);
  const group = page.locator('.vs-theme-from-group-code');
  await group.click();
  await expect(picks.first()).not.toBeChecked();
  await expect(page.locator('.vs-theme-from-create')).toBeDisabled();
  await picks.first().click();
  await expect(group).toBeChecked();
  await picks.first().click();
  await expect(picks.first()).not.toBeChecked();
  await group.click();
  await expect(picks.first()).toBeChecked();
  await page.locator('.vs-theme-from-cancel').click();
  await expect(picks).toHaveCount(0);

  await page.locator('.vs-looks-from-elements').click();
  await page.locator('.vs-theme-from-name').fill('From Els');
  await page.locator('.vs-theme-from-create').click();
  await expect(page.locator('.vs-theme-name')).toHaveValue('From Els');
  await expect
    .poll(async () => {
      const l = (await layers(request, sceneId)).find((x) => x.id === custom);
      const id = (l?.config.look as { id: string | null } | undefined)?.id;
      return typeof id === 'string' && !id.startsWith('builtin:');
    })
    .toBe(true);
  await expect(
    page.locator('.vs-looks-look', { hasText: 'RedFrame' })
  ).toHaveCount(1);

  // ── A preset carried by the theme ──
  await request.post(`/api/projects/${projectId}/presets`, {
    data: { name: 'Badge', rootKind: 'compose_layer', rootId: custom },
  });
  await page.reload();
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page.locator('.vs-tab-presets').click();
  await page.locator('.vs-preset-add-to-theme').first().click();
  const themePreset = page.locator('.vs-theme-preset-use');
  await expect(themePreset).toHaveCount(1);
  const before = (await layers(request, sceneId)).length;
  await themePreset.click();
  await expect
    .poll(async () => (await layers(request, sceneId)).length)
    .toBeGreaterThan(before);

  // ── Export, version 2 ──
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-theme', { hasText: 'From Els' }).click();
  const version = page.locator('.vs-theme-version');
  await version.fill('2');
  await version.press('Enter');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.vs-theme-export').click(),
  ]);
  expect(download.suggestedFilename()).toBe('From Els.vstheme');
  const file = testInfo.outputPath('theme.vstheme');
  await download.saveAs(file);

  // ── Into another project: a new theme, with its look and preset ──
  const other = await seedProjectScene(request);
  const otherScene = await composeScene(request, other.projectId);
  await openLooks(page, other.projectId);
  await expect(page.locator('.vs-looks-theme-row')).toHaveCount(0);
  await page.locator('.vs-looks-import-file').setInputFiles(file);
  await expect(page.locator('.vs-theme-name')).toHaveValue('From Els');
  await expect(page.locator('.vs-theme-version')).toHaveValue('2');
  await expect(page.locator('.vs-looks-theme-row')).toHaveCount(1);
  await expect(
    page.locator('.vs-looks-look', { hasText: 'RedFrame' })
  ).toHaveCount(1);
  await page.locator('.vs-tab-presets').click();
  await expect(page.locator('.vs-theme-preset-use')).toHaveCount(1);
  expect((await layers(request, otherScene)).length).toBe(0);

  // ── The same file again: an update in place, after confirming ──
  await page.locator('.vs-tab-looks').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.vs-looks-import-theme').click(),
  ]);
  await chooser.setFiles(file);
  await page.locator('.vs-dialog-confirm').click();
  await expect(page.locator('.vs-theme-name')).toHaveValue('From Els');
  await expect(page.locator('.vs-looks-theme-row')).toHaveCount(1);
  await expect(
    page.locator('.vs-looks-look', { hasText: 'RedFrame' })
  ).toHaveCount(1);

  // ── Removing the theme's preset ──
  await page.locator('.vs-tab-presets').click();
  await page.locator('.vs-theme-preset-remove').click();
  await expect(page.locator('.vs-theme-preset-use')).toHaveCount(0);
});
