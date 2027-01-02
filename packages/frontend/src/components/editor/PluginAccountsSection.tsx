/**
 * Accounts of plugin account providers, inside the Accounts window — one
 * block per provider of an active plugin of our server (plugin-system
 * phase 3). Everything here is mesh: the provider list comes from `plugin`
 * documents, accounts are `plugin_account` documents (rename, default and
 * delete are tab writes), app credentials a `plugin_app` document, status a
 * `server_status` document. Connecting opens the server's OAuth start page
 * in a popup (a browser redirect to the provider, not an editor data call);
 * the new account arrives through the subscription.
 * See dev-notes/modules/plugins.md#accounts.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import type {
  PluginAccountDoc,
  PluginApiKeyIdentity,
  PluginAppDoc,
  PluginDoc,
  PluginProviderInfo,
} from '@vspark/shared/types';
import { HelpButton } from '../../help/HelpButton';
import { useConfirm } from '../DialogProvider';
import { getMeshHandles } from '../../mesh/peer';
import { createDoc, removeDoc, setField } from '../../mesh/docs';
import { sendPluginCommand } from '../../mesh/pluginCommands';
import { useServerStatuses } from '../../mesh/runtime';
import { useWindowsStore } from '../../store/windowsStore';
import { DraftText } from './actions/draftInputs';
import {
  codeStyle,
  dangerBtnStyle,
  emptyStateStyle,
  labelStyle,
  primaryBtnStyle,
  rowStyle,
  rowSubStyle,
  rowTitleStyle,
  secondaryBtnStyle,
  sectionHeaderStyle,
  sectionStyle,
} from './AccountsPanel';
import { useFold } from '../../lib/folds';
import { parentIdOf } from '../../mesh/tree';

const STATUS_COLOR: Record<string, string> = {
  connected: '#4ade80',
  connecting: '#facc15',
  reconnecting: '#facc15',
  disconnected: '#888',
  error: '#f87171',
  needs_reauth: '#f87171',
};

/** CSS handle of a provider (`spotify:spotify` → `spotify-spotify`). */
export const handleOf = (provider: string) =>
  provider.replace(/[^a-z0-9]+/g, '-');

/** A plugin command reply as text (`missing_field:apiKey` → the field's label). */
function commandError(
  t: (k: string, o?: Record<string, unknown>) => string,
  error: string | undefined,
  fieldLabel: (path: string) => string
): string {
  if (error?.startsWith('missing_field:'))
    return t('plugins.apiKey.missingField', {
      field: fieldLabel(error.slice('missing_field:'.length)),
    });
  return error ?? t('plugins.apiKey.saveFailed');
}

/** The add / edit form of an `api_key` account. Secret inputs start empty: an
 *  empty secret keeps the stored one. */
