import { parentOf } from '@fennsorenn/mesh';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestApp } from './helpers/testApp.js';
import { buildFixturePlugin } from './helpers/plugins.js';
import { getDb } from '../src/db/index.js';
import { getMeshCollection, getMeshPeer } from '../src/mesh/index.js';
import { PluginHost, setPluginHost } from '../src/plugins/loader.js';
import { createAccountsApi, ReauthRequired } from '../src/plugins/accounts/store.js';
import { guardPluginAccount, guardPluginApp } from '../src/plugins/accounts/guards.js';
import { oauthRedirectUri, pkcePair } from '../src/plugins/accounts/oauth.js';
import { pluginCollection, publishPlugins } from '../src/mesh/plugins.js';
import { statusCollection } from '../src/mesh/status.js';
import { putDoc, asDoc } from './helpers/mesh.js';

/**
 * Plugin-system phase 3: provider accounts. The fixture plugin "hello"
 * defines provider `hello:svc` (token endpoint https://example.test/token);
 * fetch is stubbed for the provider's endpoints only.
 */

let app: Express;
let host: PluginHost;
let projectId: string;
const realFetch = globalThis.fetch;
let tokenResponses: Array<{ status: number; body?: unknown }>;
let tokenRequests: URLSearchParams[];

const accounts = () => getMeshCollection('plugin_account')!;
const status = (id: string) =>
  statusCollection()!.get(`plugin_account:${id}`) as { status?: string } | undefined;

beforeEach(async () => {
  process.env.VSPARK_PLUGINS_DIR = mkdtempSync(join(tmpdir(), 'vspark-plugins-'));
  ({ app } = await makeTestApp({ mesh: true }));
  host = new PluginHost('0.13.0');
  setPluginHost(host);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await host.load(await buildFixturePlugin('hello'), 'dev');
  projectId = (await request(app).post('/api/projects').send({ name: 'P' })).body.data.id;
  tokenResponses = [];
  tokenRequests = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url) === 'https://example.test/token') {
      tokenRequests.push(new URLSearchParams(String(init?.body)));
      const r = tokenResponses.shift() ?? { status: 500 };
      return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
    }
    return realFetch(url, init);
  }) as typeof fetch;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  await host.closeAll();
  setPluginHost(undefined);
  delete process.env.VSPARK_PLUGINS_DIR;
  vi.restoreAllMocks();
});

async function setClientId(clientId: string) {
  await putDoc(getMeshCollection('plugin_app')!, {
    id: `${projectId}:hello:svc`,
    projectId,
    provider: 'hello:svc',
    fields: { clientId, junk: 'dropped' },
  } as never).ack;
}

async function connect(accountId?: string): Promise<string> {
  const start = await request(app)
    .get('/api/plugin-auth/start')
    .query({ provider: 'hello:svc', projectId, ...(accountId ? { accountId } : {}) });
  expect(start.status).toBe(302);
  const url = new URL(start.headers.location);
  tokenResponses.push({ status: 200, body: { access_token: 'tok1', refresh_token: 'ref1', expires_in: 3600 } });
  const cb = await request(app).get('/api/plugin-auth/callback').query({ code: 'c0de', state: url.searchParams.get('state') });
  expect(cb.status).toBe(200);
  expect(cb.text).toContain('vspark-plugin-oauth');
  return /"accountId":"([^"]+)"/.exec(cb.text)![1]!;
}

