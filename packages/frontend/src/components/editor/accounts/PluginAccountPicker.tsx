/**
 * Picking a plugin provider's account (`<pluginId>:<provider>`) in a form —
 * Action steps, composite settings, node cards — plus the link that opens the
 * Accounts window at that provider when the project has none yet, so users
 * learn that the account must be set up first.
 */
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from '../../../mesh/useCollection';
import type { PluginAccountDoc } from '@vspark/shared/types';
import { useWindowsStore } from '../../../store/windowsStore';
import { parentIdOf } from '../../../mesh/tree';

/** The project's accounts of one plugin provider. */
export function usePluginAccounts(
  provider: string,
  projectId: string
): PluginAccountDoc[] {
  return useMeshAll(useCollection<PluginAccountDoc>('plugin_account')).filter(
    (a) => parentIdOf(a) === projectId && a.provider === provider
  );
}

/** "Set up in Accounts" — opens the Accounts window at the provider. */
export function AccountSetupLink({
  provider,
  style,
}: {
  provider: string;
  style?: CSSProperties;
}) {
  const { t } = useTranslation('accounts');
  const openAccounts = useWindowsStore((s) => s.openAccounts);
  return (
    <button
      type="button"
      className="vs-account-setup-link"
      title={t('plugins.setupLinkTitle')}
      onClick={() => openAccounts(provider)}
      style={{
        background: 'none',
        border: 'none',
        color: '#7cb7ff',
        cursor: 'pointer',
        padding: 0,
        textDecoration: 'underline',
        fontSize: 'inherit',
        ...style,
      }}
    >
      {t('plugins.setupLink')}
    </button>
  );
}

/** A plugin provider's accounts in this project; empty = the default one.
 *  With none yet, the select is replaced by the setup link. */
export function PluginAccountSelect({
  className,
  provider,
  projectId,
  value,
  onChange,
  style,
}: {
  className: string;
  provider: string;
  projectId: string;
  value: string;
  onChange: (v: string) => void;
  style?: CSSProperties;
}) {
  const { t } = useTranslation('accounts');
  const accounts = usePluginAccounts(provider, projectId);
  const known = !value || accounts.some((a) => a.id === value);
  if (accounts.length === 0 && !value)
    return (
      <span
        className={`${className} vs-account-none`}
        style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
      >
        <span style={{ opacity: 0.7 }}>{t('plugins.noAccountYet')}</span>
        <AccountSetupLink provider={provider} />
      </span>
    );
  return (
    <select
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={style}
    >
      <option value="">{t('plugins.defaultAccount')}</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.label}
        </option>
      ))}
      {!known && <option value={value}>{t('plugins.missingAccount')}</option>}
    </select>
  );
}
