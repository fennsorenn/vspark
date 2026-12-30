/**
 * Backend mesh peer.
 *
 * Creates this server's @fennsorenn/mesh peer: one collection per `@stored`
 * class (the generated list in stored.autoload.generated.ts), persisted to
 * SQLite through the resource registry's save/remove by the onCommitted tap,
 * hydration from SQLite (own rows) and mesh_cache (cached documents of
 * mounted shares), a WS transport on /mesh for the server's own browser tabs,
 * and standing grants for those tabs, rooted at this server's home (grantee =
 * this server's peer id covers every `${peerId}#tab` via granteeCandidates).
 * The runtime, status, plugin and command modules open their collections from
 * initBackendMesh.
 *
 * The tap also echoes committed changes through the legacy sync hub (`/ws`);
 * that bridge goes with mesh-sole-channel W7.
 *
 * Bootstrap stamps: own rows hydrate with HLC stamps derived from their
 * updated_at (second granularity, c=0, n=serverPeerId), falling back to
 * created_at / 0 where a table has no timestamp, and without per-field
 * stamps; cached documents keep theirs in mesh_cache.
 */
import type { IncomingMessage } from 'http';
import {
  DiskBlobStore,
  nodeSha256,
  DEFAULT_BLOB_CACHE_BYTES,
  removeStaleBlobDirs,
} from './diskBlobStore.js';
import { getInstallDir } from '../routes/update.js';
import { join as joinPath } from 'node:path';
import type { Duplex } from 'stream';
import {
  type Collection,
  createMeshPeer,
  type HLC,
  type MeshPeer,
  SHARE_RTYPE,
  shareIdFor,
} from '@fennsorenn/mesh';
import { WsServerTransport } from '@fennsorenn/mesh-transports/wsServer';
import { verifyClientToken } from '../auth/clients.js';
import { getDb } from '../db/index.js';
import { getIdentity } from '../multiplayer/identity.js';
import { getResource } from '../sync/registry.js';
import { sync } from '../sync/index.js';
import { setAnimationClipCollection } from './assets.js';
import {
  initMeshRuntime,
  relayCollaboratorCues,
  resetMeshRuntime,
} from './runtime.js';
import {
  clearStatusOf,
  initServerStatus,
  resetServerStatus,
} from './status.js';
import { initMeshPlugins, resetMeshPlugins } from './plugins.js';
import {
  initMeshPluginCatalog,
  resetMeshPluginCatalog,
} from './pluginCatalog.js';
import { initMeshObsCommands, resetMeshObsCommands } from './obsCommands.js';
import {
  initMeshProjectArchive,
  resetMeshProjectArchive,
} from './projectArchiveCommands.js';
import {
  initMeshThemeFiles,
  resetMeshThemeFiles,
} from './themeFileCommands.js';
import { initMeshLibrary, resetMeshLibrary } from './libraryCommands.js';
import {
  initMeshHotkeyCommands,
  resetMeshHotkeyCommands,
} from './hotkeyCommands.js';
import { initRuntimeVariables, resetRuntimeVariables } from './variables.js';
import { initMeshSpawns, resetMeshSpawns } from './spawns.js';
import { resetMeshCollab } from './collab.js';
import { mountProjectsOfShare, mountsOfShare, shareOfDoc } from './mounts.js';
import { MODELS, MODELS_VERSION } from '@vspark/shared/models';
import { initAudioOutput, resetAudioOutput } from '../audio_output/manager.js';
import { initVideoOutput, resetVideoOutput } from '../video_output/manager.js';
import '../sync/resources.js'; // side effect: register the descriptors
import {
  type Dto,
  getMeshCollection,
  rowExists,
  setStoredCollection,
  setStoredPeer,
  type StoredBinding,
  storedBinding,
  storedPeer,
  type TabRights,
} from './stored.js';
import { AUTOLOADED_STORED } from './stored.autoload.generated.js';

export type { TabRights };

/** Every type this server stores: the `@stored` classes (./stored.ts),
 *  listed by `pnpm autoload` from their annotations. Order doesn't matter
 *  (dev-notes/plans/mesh-0.3-class-models.md): hydration is synchronous and
 *  the mesh places children that arrive before their parents. Read on first
 *  use, not on import: the stored classes' modules import this one. */