describe('connecting an account', () => {
  it('needs the app client id, then runs PKCE and stores the account without its tokens', async () => {
    const early = await request(app).get('/api/plugin-auth/start').query({ provider: 'hello:svc', projectId });
    expect(early.status).toBe(400);
    expect(early.text).toContain('client id');

    await setClientId('client-123');
    expect(getMeshCollection('plugin_app')!.get(`${projectId}:hello:svc`)).toMatchObject({ fields: { clientId: 'client-123' } });

    const start = await request(app).get('/api/plugin-auth/start').query({ provider: 'hello:svc', projectId });
    const url = new URL(start.headers.location);
    expect(url.origin + url.pathname).toBe('https://example.test/authorize');
    expect(url.searchParams.get('client_id')).toBe('client-123');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(oauthRedirectUri());
    expect(oauthRedirectUri()).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/plugin-auth\/callback$/);

    tokenResponses.push({ status: 200, body: { access_token: 'tok1', refresh_token: 'ref1', expires_in: 3600 } });
    const cb = await request(app).get('/api/plugin-auth/callback').query({ code: 'c0de', state: url.searchParams.get('state') });
    expect(cb.status).toBe(200);
    expect(tokenRequests[0]!.get('code_verifier')).toBeTruthy();
    expect(tokenRequests[0]!.get('client_id')).toBe('client-123');

    const doc = accounts().all()[0] as Record<string, unknown>;
    expect(parentOf(doc)?.id).toBe(projectId);
    expect(doc).toMatchObject({ provider: 'hello:svc', label: 'user-tok1', isDefault: true, identity: { token: 'tok1' } });
    expect(JSON.stringify(doc)).not.toContain('ref1'); // tokens never in the document
    const row = getDb().prepare('SELECT credentials FROM plugin_accounts WHERE id = ?').get(doc.id as string) as { credentials: string };
    expect(JSON.parse(row.credentials)).toMatchObject({ accessToken: 'tok1', refreshToken: 'ref1' });
    expect(status(doc.id as string)?.status).toBe('connected');

    // A replayed state is refused.
    const again = await request(app).get('/api/plugin-auth/callback').query({ code: 'x', state: url.searchParams.get('state') });
    expect(again.status).toBe(400);
  });

  it('reconnects in place (stable id) and keeps one default per provider', async () => {
    await setClientId('c');
    const a = await connect();
    const b = await connect();
    expect(accounts().get(a)).toMatchObject({ isDefault: true });
    expect(accounts().get(b)).toMatchObject({ isDefault: false });
    expect(await connect(a)).toBe(a);
    await accounts().set(b, 'isDefault', true).ack;
    expect(accounts().get(a)).toMatchObject({ isDefault: false });
    const api = createAccountsApi('hello', () => {});
    expect(api.defaultFor(projectId, 'hello:svc')?.id).toBe(b);
    expect(api.list(projectId, 'hello:svc')).toHaveLength(2);
    // Another plugin cannot see these accounts.
    expect(createAccountsApi('other', () => {}).list(projectId, 'hello:svc')).toEqual([]);
  });
});

describe('tokens', () => {
  it('withToken refreshes an expired token, keeps the refresh token when none is rotated', async () => {
    await setClientId('c');
    const id = await connect();
    const api = createAccountsApi('hello', () => {});
    expect(await api.withToken(id, async (t) => t)).toBe('tok1');
    api.invalidate(id);
    tokenResponses.push({ status: 200, body: { access_token: 'tok2', expires_in: 3600 } });
    expect(await api.withToken(id, async (t) => t)).toBe('tok2');
    expect(tokenRequests.at(-1)!.get('refresh_token')).toBe('ref1');
    const row = getDb().prepare('SELECT credentials FROM plugin_accounts WHERE id = ?').get(id) as { credentials: string };
    expect(JSON.parse(row.credentials)).toMatchObject({ accessToken: 'tok2', refreshToken: 'ref1' });
  });

  it('a refused refresh marks the account needs_reauth', async () => {
    await setClientId('c');
    const id = await connect();
    const api = createAccountsApi('hello', () => {});
    api.invalidate(id);
    tokenResponses.push({ status: 400, body: { error: 'invalid_grant' } });
    await expect(api.withToken(id, async (t) => t)).rejects.toBeInstanceOf(ReauthRequired);
    expect(status(id)?.status).toBe('needs_reauth');
  });

  it('onChanged fires for the plugin when its accounts change', async () => {
    await setClientId('c');
    const seen: string[] = [];
    createAccountsApi('hello', () => {}).onChanged((p) => seen.push(p));
    const id = await connect();
    expect(seen).toContain(projectId);
    seen.length = 0;
    await accounts().remove(id).ack;
    await new Promise((r) => setImmediate(r));
    expect(seen).toContain(projectId);
    expect(getDb().prepare('SELECT 1 FROM plugin_accounts WHERE id = ?').get(id)).toBeUndefined();
  });
});