function ApiKeyForm({
  ns,
  provider,
  projectId,
  account,
  onDone,
}: {
  ns: string;
  provider: PluginProviderInfo;
  projectId: string;
  account?: PluginAccountDoc;
  onDone: () => void;
}) {
  const { t } = useTranslation('accounts');
  const identity = account?.identity as
    | Partial<PluginApiKeyIdentity>
    | undefined;
  const fields = provider.accountFields ?? [];
  const [label, setLabel] = useState(account?.label ?? '');
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields
        .filter((f) => !f.secret)
        .map((f) => [f.path, identity?.fields?.[f.path] ?? ''])
    )
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldLabel = (path: string) => {
    const f = fields.find((x) => x.path === path);
    return f ? t(`${ns}:${f.label}`, { defaultValue: f.path }) : path;
  };
  const save = async () => {
    setBusy(true);
    const r = (await sendPluginCommand({
      action: 'save_api_key_account',
      projectId,
      provider: provider.id,
      ...(account ? { accountId: account.id } : {}),
      label,
      values,
    })) as { ok: boolean; error?: string };
    setBusy(false);
    if (r.ok) onDone();
    else setError(commandError(t, r.error, fieldLabel));
  };
  const input = {
    background: '#111',
    border: '1px solid #333',
    color: '#ddd',
    borderRadius: 4,
    padding: '2px 6px',
    flex: 1,
    minWidth: 0,
  } as const;
  return (
    <div
      className="vs-plugin-apikey-form"
      style={{
        ...rowStyle,
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: 6,
      }}
    >
      <label
        style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6 }}
      >
        <span style={{ minWidth: 100 }}>{t('plugins.apiKey.label')}</span>
        <input
          className="vs-plugin-apikey-label"
          style={input}
          value={label}
          placeholder={t('plugins.apiKey.labelPlaceholder')}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      {fields.map((f) => (
        <label
          key={f.path}
          style={{
            ...labelStyle,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span style={{ minWidth: 100 }}>
            {fieldLabel(f.path)}
            {f.required ? ' *' : ''}
          </span>
          <input
            className={`vs-plugin-apikey-field vs-plugin-apikey-field-${f.path}`}
            type={f.secret ? 'password' : 'text'}
            autoComplete="off"
            style={input}
            value={values[f.path] ?? ''}
            placeholder={
              f.secret
                ? identity?.hasSecret?.[f.path]
                  ? t('plugins.apiKey.secretKeep')
                  : t('plugins.secretUnset')
                : (f.placeholder ?? '')
            }
            title={
              f.hint
                ? t(`${ns}:${f.hint}`, { defaultValue: f.hint })
                : undefined
            }
            onChange={(e) =>
              setValues((v) => ({ ...v, [f.path]: e.target.value }))
            }
          />
        </label>
      ))}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button
          className="vs-plugin-apikey-save"
          style={primaryBtnStyle}
          disabled={busy}
          onClick={() => void save()}
        >
          {account ? t('plugins.apiKey.save') : t('plugins.apiKey.add')}
        </button>
        <button
          className="vs-plugin-apikey-cancel"
          style={secondaryBtnStyle}
          onClick={onDone}
        >
          {t('plugins.apiKey.cancel')}
        </button>
        {error && <span style={{ color: '#f87171' }}>{error}</span>}
      </div>
    </div>
  );
}

/** A provider whose accounts are typed in (`api_key`): no app fields, no
 *  sign-in — an add form, and per account Edit / Check. */