let _stored: readonly StoredBinding[] | null = null;
function storedTypes(): readonly StoredBinding[] {
  return (_stored ??= AUTOLOADED_STORED.map(storedBinding));
}

/** Echo guard for the legacy bridge: ids currently being persisted from a
 *  mesh apply — the sync.onDocument mirror skips them so the tap's own
 *  legacy upsert can't loop back into the mesh. */
const applyingFromMesh = new Set<string>();

let _peer: MeshPeer | null = null;
let _transport: WsServerTransport | null = null;
/** ICE servers for our tabs' direct links (STUN, and TURN with short-lived
 *  credentials from the rendezvous); sent in the welcome and on refresh. */
let _tabIce: unknown[] = [];

/** Hand our tabs new ICE servers (multiplayer/manager.ts, on each refresh). */
export function setTabIceServers(ice: unknown[]): void {
  _tabIce = ice;
  _transport?.push({ iceServers: ice });
}
/** rtype → timestamp column used for bootstrap stamps (cached at bind time). */
const TS_COLS = new Map<string, string | undefined>();

/** Mirror one persisted row into the mesh replica with its row-derived
 *  stamp, for rows written to SQLite directly (a project archive import). */
export function mirrorIntoMesh(rtype: string, id: string): void {
  const col = getMeshCollection(rtype);
  const b = storedTypes().find((x) => x.rtype === rtype);
  const r = getResource(rtype);
  if (!col || !b || !r?.load) return;
  const dto = r.load(id);
  if (!dto) return;
  const tsCol = TS_COLS.get(rtype);
  const row = tsCol
    ? (getDb()
        .prepare(
          `SELECT strftime('%s', ${tsCol}) AS ts FROM ${b.table} WHERE id = ?`
        )
        .get(id) as { ts: string | number | null } | undefined)
    : undefined;
  const t = row?.ts ? Number(row.ts) * 1000 : 0;
  col.put(dto, { v: { t, c: 0, n: getIdentity().peerId } });
}

/** Resurrect window: tombstones older than this are pruned — a peer offline
 *  longer may resurrect a deletion on reconnect (accepted trade-off, §8.7). */
const TOMBSTONE_MAX_AGE_DAYS = 30;

/** Persist a tombstone with where the entity sat (`ancestors`, nearest first):
 *  subtree-scoped grants can only be checked against the old position, which
 *  the containment index forgets on removal (migration 042). */
function saveTombstone(
  rtype: string,
  id: string,
  v: HLC,
  ancestors?: string[]
): void {
  getDb()
    .prepare(
      `INSERT INTO mesh_tombstones (rtype, id, v_t, v_c, v_n, ancestors)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(rtype, id) DO UPDATE SET
         v_t = excluded.v_t, v_c = excluded.v_c, v_n = excluded.v_n,
         ancestors = excluded.ancestors,
         deleted_at = datetime('now')`
    )
    .run(
      rtype,
      id,
      v.t,
      v.c,
      v.n,
      ancestors?.length ? JSON.stringify(ancestors) : null
    );
}

function clearTombstone(rtype: string, id: string): void {
  getDb()
    .prepare('DELETE FROM mesh_tombstones WHERE rtype = ? AND id = ?')
    .run(rtype, id);
}

// --- persisted caches ----------------------------------------------------------
//
// Decided (user, 2026-12-23): mounted caches persist, so a mounted scene can
// be shown (streamed) while its author is offline. A cache still ends with
// its share (withdrawn) or its last mount: the mesh then drops its documents,
// and the tap deletes their rows. Generic: one `mesh_cache` row per cached
// document, with its stamps, under the share it is cached in.

/** The share a committed document of `rtype` is cached under, if it is a
 *  cached document of another home (not ours, not a share document). On a
 *  server, the mesh holds a cache only while a mount keeps its share
 *  subscribed, so every such document is under a mounted share. */
function cacheShareOf(rtype: string, id: string): string | undefined {
  const peer = storedPeer();
  if (!peer || rtype === SHARE_RTYPE || peer.isOwnHome(rtype, id)) return;
  return shareOfDoc(peer, rtype, id)?.id;
}

