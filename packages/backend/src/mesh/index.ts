/**
 * Backend mesh peer — parallel-run scaffold.
 *
 * Creates this server's @fennsorenn/mesh peer: collections for the five document
 * rtypes (persisted through the resource registry's generic save/remove via
 * the onCommitted tap), hydration from SQLite, a WS transport on /mesh for
 * the server's own browser tabs, and standing grants for those tabs, rooted
 * at this server's home (grantee = this server's peer id covers every
 * `${peerId}#tab` via granteeCandidates).
 *
 * Runs ALONGSIDE the legacy multiplayer/sync system — nothing is unplugged
 * yet. Migration plan: dev-notes/plans/mesh-sync-refactor.md §8.
 *
 * Bootstrap stamps: rows hydrate with HLC stamps derived from their
 * updated_at (second granularity, c=0, n=serverPeerId), falling back to
 * created_at / 0 where a table has no timestamp. Real end-to-end HLC
 * persistence (a sync_v column) lands with the reconcile step; until then a
 * restart re-derives the same deterministic ordering.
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
  isClientParticipant,
  type MeshPeer,
  SHARE_RTYPE,
  shareIdFor,
  type ValidateContext,
} from '@fennsorenn/mesh';
import { WsServerTransport } from '@fennsorenn/mesh-transports/wsServer';
import { verifyClientToken } from '../auth/clients.js';
import { getDb } from '../db/index.js';
import { getIdentity } from '../multiplayer/identity.js';
import { getResource } from '../sync/registry.js';
import { sync } from '../sync/index.js';
import {
  queueCollabAssetFollowUp,
  queueAnimationAssetFollowUp,
  setAnimationClipCollection,
} from './assets.js';
import {
  guardClientSceneNode,
  guardClientComposeLayer,
  guardClientNodeChild,
} from './docGuards.js';
import { runtimeOverrideManager } from '../runtime_overrides/manager.js';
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
import { emitProjectLoaded } from '../plugins/projectEvents.js';
import { projectActivationChanged } from '../projects/activation.js';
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
import {
  guardPluginAccount,
  guardPluginApp,
} from '../plugins/accounts/guards.js';
import {
  appFieldsOf,
  pluginAccountLifecycle,
} from '../plugins/accounts/store.js';
import { initRuntimeVariables, resetRuntimeVariables } from './variables.js';
import { initMeshSpawns, resetMeshSpawns } from './spawns.js';
import { normalizeEmotionProfileDoc } from '@vspark/shared/emotionDetection';
import {
  persistentVariableId,
  runtimeVariableId,
  variableRef,
} from '@vspark/shared/variables';
import { refreshAllBehaviorManagers } from '../behaviors/refresh.js';
import { logicLifecycle } from '../logic/lifecycle.js';
import { actionLifecycle, guardAction } from '../actions/lifecycle.js';
import { behaviorGraphLifecycle } from '../behaviors/graphLifecycle.js';
import { validateBehaviorGraph } from '../behaviors/storedGraph.js';
import { validateDescriptor } from '../logic/manager.js';
import {
  toGraphDescriptor,
  type GraphDescriptorDoc,
} from '@vspark/shared/signal';
import { validateFeedConfig } from '@vspark/shared/feedValidation';
import { guardPartMove } from '../composites/guard.js';
import { broadcastBus } from '../broadcast/bus.js';
import { resetMeshCollab } from './collab.js';
import {
  mountProjectsOfShare,
  mountsOfShare,
  shareOfDoc,
  sharedRoot,
} from './mounts.js';
import { MODELS, MODELS_VERSION } from '@vspark/shared/models';
import {
  AUDIO_MODES,
  audioSettingsId,
  type AudioMode,
} from '@vspark/shared/audioOutput';
import { initAudioOutput, resetAudioOutput } from '../audio_output/manager.js';
import { clampOffAirFps, videoSettingsId } from '@vspark/shared/videoOutput';
import { initVideoOutput, resetVideoOutput } from '../video_output/manager.js';
import '../sync/resources.js'; // side effect: register the descriptors

type Dto = Record<string, unknown>;

/** What only this server adds to a document type declared in
 *  `@vspark/shared/models` (parent, channels and clock fields come from there). */