function ApiKeyProviderBlock({
  plugin,
  provider,
  projectId,
}: {
  plugin: PluginDoc;
  provider: PluginProviderInfo;
  projectId: string;
}) {
  const { t } = useTranslation('accounts');
  const confirm = useConfirm();
  const ns = `plugin-${plugin.pluginId}`;
  const accounts = useMeshAll(
    useCollection<PluginAccountDoc>('plugin_account')
  ).filter((a) => parentIdOf(a) === projectId && a.provider === provider.id);
  const statuses = useServerStatuses('plugin_account');
  // 'new' = the add form; an account id = editing that account.
  const [editing, setEditing] = useState<string | null>(null);
  const h = handleOf(provider.id);
  const shown = (provider.accountFields ?? []).filter((f) => !f.secret);
  return (
    <section
      style={sectionStyle}
      className={`vs-plugin-accounts vs-plugin-accounts-${h}`}
    >
      <div style={sectionHeaderStyle}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {t(`${ns}:${provider.label}`, { defaultValue: provider.id })}
          <HelpButton
            topic="plugins"
            anchor="accounts"
            tip={t('plugins.help')}
          />
        </span>
        <button
          className="vs-plugin-apikey-new"
          style={primaryBtnStyle}
          disabled={editing === 'new'}
          onClick={() => setEditing('new')}
        >
          {t('plugins.apiKey.new')}
        </button>
      </div>
      {provider.setupHelp && (
        <div
          style={{ ...rowSubStyle, whiteSpace: 'pre-wrap', marginBottom: 8 }}
        >
          {t(`${ns}:${provider.setupHelp}`, {
            redirectUri: provider.redirectUri,
          })}
        </div>
      )}
      {editing === 'new' && (
        <ApiKeyForm
          ns={ns}
          provider={provider}
          projectId={projectId}
          onDone={() => setEditing(null)}
        />
      )}
      {accounts.length === 0 && editing !== 'new' ? (
        <div style={emptyStateStyle}>{t('plugins.apiKey.empty')}</div>
      ) : (
        accounts.map((a) => {
          if (editing === a.id)
            return (
              <ApiKeyForm
                key={a.id}
                ns={ns}
                provider={provider}
                projectId={projectId}
                account={a}
                onDone={() => setEditing(null)}
              />
            );
          const st = statuses[a.id];
          const status = (st?.status as string | undefined) ?? 'disconnected';
          const identity = a.identity as Partial<PluginApiKeyIdentity>;
          const summary = shown
            .map((f) => identity.fields?.[f.path])
            .filter((v): v is string => !!v)
            .join(' · ');
          return (
            <div key={a.id} style={rowStyle} className="vs-plugin-account-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={rowTitleStyle}>
                  <DraftText
                    className="vs-plugin-account-label"
                    value={a.label}
                    onCommit={(v) =>
                      setField('plugin_account', a.id, 'label', v)
                    }
                  />
                </div>
                <div style={rowSubStyle}>
                  <span style={{ color: STATUS_COLOR[status] ?? '#888' }}>
                    ● {t(`status.${status}`)}
                  </span>
                  {st?.message ? (
                    <span style={{ marginLeft: 6 }}>{String(st.message)}</span>
                  ) : null}
                  {summary ? (
                    <span style={{ marginLeft: 6, opacity: 0.7 }}>
                      {summary}
                    </span>
                  ) : null}
                </div>
              </div>
              <button
                className="vs-plugin-apikey-check"
                style={secondaryBtnStyle}
                title={t('plugins.apiKey.checkTitle')}
                onClick={() =>
                  void sendPluginCommand({
                    action: 'check_api_key_account',
                    accountId: a.id,
                  })
                }
              >
                {t('plugins.apiKey.check')}
              </button>
              <button
                className="vs-plugin-apikey-edit"
                style={secondaryBtnStyle}
                onClick={() => setEditing(a.id)}
              >
                {t('plugins.apiKey.edit')}
              </button>
              <label
                title={t('accounts.defaultTitle')}
                style={{
                  ...labelStyle,
                  display: 'flex',
                  gap: 4,
                  alignItems: 'center',
                }}
              >
                <input
                  type="radio"
                  className="vs-plugin-account-default"
                  checked={a.isDefault}
                  onChange={() =>
                    setField('plugin_account', a.id, 'isDefault', true)
                  }
                />
                {t('accounts.default')}
              </label>
              <button
                aria-label={t('common:actions.remove')}
                title={t('common:actions.remove')}
                className="vs-plugin-account-remove"
                style={dangerBtnStyle}
                onClick={async () => {
                  if (
                    await confirm({
                      message: t('plugins.removeConfirm', { label: a.label }),
                      danger: true,
                    })
                  )
                    await removeDoc('plugin_account', a.id);
                }}
              >
                ×
              </button>
            </div>
          );
        })
      )}
    </section>
  );
}

/** The OAuth start page of a provider, opened in a popup. */
export function pluginAuthStartUrl(
  provider: string,
  projectId: string,
  accountId?: string
): string {
  const q = new URLSearchParams({
    provider,
    projectId,
    ...(accountId ? { accountId } : {}),
  });
  return `/api/plugin-auth/start?${q}`;
}