describe('provider info and guards', () => {
  it("the plugin's document lists its providers with the redirect URI", () => {
    publishPlugins(host.list());
    const doc = pluginCollection()!.get(`${getMeshPeer()!.id}:hello`)!;
    expect(doc.providers).toEqual([
      {
        id: 'hello:svc',
        label: 'account.provider',
        appFields: [{ path: 'clientId', label: 'account.clientId' }],
        redirectUri: oauthRedirectUri(),
      },
      {
        id: 'hello:key',
        label: 'account.keyProvider',
        kind: 'api_key',
        appFields: [],
        accountFields: [
          { path: 'baseUrl', label: 'account.baseUrl', required: true },
          { path: 'apiKey', label: 'account.apiKey', secret: true, required: true },
        ],
        redirectUri: oauthRedirectUri(),
      },
    ]);
  });

  it('tabs cannot change what the server established; app fields are limited to the declared ones', () => {
    const prev = { id: 'a', provider: 'x:y', identity: { u: 1 }, label: 'old' };
    const out = guardPluginAccount({ ...prev, provider: 'x:z', identity: {}, label: 'new' }, prev, true);
    expect(out).toMatchObject({ provider: 'x:y', identity: { u: 1 }, label: 'new' });
    expect(() => guardPluginAccount({ id: 'a', provider: 'bad' }, undefined, false)).toThrow();
    expect(guardPluginApp(asDoc('plugin_app', { id: 'p:x:y', projectId: 'p', provider: 'x:y', fields: { clientId: ' c ', other: 'o' } }), ['clientId']).fields).toEqual({ clientId: 'c' });
    expect(() => guardPluginApp(asDoc('plugin_app', { id: 'wrong', projectId: 'p', provider: 'x:y' }))).toThrow();
  });

  it('PKCE challenge is the S256 of the verifier', async () => {
    const { verifier, challenge } = pkcePair();
    const { createHash } = await import('node:crypto');
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);
  });
});

describe('secret app fields (stop-gap)', () => {
  const defineConfidential = () =>
    createAccountsApi('hello', () => {}).defineProvider({
      id: 'conf',
      label: 'account.provider',
      auth: {
        kind: 'oauth_pkce',
        authorizeUrl: 'https://example.test/authorize',
        tokenUrl: 'https://example.test/token',
        scopes: ['a'],
        appFields: [
          { path: 'clientId', control: 'text', label: 'id' },
          { path: 'clientSecret', control: 'text', label: 'secret', secret: true },
        ],
      },
      fetchIdentity: async (t) => ({ label: t.accessToken, identity: {} }),
    });

  it('stores the secret server-side; the document only says it is set', async () => {
    defineConfidential();
    const { setAppSecret, PROVIDERS } = await import('../src/plugins/accounts/store.js');
    expect(await setAppSecret(projectId, 'hello:conf', 'clientId', 'x')).toEqual({ ok: false, error: 'not_a_secret' });
    expect(await setAppSecret(projectId, 'nope:x', 'clientSecret', 'x')).toEqual({ ok: false, error: 'unknown_provider' });
    expect(await setAppSecret(projectId, 'hello:conf', 'clientSecret', 's3cr3t')).toEqual({ ok: true });
    const doc = getMeshCollection('plugin_app')!.get(`${projectId}:hello:conf`) as Record<string, unknown>;
    expect(doc.hasSecret).toEqual({ clientSecret: true });
    expect(JSON.stringify(doc)).not.toContain('s3cr3t');
    const row = getDb().prepare('SELECT secrets FROM plugin_apps WHERE id = ?').get(`${projectId}:hello:conf`) as { secrets: string };
    expect(JSON.parse(row.secrets)).toEqual({ clientSecret: 's3cr3t' });
    // A tab cannot smuggle the secret into fields nor fake the flag.
    expect(guardPluginApp(
      asDoc('plugin_app', { id: 'p:hello:conf', projectId: 'p', provider: 'hello:conf', fields: { clientId: 'a', clientSecret: 'leak' }, hasSecret: { clientId: true } }),
      ['clientId'],
      { hasSecret: {} },
      true
    )).toMatchObject({ fields: { clientId: 'a' }, hasSecret: {} });
    expect(await setAppSecret(projectId, 'hello:conf', 'clientSecret', '')).toEqual({ ok: true });
    expect((getMeshCollection('plugin_app')!.get(`${projectId}:hello:conf`) as Record<string, unknown>).hasSecret).toEqual({});
    PROVIDERS.delete('hello:conf');
  });

  it('the OAuth flow needs the secret and sends it to the token endpoint', async () => {
    defineConfidential();
    const { setAppSecret, PROVIDERS } = await import('../src/plugins/accounts/store.js');
    await putDoc(getMeshCollection('plugin_app')!, {
      id: `${projectId}:hello:conf`, projectId, provider: 'hello:conf', fields: { clientId: 'cid' },
    } as never).ack;
    const early = await request(app).get('/api/plugin-auth/start').query({ provider: 'hello:conf', projectId });
    expect(early.status).toBe(400);
    await setAppSecret(projectId, 'hello:conf', 'clientSecret', 's3cr3t');
    const start = await request(app).get('/api/plugin-auth/start').query({ provider: 'hello:conf', projectId });
    expect(start.status).toBe(302);
    tokenResponses.push({ status: 200, body: { access_token: 't', refresh_token: 'r', expires_in: 3600 } });
    const state = new URL(start.headers.location).searchParams.get('state');
    expect((await request(app).get('/api/plugin-auth/callback').query({ code: 'c', state })).status).toBe(200);
    expect(tokenRequests.at(-1)!.get('client_secret')).toBe('s3cr3t');
    PROVIDERS.delete('hello:conf');
  });
});

