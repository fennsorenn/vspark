/** Plugin mesh documents and the `plugin_command` request.
 *  Re-exported from `types.ts`. */
import type { BlobRefValue } from './blob.js';

/** What a plugin registered (plugin API 2), by id. */
export interface PluginContributes {
  nodes: string[];
  triggers: string[];
  steps: string[];
  presets: string[];
  composites: string[];
}

/** A `plugin` mesh document: one plugin as one server loaded it. Its own tabs
 *  see every field; remote peers only `name` (the id carries server + plugin). */
export interface PluginDoc {
  /** `${serverPeerId}:${pluginId}`. */
  id: string;
  /** Localized names (`{ en, de, … }`). Remote peers do not read this
   *  document: they read the same names from the `plugin_name` document
   *  ({@link PluginNameDoc}). */
  name: Record<string, string>;
  pluginId: string;
  server: string;
  version: string;
  description: Record<string, string>;
  author: string;
  homepage: string | null;
  network: string[];
  source: 'installed' | 'dev';
  status: 'active' | 'failed' | 'incompatible';
  error: string | null;
  contributes: PluginContributes;
  /** Browser entries, served as static files under `baseUrl` (decided: user,
   *  2026-11-27 — plugin code travels like the app bundle, not over the mesh). */
  baseUrl: string;
  entries: { shared: string | null; ui: string | null };
  /** Merged locale bundle per language (i18n namespace `plugin-<id>`). */
  locales: Record<string, Record<string, unknown>>;
  /** Help pages per language: page name (without `.md`) → markdown. */
  help: Record<string, Record<string, string>>;
  /** Account providers it defined. */
  providers: PluginProviderInfo[];
}

/** Split a `plugin` document id into its server and plugin id. */
export function splitPluginDocId(id: string): {
  server: string;
  pluginId: string;
} {
  const i = id.lastIndexOf(':');
  return i < 0
    ? { server: '', pluginId: id }
    : { server: id.slice(0, i), pluginId: id.slice(i + 1) };
}

/** A `plugin_name` mesh document: a loaded plugin's localized names, split
 *  off its `plugin` document so peers a server shares content with can read
 *  the names (to say which plugin a node or object they cannot run needs)
 *  without the rest. Written by the server that loaded the plugin, alongside
 *  the `plugin` document. Id {@link pluginNameId}. */
export interface PluginNameDoc {
  id: string;
  /** Peer id of the server that loaded the plugin. */
  server: string;
  pluginId: string;
  /** Localized names (`{ en, de, … }`). */
  name: Record<string, string>;
}

/** The id of a `plugin_name` document. It differs from the `plugin`
 *  document's id because the containment index is keyed by id across types. */
export function pluginNameId(server: string, pluginId: string): string {
  return 'pn:' + server + ':' + pluginId;
}

/** A `plugin_account` mesh document. Tokens are not part of it. For an
 *  `api_key` account, `identity` is `{ fields, hasSecret }`: the non-secret
 *  values and which secret ones are set (`PluginApiKeyIdentity`). */
export interface PluginAccountDoc {
  id: string;
  projectId: string;
  /** `<pluginId>:<provider>`. */
  provider: string;
  label: string;
  identity: Record<string, unknown>;
  isDefault: boolean;
  createdAt?: string;
}

/** `identity` of an `api_key` plugin account. */
export interface PluginApiKeyIdentity {
  fields: Record<string, string>;
  hasSecret: Record<string, true>;
}

/** A `plugin_app` mesh document: a provider's app credentials in a project,
 *  id `<projectId>:<provider>` (e.g. `{ clientId }`). Non-secret fields only. */
export interface PluginAppDoc {
  id: string;
  projectId: string;
  provider: string;
  /** Non-secret fields only. */
  fields: Record<string, string>;
  /** Which secret fields are set (values stay on the server). */
  hasSecret?: Record<string, true>;
}

/** An account provider as the editor sees it (in its plugin's document). */
export interface PluginProviderInfo {
  /** `<pluginId>:<provider>`. */
  id: string;
  /** i18n key in the plugin namespace. */
  label: string;
  /** Absent: `oauth_pkce` (sign in with Connect). `api_key`: accounts are
   *  typed in (`accountFields`), saved with `save_api_key_account`. */
  kind?: 'api_key';
  appFields: { path: string; label: string; hint?: string; secret?: boolean }[];
  /** `api_key` only: the fields of one account. */
  accountFields?: {
    path: string;
    label: string;
    hint?: string;
    placeholder?: string;
    secret?: boolean;
    required?: boolean;
  }[];
  /** i18n key of a markdown walkthrough; `{{redirectUri}}` is filled in. */
  setupHelp?: string;
  /** The redirect URI to register with the provider. */
  redirectUri: string;
}

