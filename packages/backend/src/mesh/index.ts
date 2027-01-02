/**
 * This server's mesh peer: its models, where its documents are kept
 * (./storage.ts), a WebSocket on /mesh for the server's own browser tabs and the
 * grants those tabs have, and what a stored document sets off (`@stored`,
 * ./stored.ts).
 *
 * Every stored change is also announced on the old `/ws` sync hub, for what
 * still listens there (dev-notes/plans/mesh-sole-channel.md, W7).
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
  isModelClass,
  type MeshPeer,
  type ModelClass,
} from '@fennsorenn/mesh';
import { WsServerTransport } from '@fennsorenn/mesh-transports/wsServer';
import { verifyClientToken } from '../auth/clients.js';
import { getDb } from '../db/index.js';
import { getIdentity, getMeshKeys } from '../multiplayer/identity.js';
import { nodeEd25519 } from '../multiplayer/nodeEd25519.js';
import { getResource } from '../sync/registry.js';
import { sync } from '../sync/index.js';
import { setAnimationClipCollection } from './assets.js';
import {
  initMeshRuntime,
  relayCollaboratorCues,
  resetMeshRuntime,
} from './runtime.js';
import { initServerStatus, resetServerStatus } from './status.js';
import { initMeshPlugins, resetMeshPlugins } from './plugins.js';
import {
  initMeshPluginCatalog,
  resetMeshPluginCatalog,
} from './pluginCatalog.js';
import { initMeshObsCommands, resetMeshObsCommands } from './obsCommands.js';
import { initMeshProjectArchive } from './projectArchiveCommands.js';
import { initMeshThemeFiles } from './themeFileCommands.js';
import { initMeshLibrary } from './libraryCommands.js';
import {
  initMeshHotkeyCommands,
  resetMeshHotkeyCommands,
} from './hotkeyCommands.js';
import { initRuntimeVariables, resetRuntimeVariables } from './variables.js';
import { initMeshSpawns, resetMeshSpawns } from './spawns.js';
import { dropOldGrants, refreshShareGrants } from './grants.js';
import { grantTabs } from './tabRights.js';
import { watchGuests } from './activation.js';
import { logicLifecycle } from '../logic/lifecycle.js';
import { refreshAllBehaviorManagers } from '../behaviors/refresh.js';
import { resetMeshStreams } from './streams.js';
import { docOfRow, MODELS } from '@vspark/shared/models';
import {
  initAudioOutput,
  resetAudioOutput,
  ServerViewerPresence,
} from '../audio_output/manager.js';
import { initVideoOutput, resetVideoOutput } from '../video_output/manager.js';
import type { SyncStorage } from '@fennsorenn/mesh-storage/typed';
import { adoptRows, openStorage } from './storage.js';
import {
  type Dto,
  getMeshCollection,
  placeFromRow,
  serverModels,
  setStoredCollection,
  setStoredPeer,
  type StoredBinding,
  storedBinding,
  type StoredClass,
} from './stored.js';
import { AUTOLOADED_STORED } from './stored.autoload.generated.js';

/** Every type this server stores: the `@stored` classes (./stored.ts),
 *  listed by `pnpm autoload` from their annotations. Order doesn't matter
 *  (dev-notes/plans/mesh-0.3-class-models.md): hydration is synchronous and
 *  the mesh places children that arrive before their parents. Read on first
 *  use, not on import: the stored classes' modules import this one. */
let _stored: readonly StoredBinding[] | null = null;
function storedTypes(): readonly StoredBinding[] {
  return (_stored ??= AUTOLOADED_STORED.map(storedBinding));
}

/** This server's own model classes: those with checks or a table. (The mesh's
 *  `share` type is stored too, but has no class of ours.) */
const ownModels = (): ModelClass[] => [
  ...(AUTOLOADED_STORED as readonly StoredClass[]).filter(isModelClass),
  ServerViewerPresence,
];

let _peer: MeshPeer | null = null;
let _storage: SyncStorage | null = null;
let _transport: WsServerTransport | null = null;
/** ICE servers for our tabs' direct links (STUN, and TURN with short-lived
 *  credentials from the rendezvous); sent in the welcome and on refresh. */
let _tabIce: unknown[] = [];

/** Hand our tabs new ICE servers (multiplayer/manager.ts, on each refresh). */
export function setTabIceServers(ice: unknown[]): void {
  _tabIce = ice;
  _transport?.push({ iceServers: ice });
}

