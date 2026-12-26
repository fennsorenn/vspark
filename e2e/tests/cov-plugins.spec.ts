import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec: plugin UI, against the "hello" fixture plugin the
 * e2e stack loads from a dev folder (fixtures/pluginFixture.ts).
 *
 * Targeted `vs-` handles:
 *   vs-topbar-settings, vs-settings-tab-*, vs-settings-close, vs-plugins-tab-*, vs-plugin-details, vs-plugins-refresh,
 *   vs-plugins-registries-toggle, vs-plugins-registry-url,
 *   vs-plugins-registry-add, vs-plugins-registry-trusted,
 *   vs-plugins-registry-remove, vs-plugins-registry-reset,
 *   vs-plugin-app-field, vs-plugin-account-connect, vs-plugin-account-setup,
 *   vs-action-schema-field, vs-action-drawer-mode-steps, vs-action-card-steps-*, vs-action-drawer-tab-*,
 *   vs-action-drawer-search, vs-plugin-apikey-new / -form / -label / -field-* /
 *   -save / -cancel / -edit / -check, vs-plugin-field-status, vs-records-*,
 *   vs-plugin-field-button.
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
  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-plugins').click();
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
  await page.locator('.vs-dialog-confirm').click();
  await expect(win.locator('.vs-plugins-registry')).toHaveCount(1);
  await win.locator('.vs-plugins-registry-reset').click();
  await page.locator('.vs-dialog-confirm').click();
  await expect(win.locator('.vs-plugins-registry').first()).toContainText('raw.githubusercontent.com');
  await page.locator('.vs-settings-close').click();
  await expect(page.locator('.vs-settings-window')).toHaveCount(0);
});

test('a plugin provider in the Accounts window; plugin step in the action drawer and editor', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-accounts').click();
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

  // Field controls (SDK 0.2.3): the status circle runs the plugin's
  // "download" and turns into a check; the button runs its command with the
  // step's values.
  const step = page.locator('.vs-action-editor .vs-action-step-0');
  await step.locator('.vs-plugin-field-status-missing').click();
  await expect(step.locator('.vs-plugin-field-status-ready')).toBeVisible();
  await step.locator('.vs-plugin-field-button-hello_echo').click();
  await expect
    .poll(async () => {
      const runs = (await (await request.get('/api/plugin/hello/runs')).json()) as { command: string; values?: { name?: string }; projectId?: string }[];
      return runs.find((r) => r.command === 'hello_echo');
    })
    .toMatchObject({ values: { name: 'Ada' }, projectId });

  // A records field (SDK 0.2.4): add an entry, name it; its own button runs
  // the command with the entry's values on top of the step's.
  await step.locator('.vs-records-add').click();
  const friend = step.locator('.vs-records-entry').first();
  await friend.locator('.vs-action-schema-field-name').fill('Bob');
  await friend.locator('.vs-action-schema-field-name').press('Enter');
  await expect
    .poll(async () => {
      const res = await request.get(`/api/projects/${projectId}/actions`);
      return (await res.json()).data.find((a: { settings: any }) => a.settings?.steps?.['0']?.type === 'hello_greet')?.settings.steps['0'].friends;
    })
    .toEqual([{ name: 'Bob' }]);
  await friend.locator('.vs-plugin-field-button-hello_echo').click();
  await expect
    .poll(async () => {
      const runs = (await (await request.get('/api/plugin/hello/runs')).json()) as { command: string; values?: { name?: string } }[];
      return runs.filter((r) => r.command === 'hello_echo').map((r) => r.values?.name);
    })
    .toEqual(['Ada', 'Bob']);
  await friend.locator('.vs-records-remove').click();
  await expect
    .poll(async () => {
      const res = await request.get(`/api/projects/${projectId}/actions`);
      return (await res.json()).data.find((a: { settings: any }) => a.settings?.steps?.['0']?.type === 'hello_greet')?.settings.steps['0'].friends;
    })
    .toEqual([]);
});

test('an api_key plugin provider: add, edit and check an account in the Accounts window', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-accounts').click();
  const block = page.locator('.vs-plugin-accounts-hello-key');
  await expect(block).toBeVisible();
  await block.locator('.vs-plugin-apikey-new').click();
  const form = block.locator('.vs-plugin-apikey-form');
  await form.locator('.vs-plugin-apikey-cancel').click();
  await expect(form).toHaveCount(0);
  await block.locator('.vs-plugin-apikey-new').click();
  await form.locator('.vs-plugin-apikey-label').fill('My server');
  await form.locator('.vs-plugin-apikey-field-baseUrl').fill('http://127.0.0.1:9/v1');
  await form.locator('.vs-plugin-apikey-field-apiKey').fill('sk-e2e');
  await form.locator('.vs-plugin-apikey-save').click();
  const row = block.locator('.vs-plugin-account-row');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.vs-plugin-account-label')).toHaveValue('My server');
  await expect(row).toContainText('Connected');
  // The secret is never sent back to the tab: editing shows it as kept.
  await row.locator('.vs-plugin-apikey-edit').click();
  await expect(form.locator('.vs-plugin-apikey-field-apiKey')).toHaveValue('');
  await expect(form.locator('.vs-plugin-apikey-field-baseUrl')).toHaveValue('http://127.0.0.1:9/v1');
  await form.locator('.vs-plugin-apikey-field-baseUrl').fill('http://127.0.0.1:9/v2');
  await form.locator('.vs-plugin-apikey-save').click();
  await expect(form).toHaveCount(0);
  await row.locator('.vs-plugin-apikey-check').click();
  await expect(row).toContainText('Connected');
});
