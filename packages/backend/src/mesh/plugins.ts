/**
 * Plugins as mesh documents (runtime channel): what this server loaded, for
 * its tabs (the editor's plugin loader and Plugins window read them — mesh
 * principle 7, no REST) and, name only, for the peers this server shares
 * content with.
 *
 * - `plugin` (PluginDoc): everything (status, locales, help, contributions).
 *   Our tabs read it.
 * - `plugin_name` (PluginNameDoc, id `pn:<server>:<pluginId>`): the plugin's
 *   names only, written next to each `plugin` doc and removed with it. Our
 *   tabs read it, and so does a peer we share a collab scene or an object
 *   with (names only: decided by the user, 2026-11-27), so its editor can say
 *   which plugin a node or object it cannot run needs. That peer's grant
 *   exists while at least one share with it does. Both types hang off this
 *   server's home, which the grants are rooted at.
 * - Plugin code is not here: it is served as static files (`/plugin-files`).
 */
import { parentOf } from '@fennsorenn/mesh';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Collection, MeshPeer } from '@fennsorenn/mesh';
import { pluginNameId } from '@vspark/shared';
import { RUNTIME, typedCollection } from '@vspark/shared/models';
import type { PluginDoc, PluginNameDoc } from '@vspark/shared/types';
import type { LoadedPlugin } from '../plugins/loader.js';
import { PROVIDERS } from '../plugins/accounts/store.js';
import { oauthRedirectUri } from '../plugins/accounts/oauth.js';
import { isRequired } from '../plugins/accounts/apiKey.js';
import { putDoc } from './stored.js';

export const PLUGIN_RTYPE = 'plugin';
export const PLUGIN_NAME_RTYPE = 'plugin_name';

let _col: Collection<PluginDoc> | null = null;
let _names: Collection<PluginNameDoc> | null = null;
let _peer: MeshPeer | null = null;

/** This server's home: the root both plugin types hang off. */
const homeOf = (peer: MeshPeer) => ({ rtype: 'home', id: peer.id });

export function initMeshPlugins(peer: MeshPeer): void {
  if (_col) return;
  _peer = peer;
  _col = typedCollection<PluginDoc>(peer, PLUGIN_RTYPE);
  _names = typedCollection<PluginNameDoc>(peer, PLUGIN_NAME_RTYPE);
  peer.grants.grant({
    id: 'tabs:plugin',
    grantee: peer.id, // our tabs read; only we write
    root: homeOf(peer),
    types: [PLUGIN_RTYPE, PLUGIN_NAME_RTYPE],
    rights: { read: true },
  });
}

