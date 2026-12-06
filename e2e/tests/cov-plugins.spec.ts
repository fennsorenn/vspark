import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec: plugin UI, against the "hello" fixture plugin the
 * e2e stack loads from a dev folder (fixtures/pluginFixture.ts).
 *
 * Targeted `vs-` handles:
 *   vs-topbar-plugins, vs-plugins-tab-*, vs-plugin-details, vs-plugins-refresh,
 *   vs-plugins-registries-toggle, vs-plugins-registry-url,
 *   vs-plugins-registry-add, vs-plugins-registry-trusted,
 *   vs-plugins-registry-remove, vs-plugins-registry-reset, vs-plugins-close,
 *   vs-plugin-app-field, vs-plugin-account-connect, vs-plugin-account-setup,
 *   vs-action-schema-field, vs-action-drawer-mode-steps, vs-action-card-steps-*, vs-action-drawer-tab-*,
 *   vs-action-drawer-search.
 *
 * Installing from a registry needs an https registry and is covered by the
 * backend tests (plugins.manager.test.ts); accounts are created only by a
 * completed OAuth flow, covered by plugins.accounts.test.ts.
 */

test('Plugins window lists the running dev plugin and edits registries', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  const plugins = await (await request.get('/api/plugins')).json();
  expect(plugins.data).toEqual([expect.objectContaining({ id: 'hello', status: 'active', source: 'dev' })]);

  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-topbar-plugins').click();
  const win = page.locator('.vs-plugins-window');
  await expect(win.locator('.vs-plugin-row-hello')).toContainText('Running');
  await win.locator('.vs-plugin-row-hello .vs-plugin-details').click();
  await expect(win.locator('.vs-plugin-detail')).toContainText('1 nodes, 1 triggers, 1 steps, 1 ready-made actions');
  await win.locator('.vs-plugins-tab-browse').click();
  await win.locator('.vs-plugins-tab-installed').click();
  await win.locator('.vs-plugins-refresh').click();

  await win.locator('.vs-plugins-registries-toggle').click();
  await expect(win.locator('.vs-plugins-registry')).toHaveCount(1);
  await win.locator('.vs-plugins-registry-url').fill('https://127.0.0.1:9/other.json');
  await win.locator('.vs-plugins-registry-add').click();
  await expect(win.locator('.vs-plugins-registry')).toHaveCount(2);
  await win.locator('.vs-plugins-registry-trusted').first().click();
  await page.locator('.vs-dialog-confirm').click();
  await expect(win.locator('.vs-plugins-registry-trusted').first()).toBeChecked();
  await win.locator('.vs-plugins-registry-remove').last().click();
  await expect(win.locator('.vs-plugins-registry')).toHaveCount(1);
  await win.locator('.vs-plugins-registry-reset').click();
  await expect(win.locator('.vs-plugins-registry').first()).toContainText('raw.githubusercontent.com');
  await win.locator('.vs-plugins-close').click();
  await expect(win).toHaveCount(0);
});

test('a plugin provider in the Accounts window; plugin step in the action drawer and editor', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-topbar-accounts').click();
  const block = page.locator('.vs-plugin-accounts-hello-svc');
  await expect(block).toBeVisible();
  await expect(block.locator('.vs-plugin-account-connect')).toBeDisabled();
  const field = block.locator('.vs-plugin-app-field-clientId');
  await field.fill('client-e2e');
  await field.press('Enter');
  await expect(block.locator('.vs-plugin-account-connect')).toBeEnabled();
  await expect(block).toContainText('/api/plugin-auth/callback');
  await page.keyboard.press('Escape');

  // The plugin's step type, in its own tab of the action drawer, with its
  // declared form (plugin API 2).
  await page.locator('.vs-tab-actions').click();
  await page.locator('.vs-action-drawer-mode-steps').click();
  await page.locator('.vs-action-drawer-tab-plugin-hello').click();
  await page.locator('.vs-action-drawer-tab-all').click();
  await page.locator('.vs-action-drawer-search').fill('greet');
  await page.locator('.vs-action-card-steps-hello_greet .vs-action-card-new').click();
  await page.locator('.vs-action-drawer-search').fill('');
  const name = page.locator('.vs-action-editor .vs-action-step-0 .vs-action-schema-field-name');
  await name.fill('Ada');
  await name.press('Enter');
  await expect
    .poll(async () => {
      const res = await request.get(`/api/projects/${projectId}/actions`);
      return (await res.json()).data.find((a: { settings: any }) => a.settings?.steps?.['0']?.type === 'hello_greet')?.settings.steps['0'].name;
    })
    .toBe('Ada');
});
