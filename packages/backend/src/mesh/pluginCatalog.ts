/**
 * The Plugins window over the mesh: `plugin_catalog` documents (runtime
 * channel, written by this server, read by our tabs) and `plugin_command`
 * requests (./commands.ts) that our tabs send and this server answers.
 * Catalog and plugin status documents carry `home` (this server's peer id),
 * stamped here on publish: they hang off this server's home. Nothing here is
 * granted to remote peers.
 */
import type { Collection, MeshPeer } from '@fennsorenn/mesh';
import { RUNTIME, typedCollection } from '@vspark/shared/models';
import type {
  PluginCatalogDoc,
  PluginCommand,
  PluginCommandReply,
  PluginHostStatus,
  PluginStatusDoc,
} from '@vspark/shared/types';
import { errorText, serveCommands } from './commands.js';
import { publishStatus } from './status.js';
import { putDoc } from './stored.js';

export const PLUGIN_CATALOG_RTYPE = 'plugin_catalog';
export const PLUGIN_STATUS_RTYPE = 'plugin_status';

let _catalog: Collection<PluginCatalogDoc> | null = null;
let _statuses: Collection<PluginStatusDoc> | null = null;
let _home = '';
let _handler: ((cmd: PluginCommand) => Promise<PluginCommandReply>) | null =
  null;

export function initMeshPluginCatalog(peer: MeshPeer): void {
  if (_catalog) return;
  _catalog = typedCollection<PluginCatalogDoc>(peer, PLUGIN_CATALOG_RTYPE);
  _statuses = typedCollection<PluginStatusDoc>(peer, PLUGIN_STATUS_RTYPE);
  _home = peer.id;
  for (const rtype of [PLUGIN_CATALOG_RTYPE, PLUGIN_STATUS_RTYPE])
    peer.grants.grant({
      id: 'tabs:' + rtype,
      grantee: peer.id,
      root: { rtype: 'home', id: peer.id },
      types: [rtype],
      rights: { read: true },
    });
  serveCommands<PluginCommand, PluginCommandReply>(
    peer,
    'plugin_command',
    (cmd) =>
      _handler && cmd ? _handler(cmd) : { ok: false, error: 'not_ready' },
    (e) => ({ ok: false, error: errorText(e) })
  );
}

export function resetMeshPluginCatalog(): void {
  _catalog = null;
  _statuses = null;
  _home = '';
}

/** Publish (or with `undefined` remove) one plugin status document. */
export function setPluginStatusDoc(
  id: string,
  doc: Omit<PluginStatusDoc, 'home'> | undefined
): void {
  if (!_statuses) return;
  if (doc) putDoc(_statuses, { ...doc, home: _home }, { channel: RUNTIME });
  else if (_statuses.get(id)) _statuses.remove(id);
}

/** Who answers commands (the plugin manager, set at boot). */
export function setPluginCommandHandler(
  fn: ((cmd: PluginCommand) => Promise<PluginCommandReply>) | null
): void {
  _handler = fn;
}

/** Bring the catalog documents and the host status in line. */
export function publishCatalog(
  docs: Omit<PluginCatalogDoc, 'home'>[],
  status: PluginHostStatus
): void {
  if (_catalog) {
    const want = new Set(docs.map((d) => d.id));
    for (const d of _catalog.all()) if (!want.has(d.id)) _catalog.remove(d.id);
    for (const d of docs)
      putDoc(_catalog, { ...d, home: _home }, { channel: RUNTIME });
  }
  publishStatus(
    'plugins',
    'main',
    status as unknown as Record<string, unknown>
  );
}

export function pluginCatalogCollection(): Collection<PluginCatalogDoc> | null {
  return _catalog;
}

export function pluginStatusCollection(): Collection<PluginStatusDoc> | null {
  return _statuses;
}