/** A `plugin_status` mesh document (server-written, our tabs read): one
 *  status a plugin published (`ctx.status.set`), shown as a circle beside the
 *  fields that name it. Id = `<pluginId>:<statusId>`. */
export interface PluginStatusDoc {
  id: string;
  /** The publishing server's peer id: the document hangs off its home. */
  home: string;
  pluginId: string;
  statusId: string;
  state: 'missing' | 'busy' | 'ready' | 'error';
  progress?: number;
  action?: string;
  message?: string;
}

/** The reply to a `plugin_command` request. `run`: `audio` is what the
 *  plugin's command returned, held as a mesh blob for a few minutes, for the
 *  requesting tab to play. */
export interface PluginCommandReply {
  ok: boolean;
  error?: string;
  audio?: BlobRefValue;
  volume?: number;
}

/** A `plugin_catalog` mesh document (server-written, our tabs read): one
 *  plugin as the Plugins window shows it — offered by a registry, installed,
 *  or both. Id = plugin id. */
export interface PluginCatalogDoc {
  id: string;
  /** The publishing server's peer id: the document hangs off its home. */
  home: string;
  pluginId: string;
  name: Record<string, string>;
  description: Record<string, string>;
  author: string;
  homepage: string | null;
  tags: string[];
  network: string[];
  registry: { url: string; trusted: boolean; official: boolean } | null;
  versions: {
    version: string;
    channel: string;
    compatible: boolean;
    notes: Record<string, string>;
  }[];
  /** Newest compatible version on the user's update channel. */
  latest: string | null;
  installed: {
    version: string;
    enabled: boolean;
    source: 'installed' | 'dev';
  } | null;
  running: {
    version: string;
    status: 'active' | 'failed' | 'incompatible';
    error: string | null;
  } | null;
  /** Takes effect at the next start. */
  pending: {
    action: 'disable' | 'enable' | 'uninstall' | 'update';
    version?: string;
  } | null;
  job: {
    action: 'install' | 'update';
    state: 'running' | 'done' | 'failed';
    version: string;
    error: string | null;
    progress: number | null;
  } | null;
}

/** The plugin host's state (`server_status` kind `plugins`, key `main`). */
export interface PluginHostStatus {
  registries: {
    url: string;
    trusted: boolean;
    official: boolean;
    ok: boolean;
    error: string | null;
    problems: string[];
    checkedAt: string | null;
    count: number;
  }[];
  /** Something changes only after a restart. */
  restartRequired: boolean;
  /** A packaged build (its start script relaunches); dev servers cannot. */
  canRestart: boolean;
  hostVersion: string;
  channel: string;
}

/** A request on the `plugin_command` collection (control channel), from a
 *  tab to its server; the reply is `{ ok, error? }`. */
export type PluginCommand =
  | { action: 'refresh' }
  | { action: 'install' | 'update'; pluginId: string; version?: string }
  | {
      action: 'enable' | 'disable' | 'uninstall' | 'cancel_pending';
      pluginId: string;
    }
  | {
      action: 'set_registries';
      registries: { url: string; trusted: boolean }[];
    }
  /** Store (value '' clears) a secret app field — server-side only. */
  | {
      action: 'set_app_secret';
      projectId: string;
      provider: string;
      field: string;
      value: string;
    }
  /** Create (no `accountId`) or update an `api_key` account. Secret values
   *  stay on the server; an empty or missing secret keeps the stored one. */
  | {
      action: 'save_api_key_account';
      projectId: string;
      provider: string;
      accountId?: string;
      label?: string;
      values: Record<string, string>;
    }
  /** Run an `api_key` provider's check again for one account. */
  | { action: 'check_api_key_account'; accountId: string }
  /** Run a plugin's command (a field button, or a status circle's action)
   *  with the form's current values (`ctx.commands.handle`). */
  | {
      action: 'run';
      pluginId: string;
      command: string;
      projectId: string;
      values: Record<string, unknown>;
      /** The editor's language (`en`, `de`). */
      locale?: string;
    }
  | { action: 'restart' };

/** A `plugin_command` document as a tab sends it: the command, its request
 *  id, and `home`, the receiving server's peer id (the request hangs off that
 *  server's home). */
export type PluginCommandRequest = PluginCommand & {
  id: string;
  home?: string;
};