interface RtypeBinding {
  rtype: string;
  table: string;
  /** Checks that need this server's data, run after the shared declaration's
   *  on the composed document of every committed write, whatever its shape (a
   *  tab's field edit, a REST patch, a collab peer's upsert). Throw to refuse:
   *  the write is nacked and rolled back on its author. Return a different
   *  document to correct it. `origin` is the participant the write came from
   *  (our own id for local writes); `decides` says whether this server
   *  decides the write (the document's tree is ours), and `store` is where
   *  lookups of other documents go. Side effects go through `afterCommit`,
   *  so a refused write leaves none behind. */
  validate?: (data: unknown, ctx: ValidateContext<Dto>) => Dto;
  /** Runs in the persistence tap right before the row is saved (a throw
   *  nacks the write, like a failing save). For what the save itself needs
   *  in SQLite (a row a foreign key points at), not for side effects: inside
   *  a set it is rolled back with the set. */
  beforeSave?: (dto: Dto) => void;
  /** Whether a committed doc of this server's home is persisted in the
   *  binding's table. A cached doc (the subtree of a share another home made
   *  with us) never reaches it: the tap stores it in `mesh_cache` instead
   *  (see `cacheShareOf`), so domain tables hold only our own documents.
   *  Some predicates only check that a row a foreign key points at exists. */
  persists?: (dto: Dto) => boolean;
  /** What this server's own tabs may do on the collection. Grants are a
   *  whitelist: tabs get exactly these rights and nothing else. */
  clients: TabRights;
  /** Side effects of a committed document, whoever authored it (a REST
   *  route, a tab, an undo, a collab peer) — they come from the persistence
   *  tap, never from a route, or a write that bypasses the route would skip
   *  them. `onRemoving` runs in the tap before the row is deleted; `onSaved`
   *  and `onRemoved` run once the set the write is in has committed
   *  (`MeshPeer.afterCommit`), so a refused set triggers neither. */
  onSaved?: (dto: Dto, prev?: Dto) => void;
  /** `dropped`: this server only stopped holding a cached copy (the
   *  document lives on at its home), as opposed to a real remove. */
  onRemoving?: (id: string, dropped?: boolean) => void;
  onRemoved?: (id: string) => void;
  /** Hand `onSaved` the document as it was persisted before this write (read
   *  back from SQLite ahead of the save; undefined on a create). For side
   *  effects that depend on what changed rather than on the new state alone. */
  withPrev?: boolean;
}

/** camera_view layers show a camera by id — a reference, not containment, so
 *  removeTree can't see them. They go with their camera, through their
 *  collection while the rows still exist (each gets its tombstone; the
 *  database would otherwise cascade-delete the row and leave the document). */
function removeCameraViewsOf(nodeId: string): void {
  const layers = COLLECTIONS.get('compose_layer');
  if (!layers) return;
  for (const { id } of getDb()
    .prepare('SELECT id FROM compose_layers WHERE camera_node_id = ?')
    .all(nodeId) as { id: string }[])
    if (layers.get(id)) layers.remove(id);
}

/** Runtime overrides target a doc by id and outlive its row, so they go
 *  with it. Only scene nodes and compose layers can carry overrides
 *  (ParamTargetKind). */
const clearOverridesOf =
  (rtype: 'scene_node' | 'compose_layer') =>
  (id: string): void =>
    runtimeOverrideManager.clearAllForTarget(rtype, id);

export type TabRights = {
  read?: boolean;
  update?: boolean;
  create?: boolean;
  delete?: boolean;
};
/** Tabs author these documents (mesh write helpers in frontend/src/mesh/). */
const TAB_AUTHORED: TabRights = {
  read: true,
  update: true,
  create: true,
  delete: true,
};
/** Servers write these; tabs display them and remove them only together with
 *  the node they belong to. */
const TAB_READ_DELETE: TabRights = { read: true, delete: true };

const rowExists = (table: string, id: unknown): boolean =>
  !!getDb()
    .prepare(`SELECT 1 FROM ${table} WHERE id = ?`)
    .get(id as string);

/** Is this server the home of the document: does its tree end at this
 *  server's home? The `persists` predicates keep what is ours; a cached
 *  document (placed under a share document, whose home is the remote one)
 *  is stored in mesh_cache (see cacheShareOf). A document whose tree this
 *  server cannot place yet (a child applied before its parent) counts as
 *  ours (MeshPeer.isOwnHome). */
const homeHere = (rtype: string, id: unknown): boolean =>
  typeof id === 'string' && !!_homePeer?.isOwnHome(rtype, id);