/** Take rows written to SQLite directly (an imported project) into the mesh. */
export function takeInRows(): void {
  const { peerId } = getIdentity();
  for (const { rtype, id } of adoptRows(storedTypes(), peerId)) {
    const col = getMeshCollection(rtype);
    const row = getResource(rtype)?.load?.(id);
    const { meta } = getDb()
      .prepare('SELECT meta FROM mesh_docs WHERE id = ?')
      .get(id) as { meta: string };
    if (col && row)
      col.put(docOfRow(rtype, row), {
        v: (JSON.parse(meta) as { v: HLC }).v,
        place: placeFromRow(rtype, row),
      });
  }
}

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

/** Create this server's peer with everything it has stored. Idempotent. */
export function initBackendMesh(): MeshPeer {
  if (_peer) return _peer;
  const { peerId } = getIdentity();
  _transport = new WsServerTransport(peerId, {
    // Only enrolled browsers join (principle 9; see auth/clients.ts).
    authenticate: ({ token }) => verifyClientToken(token) !== null,
    welcome: () => ({ iceServers: _tabIce }),
  });
  const models = serverModels(MODELS, ownModels());
  const storage = openStorage(models, storedTypes());
  const peer = createMeshPeer({
    identity: { peerId, keys: getMeshKeys() },
    signatures: [nodeEd25519],
    models,
    transports: [_transport],
    // Blobs on disk, hashed with node:crypto (streaming blobs; project
    // export / import moves files of any size up to the 4 GiB default cap).
    blobStore: new DiskBlobStore(blobCacheDir(), blobCacheBytes()),
    hasher: nodeSha256,
    ...storage.config,
  });
  setStoredPeer(peer);
  _storage = storage;

  adoptRows(storedTypes(), peerId);
  // The storage hears of a change between the two: what has to see the row as
  // it was comes before it, what follows from the change after.
  const effects = storedTypes().map((b) => bindEffects(peer, b));
  storage.open(peer);
  for (const bindAfter of effects) bindAfter();
  dropOldGrants(peer);
  grantTabs(peer);
  refreshShareGrants(peer);
  // Runtime state (graph-driven param overrides) lives on its own
  // channel rather than in the stored types: it never touches SQLite, so it has no
  // table, no resource and no persistence tap. Registered here rather than at
  // the call site so a mesh peer cannot exist without it — a missing runtime
  // collection is silent, and the overrides simply stop arriving.
  initMeshRuntime(peer);
  relayCollaboratorCues(peer);
  initServerStatus(peer);
  watchGuests(peer, (id) => {
    logicLifecycle.onGuestsChanged(id);
    refreshAllBehaviorManagers();
  });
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
  _storage?.close();
  _storage = null;
  _peer = null;
  setStoredPeer(null);
  _transport = null;
  resetMeshRuntime();
  resetServerStatus();
  resetMeshPlugins();
  resetMeshPluginCatalog();
  resetMeshObsCommands();
  resetMeshHotkeyCommands();
  resetRuntimeVariables();
  resetMeshSpawns();
  resetMeshStreams();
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

/** Have what a type's `@stored` class says happen as its documents change. Only
 *  for our own: a copy of another home's document sets off nothing here, but
 *  that `onRemoving` hears of it. Returns what binds the part that comes after
 *  the storage. */
function bindEffects(peer: MeshPeer, b: StoredBinding): () => void {
  const col = peer.collection(b.rtype) as Collection<Dto>;
  setStoredCollection(b.rtype, col);
  const load = getResource(b.rtype)?.load;
  /** The document as it was before the change being stored. */
  let prev: Dto | undefined;
  col.onCommitted((c) => {
    if (c.op === 'remove') {
      // (Else only the record of a removal was forgotten.)
      if (!c.tombstoneCleared) b.onRemoving?.(c.id, c.dropped);
    } else if (b.withPrev && !c.cached) {
      const row = load?.(c.id);
      prev = row && docOfRow<Dto>(b.rtype, row);
    }
  });
  return () =>
    void col.onCommitted((c) => {
      if (c.cached || c.dropped || c.tombstoneCleared) return;
      const { op, id, doc } = c;
      const was = prev;
      // Once the set the write is in has committed: a set refused after this
      // leaves no side effect behind.
      if (op === 'remove')
        peer.afterCommit(() => {
          sync.document.remove(b.rtype, id);
          b.onRemoved?.(id);
        });
      else if (doc)
        peer.afterCommit(() => {
          sync.document.upsert(b.rtype, id);
          b.onSaved?.(doc, was);
        });
    });
}