function ProviderBlock({
  plugin,
  provider,
  projectId,
}: {
  plugin: PluginDoc;
  provider: PluginProviderInfo;
  projectId: string;
}) {
  const { t } = useTranslation('accounts');
  const confirm = useConfirm();
  const ns = `plugin-${plugin.pluginId}`;
  const accounts = useMeshAll(
    useCollection<PluginAccountDoc>('plugin_account')
  ).filter((a) => parentIdOf(a) === projectId && a.provider === provider.id);
  const appId = `${projectId}:${provider.id}`;
  const app = useMeshAll(useCollection<PluginAppDoc>('plugin_app')).find(
    (a) => a.id === appId
  );
  const statuses = useServerStatuses('plugin_account');
  const [showSetup, setShowSetup] = useFold(
    `plugin.setup:${provider.id}`,
    false
  );
  const h = handleOf(provider.id);
  const ready = provider.appFields.every((f) =>
    f.secret
      ? app?.hasSecret?.[f.path] === true
      : (app?.fields?.[f.path] ?? '').trim() !== ''
  );

  // A finished popup posts back; the account itself arrives via the mesh.
  const [popupError, setPopupError] = useState<string | null>(null);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as {
        source?: string;
        payload?: { ok: boolean; message?: string };
      };
      if (d?.source !== 'vspark-plugin-oauth') return;
      setPopupError(
        d.payload?.ok
          ? null
          : (d.payload?.message ?? t('plugins.connectFailed'))
      );
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [t]);

  const setAppField = async (path: string, value: string) => {
    if (app) setField('plugin_app', appId, `fields.${path}`, value);
    else
      await createDoc<PluginAppDoc>(
        'plugin_app',
        { id: appId, provider: provider.id, fields: { [path]: value } },
        { rtype: 'project', id: projectId }
      );
  };
  const open = (accountId?: string) =>
    window.open(
      pluginAuthStartUrl(provider.id, projectId, accountId),
      'vspark-plugin-oauth',
      'width=520,height=720'
    );

  const setup = provider.setupHelp
    ? t(`${ns}:${provider.setupHelp}`, { redirectUri: provider.redirectUri })
    : '';

  return (
    <section
      style={sectionStyle}
      className={`vs-plugin-accounts vs-plugin-accounts-${h}`}
    >
      <div style={sectionHeaderStyle}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {t(`${ns}:${provider.label}`, { defaultValue: provider.id })}
          <HelpButton
            topic="plugins"
            anchor="accounts"
            tip={t('plugins.help')}
          />
        </span>
        <button
          className="vs-plugin-account-connect"
          style={primaryBtnStyle}
          disabled={!ready}
          title={ready ? undefined : t('plugins.needsApp')}
          onClick={() => open()}
        >
          {t('plugins.connect')}
        </button>
      </div>

      {provider.appFields.map((f) => (
        <label
          key={f.path}
          style={{
            ...labelStyle,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginBottom: 6,
          }}
        >
          <span style={{ minWidth: 80 }}>
            {t(`${ns}:${f.label}`, { defaultValue: f.path })}
          </span>
          {f.secret ? (
            <SecretField
              className={`vs-plugin-app-secret vs-plugin-app-secret-${f.path}`}
              isSet={app?.hasSecret?.[f.path] === true}
              onSave={(value) =>
                sendPluginCommand({
                  action: 'set_app_secret',
                  projectId,
                  provider: provider.id,
                  field: f.path,
                  value,
                })
              }
            />
          ) : (
            <DraftText
              className={`vs-plugin-app-field vs-plugin-app-field-${f.path}`}
              value={app?.fields?.[f.path] ?? ''}
              onCommit={(v) => void setAppField(f.path, v)}
            />
          )}
        </label>
      ))}
      <div style={{ ...rowSubStyle, marginBottom: 6 }}>
        {t('plugins.redirectUri')}{' '}
        <code style={codeStyle}>{provider.redirectUri}</code>{' '}
        {setup && (
          <button
            className="vs-plugin-account-setup"
            style={secondaryBtnStyle}
            onClick={() => setShowSetup((v) => !v)}
          >
            {showSetup ? t('plugins.hideSetup') : t('plugins.showSetup')}
          </button>
        )}
      </div>
      {showSetup && setup && (
        <div
          style={{ ...rowSubStyle, whiteSpace: 'pre-wrap', marginBottom: 8 }}
        >
          {setup}
        </div>
      )}
      {popupError && (
        <div style={{ ...rowSubStyle, color: '#f87171' }}>{popupError}</div>
      )}

      {accounts.length === 0 ? (
        <div style={emptyStateStyle}>{t('plugins.empty')}</div>
      ) : (
        accounts.map((a) => {
          const st = statuses[a.id];
          const status = (st?.status as string | undefined) ?? 'disconnected';
          return (
            <div key={a.id} style={rowStyle} className="vs-plugin-account-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={rowTitleStyle}>
                  <DraftText
                    className="vs-plugin-account-label"
                    value={a.label}
                    onCommit={(v) =>
                      setField('plugin_account', a.id, 'label', v)
                    }
                  />
                </div>
                <div style={rowSubStyle}>
                  <span style={{ color: STATUS_COLOR[status] ?? '#888' }}>
                    ● {t(`status.${status}`)}
                  </span>
                  {st?.message ? (
                    <span style={{ marginLeft: 6 }}>{String(st.message)}</span>
                  ) : null}
                </div>
              </div>
              {(status === 'needs_reauth' || status === 'error') && (
                <button
                  className="vs-plugin-account-reconnect"
                  style={secondaryBtnStyle}
                  onClick={() => open(a.id)}
                >
                  {t('accounts.reconnect')}
                </button>
              )}
              <label
                title={t('accounts.defaultTitle')}
                style={{
                  ...labelStyle,
                  display: 'flex',
                  gap: 4,
                  alignItems: 'center',
                }}
              >
                <input
                  type="radio"
                  className="vs-plugin-account-default"
                  checked={a.isDefault}
                  onChange={() =>
                    setField('plugin_account', a.id, 'isDefault', true)
                  }
                />
                {t('accounts.default')}
              </label>
              <button
                aria-label={t('common:actions.remove')}
                title={t('common:actions.remove')}
                className="vs-plugin-account-remove"
                style={dangerBtnStyle}
                onClick={async () => {
                  if (
                    await confirm({
                      message: t('plugins.removeConfirm', { label: a.label }),
                      danger: true,
                    })
                  )
                    await removeDoc('plugin_account', a.id);
                }}
              >
                ×
              </button>
            </div>
          );
        })
      )}
    </section>
  );
}