describe('api_key accounts', () => {
  let verifyCalls: Record<string, string>[];
  let verifyResult: () => Promise<{ label?: string } | void>;
  const api = () => createAccountsApi('hello', () => {});
  const defineKeyed = (withVerify = true) =>
    api().defineProvider({
      id: 'keyed',
      label: 'account.provider',
      auth: {
        kind: 'api_key',
        fields: [
          { path: 'baseUrl', control: 'text', label: 'url', placeholder: 'https://api.example.test' },
          { path: 'apiKey', control: 'text', label: 'key', secret: true },
          { path: 'org', control: 'text', label: 'org' },
        ],
      },
      ...(withVerify
        ? {
            verify: (values: Record<string, string>) => {
              verifyCalls.push(values);
              return verifyResult();
            },
          }
        : {}),
    });
  const save = async (cmd: Record<string, unknown>) => {
    const { saveApiKeyAccount } = await import('../src/plugins/accounts/apiKey.js');
    return saveApiKeyAccount({ projectId, provider: 'hello:keyed', values: {}, ...cmd } as never);
  };
  const row = (id: string) =>
    JSON.parse(
      (getDb().prepare('SELECT credentials FROM plugin_accounts WHERE id = ?').get(id) as { credentials: string })
        .credentials
    );

  beforeEach(() => {
    verifyCalls = [];
    verifyResult = async () => ({ label: 'Acme org' });
  });
  afterEach(async () => {
    const { PROVIDERS } = await import('../src/plugins/accounts/store.js');
    PROVIDERS.delete('hello:keyed');
  });

  it('the plugin document describes the account fields', () => {
    defineKeyed();
    publishPlugins(host.list());
    const doc = pluginCollection()!.get(`${getMeshPeer()!.id}:hello`)!;
    expect(doc.providers.find((p) => p.id === 'hello:keyed')).toEqual({
      id: 'hello:keyed',
      label: 'account.provider',
      kind: 'api_key',
      appFields: [],
      accountFields: [
        { path: 'baseUrl', label: 'url', placeholder: 'https://api.example.test' },
        { path: 'apiKey', label: 'key', secret: true, required: true },
        { path: 'org', label: 'org' },
      ],
      redirectUri: oauthRedirectUri(),
    });
  });

  it('creates an account: secrets only server-side, label from verify, connected, default', async () => {
    defineKeyed();
    const changed: string[] = [];
    api().onChanged((p) => changed.push(p));
    const out = await save({ values: { baseUrl: ' https://x.test ', apiKey: 'sk-123', junk: 'dropped' } });
    expect(out).toMatchObject({ ok: true });
    const id = out.accountId!;
    const doc = accounts().get(id) as Record<string, unknown>;
    expect(doc).toMatchObject({
      provider: 'hello:keyed',
      label: 'Acme org',
      isDefault: true,
      identity: { fields: { baseUrl: 'https://x.test' }, hasSecret: { apiKey: true } },
    });
    expect(JSON.stringify(doc)).not.toContain('sk-123');
    expect(row(id)).toEqual({ apiKey: { baseUrl: 'https://x.test', apiKey: 'sk-123' } });
    expect(verifyCalls).toEqual([{ baseUrl: 'https://x.test', apiKey: 'sk-123' }]);
    expect(status(id)?.status).toBe('connected');
    expect(api().credentials(id)).toEqual({ baseUrl: 'https://x.test', apiKey: 'sk-123' });
    // Another plugin cannot read them.
    expect(createAccountsApi('other', () => {}).credentials(id)).toBeUndefined();
    expect(changed).toContain(projectId);
  });

  it('refuses a missing required secret, unknown providers, projects and accounts', async () => {
    defineKeyed();
    expect(await save({ values: { baseUrl: 'u' } })).toEqual({ ok: false, error: 'missing_field:apiKey' });
    expect(await save({ provider: 'hello:svc', values: { apiKey: 'k' } })).toEqual({
      ok: false,
      error: 'unknown_provider',
    });
    expect(await save({ projectId: 'nope', values: { apiKey: 'k' } })).toEqual({ ok: false, error: 'unknown_project' });
    expect(await save({ accountId: 'nope', values: { apiKey: 'k' } })).toEqual({ ok: false, error: 'unknown_account' });
  });

  it('updates in place: an empty secret keeps the stored one, an empty field clears; user label wins', async () => {
    defineKeyed();
    const id = (await save({ label: 'Mine', values: { apiKey: 'k1', org: 'o' } })).accountId!;
    expect((accounts().get(id) as { label: string }).label).toBe('Mine');
    const out = await save({ accountId: id, values: { apiKey: '', org: '', baseUrl: 'b' } });
    expect(out).toEqual({ ok: true, accountId: id });
    expect(row(id)).toEqual({ apiKey: { apiKey: 'k1', baseUrl: 'b' } });
    expect((accounts().get(id) as { label: string }).label).toBe('Mine');
    // A second account is not the default.
    const id2 = (await save({ values: { apiKey: 'k2' } })).accountId!;
    expect((accounts().get(id2) as { isDefault: boolean }).isDefault).toBe(false);
    expect(api().defaultFor(projectId, 'hello:keyed')?.id).toBe(id);
  });

  it('a failing check saves the account with an error status; check again recovers', async () => {
    defineKeyed();
    verifyResult = async () => {
      throw new Error('401 Unauthorized');
    };
    const id = (await save({ values: { apiKey: 'bad' } })).accountId!;
    expect(accounts().get(id)).toBeTruthy();
    expect(statusCollection()!.get(`plugin_account:${id}`)).toMatchObject({
      status: 'error',
      message: '401 Unauthorized',
    });
    verifyResult = async () => undefined;
    const { checkApiKeyAccount } = await import('../src/plugins/accounts/apiKey.js');
    expect(await checkApiKeyAccount(id)).toEqual({ ok: true, accountId: id });
    expect(status(id)?.status).toBe('connected');
    expect(await checkApiKeyAccount('nope')).toEqual({ ok: false, error: 'unknown_account' });
  });

  it('without verify, a saved account counts as connected', async () => {
    defineKeyed(false);
    const id = (await save({ values: { apiKey: 'k' } })).accountId!;
    expect(status(id)?.status).toBe('connected');
  });

  it('api_key providers have no sign-in, tokens or app secrets', async () => {
    defineKeyed();
    const start = await request(app).get('/api/plugin-auth/start').query({ provider: 'hello:keyed', projectId });
    expect(start.status).toBe(400);
    const { setAppSecret } = await import('../src/plugins/accounts/store.js');
    expect(await setAppSecret(projectId, 'hello:keyed', 'apiKey', 'x')).toEqual({ ok: false, error: 'not_a_secret' });
    const id = (await save({ values: { apiKey: 'k' } })).accountId!;
    await expect(api().withToken(id, async (t) => t)).rejects.toBeInstanceOf(ReauthRequired);
    // An OAuth account has no api_key values.
    expect(api().credentials('nope')).toBeUndefined();
  });

  it('defineProvider validates the auth kind and fields', () => {
    const def = (auth: unknown, extra: Record<string, unknown> = {}) => () =>
      api().defineProvider({ id: 'bad', label: 'l', auth, ...extra } as never);
    expect(def({ kind: 'api_key', fields: [] })).toThrow(/needs fields/);
    expect(def({ kind: 'api_key', fields: [{ path: 'a b' }] })).toThrow(/invalid or duplicate/);
    expect(def({ kind: 'api_key', fields: [{ path: 'a' }, { path: 'a' }] })).toThrow(/invalid or duplicate/);
    expect(def({ kind: 'magic' })).toThrow(/unknown auth kind/);
    expect(
      def({ kind: 'oauth_pkce', authorizeUrl: 'u', tokenUrl: 't', scopes: [], appFields: [] })
    ).toThrow(/needs fetchIdentity/);
  });

  it('the plugin command routes save and check', async () => {
    defineKeyed();
    const { PluginManager } = await import('../src/plugins/manager.js');
    const m = Object.create(PluginManager.prototype) as InstanceType<typeof PluginManager>;
    const out = (await m.handle({
      action: 'save_api_key_account',
      projectId,
      provider: 'hello:keyed',
      values: { apiKey: 'k' },
    })) as { ok: boolean; accountId?: string };
    expect(out.ok).toBe(true);
    expect(await m.handle({ action: 'check_api_key_account', accountId: out.accountId! })).toMatchObject({ ok: true });
  });
});
