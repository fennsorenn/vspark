import { test, expect } from '../fixtures/controlCoverage';
import { seedMediaBehavior, seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec (UX B3): the editor top bar and Settings › General.
 *   - TopBar.tsx: vs-topbar-project-name, vs-topbar-project-name-input,
 *     vs-topbar-help, vs-topbar-help-screen / -start / -keyboard / -undo /
 *     -all, vs-topbar-media-newtab
 *   - SettingsWindow.tsx / GeneralPanel.tsx: vs-settings-tab-general,
 *     vs-settings-language
 *
 * The rename is asserted by REST read-back; the server status by its text
 * (the e2e stack has a live mesh link).
 */

async function waitForEditor(page: import('@playwright/test').Page) {
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
}

test('project name renames the project in place', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request, {
    projectName: 'Before rename',
  });
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  await expect(page.getByText('Server online', { exact: true })).toBeVisible();

  const name = page.locator('.vs-topbar-project-name');
  await expect(name).toContainText('Before rename');
  await name.click();
  const input = page.locator('.vs-topbar-project-name-input');
  await input.fill('After rename');
  await input.press('Enter');
  await expect(name).toContainText('After rename');
  await expect
    .poll(async () => {
      const all = (await (await request.get('/api/projects')).json()).data as {
        id: string;
        name: string;
      }[];
      return all.find((p) => p.id === projectId)?.name;
    })
    .toBe('After rename');

  // Escape leaves it as it was.
  await name.click();
  await input.fill('Not kept');
  await input.press('Escape');
  await expect(name).toContainText('After rename');
});

test('help menu opens each help target', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  const win = page.locator('.vs-help-window');
  for (const entry of ['screen', 'start', 'keyboard', 'undo']) {
    await page.locator('.vs-topbar-help').click();
    await page.locator(`.vs-topbar-help-${entry}`).click();
    await expect(win).toBeVisible();
    await win.locator('.vs-help-close').click();
    await expect(win).toBeHidden();
  }

  await page.locator('.vs-topbar-help').click();
  const popup = page.waitForEvent('popup');
  await page.locator('.vs-topbar-help-all').click();
  const docs = await popup;
  await expect(docs).toHaveURL(/\/docs/);
  await docs.close();
});

test('media new-tab half opens the media page', async ({ page, request }) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  // Media only shows while the project has a lip sync or tracking behavior.
  await seedMediaBehavior(request, sceneId);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  const popup = page.waitForEvent('popup');
  await page.locator('.vs-topbar-media-newtab').click();
  const media = await popup;
  await expect(media).toHaveURL(new RegExp(`/media-input/${projectId}`));
  await media.close();
});

test('Settings › General switches the language', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-general').click();
  const select = page.locator('.vs-settings-language');
  await select.selectOption('de');
  await expect(page.locator('.vs-settings-tab-general')).toHaveText(
    'Allgemein'
  );
  await select.selectOption('en');
  await expect(page.locator('.vs-settings-tab-general')).toHaveText('General');
});