const BINDINGS: RtypeBinding[] = [
  {
    // What other homes share with this server (the built-in mesh `share`
    // document, @fennsorenn/mesh share.ts). The mesh writes them from grant
    // delivery; tabs read them ("Shared with you"). First, so the shares are
    // held when the scene nodes that mount them hydrate (the mesh handles
    // either order; this only spares a transient).
    rtype: SHARE_RTYPE,
    clients: { read: true },
    table: 'mesh_shares',
    persists: () => true,
  },
  {
    rtype: 'scene_node',
    clients: TAB_AUTHORED,
    // A mount (a scene node with components.remoteRef) is an ordinary
    // document of ours: deleting it removes it from its project, and the
    // mesh drops the share's subscription once no mount points at it.
    // Our camera views of a camera in a cached scene go when the camera is
    // removed at its home, not when our cache of it is dropped (the share
    // ended, the last mount went): the views are our documents, and the
    // camera may come back with the cache (*inferred*).
    onRemoving: (id, dropped) => {
      clearOverridesOf('scene_node')(id);
      if (!dropped) removeCameraViewsOf(id);
    },
    // A scene root's properties are its runtime settings: the running bus
    // re-reads them whoever wrote them.
    onSaved: (d) => {
      if (d.kind === 'scene') broadcastBus.reloadSceneSettings(d.id as string);
    },
    table: 'scene_nodes',
    // Incoming collab docs carry the AUTHOR's project id, and they KEEP it: a
    // document has exactly one truth, so re-scoping it here would give one id
    // different content on two peers (mesh.md principle 2). They are cached
    // in the replica and mesh_cache, not in this table, so no foreign key
    // asks for the author's project.
    //
    // The file path is a different matter and is still localized: it names a
    // file on the SENDER's disk, which is not a fact about the document so much
    // as a pointer into a store we do not share. The follow-up
    // (mesh/assets.ts) fetches the content over the blob protocol and re-points
    // the row at our /uploads/_shared URL once it lands; we keep our existing
    // local path in the interim (so a converged _shared URL isn't clobbered),
    // and a node with no prior path takes the owner path verbatim until the
    // follow-up corrects it. This is the one remaining rewrite in validate; it
    // goes when documents reference blobs by hash (audit P#13).
    validate: (data, { origin, prev, decides, store, afterCommit }) => {
      let d = { ...(data as Dto) };
      // Composite parts stay in their container, whoever writes (see
      // composites/guard.ts).
      guardPartMove('scene_node', d, prev, (id) => store.get('scene_node', id));
      // Writes from a browser tab bypass the REST route, so its
      // server-authoritative checks run here instead, on the document the
      // write would leave behind — a throw nacks the write and the client
      // rolls its optimistic copy back. Only where this server decides the
      // write: a tab's write to a scene mounted from a peer is decided (and
      // checked) by its author.
      if (decides && isClientParticipant(origin))
        d = guardClientSceneNode(d, store);
      const rootId =
        typeof d.rootSceneNodeId === 'string' ? d.rootSceneNodeId : undefined;
      if (!rootId || !_homePeer) return d;
      // A doc of a scene shared with us (a collab scene: its share's root is
      // the scene root). The document stays as the author wrote it.
      if (!sharedRoot(_homePeer, rootId)) return d;
      const incoming = typeof d.filePath === 'string' ? d.filePath : null;
      if (incoming) {
        // queueCollabAssetFollowUp skips when we already hold the content
        // (managed asset at this path, or a _shared/<hash> we already have),
        // so this is safe to queue unconditionally.
        const id = d.id as string;
        afterCommit(() => queueCollabAssetFollowUp(id, incoming, rootId));
        const kept = typeof prev?.filePath === 'string' ? prev.filePath : null;
        if (kept && kept !== incoming) d.filePath = kept;
      }
      return d;
    },
    // What we persist here is what this server is the home of (mounts
    // included). A cached scene or object of another home goes to
    // mesh_cache instead (see cacheShareOf).
    persists: (d) => homeHere('scene_node', d.id),
  },
  {
    rtype: 'behavior',
    clients: TAB_AUTHORED,
    // Attaching, reconfiguring or detaching a behavior starts, restarts or
    // tears down its signal graph. Each manager re-reads the full row set, so
    // the refresh is idempotent; on remove it runs after the row is gone.
    // First its STORED graph is kept in step (created when missing, rebuilt
    // on a shape change of an unmodified graph) — which needs the document as
    // it was, hence withPrev. The graph is a child document (logic parented to
    // the behavior), so removing the behavior removes it through removeTree.
    withPrev: true,
    onSaved: (d, prev) => {
      behaviorGraphLifecycle.onCommitted(d, prev);
      refreshAllBehaviorManagers();
    },
    onRemoved: () => refreshAllBehaviorManagers(),
    // Tabs author behaviors directly now, so the route's owner check runs here
    // — and it matters more than for effects, because a committed behavior doc
    // makes the onCommitted tap instantiate its signal graph.
    validate: (data, { origin, decides, store }) =>
      decides && isClientParticipant(origin)
        ? guardClientNodeChild(data as Dto, 'behavior', store)
        : (data as Dto),
    table: 'behaviors',
    persists: (d) => rowExists('scene_nodes', d.nodeId),
  },
  {
    rtype: 'camera_effect',
    clients: TAB_AUTHORED,
    // Tabs author effects directly now, so the route's owner check has to run
    // here too — see guardClientNodeChild. Collab peers are servers, not
    // clients, and their docs are gated by `persists` instead.
    validate: (data, { origin, decides, store }) =>
      decides && isClientParticipant(origin)
        ? guardClientNodeChild(data as Dto, 'camera_effect', store)
        : (data as Dto),
    table: 'camera_effects',
    persists: (d) => rowExists('scene_nodes', d.nodeId),
  },
  {
    rtype: 'compose_layer',
    clients: TAB_AUTHORED,
    onRemoving: clearOverridesOf('compose_layer'),
    table: 'compose_layers',
    // Tabs author layers directly (so they land on the authoring tab's undo
    // stack), bypassing the REST route — so its server-owned fields are
    // re-derived here instead. Collab peers are servers, not clients. A feed
    // layer's template/css must compile whoever wrote it: refusing it nacks
    // the write instead of storing markup that renders nothing.
    validate: (data, { origin, prev, decides, store }) => {
      const d =
        decides && isClientParticipant(origin)
          ? guardClientComposeLayer({ ...(data as Dto) }, store)
          : (data as Dto);
      guardPartMove('compose_layer', d, prev, (id) =>
        store.get('compose_layer', id)
      );
      const err = validateFeedConfig(d.config);
      if (err) throw new Error(err);
      return d;
    },
    persists: (d) => rowExists('projects', d.projectId),
  },
  {
    rtype: 'track_clip',
    clients: TAB_AUTHORED,
    table: 'track_clips',
    persists: (d) =>
      typeof d.ownerNodeId === 'string'
        ? rowExists('scene_nodes', d.ownerNodeId)
        : typeof d.ownerLayerId === 'string'
          ? rowExists('compose_layers', d.ownerLayerId)
          : false,
  },
  {
    rtype: 'animation_clip',
    // Tabs don't author clips, but deleting a node removes the clips imported
    // from it (removeTree), and that delete is the tab's own action.
    clients: TAB_READ_DELETE,
    table: 'animation_clips',
    persists: (d) => rowExists('scene_nodes', d.sourceNodeId),
    // Path localization. animation_clips has no project column, so foreignness
    // is discriminated by CONTENT resolvability instead (scene_node uses its
    // scene being shared with us):
    //  - incoming path is one of OUR managed asset paths (exact stored_path
    //    row — covers legit local edits AND a receiver's own /_shared cache
    //    entry, which recordCollabAsset registers) → accept it;
    //  - otherwise, an existing row keeps ITS local path: the incoming value
    //    is either a peer's name for content we already hold (their /_shared
    //    URL) or content we lack — in which case the asset follow-up fetches
    //    it and re-points the row once the blob lands.
    validate: (data, { prev, store, afterCommit }) => {
      const d = { ...(data as Dto) };
      const incoming =
        typeof d.sourceFilePath === 'string' ? d.sourceFilePath : null;
      if (!incoming) return d;
      // Our own managed path (an exact asset_files stored_path — covers legit
      // local edits AND a receiver's /_shared cache entry, which the
      // follow-up registers) → accept as-is, nothing to fetch. Asset files
      // are rows, not mesh documents, until they are referenced by hash
      // (audit P#13), so this one reads SQLite.
      if (
        getDb()
          .prepare('SELECT 1 FROM asset_files WHERE stored_path = ? LIMIT 1')
          .get(incoming)
      )
        return d;
      // Foreign path — queue the content fetch in EVERY case, including a
      // clip that's new to this server (a snapshot of a shared scene / live-import
      // case: there's no local row yet, the doc takes the foreign path
      // verbatim until the follow-up re-points it). The follow-up dedupes
      // per (id, path) and skips content we already hold, so repeated
      // arrivals of the same path are no-ops.
      const node = store.get('scene_node', String(d.sourceNodeId));
      const rootId = node?.rootSceneNodeId;
      if (typeof rootId === 'string') {
        const id = d.id as string;
        afterCommit(() => queueAnimationAssetFollowUp(id, incoming, rootId));
      }
      // An existing clip keeps ITS local path (the incoming value is a peer's
      // name for the content — ours arrives/exists via the follow-up).
      const kept = prev?.sourceFilePath;
      if (typeof kept === 'string' && kept !== incoming)
        d.sourceFilePath = kept;
      return d;
    },
  },
  {
    rtype: 'scheduled_animation',
    clients: TAB_READ_DELETE,
    table: 'scheduled_animations',
    // startEpoch and cycleStart are anchored on the writer's clock: the shared
    // declaration lists them as clock fields, and the mesh translates them
    // onto ours as they arrive, so our tabs read it against their clocks like a locally
    // authored timeline.
    persists: (d) => rowExists('scene_nodes', d.avatarNodeId),
  },
  {
    rtype: 'logic',
    clients: TAB_AUTHORED,
    // A graph's descriptor IS its program: committing one starts, restarts or
    // stops the running instance. A behavior's graph runs in its behavior's
    // manager, not in LogicManager, so its manager rebuilds it instead.
    onSaved: (d) =>
      d.ownerKind === 'behavior'
        ? behaviorGraphLifecycle.onGraphCommitted()
        : logicLifecycle.onCommitted(d.id as string),
    // The row is gone by onRemoved; note whose graph it was while it exists.
    onRemoving: (id) => {
      if (
        getDb()
          .prepare(
            "SELECT 1 FROM logic WHERE id = ? AND owner_kind = 'behavior'"
          )
          .get(id)
      )
        removingBehaviorGraphs.add(id);
    },
    onRemoved: (id) => {
      if (removingBehaviorGraphs.delete(id))
        behaviorGraphLifecycle.onGraphCommitted();
      else logicLifecycle.onRemoved(id);
    },
    table: 'logic',
    // A project-owned graph hangs off its project in the tree. Our tabs reach
    // it through their grant rooted at this server's home; no grant to
    // another peer is rooted at a project, so the placement gives no one
    // else access. The descriptor IS the program, so an unrunnable one is refused
    // rather than persisted and left to fail at reconcile. This is the mesh
    // equivalent of the 400 the PUT route used to return, and the only place
    // the check lives, since REST and tabs both write through here. The canvas
    // commits `set(id, 'descriptor', …)`; the check sees the whole document.
    // A behavior's graph is checked on its own terms (it must also be
    // buildable); both hold the nodes to their kind's `owners` metadata.
    validate: (data, { prev }) => {
      const d = data as Dto;
      if (d.descriptor) {
        const descriptor = toGraphDescriptor(
          d.descriptor as GraphDescriptorDoc
        );
        const prevDoc = (prev as Dto | undefined)?.descriptor;
        if (d.ownerKind === 'behavior')
          validateBehaviorGraph(
            descriptor,
            prevDoc
              ? toGraphDescriptor(prevDoc as GraphDescriptorDoc)
              : undefined
          );
        else
          validateDescriptor(
            descriptor,
            String(d.ownerKind),
            prevDoc
              ? toGraphDescriptor(prevDoc as GraphDescriptorDoc)
              : undefined
          );
      }
      return d;
    },
    persists: (d) =>
      d.ownerKind === 'project'
        ? rowExists('projects', d.ownerId)
        : d.ownerKind === 'scene_node'
          ? rowExists('scene_nodes', d.ownerId)
          : d.ownerKind === 'action'
            ? rowExists('actions', d.ownerId)
            : d.ownerKind === 'behavior'
              ? rowExists('behaviors', d.ownerId)
              : rowExists('compose_layers', d.ownerId),
  },
  {
    rtype: 'action',
    clients: TAB_AUTHORED,
    table: 'actions',
    // Settings are normalized for every writer (a correction when they were
    // not), an unknown kind or a foreign project is refused.
    validate: (data, { origin, decides, store }) =>
      guardAction(data as Dto, decides && isClientParticipant(origin), store),
    // Value edits reach the running graph live; a shape edit rebuilds an
    // unmodified graph; an enable toggle starts or stops it. Deciding which
    // needs the document as it was, hence withPrev. The graph itself is a
    // child document (logic parented to the action), so removing the action
    // removes it through removeTree in the tap below.
    withPrev: true,
    onSaved: (d, prev) => actionLifecycle.onCommitted(d, prev),
    persists: (d) => homeHere('action', d.id),
  },
  {
    // Persistent graph variables (the short-lived ones are the
    // `runtime_variable` collection in mesh/variables.ts). Graphs write them
    // through variables/store.ts; tabs write them too (a widget's Start /
    // Pause buttons, a goal set by hand), and the nodes holding them react.
    // A tab's write is checked to be a well-formed variable of a project.
    rtype: 'variable',
    clients: TAB_AUTHORED,
    table: 'variables',
    validate: (data) => guardVariable(data as Dto, 'var'),
    persists: (d) => homeHere('variable', d.id),
  },
  {
    // Calibration profiles of the Emotion Detection behavior. Tabs create,
    // rename and delete them; the captures are written by the server (the
    // behavior manager records them from the tracker's raw ARKit shapes), and a
    // tab's write is brought into the stored form like the server's.
    rtype: 'emotion_profile',
    clients: TAB_AUTHORED,
    table: 'emotion_profiles',
    validate: (data) => guardEmotionProfile(data as Dto),
    persists: (d) => homeHere('emotion_profile', d.id),
  },
  {
    // A plugin provider's account (plugin-system phase 3). Created by the
    // server when an OAuth flow completes; tabs rename it, make it the
    // default or delete it. Tokens are a server-only column (not in the doc).
    rtype: 'plugin_account',
    clients: { read: true, update: true, delete: true },
    table: 'plugin_accounts',
    validate: (data, { origin, prev, decides }) =>
      guardPluginAccount(
        data as Dto,
        prev as Dto | undefined,
        decides && isClientParticipant(origin)
      ),
    onSaved: (d) => pluginAccountLifecycle.onSaved(d),
    onRemoving: (id) => pluginAccountLifecycle.onRemoving(id),
    persists: (d) => homeHere('plugin_account', d.id),
  },
  {
    // A provider's app credentials in a project (e.g. a client id).
    rtype: 'plugin_app',
    clients: TAB_AUTHORED,
    table: 'plugin_apps',
    validate: (data, { origin, prev, decides }) => {
      const d = data as Dto;
      return guardPluginApp(
        d,
        appFieldsOf(String(d.provider ?? '')),
        prev as Dto | undefined,
        decides && isClientParticipant(origin)
      );
    },
    persists: (d) => homeHere('plugin_app', d.id),
  },
  {
    rtype: 'clip_playback',
    clients: TAB_AUTHORED,
    table: 'clip_playback',
    // Parented by clipId (shared declaration); startEpoch is a declared clock
    // field, translated onto our clock by the mesh.
    persists: (d) => rowExists('track_clips', d.clipId),
  },
  {
    // A video/audio entity's shared playback state, written by the server
    // (media_control/manager.ts commands, track_clips/mediaEvents.ts clip
    // event lanes, media_control/autoplay.ts autoplay). Kept only
    // for entities we store: a spawned instance's playback lives in memory.
    rtype: 'media_playback',
    clients: TAB_READ_DELETE,
    table: 'media_playback',
    persists: (d) =>
      d.targetKind === 'compose_layer'
        ? rowExists('compose_layers', d.targetId)
        : rowExists('scene_nodes', d.targetId),
  },
  {
    // A project's audio output settings (Settings → Audio), edited by tabs;
    // the audio output manager routes from them (audio_output/manager.ts).
    rtype: 'audio_settings',
    clients: TAB_AUTHORED,
    table: 'audio_settings',
    validate: (data) => guardAudioSettings(data as Dto),
    persists: (d) => homeHere('audio_settings', d.id),
  },
  {
    // A project's files, written by the server only (assets/store.ts: the
    // asset routes, the uploads-folder scan, preset and archive imports, peer
    // file transfers). Tabs read them; they upload and delete through the
    // REST routes, which also handle the files on disk.
    rtype: 'asset_file',
    clients: { read: true },
    table: 'asset_files',
    persists: (d) => rowExists('projects', d.projectId),
  },
  {
    // A project's video output settings (Settings → Video), edited by tabs;
    // the video output manager routes from them (video_output/manager.ts).
    rtype: 'video_settings',
    clients: TAB_AUTHORED,
    table: 'video_settings',
    validate: (data) => guardVideoSettings(data as Dto),
    persists: (d) => homeHere('video_settings', d.id),
  },
  {
    // A project's themes and their looks (@vspark/shared/looks), edited by
    // tabs (the Looks dock). A look needs its theme.
    rtype: 'theme',
    clients: TAB_AUTHORED,
    table: 'themes',
    persists: (d) => homeHere('theme', d.id),
  },
  {
    rtype: 'look',
    clients: TAB_AUTHORED,
    table: 'looks',
    persists: (d) => homeHere('look', d.id) && rowExists('themes', d.themeId),
  },
  {
    // A project of this install: name, description and the active switch
    // (plan: dev-notes/plans/project-activation.md). Switching it brings every
    // runtime in line; a new active project is announced to plugins; a removed
    // one stops whatever of it ran.
    rtype: 'project',
    clients: TAB_AUTHORED,
    table: 'projects',
    withPrev: true,
    validate: (data, { prev }) =>
      guardProject(data as Dto, prev as Dto | undefined),
    onSaved: (d, prev) => {
      if (!prev) {
        if (d.active !== false) emitProjectLoaded(d.id as string);
      } else if ((prev.active !== false) !== (d.active !== false))
        projectActivationChanged(d.id as string);
    },
    onRemoved: (id) => projectActivationChanged(id),
  },
];

