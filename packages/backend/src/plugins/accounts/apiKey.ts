/**
 * `api_key` plugin accounts: accounts made of typed-in values (base URL, API
 * key, …) rather than an OAuth sign-in. Tabs cannot create `plugin_account`
 * documents, so the editor saves them with the `save_api_key_account` plugin
 * command (handled here). All values — secret ones included — live in the
 * server-only `credentials` column; the document's `identity` carries only the
 * non-secret values and which secrets are set (`PluginApiKeyIdentity`).
 * See dev-notes/modules/plugins.md#accounts.
 */
import { parentOf } from '@fennsorenn/mesh';
import { randomUUID } from 'node:crypto';
import type {
  PluginAccountDoc,
  PluginApiKeyIdentity,
} from '@vspark/shared/types';
import { getDb } from '../../db/index.js';
import { getMeshCollection } from '../../mesh/index.js';
import type { AccountField, ApiKeyAuth } from './api.js';
import { PROVIDERS, emitAccountsChanged, setAccountStatus } from './store.js';
import { putRow } from '../../mesh/stored.js';

/** Secret fields are required unless they say otherwise; others are not. */
export const isRequired = (f: AccountField): boolean =>
  f.required ?? f.secret === true;

/** Longest stored value. */
const MAX_VALUE = 2000;
/** How long a provider's `verify` may take. */
const VERIFY_TIMEOUT_MS = 15_000;

type Reply = { ok: boolean; error?: string; accountId?: string };

const parse = <T>(s: string | null | undefined, d: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : d;
  } catch {
    return d;
  }
};

/** The stored values of an `api_key` account (undefined: none / other kind). */
export function readApiKeyValues(
  accountId: string
): Record<string, string> | undefined {
  const r = getDb()
    .prepare('SELECT credentials FROM plugin_accounts WHERE id = ?')
    .get(accountId) as { credentials: string } | undefined;
  const c = parse<{ apiKey?: Record<string, string> }>(r?.credentials, {});
  return c.apiKey && typeof c.apiKey === 'object' ? { ...c.apiKey } : undefined;
}

function writeValues(accountId: string, values: Record<string, string>): void {
  getDb()
    .prepare(
      "UPDATE plugin_accounts SET credentials = ?, updated_at = datetime('now') WHERE id = ?"
    )
    .run(JSON.stringify({ apiKey: values }), accountId);
}

function apiKeyProvider(provider: string) {
  const def = PROVIDERS.get(provider);
  return def && def.auth.kind === 'api_key'
    ? { def, auth: def.auth as ApiKeyAuth }
    : undefined;
}

/** Run the provider's check (if any) and publish the account's status. */
async function verify(
  accountId: string,
  provider: string,
  values: Record<string, string>
): Promise<{ label?: string }> {
  const p = apiKeyProvider(provider);
  if (!p?.def.verify) {
    setAccountStatus(accountId, 'connected');
    return {};
  }
  setAccountStatus(accountId, 'connecting');
  let timer: NodeJS.Timeout | undefined;
  try {
    const out = await Promise.race([
      p.def.verify({ ...values }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('the check timed out')),
          VERIFY_TIMEOUT_MS
        );
      }),
    ]);
    setAccountStatus(accountId, 'connected');
    return out && typeof out.label === 'string' ? { label: out.label } : {};
  } catch (e) {
    setAccountStatus(accountId, 'error', (e as Error)?.message || String(e));
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Create (no `accountId`) or update an `api_key` account. Unknown fields are
 * dropped; an empty or missing secret keeps the stored one; a non-secret field
 * sent empty is cleared. The account is saved even when the provider's check
 * fails — the failure shows as its status (the service may simply be down).
 */
export async function saveApiKeyAccount(cmd: {
  projectId: string;
  provider: string;
  accountId?: string;
  label?: string;
  values: Record<string, string>;
}): Promise<Reply> {
  const p = apiKeyProvider(cmd.provider);
  if (!p) return { ok: false, error: 'unknown_provider' };
  if (
    !getDb()
      .prepare('SELECT 1 FROM projects WHERE id = ? AND owner_peer_id IS NULL')
      .get(cmd.projectId)
  )
    return { ok: false, error: 'unknown_project' };
  const col = getMeshCollection('plugin_account');
  if (!col) return { ok: false, error: 'not_ready' };

  const existing = cmd.accountId
    ? (col.get(cmd.accountId) as unknown as PluginAccountDoc | undefined)
    : undefined;
  if (
    cmd.accountId &&
    (!existing ||
      existing.provider !== cmd.provider ||
      parentOf(existing)?.id !== cmd.projectId)
  )
    return { ok: false, error: 'unknown_account' };

  const prev = existing ? (readApiKeyValues(existing.id) ?? {}) : {};
  const values: Record<string, string> = {};
  const given = cmd.values && typeof cmd.values === 'object' ? cmd.values : {};
  for (const f of p.auth.fields) {
    const raw = given[f.path];
    const v =
      typeof raw === 'string' ? raw.trim().slice(0, MAX_VALUE) : undefined;
    if (f.secret) {
      if (v) values[f.path] = v;
      else if (prev[f.path]) values[f.path] = prev[f.path]!;
    } else if (v !== undefined) {
      if (v) values[f.path] = v;
    } else if (prev[f.path]) values[f.path] = prev[f.path]!;
  }
  const missing = p.auth.fields.find((f) => isRequired(f) && !values[f.path]);
  if (missing) return { ok: false, error: `missing_field:${missing.path}` };

  const identity: PluginApiKeyIdentity = { fields: {}, hasSecret: {} };
  for (const f of p.auth.fields) {
    if (!values[f.path]) continue;
    if (f.secret) identity.hasSecret[f.path] = true;
    else identity.fields[f.path] = values[f.path]!;
  }

  const id = existing?.id ?? randomUUID();
  const label =
    typeof cmd.label === 'string' ? cmd.label.trim().slice(0, 120) : '';
  const isDefault = existing
    ? existing.isDefault
    : !(col.all() as unknown as PluginAccountDoc[]).some(
        (d) => parentOf(d)?.id === cmd.projectId && d.provider === cmd.provider
      );
  const out = await putRow(col, {
    id,
    projectId: cmd.projectId,
    provider: cmd.provider,
    label: label || existing?.label || '',
    identity,
    isDefault,
    ...(existing?.createdAt ? { createdAt: existing.createdAt } : {}),
  } as never).ack;
  if (out.status === 'rejected')
    return { ok: false, error: out.reason ?? 'rejected' };
  writeValues(id, values);

  const checked = await verify(id, cmd.provider, values);
  // The provider's label fills an account the user did not name.
  if (!label && !existing?.label && checked.label)
    col.set(id, 'label', checked.label.slice(0, 120));
  emitAccountsChanged(cmd.provider, cmd.projectId);
  return { ok: true, accountId: id };
}

/** Run the provider's check again (the "Check" button). */
export async function checkApiKeyAccount(accountId: string): Promise<Reply> {
  const doc = getMeshCollection('plugin_account')?.get(accountId) as unknown as
    | PluginAccountDoc
    | undefined;
  if (!doc || !apiKeyProvider(doc.provider))
    return { ok: false, error: 'unknown_account' };
  const values = readApiKeyValues(accountId);
  if (!values) return { ok: false, error: 'unknown_account' };
  await verify(accountId, doc.provider, values);
  return { ok: true, accountId };
}
