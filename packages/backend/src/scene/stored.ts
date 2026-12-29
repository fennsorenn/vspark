/**
 * The scene document types this server stores: scene nodes, their camera
 * effects, the animation clips imported from them and the avatar's timeline
 * (`@stored`, mesh/stored.ts). Behaviors are in behaviors/stored.ts.
 */
import { isClientParticipant } from '@fennsorenn/mesh';
import {
  AnimationClipModel,
  CameraEffectModel,
  ScheduledAnimationModel,
  SceneNodeModel,
} from '@vspark/shared/models';
import { getDb } from '../db/index.js';
import {
  type Dto,
  getMeshCollection,
  homeHere,
  rowExists,
  stored,
  storedPeer,
  TAB_AUTHORED,
  TAB_READ_DELETE,
} from '../mesh/stored.js';
import {
  guardClientNodeChild,
  guardClientSceneNode,
} from '../mesh/docGuards.js';
import { sharedRoot } from '../mesh/mounts.js';
import {
  queueAnimationAssetFollowUp,
  queueCollabAssetFollowUp,
} from '../mesh/assets.js';
import { guardPartMove } from '../composites/guard.js';
import { broadcastBus } from '../broadcast/bus.js';
import { runtimeOverrideManager } from '../runtime_overrides/manager.js';
import type { ValidateContext } from '@fennsorenn/mesh';

/** camera_view layers show a camera by id — a reference, not containment, so
 *  removeTree can't see them. They go with their camera, through their
 *  collection while the rows still exist (each gets its tombstone; the
 *  database would otherwise cascade-delete the row and leave the document). */
function removeCameraViewsOf(nodeId: string): void {
  const layers = getMeshCollection('compose_layer');
  if (!layers) return;
  for (const { id } of getDb()
    .prepare('SELECT id FROM compose_layers WHERE camera_node_id = ?')
    .all(nodeId) as { id: string }[])
    if (layers.get(id)) layers.remove(id);
}

@stored({ table: 'scene_nodes', clients: TAB_AUTHORED })
export class StoredSceneNode extends SceneNodeModel {
  /** A mount (a scene node with components.remoteRef) is an ordinary
   *  document of ours: deleting it removes it from its project, and the
   *  mesh drops the share's subscription once no mount points at it. Our
   *  camera views of a camera in a cached scene go when the camera is
   *  removed at its home, not when our cache of it is dropped (the share
   *  ended, the last mount went): the views are our documents, and the
   *  camera may come back with the cache (*inferred*). Runtime overrides
   *  target a doc by id and outlive its row, so they go with it. */
  static onRemoving(id: string, dropped?: boolean): void {
    runtimeOverrideManager.clearAllForTarget('scene_node', id);
    if (!dropped) removeCameraViewsOf(id);
  }

  /** A scene root's properties are its runtime settings: the running bus
   *  re-reads them whoever wrote them. */
  static onSaved(d: Dto): void {
    if (d.kind === 'scene') broadcastBus.reloadSceneSettings(d.id as string);
  }

  /**
   * Incoming collab docs carry the AUTHOR's project id, and they KEEP it: a
   * document has exactly one truth, so re-scoping it here would give one id
   * different content on two peers (mesh.md principle 2). They are cached
   * in the replica and mesh_cache, not in this table, so no foreign key
   * asks for the author's project.
   *
   * The file path is a different matter and is still localized: it names a
   * file on the SENDER's disk, which is not a fact about the document so
   * much as a pointer into a store we do not share. The follow-up
   * (mesh/assets.ts) fetches the content over the blob protocol and
   * re-points the row at our /uploads/_shared URL once it lands; we keep our
   * existing local path in the interim (so a converged _shared URL isn't
   * clobbered), and a node with no prior path takes the owner path verbatim
   * until the follow-up corrects it. This is the one remaining rewrite in
   * validate; it goes when documents reference blobs by hash (audit P#13).
   */
  static check(
    data: unknown,
    { origin, prev, decides, store, afterCommit }: ValidateContext<Dto>
  ): Dto {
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
    const peer = storedPeer();
    if (!rootId || !peer) return d;
    // A doc of a scene shared with us (a collab scene: its share's root is
    // the scene root). The document stays as the author wrote it.
    if (!sharedRoot(peer, rootId)) return d;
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
  }

  /** What we persist here is what this server is the home of (mounts
   *  included). A cached scene or object of another home goes to
   *  mesh_cache instead (see cacheShareOf in mesh/index.ts). */
  static persists(d: Dto): boolean {
    return homeHere('scene_node', d.id);
  }
}

@stored({ table: 'camera_effects', clients: TAB_AUTHORED })
export class StoredCameraEffect extends CameraEffectModel {
  /** Tabs author effects directly now, so the route's owner check has to run
   *  here too — see guardClientNodeChild. Collab peers are servers, not
   *  clients, and their docs are gated by `persists` instead. */
  static check(
    data: unknown,
    { origin, decides, store }: ValidateContext<Dto>
  ): Dto {
    return decides && isClientParticipant(origin)
      ? guardClientNodeChild(data as Dto, 'camera_effect', store)
      : (data as Dto);
  }

  static persists(d: Dto): boolean {
    return rowExists('scene_nodes', d.nodeId);
  }
}

/** Tabs don't author clips, but deleting a node removes the clips imported
 *  from it (removeTree), and that delete is the tab's own action. */
@stored({ table: 'animation_clips', clients: TAB_READ_DELETE })
export class StoredAnimationClip extends AnimationClipModel {
  static persists(d: Dto): boolean {
    return rowExists('scene_nodes', d.sourceNodeId);
  }

  /**
   * Path localization. animation_clips has no project column, so foreignness
   * is discriminated by CONTENT resolvability instead (scene_node uses its
   * scene being shared with us):
   *  - incoming path is one of OUR managed asset paths (exact stored_path
   *    row — covers legit local edits AND a receiver's own /_shared cache
   *    entry, which recordCollabAsset registers) → accept it;
   *  - otherwise, an existing row keeps ITS local path: the incoming value
   *    is either a peer's name for content we already hold (their /_shared
   *    URL) or content we lack — in which case the asset follow-up fetches
   *    it and re-points the row once the blob lands.
   */
  static check(
    data: unknown,
    { prev, store, afterCommit }: ValidateContext<Dto>
  ): Dto {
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
    // clip that's new to this server (a snapshot of a shared scene /
    // live-import case: there's no local row yet, the doc takes the foreign
    // path verbatim until the follow-up re-points it). The follow-up dedupes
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
    if (typeof kept === 'string' && kept !== incoming) d.sourceFilePath = kept;
    return d;
  }
}

/** startEpoch and cycleStart are anchored on the writer's clock: the shared
 *  model declares them as clock fields, and the mesh translates them onto
 *  ours as they arrive, so our tabs read it against their clocks like a
 *  locally authored timeline. */
@stored({ table: 'scheduled_animations', clients: TAB_READ_DELETE })
export class StoredScheduledAnimation extends ScheduledAnimationModel {
  static persists(d: Dto): boolean {
    return rowExists('scene_nodes', d.avatarNodeId);
  }
}