/** A project as any writer may put it: a name, a description, the switch.
 *  `home` (its parent in the tree) is always this server's own peer id,
 *  whatever the writer sent: every project document is this server's.
 *  `createdAt` is stamped here on a create (neither the tabs nor the REST
 *  route send one) and kept as it was on every later write, so a project
 *  made since the server started carries it too, not only one loaded from
 *  the database. Same format as SQLite's `datetime('now')` (UTC). */
export function guardProject(d: Dto, prev?: Dto): Dto {
  const id = d.id;
  if (typeof id !== 'string' || !id) throw new Error('A project needs an id.');
  const name = typeof d.name === 'string' ? d.name.trim().slice(0, 200) : '';
  if (!name) throw new Error('A project needs a name.');
  return {
    id,
    name,
    description:
      typeof d.description === 'string' ? d.description.slice(0, 2000) : '',
    active: d.active !== false,
    createdAt:
      typeof prev?.createdAt === 'string'
        ? prev.createdAt
        : typeof d.createdAt === 'string'
          ? d.createdAt
          : sqliteNow(),
    home: getIdentity().peerId,
  };
}

/** Now, as SQLite's `datetime('now')` writes it: `YYYY-MM-DD HH:MM:SS` UTC. */
function sqliteNow(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

/** Audio settings as any writer may put them: of an existing project, under
 *  its derived id, with a known mode and a list of scene ids. */
export function guardAudioSettings(d: Dto): Dto {
  if (typeof d.projectId !== 'string' || !rowExists('projects', d.projectId))
    throw new Error('Unknown project.');
  if (d.id !== audioSettingsId(d.projectId))
    throw new Error('Audio settings id does not match its project.');
  if (!AUDIO_MODES.includes(d.mode as AudioMode))
    throw new Error('Unknown audio mode.');
  const scenes = Array.isArray(d.scenes)
    ? d.scenes.filter((x): x is string => typeof x === 'string')
    : [];
  const device =
    typeof d.device === 'string' && d.device !== '' ? d.device : null;
  return scenes.length === (d.scenes as unknown[] | undefined)?.length &&
    device === d.device
    ? d
    : { ...d, scenes, device };
}

/** Video settings as any writer may put them: of a known project, under its
 *  derived id, with the off-air rate clamped to 0…MAX_OFF_AIR_FPS. */
export function guardVideoSettings(d: Dto): Dto {
  if (typeof d.projectId !== 'string' || !rowExists('projects', d.projectId))
    throw new Error('Unknown project.');
  if (d.id !== videoSettingsId(d.projectId))
    throw new Error('Video settings id does not match its project.');
  const offAirThrottle = d.offAirThrottle === true;
  const offAirFps = clampOffAirFps(d.offAirFps);
  return offAirThrottle === d.offAirThrottle && offAirFps === d.offAirFps
    ? d
    : { ...d, offAirThrottle, offAirFps };
}

/** An emotion profile as any writer may put it: of a project, with captures in
 *  their stored form (well-formed frames only, thinned and rounded, one capture
 *  per state). A document already in that form is returned as it is. */
export function guardEmotionProfile(d: Dto): Dto {
  const n = normalizeEmotionProfileDoc(d);
  const same =
    d.name === n.name &&
    d.source === n.source &&
    JSON.stringify(d.captures) === JSON.stringify(n.captures);
  return same
    ? d
    : { ...d, name: n.name, source: n.source, captures: n.captures };
}

/** A variable document as any writer may put it: its id is the one its
 *  (project, scope, name) names, in the collection's id scheme, and it
 *  belongs to an existing project. Throws (→ rejected) otherwise. */
export function guardVariable(d: Dto, prefix: 'var' | 'rvar'): Dto {
  const ref = variableRef(d.projectId, d.scope, d.name);
  if (!ref || ref.scope !== d.scope || ref.name !== d.name)
    throw new Error('A variable needs a project and a name.');
  const want =
    prefix === 'var' ? persistentVariableId(ref) : runtimeVariableId(ref);
  if (d.id !== want) throw new Error('Variable id does not match its name.');
  if (!rowExists('projects', ref.projectId))
    throw new Error('Unknown project.');
  return d;
}

/** Behavior-owned graphs being removed (onRemoving → onRemoved). */
const removingBehaviorGraphs = new Set<string>();

/** Echo guard for the legacy bridge: ids currently being persisted from a
 *  mesh apply — the sync.onDocument mirror skips them so the tap's own
 *  legacy upsert can't loop back into the mesh. */
const applyingFromMesh = new Set<string>();

let _peer: MeshPeer | null = null;
/** The peer `homeHere` asks: set as soon as it exists, before the
 *  collections are bound and the init steps write (`_peer` is set last). */
let _homePeer: MeshPeer | null = null;
let _transport: WsServerTransport | null = null;
/** ICE servers for our tabs' direct links (STUN, and TURN with short-lived
 *  credentials from the rendezvous); sent in the welcome and on refresh. */
let _tabIce: unknown[] = [];

/** Hand our tabs new ICE servers (multiplayer/manager.ts, on each refresh). */
export function setTabIceServers(ice: unknown[]): void {
  _tabIce = ice;
  _transport?.push({ iceServers: ice });
}
const COLLECTIONS = new Map<string, Collection<Dto>>();
/** rtype → timestamp column used for bootstrap stamps (cached at bind time). */
const TS_COLS = new Map<string, string | undefined>();

/** Mirror one persisted row into the mesh replica with its row-derived
 *  stamp, for rows written to SQLite directly (a project archive import). */
export function mirrorIntoMesh(rtype: string, id: string): void {
  const col = COLLECTIONS.get(rtype);
  const b = BINDINGS.find((x) => x.rtype === rtype);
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
  const peer = _homePeer;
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
  const shares = COLLECTIONS.get(SHARE_RTYPE);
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
      const col = COLLECTIONS.get(row.rtype);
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
  bindings: readonly RtypeBinding[]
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
  _homePeer = peer;

  for (const b of BINDINGS) bindCollection(peer, peerId, b);
  hydrateCaches(peer);
  // A grant to our own id covers our tabs and no one else: what they may do.
  grantTabsForBindings(peer, BINDINGS);
  // Runtime state (graph-driven param overrides) lives on its own retained
  // channel rather than in BINDINGS: it never touches SQLite, so it has no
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
  const animCol = COLLECTIONS.get('animation_clip');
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
    typeof id === 'string' && COLLECTIONS.get('project')?.get(id) !== undefined
  );
}

/** A bound document collection (for REST routes writing through the store). */
export function getMeshCollection(rtype: string): Collection<Dto> | undefined {
  return COLLECTIONS.get(rtype);
}

/** Tear down the backend mesh peer + bound collections so a fresh
 *  `initBackendMesh()` rebuilds from a clean slate. Used by the test harness to
 *  isolate per-test state (the peer is otherwise memoised for the process). */
export function resetBackendMesh(): void {
  _peer?.close();
  _peer = null;
  _homePeer = null;
  _transport = null;
  COLLECTIONS.clear();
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
  b: RtypeBinding
): Collection<Dto> {
  const r = getResource(b.rtype);
  // The mesh opens its own `share` collection itself; bindings of other
  // types add their checks.
  const col =
    b.rtype === SHARE_RTYPE
      ? peer.collection<Dto>(b.rtype)
      : peer.collection<Dto>(b.rtype, { validate: b.validate });
  COLLECTIONS.set(b.rtype, col);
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
