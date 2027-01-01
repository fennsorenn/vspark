/**
 * Plugin-system phase 3, editor side: the Accounts window shows a block per
 * provider of an active plugin of our server; app fields, rename, default and
 * delete are mesh writes; Connect opens the server's OAuth start page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginDoc } from '@vspark/shared/types';
import { renderWithProviders, userEvent, waitFor } from './helpers/render';
import { testPeer, hold } from './helpers/mesh';
import { DialogProvider } from '../src/components/DialogProvider';
import { useWindowsStore } from '../src/store/windowsStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';
const sent: unknown[] = [];
vi.mock('../src/mesh/pluginCommands', () => ({
  sendPluginCommand: vi.fn(async (cmd: unknown) => {
    sent.push(cmd);
    return { ok: true };
  }),
}));
const { PluginAccountsSection, pluginAuthStartUrl } = await import('../src/components/editor/PluginAccountsSection');

const P = 'proj-acc';
const v = (n: number) => ({ v: { t: n, c: 0, n: 'seed' } });
const col = (rtype: string) => typedCollection<Record<string, unknown>>(testPeer(), rtype);

const pluginDoc = (over: Partial<PluginDoc> = {}): PluginDoc =>
  ({
    id: 'test-server:demo',
    name: { en: 'Demo' },
    pluginId: 'demo',
    server: 'test-server',
    version: '1.0.0',
    status: 'active',
    locales: {},
    help: {},
    providers: [
      {
        id: 'demo:svc',
        label: 'account.provider',
        appFields: [{ path: 'clientId', label: 'account.clientId' }],
        redirectUri: 'http://127.0.0.1:3001/api/plugin-auth/callback',
      },
    ],
    ...over,
  }) as PluginDoc;

const account = (id: string, isDefault: boolean, n: number) =>
  loadDoc(col('plugin_account'), { id, projectId: P, provider: 'demo:svc', label: `acc ${id}`, identity: {}, isDefault }, v(n));

const render = () =>
  renderWithProviders(
    <DialogProvider>
      <PluginAccountsSection projectId={P} />
    </DialogProvider>
  );

beforeEach(() => {
  hold('project', P);
  loadDoc(col('plugin'), pluginDoc() as never, v(1));
});
afterEach(() => vi.restoreAllMocks());

describe('plugin accounts section', () => {
  it('shows only providers of active plugins of our own server', () => {
    loadDoc(col('plugin'), pluginDoc({ id: 'peer:other', server: 'peer', pluginId: 'other' }) as never, v(2));
    loadDoc(col('plugin'), pluginDoc({ id: 'test-server:off', pluginId: 'off', status: 'failed' }) as never, v(3));
    const { container } = render();
    expect(container.querySelectorAll('.vs-plugin-accounts')).toHaveLength(1);
    expect(container.querySelector('.vs-plugin-accounts-demo-svc')).not.toBeNull();
    expect(container.textContent).toContain('http://127.0.0.1:3001/api/plugin-auth/callback');
  });

  it('Connect needs the app fields; entering them writes the plugin_app document', async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { container } = render();
    const connect = container.querySelector('.vs-plugin-account-connect') as HTMLButtonElement;
    expect(connect.disabled).toBe(true);
    const input = container.querySelector('.vs-plugin-app-field-clientId') as HTMLInputElement;
    await user.type(input, 'client-1{Enter}');
    await waitFor(() =>
      expect(col('plugin_app').get(`${P}:demo:svc`)).toMatchObject({ fields: { clientId: 'client-1' } })
    );
    await waitFor(() => expect(connect.disabled).toBe(false));
    await user.click(connect);
    expect(open.mock.calls[0]![0]).toBe(pluginAuthStartUrl('demo:svc', P));
  });

  it('lists accounts with status; rename, default and delete are mesh writes', async () => {
    account('a1', true, 2);
    account('a2', false, 3);
    loadDoc(col('server_status'), { id: 'plugin_account:a2', kind: 'plugin_account', key: 'a2', status: 'needs_reauth', message: 'expired' }, v(4));
    const user = userEvent.setup();
    vi.spyOn(window, 'open').mockReturnValue(null);
    const { container } = render();
    const rows = container.querySelectorAll('.vs-plugin-account-row');
    expect(rows).toHaveLength(2);
    expect(rows[1]!.textContent).toContain('expired');
    expect(rows[1]!.querySelector('.vs-plugin-account-reconnect')).not.toBeNull();

    await user.click(rows[1]!.querySelector('.vs-plugin-account-default')!);
    await waitFor(() => expect(col('plugin_account').get('a2')).toMatchObject({ isDefault: true }));

    const label = rows[0]!.querySelector('.vs-plugin-account-label') as HTMLInputElement;
    await user.clear(label);
    await user.type(label, 'Main{Enter}');
    await waitFor(() => expect(col('plugin_account').get('a1')).toMatchObject({ label: 'Main' }));

    await user.click(rows[0]!.querySelector('.vs-plugin-account-remove')!);
    // The row's × is also named "Remove" now: confirm in the dialog itself.
    await user.click(document.querySelector('.vs-dialog-confirm')!);
    await waitFor(() => expect(col('plugin_account').get('a1')).toBeUndefined());
  });

  it('builds the OAuth start URL (reconnect carries the account id)', () => {
    expect(pluginAuthStartUrl('demo:svc', 'p1', 'a1')).toBe('/api/plugin-auth/start?provider=demo%3Asvc&projectId=p1&accountId=a1');
  });
});

describe('secret app fields', () => {
  it('sends the secret as a command, never shows it, and counts it for Connect', async () => {
    loadDoc(col('plugin'), pluginDoc({
        providers: [
          {
            id: 'demo:svc',
            label: 'account.provider',
            appFields: [
              { path: 'clientId', label: 'id' },
              { path: 'clientSecret', label: 'secret', secret: true },
            ],
            redirectUri: 'http://127.0.0.1:3001/api/plugin-auth/callback',
          },
        ],
      }) as never, v(5));
    loadDoc(col('plugin_app'), { id: `${P}:demo:svc`, projectId: P, provider: 'demo:svc', fields: { clientId: 'c' }, hasSecret: {} }, v(6));
    sent.length = 0;
    const user = userEvent.setup();
    const { container } = render();
    const connect = container.querySelector('.vs-plugin-account-connect') as HTMLButtonElement;
    expect(connect.disabled).toBe(true);
    const input = container.querySelector('.vs-plugin-app-secret-clientSecret') as HTMLInputElement;
    expect(input.type).toBe('password');
    await user.type(input, 's3cr3t{Enter}');
    await waitFor(() =>
      expect(sent).toEqual([{ action: 'set_app_secret', projectId: P, provider: 'demo:svc', field: 'clientSecret', value: 's3cr3t' }])
    );
    await waitFor(() => expect(input.value).toBe(''));
    // The server answers with the flag only.
    loadDoc(col('plugin_app'), { id: `${P}:demo:svc`, projectId: P, provider: 'demo:svc', fields: { clientId: 'c' }, hasSecret: { clientSecret: true } }, v(7));
    await waitFor(() => expect(connect.disabled).toBe(false));
    expect(container.textContent).not.toContain('s3cr3t');
    expect(container.querySelector('.vs-plugin-app-secret-clear')).not.toBeNull();
  });
});

describe('api_key providers', () => {
  const keyed = () =>
    pluginDoc({
      providers: [
        {
          id: 'demo:keyed',
          label: 'account.keyed',
          kind: 'api_key',
          appFields: [],
          accountFields: [
            { path: 'baseUrl', label: 'account.baseUrl', placeholder: 'https://api.example.test' },
            { path: 'apiKey', label: 'account.apiKey', secret: true, required: true },
          ],
          redirectUri: 'http://127.0.0.1:3001/api/plugin-auth/callback',
        },
      ],
    });
  beforeEach(() => {
    sent.length = 0;
    loadDoc(col('plugin'), keyed() as never, v(5));
  });

  it('adds an account through save_api_key_account; no sign-in, no redirect URI', async () => {
    const user = userEvent.setup();
    const { container } = render();
    expect(container.querySelector('.vs-plugin-account-connect')).toBeNull();
    expect(container.textContent).not.toContain('plugin-auth/callback');
    await user.click(container.querySelector('.vs-plugin-apikey-new')!);
    const url = container.querySelector('.vs-plugin-apikey-field-baseUrl') as HTMLInputElement;
    const key = container.querySelector('.vs-plugin-apikey-field-apiKey') as HTMLInputElement;
    expect(url.placeholder).toBe('https://api.example.test');
    expect(key.type).toBe('password');
    await user.type(url, 'https://x.test');
    await user.type(key, 'sk-1');
    await user.type(container.querySelector('.vs-plugin-apikey-label') as HTMLInputElement, 'Mine');
    await user.click(container.querySelector('.vs-plugin-apikey-save')!);
    await waitFor(() =>
      expect(sent).toContainEqual({
        action: 'save_api_key_account',
        projectId: P,
        provider: 'demo:keyed',
        label: 'Mine',
        values: { baseUrl: 'https://x.test', apiKey: 'sk-1' },
      })
    );
    await waitFor(() => expect(container.querySelector('.vs-plugin-apikey-form')).toBeNull());
  });

  it('lists accounts with their non-secret values; Edit keeps an empty secret; Check re-runs the check', async () => {
    const user = userEvent.setup();
    loadDoc(col('plugin_account'), {
        id: 'k1',
        projectId: P,
        provider: 'demo:keyed',
        label: 'Keyed',
        identity: { fields: { baseUrl: 'https://x.test' }, hasSecret: { apiKey: true } },
        isDefault: true,
      }, v(6));
    const { container } = render();
    expect(container.textContent).toContain('https://x.test');
    expect(container.textContent).not.toContain('sk-');
    await user.click(container.querySelector('.vs-plugin-apikey-check')!);
    expect(sent).toContainEqual({ action: 'check_api_key_account', accountId: 'k1' });
    await user.click(container.querySelector('.vs-plugin-apikey-edit')!);
    const url = container.querySelector('.vs-plugin-apikey-field-baseUrl') as HTMLInputElement;
    expect(url.value).toBe('https://x.test');
    expect((container.querySelector('.vs-plugin-apikey-field-apiKey') as HTMLInputElement).value).toBe('');
    await user.click(container.querySelector('.vs-plugin-apikey-save')!);
    await waitFor(() =>
      expect(sent).toContainEqual({
        action: 'save_api_key_account',
        projectId: P,
        provider: 'demo:keyed',
        accountId: 'k1',
        label: 'Keyed',
        values: { baseUrl: 'https://x.test' },
      })
    );
  });

  it('shows a refused save as an error naming the field', async () => {
    const { sendPluginCommand } = await import('../src/mesh/pluginCommands');
    vi.mocked(sendPluginCommand).mockResolvedValueOnce({ ok: false, error: 'missing_field:apiKey' });
    const user = userEvent.setup();
    const { container } = render();
    await user.click(container.querySelector('.vs-plugin-apikey-new')!);
    await user.click(container.querySelector('.vs-plugin-apikey-save')!);
    await waitFor(() => expect(container.querySelector('.vs-plugin-apikey-form')!.textContent).toMatch(/account\.apiKey|apiKey/));
  });
});

describe('account picker and setup link', () => {
  it('without accounts, shows a link that opens the Accounts window at the provider', async () => {
    const { PluginAccountSelect } = await import('../src/components/editor/accounts/PluginAccountPicker');
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <PluginAccountSelect className="pick" provider="demo:none" projectId={P} value="" onChange={() => {}} />
    );
    expect(container.querySelector('select')).toBeNull();
    await user.click(container.querySelector('.vs-account-setup-link')!);
    expect(useWindowsStore.getState()).toMatchObject({ settingsOpen: true, settingsTab: 'accounts', accountsFocus: 'demo:none' });
    useWindowsStore.getState().closeSettings();
    expect(useWindowsStore.getState().accountsFocus).toBeNull();
  });

  it('with accounts, lists them after the default entry', async () => {
    account('a9', true, 9);
    const { PluginAccountSelect } = await import('../src/components/editor/accounts/PluginAccountPicker');
    const { container } = renderWithProviders(
      <PluginAccountSelect className="pick" provider="demo:svc" projectId={P} value="" onChange={() => {}} />
    );
    const opts = [...container.querySelectorAll('option')].map((o) => o.value);
    expect(opts).toEqual(['', 'a9']);
  });
});