function saveCached(col: Collection<Dto>, id: string, shareId: string): void {
  const doc = col.replica.raw(id);
  const v = col.replica.rootStamp(id);
  if (doc === undefined || !v) return;
  const paths = col.replica.pathStampsOf(id);
  getDb()
    .prepare(
      `INSERT INTO mesh_cache (rtype, id, share_id, doc, meta)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(rtype, id) DO UPDATE SET
         share_id = excluded.share_id, doc = excluded.doc, meta = excluded.meta`
    )
    .run(
      col.rtype,
      id,
      shareId,
      JSON.stringify(doc),
      JSON.stringify(paths ? { v, paths } : { v })
    );
}

function removeCached(rtype: string, id: string): void {
  getDb()
    .prepare('DELETE FROM mesh_cache WHERE rtype = ? AND id = ?')
    .run(rtype, id);
}

function removeCacheOfShare(shareId: string): void {
  getDb().prepare('DELETE FROM mesh_cache WHERE share_id = ?').run(shareId);
}

/** Boot: put the persisted caches back into the replica, as cached
 *  documents with the stamps they had. After every binding has hydrated, so
 *  the share documents place the shared roots under them and the mounts are
 *  known; the rows of a share that is gone or has no mount left go. The
 *  author's next complete snapshot brings the cache in line (phase 4 cache
 *  rule). */
function hydrateCaches(peer: MeshPeer): void {
  const db = getDb();
  const shareIds = (
    db.prepare('SELECT DISTINCT share_id FROM mesh_cache').all() as {
      share_id: string;
    }[]
  ).map((r) => r.share_id);
  const shares = getMeshCollection(SHARE_RTYPE);
  let hydrated = 0;
  for (const shareId of shareIds) {
    if (!shares?.get(shareId) || !mountsOfShare(peer, shareId).length) {
      removeCacheOfShare(shareId);
      continue;
    }
    for (const row of db
      .prepare(
        'SELECT rtype, id, doc, meta FROM mesh_cache WHERE share_id = ? ORDER BY rowid'
      )
      .all(shareId) as {
      rtype: string;
      id: string;
      doc: string;
      meta: string;
    }[]) {
      const col = getMeshCollection(row.rtype);
      if (!col) {
        removeCached(row.rtype, row.id);
        continue;
      }
      try {
        const meta = JSON.parse(row.meta) as {
          v: HLC;
          paths?: Record<string, HLC>;
        };
        col.put(JSON.parse(row.doc) as Dto, { v: meta.v, paths: meta.paths });
        hydrated++;
      } catch (e) {
        console.warn(
          `[mesh] cached ${row.rtype}:${row.id} not restored: ${(e as Error).message}`
        );
        removeCached(row.rtype, row.id);
      }
    }
  }
  if (hydrated) console.log(`[mesh] hydrated ${hydrated} cached document(s)`);
}

/** Grant this server's tabs `rights` on the documents of `types` in this
 *  server's tree (rooted at its home). A grant to the server's own id covers
 *  its participants (its tabs) and no one else; grants are a whitelist, so a
 *  type without one is unreachable from tabs. The id is derived from the
 *  rights (`tabs:<r|u|c|d letters>`), so granting a group again replaces it. */
export function grantTabs(
  peer: MeshPeer,
  types: readonly string[],
  rights: TabRights
): string {
  return peer.grants.grant({
    id: 'tabs:' + rightsKey(rights),
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types,
    rights,
  });
}

/** `rucd`-style letters for a set of rights, in that order. */
function rightsKey(r: TabRights): string {
  return (
    (r.read ? 'r' : '') +
    (r.update ? 'u' : '') +
    (r.create ? 'c' : '') +
    (r.delete ? 'd' : '')
  );
}

/** One tab grant per distinct set of rights among the bindings. */
function grantTabsForBindings(
  peer: MeshPeer,
  bindings: readonly StoredBinding[]
): void {
  const groups = new Map<string, { rights: TabRights; types: string[] }>();
  for (const b of bindings) {
    const key = rightsKey(b.clients);
    const g = groups.get(key) ?? { rights: b.clients, types: [] };
    g.types.push(b.rtype);
    groups.set(key, g);
  }
  for (const g of groups.values()) grantTabs(peer, g.types, g.rights);
}