/**
 * A secret app field (e.g. a client secret). The value is sent once to the
 * server (set_app_secret) and never shown again: the field only says whether
 * one is stored. Stop-gap until the mesh has a secret type
 * (dev-notes/modules/plugins.md#secrets).
 */
function SecretField({
  className,
  isSet,
  onSave,
}: {
  className: string;
  isSet: boolean;
  onSave: (value: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { t } = useTranslation('accounts');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async (value: string) => {
    const r = await onSave(value);
    setError(r.ok ? null : (r.error ?? t('plugins.secretFailed')));
    if (r.ok) setDraft('');
  };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <input
        type="password"
        autoComplete="off"
        className={className}
        value={draft}
        placeholder={isSet ? t('plugins.secretSet') : t('plugins.secretUnset')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && draft.trim()) void save(draft);
        }}
        style={{
          background: '#111',
          border: '1px solid #333',
          color: '#ddd',
          borderRadius: 4,
          padding: '2px 6px',
        }}
      />
      <button
        className="vs-plugin-app-secret-save"
        style={secondaryBtnStyle}
        disabled={!draft.trim()}
        onClick={() => void save(draft)}
      >
        {isSet ? t('plugins.secretReplace') : t('plugins.secretSave')}
      </button>
      {isSet && (
        <button
          className="vs-plugin-app-secret-clear"
          style={secondaryBtnStyle}
          onClick={() => void save('')}
        >
          {t('plugins.secretClear')}
        </button>
      )}
      {error && <span style={{ color: '#f87171' }}>{error}</span>}
    </span>
  );
}

export function PluginAccountsSection({ projectId }: { projectId: string }) {
  const server = getMeshHandles()?.serverPeerId;
  const plugins = useMeshAll(useCollection<PluginDoc>('plugin')).filter(
    (p) =>
      parentIdOf(p) === server &&
      p.status === 'active' &&
      (p.providers?.length ?? 0) > 0
  );
  // Opened from a "Set up in Accounts" link: scroll to that provider once
  // its section is there.
  const focus = useWindowsStore((s) => s.accountsFocus);
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
    if (!focus) {
      scrolled.current = null;
      return;
    }
    if (scrolled.current === focus) return;
    const el = document.querySelector<HTMLElement>(
      `.vs-plugin-accounts-${handleOf(focus)}`
    );
    if (!el) return;
    scrolled.current = focus;
    el.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    el.style.outline = '1px solid #7cb7ff';
    setTimeout(() => (el.style.outline = ''), 1500);
  });
  return (
    <>
      {plugins.flatMap((p) =>
        p.providers.map((pr) =>
          pr.kind === 'api_key' ? (
            <ApiKeyProviderBlock
              key={pr.id}
              plugin={p}
              provider={pr}
              projectId={projectId}
            />
          ) : (
            <ProviderBlock
              key={pr.id}
              plugin={p}
              provider={pr}
              projectId={projectId}
            />
          )
        )
      )}
    </>
  );
}