export function resetMeshPlugins(): void {
  _col = null;
  _names = null;
  _peer = null;
  nameGrants.clear();
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function merge(into: Record<string, unknown>, from: unknown) {
  if (!isObj(from)) return into;
  for (const [k, v] of Object.entries(from)) {
    if (isObj(v) && isObj(into[k]))
      merge(into[k] as Record<string, unknown>, v);
    else into[k] = v;
  }
  return into;
}

/** The document for one loaded plugin. */
export function pluginDoc(serverPeerId: string, p: LoadedPlugin): PluginDoc {
  const m = p.manifest;
  const locales: PluginDoc['locales'] = {};
  for (const [lng, files] of Object.entries(p.locales)) {
    const bundle: Record<string, unknown> = {};
    for (const f of files) {
      try {
        merge(
          bundle,
          JSON.parse(readFileSync(join(p.dir, 'locales', lng, f), 'utf8'))
        );
      } catch (e) {
        console.warn(
          `[plugins] ${m.id}: locales/${lng}/${f}: ${(e as Error).message}`
        );
      }
    }
    locales[lng] = bundle;
  }
  const help: PluginDoc['help'] = {};
  for (const [lng, pages] of Object.entries(p.help)) {
    help[lng] = {};
    for (const page of pages)
      help[lng]![page.replace(/\.md$/, '')] = readFileSync(
        join(p.dir, 'help', lng, page),
        'utf8'
      );
  }
  return {
    id: `${serverPeerId}:${m.id}`,
    name: m.name,
    pluginId: m.id,
    version: m.version,
    description: m.description,
    author: m.author,
    homepage: m.homepage ?? null,
    network: m.network ?? [],
    source: p.source,
    status: p.status,
    error: p.error ?? null,
    contributes: p.summary,
    baseUrl: `/plugin-files/${m.id}`,
    entries: { shared: m.entries.shared ?? null, ui: m.entries.ui ?? null },
    locales,
    help,
    providers: [...PROVIDERS.values()]
      .filter((pr) => pr.pluginId === m.id)
      .map((pr) => ({
        id: pr.fullId,
        label: pr.label,
        ...(pr.auth.kind === 'api_key'
          ? {
              kind: 'api_key' as const,
              appFields: [],
              accountFields: pr.auth.fields.map((f) => ({
                path: f.path,
                label: f.label,
                ...(f.hint ? { hint: f.hint } : {}),
                ...(f.placeholder ? { placeholder: f.placeholder } : {}),
                ...(f.secret ? { secret: true } : {}),
                ...(isRequired(f) ? { required: true } : {}),
              })),
            }
          : {
              appFields: pr.auth.appFields.map((f) => ({
                path: f.path,
                label: f.label,
                ...(f.hint ? { hint: f.hint } : {}),
                ...(f.secret ? { secret: true } : {}),
              })),
            }),
        ...(pr.setupHelp ? { setupHelp: pr.setupHelp } : {}),
        redirectUri: oauthRedirectUri(),
      })),
  };
}

/** The name document for one loaded plugin. */
export function pluginNameDoc(
  serverPeerId: string,
  p: LoadedPlugin
): PluginNameDoc {
  return {
    id: pluginNameId(serverPeerId, p.manifest.id),
    pluginId: p.manifest.id,
    name: p.manifest.name,
  };
}

/** Bring both collections in line with what the host has loaded. */
export function publishPlugins(plugins: LoadedPlugin[]): void {
  if (!_col || !_names || !_peer) return;
  const self = _peer.id;
  const want = new Map(plugins.map((p) => [`${self}:${p.manifest.id}`, p]));
  const wantNames = new Set(
    plugins.map((p) => pluginNameId(self, p.manifest.id))
  );
  for (const d of _col.all())
    if (parentOf(d)?.id === self && !want.has(d.id)) _col.remove(d.id);
  for (const d of _names.all())
    if (parentOf(d)?.id === self && !wantNames.has(d.id)) _names.remove(d.id);
  for (const p of want.values()) {
    putDoc(_col, pluginDoc(self, p), { channel: RUNTIME });
    const n = pluginNameDoc(self, p);
    putDoc(_names, n, { channel: RUNTIME });
  }
}

// ── name-only grants to the peers we share with ──────────────────────────────

/** grantee → { grant id, the shares that hold it }. */
const nameGrants = new Map<string, { gid: string; holders: Set<string> }>();

/** A share with `grantee` exists (`holder` names it, e.g. `collab:<scene>`):
 *  let that peer read the names of our plugins (`plugin_name` docs, not the
 *  `plugin` docs). Idempotent. */
export function holdPluginNameGrant(
  peer: MeshPeer,
  grantee: string,
  holder: string
): void {
  const cur = nameGrants.get(grantee);
  if (cur) {
    cur.holders.add(holder);
    return;
  }
  const gid = peer.grants.grant({
    id: 'plugin-names:' + grantee,
    grantee,
    root: homeOf(peer),
    types: [PLUGIN_NAME_RTYPE],
    rights: { read: true },
  });
  nameGrants.set(grantee, { gid, holders: new Set([holder]) });
}

/** That share ended; the grant goes with the last one. */
export function releasePluginNameGrant(
  peer: MeshPeer,
  grantee: string,
  holder: string
): void {
  const cur = nameGrants.get(grantee);
  if (!cur) return;
  cur.holders.delete(holder);
  if (cur.holders.size) return;
  peer.grants.revoke(cur.gid);
  nameGrants.delete(grantee);
}

/** The `plugin` collection, or null before the mesh is up. */
export function pluginCollection(): Collection<PluginDoc> | null {
  return _col;
}

/** The `plugin_name` collection, or null before the mesh is up. */
export function pluginNameCollection(): Collection<PluginNameDoc> | null {
  return _names;
}