/** Create + hydrate the backend mesh peer. Idempotent. */
/** Where the blob cache lives: `<install dir>/blob-cache/<pid>`, or under
 *  VSPARK_BLOBS_DIR (tests, custom installs). One folder per process, so two
 *  backends on one install (or parallel test workers) never empty each
 *  other's; folders of processes that are gone are removed. */
function blobCacheDir(): string {
  const base =
    process.env.VSPARK_BLOBS_DIR ?? joinPath(getInstallDir(), 'blob-cache');
  removeStaleBlobDirs(base);
  return joinPath(base, String(process.pid));
}

/** Cap of the blob cache in bytes (VSPARK_BLOB_CACHE_BYTES overrides). */
function blobCacheBytes(): number {
  const v = Number(process.env.VSPARK_BLOB_CACHE_BYTES);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_BLOB_CACHE_BYTES;
}

/** The rows of one set this server decides are written as a unit: a
 *  savepoint around its taps, rolled back when one of them throws (the mesh
 *  then refuses the whole set). Savepoints, not BEGIN: sets nest (a tap's
 *  own writes, e.g. the removeTree of a remove's dependents, join the set it
 *  runs in), and a route may already hold a transaction. */
let setDepth = 0;
function commitSet(apply: () => void): void {
  const sp = `mesh_set_${setDepth++}`;
  const db = getDb();
  db.exec(`SAVEPOINT ${sp}`);
  try {
    apply();
    db.exec(`RELEASE ${sp}`);
  } catch (e) {
    db.exec(`ROLLBACK TO ${sp}`);
    db.exec(`RELEASE ${sp}`);
    throw e;
  } finally {
    setDepth--;
  }
}

export function initBackendMesh(): MeshPeer {
  if (_peer) return _peer;
  const { peerId } = getIdentity();
  getDb()
    .prepare(
      `DELETE FROM mesh_tombstones
       WHERE deleted_at < datetime('now', '-${TOMBSTONE_MAX_AGE_DAYS} days')`
    )
    .run();
  _transport = new WsServerTransport(peerId, {
    // Only enrolled browsers join (principle 9; see auth/clients.ts).
    authenticate: ({ token }) => verifyClientToken(token) !== null,
    welcome: () => ({ iceServers: _tabIce }),
  });
  const peer = createMeshPeer({
    identity: { peerId },
    models: MODELS,
    modelsVersion: MODELS_VERSION,
    transports: [_transport],
    // Blobs on disk, hashed with node:crypto (streaming blobs; project
    // export / import moves files of any size up to the 4 GiB default cap).
    blobStore: new DiskBlobStore(blobCacheDir(), blobCacheBytes()),
    hasher: nodeSha256,
    commitSet,
  });
  setStoredPeer(peer);

  for (const b of storedTypes()) bindCollection(peer, peerId, b);
  hydrateCaches(peer);
  // A grant to our own id covers our tabs and no one else: what they may do.
  grantTabsForBindings(peer, storedTypes());
  // Runtime state (graph-driven param overrides) lives on its own retained
  // channel rather than in the stored types: it never touches SQLite, so it has no
  // table, no resource and no persistence tap. Registered here rather than at
  // the call site so a mesh peer cannot exist without it — a missing runtime
  // collection is silent, and the overrides simply stop arriving.
  initMeshRuntime(peer);
  relayCollaboratorCues(peer, (sceneId, author) =>
    mountProjectsOfShare(peer, shareIdFor(author, sceneId))
  );
  initServerStatus(peer);
  initMeshPlugins(peer);
  initMeshPluginCatalog(peer);
  initMeshObsCommands(peer);
  initMeshProjectArchive(peer);
  initMeshThemeFiles(peer);
  initMeshLibrary(peer);
  initMeshHotkeyCommands(peer);
  initRuntimeVariables(peer);
  initMeshSpawns(peer);
  initAudioOutput(peer);
  initVideoOutput(peer);
  // The animation-clip asset follow-up re-points sourceFilePath through the
  // store once a fetched blob lands.
  const animCol = getMeshCollection('animation_clip');
  if (animCol) setAnimationClipCollection(animCol);

  _peer = peer;
  return peer;
}

export function getMeshPeer(): MeshPeer | null {
  return _peer;
}

/** A project document this server holds: one of its own (projects are
 *  never shared; peer-owned project rows, migration 040, are gone since
 *  076). */
