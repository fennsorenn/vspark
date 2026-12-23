/**
 * Backend mesh peer — parallel-run scaffold.
 *
 * Creates this server's @vspark/mesh peer: collections for the five document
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
  createMeshPeer,
  type Collection,
  type HLC,
  type MeshPeer,
  type CollectionConfig,
  type ValidateContext,
} from '@vspark/mesh';
import { WsServerTransport } from '@vspark/mesh-transports/wsServer';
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
import {
  ensurePeerProject,
  isCollabScene,
  mountedProjectOf,
} from '../multiplayer/collabScene.js';
import { validateDescriptor } from '../logic/manager.js';
import {
  toGraphDescriptor,
  type GraphDescriptorDoc,
} from '@vspark/shared/signal';
import { validateFeedConfig } from '@vspark/shared/feedValidation';
import { guardPartMove } from '../composites/guard.js';
import { broadcastBus } from '../broadcast/bus.js';
import { isClientParticipant, participantServer } from '@vspark/shared/sync';
import { isMountedHere, resetMeshCollab, unlinkCollabScene } from './collab.js';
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
  /** Whether a committed doc is persisted: this server is its home, or it is
   *  in a persisted cache (a scene we mount). Any other cached doc (a placed
   *  object's projection) is replica-only: it fans out to our tabs and never
   *  touches SQLite. Some predicates only check that a row a foreign key
   *  points at exists. */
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
  onRemoving?: (id: string) => void;
  onRemoved?: (id: string) => void;
  /** Sees each set of committed writes before any of it is applied or
   *  passed on — a tab's batch arrives as one set (mesh `tx`), a local
   *  `removeTree` is one set, any other write a set of one. See
   *  `CollectionConfig.beforeTx` in @vspark/mesh. Throw to refuse the set;
   *  `tx.swallow(rootId)` acks the set's writes to a subtree without making
   *  them. */
  beforeTx?: CollectionConfig<Dto>['beforeTx'];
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

/** Did a write originate here: on this server, or on one of its tabs?
 *  Stays with the scene_node `beforeTx` until phase 5 (mount documents). */
const isOurs = (origin: string): boolean =>
  participantServer(origin) === getIdentity().peerId;

/** Is this server the home of the document: does its tree end at this
 *  server's home? The `persists` predicates keep what is ours, plus the
 *  persisted caches (the scenes we mount); every other cached document (a
 *  placed object's projection) lives in the replica only. A document whose
 *  tree this server cannot place yet (a child applied before its parent)
 *  counts as ours (MeshPeer.isOwnHome). */
const homeHere = (rtype: string, id: unknown): boolean =>
  typeof id === 'string' && !!_homePeer?.isOwnHome(rtype, id);

