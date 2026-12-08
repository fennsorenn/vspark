/**
 * `ctx.accounts` — the account store plugins use (generic, provider-based).
 * Account rows are per project, like Overlive accounts (decided: user,
 * 2026-11-26). See dev-notes/modules/plugins.md#accounts.
 */
export type AccountStatus =
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'disconnected'
  | 'error'
  | 'needs_reauth';

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  /** Epoch ms. */
  expiresAt?: number;
  scopes?: string[];
}

export interface PluginAccount {
  id: string;
  projectId: string;
  /** Full provider id `<pluginId>:<provider>`. */
  provider: string;
  label: string;
  identity: Record<string, unknown>;
  status: AccountStatus;
  statusMessage: string | null;
  isDefault: boolean;
}

/** A declarative form field for a provider's app credentials. */
export interface AppField {
  path: string;
  control: 'text';
  label: string;
  hint?: string;
  /** Stored server-side only; the editor shows whether it is set, never the
   *  value (written with the set_app_secret command). Sent as `client_secret`
   *  when the path is `clientSecret`. */
  secret?: boolean;
}

/** A field of an `api_key` account (base URL, API key, …), entered per
 *  account in the Accounts window. */
export interface AccountField {
  path: string;
  control: 'text';
  /** i18n key (plugin namespace). */
  label: string;
  hint?: string;
  /** Placeholder shown in the empty input (literal text, e.g. a URL). */
  placeholder?: string;
  /** Stored server-side only; the editor shows whether it is set, never the
   *  value. */
  secret?: boolean;
  /** Must be filled to save the account. Default: true for secret fields,
   *  false otherwise. */
  required?: boolean;
}

export interface OAuthPkceAuth {
  kind: 'oauth_pkce';
  authorizeUrl: string;
  tokenUrl: string;
  scopes: readonly string[];
  /** App credentials entered once per project (`clientId`, …). */
  appFields: readonly AppField[];
  extraParams?: Record<string, string>;
}

/** Accounts made of fields the user types in (base URL, API key …) — no
 *  sign-in flow. The plugin reads them with `ctx.accounts.credentials`. */
export interface ApiKeyAuth {
  kind: 'api_key';
  fields: readonly AccountField[];
}

export interface AccountProviderDef {
  /** Unique within the plugin; full id `<pluginId>:<id>`. */
  id: string;
  /** i18n key (plugin namespace). */
  label: string;
  icon?: string;
  auth: OAuthPkceAuth | ApiKeyAuth;
  /** `oauth_pkce` (required): after a token exchange, the label and identity
   *  shown in the list. */
  fetchIdentity?(tokens: OAuthTokens): Promise<{ label: string; identity: Record<string, unknown> }>;
  /** `api_key` (optional): check the values when an account is saved or
   *  checked again. Resolve to mark it connected (optionally with a label to
   *  show when the user gave none); reject to mark it `error` with the
   *  message. Without it, a saved account counts as connected. */
  verify?(values: Record<string, string>): Promise<{ label?: string } | void>;
  /** i18n key of a markdown setup walkthrough (`{{redirectUri}}` is filled in). */
  setupHelp?: string;
}

export interface PluginAccountsApi {
  defineProvider(def: AccountProviderDef): void;
  list(projectId: string, provider: string): PluginAccount[];
  get(accountId: string): PluginAccount | undefined;
  /** The project's default account of a provider (the first one when none is
   *  marked default). Empty `account` inputs resolve to it. */
  defaultFor(projectId: string, provider: string): PluginAccount | undefined;
  /** Runs `fn` with a valid access token, refreshing (and persisting rotated
   *  tokens) when it is expired or was invalidated. A refused refresh marks the
   *  account `needs_reauth` and rejects. */
  withToken<T>(accountId: string, fn: (accessToken: string) => Promise<T>): Promise<T>;
  /** `api_key` accounts: the account's values (secret ones included) —
   *  undefined for an unknown account or another kind. Never send them out. */
  credentials(accountId: string): Record<string, string> | undefined;
  /** Force a refresh on the next `withToken` (e.g. after a 401). */
  invalidate(accountId: string): void;
  setStatus(accountId: string, status: AccountStatus, message?: string): void;
  /** Fires with the project id after an account of this plugin is created,
   *  reconnected, changed or deleted. */
  onChanged(fn: (projectId: string) => void): () => void;
}