export function isHomeProject(id: unknown): boolean {
  return (
    typeof id === 'string' &&
    getMeshCollection('project')?.get(id) !== undefined
  );
}

/** A bound document collection (for REST routes writing through the store). */
export { getMeshCollection };

/** Tear down the backend mesh peer + bound collections so a fresh
 *  `initBackendMesh()` rebuilds from a clean slate. Used by the test harness to
 *  isolate per-test state (the peer is otherwise memoised for the process). */
export function resetBackendMesh(): void {
  _peer?.close();
  _peer = null;
  setStoredPeer(null);
  _transport = null;
  resetMeshRuntime();
  resetServerStatus();
  resetMeshPlugins();
  resetMeshPluginCatalog();
  resetMeshObsCommands();
  resetMeshProjectArchive();
  resetMeshThemeFiles();
  resetMeshLibrary();
  resetMeshHotkeyCommands();
  resetRuntimeVariables();
  resetMeshSpawns();
  resetMeshCollab();
  resetAudioOutput();
  resetVideoOutput();
}

/** HTTP 'upgrade' branch for the /mesh path. */
export function meshUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer
): void {
  _transport?.upgrade(req, socket, head);
}

function bindCollection(
  peer: MeshPeer,
  peerId: string,
  b: StoredBinding
): Collection<Dto> {
  const r = getResource(b.rtype);
  // The mesh opens its own `share` collection itself; bindings of other
  // types add their checks.
  const col =
    b.rtype === SHARE_RTYPE
      ? peer.collection<Dto>(b.rtype)
      : peer.collection<Dto>(b.rtype, { validate: b.check });
  setStoredCollection(b.rtype, col);
  if (!r?.load) return col;

  // Persistence tap: committed mesh state → SQLite, generically — then echo
  // through the legacy sync hub so this backend's own (legacy) tabs see the
  // change live. The guard keeps the bridge mirror from looping it back.
  // Removes of what this server is the home of also persist their HLC
  // tombstone so a restart can't resurrect entities deleted while a peer was
  // offline; removes in a cache do not (`cached`).
  // Cached docs (another home's subtree under a share we mount) are kept in
  // mesh_cache instead of the binding's table (see cacheShareOf).
  col.onCommitted((c) => {
    const key = `${b.rtype}:${c.id}`;
    // Side effects (the legacy echo, onSaved / onRemoved) wait until the set
    // the write is in has committed: a set refused after this tap ran rolls
    // its rows back, and leaves none of them behind. The echo guard is held
    // again while they run.
    const echoAfterCommit = (fn: () => void) =>
      peer.afterCommit(() => {
        applyingFromMesh.add(key);
        try {
          fn();
        } finally {
          applyingFromMesh.delete(key);
        }
      });
    applyingFromMesh.add(key);
    try {
      if (c.op === 'remove' && b.rtype === SHARE_RTYPE)
        // Its cache goes with it (the mesh drops the documents too).
        removeCacheOfShare(c.id);
      if (c.op === 'remove' && c.tombstoneCleared) {
        // Only a delete record was forgotten (a complete snapshot for its
        // scope, or a drop): its row goes too.
        clearTombstone(b.rtype, c.id);
      } else if (c.op === 'remove' && c.dropped) {
        // Dropped: this server stopped holding a cached document (an
        // unsubscribe, a lost grant, a complete snapshot that lacked it, a
        // drop from where it came from). The peer forgets the whole subtree
        // itself, children first; the document lives on at its home, so no
        // tombstone, and none left over from before.
        b.onRemoving?.(c.id, true);
        clearStatusOf(c.id);
        removeCached(b.rtype, c.id);
        if (b.persists && !rowExists(b.table, c.id)) return;
        r.remove?.(c.id);
        clearTombstone(b.rtype, c.id);
        echoAfterCommit(() => {
          sync.document.remove(b.rtype, c.id);
          b.onRemoved?.(c.id);
        });
      } else if (c.op === 'remove') {
        b.onRemoving?.(c.id);
        // Dependents first, while their rows still exist: a node's behaviors,
        // effects, clips and graphs go through their collections (each with a
        // tombstone) instead of being cascade-deleted by the database, which
        // would leave their documents alive in every replica. A tab's delete
        // usually removed them already in the same undo action — then this is
        // a no-op. Not for a share: what sits under it is the cached subtree
        // of another home, which the mesh drops itself (removing it here
        // would ask its home to delete it).
        if (b.rtype !== SHARE_RTYPE) peer.removeTree(c.id);
        clearStatusOf(c.id);
        if (c.cached) removeCached(b.rtype, c.id);
        if (b.persists && !rowExists(b.table, c.id)) return; // never persisted
        r.remove?.(c.id);
        // A lasting delete record only for what this server is the home
        // of: a cache's tombstone stays in memory (it keeps LWW right
        // against ops in flight) and goes with a restart or the next
        // complete snapshot.
        if (c.v && !c.cached) saveTombstone(b.rtype, c.id, c.v, c.ancestors);
        echoAfterCommit(() => {
          sync.document.remove(b.rtype, c.id);
          b.onRemoved?.(c.id);
        });
      } else if (c.doc) {
        // A cached document of another home: kept in mesh_cache, never in
        // the binding's table, and none of our side effects run for it.
        const cacheShare = cacheShareOf(b.rtype, c.id);
        if (cacheShare !== undefined) {
          saveCached(col, c.id, cacheShare);
          return;
        }
        if (b.persists && !b.persists(c.doc)) return;
        const prev = b.withPrev ? r.load?.(c.id) : undefined;
        // Before persisting: a throw here nacks the write and restores the
        // pre-write state on the author.
        b.beforeSave?.(c.doc);
        r.save?.(c.doc);
        clearTombstone(b.rtype, c.id);
        const doc = c.doc;
        echoAfterCommit(() => {
          sync.document.upsert(b.rtype, c.id);
          b.onSaved?.(doc, prev);
        });
      }
    } finally {
      applyingFromMesh.delete(key);
    }
  });

  // Legacy bridge (parallel-run keystone, §9.3): every legacy mutation
  // (REST routes persist + emit sync.document) is mirrored into the mesh
  // replica so it stays current and fans out to mesh subscribers. `put`
  // skips the persistence tap — the row is already in SQLite. Legacy removes
  // persist their tombstone too (the legacy reconcile path is being cut).
  sync.onDocument((env) => {
    if (env.rtype !== b.rtype) return;
    if (applyingFromMesh.has(`${b.rtype}:${env.key}`)) return;
    const v = env.v ?? { t: Date.now(), c: 0, n: peerId };
    if (env.op === 'remove') {
      col.putTombstone(env.key, v);
      saveTombstone(b.rtype, env.key, v);
    } else if (env.data) col.put(env.data as Dto, { v });
  });

  // Hydrate with stamps derived from the row's timestamp column.
  const db = getDb();
  const columns = db.prepare(`PRAGMA table_info(${b.table})`).all() as {
    name: string;
  }[];
  const tsCol = ['updated_at', 'created_at'].find((name) =>
    columns.some((c) => c.name === name)
  );
  TS_COLS.set(b.rtype, tsCol);
  const rows = db
    .prepare(
      tsCol
        ? `SELECT id, strftime('%s', ${tsCol}) AS ts FROM ${b.table}`
        : `SELECT id, 0 AS ts FROM ${b.table}`
    )
    .all() as { id: string; ts: string | number | null }[];
  let hydrated = 0;
  for (const row of rows) {
    const dto = r.load(row.id);
    if (!dto) continue;
    const t = row.ts ? Number(row.ts) * 1000 : 0;
    col.put(dto, { v: { t, c: 0, n: peerId } });
    hydrated++;
  }
  if (hydrated) console.log(`[mesh] hydrated ${hydrated} ${b.rtype} row(s)`);

  // Re-hydrate persisted tombstones (order vs docs is irrelevant — LWW).
  for (const t of db
    .prepare(
      'SELECT id, v_t, v_c, v_n, ancestors FROM mesh_tombstones WHERE rtype = ?'
    )
    .all(b.rtype) as {
    id: string;
    v_t: number;
    v_c: number;
    v_n: string;
    ancestors: string | null;
  }[])
    col.putTombstone(
      t.id,
      { t: t.v_t, c: t.v_c, n: t.v_n },
      t.ancestors ? (JSON.parse(t.ancestors) as string[]) : undefined
    );
  return col;
}