const BINDINGS: RtypeBinding[] = [
  {
    rtype: 'scene_node',
    clients: TAB_AUTHORED,
    // Deleting a scene we mounted removes it from this project only
    // (**Decided**, user 2026-12-22, audit P#1): its collab link ends, and
    // the set's writes inside the scene are swallowed — acked to the tab,
    // not applied here and not sent to the author. Ending the link
    // unsubscribes from the author, and the unsubscribe drops the cached
    // scene here and at our tabs (rows go, no tombstones). The author's
    // grant and offer stay, so it can be mounted again. The unlink runs in a
    // microtask, after the set has settled, so the containment index does
    // not change while the hooks run. A tab's delete arrives as one set
    // (children first, the root last), so the root is seen while nothing
    // has moved yet. A removal from anyone else (the author) is the
    // author's to make, and ends the link afterwards (onRemoved).
    // `swallow` is interim: phase 5 (mount documents) removes it.
    beforeTx: (ops, tx) => {
      for (const o of ops)
        if (
          o.rtype === 'scene_node' &&
          o.op === 'remove' &&
          isOurs(o.origin) &&
          isMountedHere(o.id)
        ) {
          const id = o.id;
          queueMicrotask(() => unlinkCollabScene(_peer, id));
          tx.swallow(id);
        }
    },
    onRemoving: (id) => {
      clearOverridesOf('scene_node')(id);
      removeCameraViewsOf(id);
    },
    // A scene we mounted whose root is gone ends its link here: its author
    // deleted it, or this server stopped holding it (a drop: our own delete,
    // which unlinks in beforeTx as well, or the author's grant went). After
    // what is being sent has gone out: ending the link drops the
    // subscription that carried the removal. Idempotent: a link already
    // ended is not there to end. A scene we AUTHOR keeps its links when
    // deleted, so an undo of the delete reaches its peers again.
    onRemoved: (id) => {
      if (!isMountedHere(id)) return;
      queueMicrotask(() => {
        if (!rowExists('scene_nodes', id)) unlinkCollabScene(_peer, id);
      });
    },
    // A scene root's properties are its runtime settings: the running bus
    // re-reads them whoever wrote them.
    onSaved: (d) => {
      if (d.kind === 'scene') broadcastBus.reloadSceneSettings(d.id as string);
    },
    table: 'scene_nodes',
    // Incoming collab docs carry the AUTHOR's project id, and they KEEP it: a
    // document has exactly one truth, so re-scoping it here would give one id
    // different content on two peers (mesh.md principle 2). What used to force
    // the rewrite was the foreign key — we hold a row for the author's project
    // now instead (migration 039).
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
      if (!rootId) return d;
      // The collab link is a SQLite row until phase 5 makes links documents.
      const link = getDb()
        .prepare(
          'SELECT project_id FROM collab_scenes WHERE scene_id = ? LIMIT 1'
        )
        .get(rootId) as { project_id: string } | undefined;
      if (!link || d.projectId === link.project_id) return d;
      // A collab doc from the author's project: the document stays as the
      // author wrote it (its project row is held in beforeSave).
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
    // A node of a scene we mounted names its author's project, which this
    // server holds a row for (migration 039) so the foreign key holds. Its
    // owner is the peer we mounted the scene from.
    beforeSave: (d) => {
      if (typeof d.rootSceneNodeId !== 'string') return;
      if (typeof d.projectId !== 'string') return;
      const link = getDb()
        .prepare(
          "SELECT project_id, peer_id FROM collab_scenes WHERE scene_id = ? AND role = 'mounted' LIMIT 1"
        )
        .get(d.rootSceneNodeId) as
        | { project_id: string; peer_id: string }
        | undefined;
      if (link && d.projectId !== link.project_id)
        ensurePeerProject(d.projectId, link.peer_id);
    },
    // What we persist is what this server is the home of, plus the collab
    // scenes we mount: a persisted cache, kept so it survives the author
    // going offline. Everything else of another home is a cache in the
    // replica only (a placed-share projection), fanned out to tabs and
    // never touching SQLite.
    persists: (d) =>
      homeHere('scene_node', d.id) ||
      (typeof d.rootSceneNodeId === 'string' &&
        isCollabScene(d.rootSceneNodeId)),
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
    // collab-link projectId):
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
      // clip that's new to this server (the mount-snapshot / live-import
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
    // A behavior's graph is checked on its own terms: it may use the
    // behavior-context nodes Logic refuses, and must still be buildable.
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
        else validateDescriptor(descriptor, String(d.ownerKind));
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
    validate: (data) => guardProject(data as Dto),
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
 *  A peer-owned project (a mounted scene's holder) is not writable here.
 *  `home` (its parent in the tree) is always this server's own peer id,
 *  whatever the writer sent: every project document is this server's. */
export function guardProject(d: Dto): Dto {
  const id = d.id;
  if (typeof id !== 'string' || !id) throw new Error('A project needs an id.');
  const row = getDb()
    .prepare('SELECT owner_peer_id FROM projects WHERE id = ?')
    .get(id) as { owner_peer_id: string | null } | undefined;
  if (row?.owner_peer_id) throw new Error('That project belongs to a peer.');
  const name = typeof d.name === 'string' ? d.name.trim().slice(0, 200) : '';
  if (!name) throw new Error('A project needs a name.');
  return {
    id,
    name,
    description:
      typeof d.description === 'string' ? d.description.slice(0, 2000) : '',
    active: d.active !== false,
    ...(typeof d.createdAt === 'string' ? { createdAt: d.createdAt } : {}),
    home: getIdentity().peerId,
  };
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
 *  (old) stamp — used after a legacy mount so the mirrored content can't
 *  out-stamp the author's live state and echo-clobber it. */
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
function grantTabsForBindings(peer: MeshPeer, bindings: readonly RtypeBinding[]): void {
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
  // A grant to our own id covers our tabs and no one else: what they may do.
  grantTabsForBindings(peer, BINDINGS);
  // Runtime state (graph-driven param overrides) lives on its own retained
  // channel rather than in BINDINGS: it never touches SQLite, so it has no
  // table, no resource and no persistence tap. Registered here rather than at
  // the call site so a mesh peer cannot exist without it — a missing runtime
  // collection is silent, and the overrides simply stop arriving.
  initMeshRuntime(peer);
  relayCollaboratorCues(peer, (sceneId, author) => {
    try {
      return mountedProjectOf(sceneId, author);
    } catch {
      return null;
    }
  });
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

/** A project whose home is this server: the mesh holds only those (a
 *  peer-owned project row, migration 039, is not a document). */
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
  const col = peer.collection<Dto>(b.rtype, {
    validate: b.validate,
    beforeTx: b.beforeTx,
  });
  COLLECTIONS.set(b.rtype, col);
  if (!r?.load) return col;

  // Persistence tap: committed mesh state → SQLite, generically — then echo
  // through the legacy sync hub so this backend's own (legacy) tabs see the
  // change live. The guard keeps the bridge mirror from looping it back.
  // Removes of what this server is the home of also persist their HLC
  // tombstone so a restart can't resurrect entities deleted while a peer was
  // offline; removes in a cache do not (`cached`).
  // Foreign docs (a placed object's projection — §9 step D) skip all of it:
  // they live in the replica only, fanned out to tabs over the mesh.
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
        b.onRemoving?.(c.id);
        clearStatusOf(c.id);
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
        // a no-op.
        peer.removeTree(c.id);
        clearStatusOf(c.id);
        if (b.persists && !rowExists(b.table, c.id)) return; // never persisted
        r.remove?.(c.id);
        // A lasting delete record only for what this server is the home
        // of: a cache's tombstone stays in memory (it keeps LWW right
        // against ops in flight) and goes with a restart or the next
        // complete snapshot.
        if (c.v && !c.cached)
          saveTombstone(b.rtype, c.id, c.v, c.ancestors);
        echoAfterCommit(() => {
          sync.document.remove(b.rtype, c.id);
          b.onRemoved?.(c.id);
        });
      } else if (c.doc) {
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
