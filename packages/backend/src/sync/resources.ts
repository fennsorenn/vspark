/**
 * Server resource descriptors for the unified sync layer.
 *
 * Importing this module registers every resource (rtype → load/scope/class) via
 * {@link defineResource}. Imported for side effects from the server entrypoint.
 *
 * Phase 1: the five CRUD document types. Each `load` returns the SAME canonical
 * camelCase DTO the REST `getScenes` mappers produce, so the client can store it
 * directly with no per-message mapper. Fields land in Phase 2, streams Phase 3.
 *
 * `save` / `remove` are idempotent persistence helpers used by the generic
 * applyRemote path (step 1 of the mesh refactor). The logic is adapted from
 * the bespoke writers in multiplayer/collabScene.ts and
 * multiplayer/sceneNodeWrite.ts — those modules are intentionally left intact
 * until a later refactor step rewires them.
 *
 * Round-trip guarantee: load(id) after save(dto) returns a DTO deep-equal to
 * dto for all document fields (server-managed timestamps createdAt/updatedAt
 * may differ).
 *
 * Design: dev-notes/plans/unified-sync-layer.md
 */
import { getDb } from '../db/index.js';
import { getIdentity } from '../multiplayer/identity.js';
import { defineResource } from './registry.js';
import { rowToLayer, type LayerRow } from '../routes/compose-layers.js';
import { loadClip } from '../routes/track-clips.js';
import { itemsOf, type IdMap } from '@vspark/shared/idMap';
import {
  toDescriptorDoc,
  toGraphDescriptor,
  type GraphDescriptorDoc,
} from '@vspark/shared/signal';

interface StageObjectRow {
  id: string;
  project_id: string;
  root_scene_node_id: string;
  parent_id: string | null;
  bone_attachment: string | null;
  name: string;
  kind: string;
  file_path: string | null;
  components: string;
  properties: string;
  hidden: number;
}

/** scene_nodes row → the camelCase shape the frontend store/StageObject expects. */
function rowToNode(r: StageObjectRow) {
  return {
    id: r.id,
    rootSceneNodeId: r.root_scene_node_id,
    projectId: r.project_id,
    parentId: r.parent_id,
    boneAttachment: r.bone_attachment,
    name: r.name,
    kind: r.kind,
    filePath: r.file_path,
    components: JSON.parse(r.components || '{}'),
    properties: JSON.parse(r.properties || '{}'),
    hidden: r.hidden === 1,
  };
}

interface BehaviorRow {
  id: string;
  node_id: string;
  kind: string;
  enabled: number;
  config: string;
  sort_order: number;
  /** Fingerprint of the template output its graph was generated from
   *  (migration 047); null when unknown. */
  template_fingerprint: string | null;
}

interface CameraEffectRow {
  id: string;
  node_id: string;
  kind: string;
  enabled: number;
  config: string;
}

/** A row names its scene's root and its project, a document only its parent
 *  (TEMP(mesh-0.4, V8)). One that went to another scene or project takes the
 *  rows below it along. */
function moveRowsBelow(
  table: 'scene_nodes' | 'compose_layers',
  rootColumn: 'root_scene_node_id' | 'root_compose_scene_id',
  id: string,
  projectId: string,
  rootId: string | null
): void {
  const db = getDb();
  const was = db
    .prepare(
      `SELECT project_id AS project, ${rootColumn} AS root FROM ${table} WHERE id = ?`
    )
    .get(id) as { project: string; root: string | null } | undefined;
  if (!was || (was.project === projectId && was.root === rootId)) return;
  // (The top level of a scene names only the root.)
  db.prepare(
    `WITH RECURSIVE below(id) AS (
       SELECT id FROM ${table} WHERE (parent_id = ?1 OR ${rootColumn} = ?1) AND id != ?1
       UNION SELECT t.id FROM ${table} t JOIN below b ON t.parent_id = b.id)
     UPDATE ${table} SET project_id = ?2, ${rootColumn} = ?3
     WHERE id IN (SELECT id FROM below)`
  ).run(id, projectId, rootId ?? id);
}

/** Scenes and nodes share a table; `kind` tells them apart. */
const sceneNodeTable = (rtype: 'scene' | 'scene_node') => ({
  rtype,
  cls: 'document' as const,
  scope: (d: NodeRow) => d.rootSceneNodeId,
  load: (id: string) => {
    const r = getDb()
      .prepare(
        `SELECT * FROM scene_nodes
         WHERE id = ? AND kind ${rtype === 'scene' ? '=' : '!='} 'scene'`
      )
      .get(id) as unknown as StageObjectRow | undefined;
    return r ? rowToNode(r) : undefined;
  },
  save: (dto: NodeRow) => {
    moveRowsBelow(
      'scene_nodes',
      'root_scene_node_id',
      dto.id,
      dto.projectId,
      dto.rootSceneNodeId
    );
    getDb()
      .prepare(
        `INSERT INTO scene_nodes
           (id, project_id, root_scene_node_id, parent_id, bone_attachment,
            name, kind, file_path, components, properties, hidden)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id          = excluded.project_id,
           root_scene_node_id  = excluded.root_scene_node_id,
           parent_id           = excluded.parent_id,
           bone_attachment     = excluded.bone_attachment,
           name                = excluded.name,
           kind                = excluded.kind,
           file_path           = excluded.file_path,
           components          = excluded.components,
           properties          = excluded.properties,
           hidden              = excluded.hidden,
           updated_at          = datetime('now')`
      )
      .run(
        dto.id,
        dto.projectId,
        dto.rootSceneNodeId,
        dto.parentId ?? null,
        dto.boneAttachment ?? null,
        dto.name,
        dto.kind,
        dto.filePath ?? null,
        JSON.stringify(dto.components ?? {}),
        JSON.stringify(dto.properties ?? {}),
        dto.hidden ? 1 : 0
      );
  },
  remove: (id: string) => {
    // ON DELETE CASCADE on parent_id removes the subtree automatically.
    getDb().prepare('DELETE FROM scene_nodes WHERE id = ?').run(id);
  },
});
type NodeRow = ReturnType<typeof rowToNode>;
defineResource<NodeRow>(sceneNodeTable('scene'));
defineResource<NodeRow>(sceneNodeTable('scene_node'));

defineResource({
  rtype: 'behavior',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM behaviors WHERE id = ?')
      .get(id) as unknown as BehaviorRow | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      nodeId: r.node_id,
      kind: r.kind,
      enabled: r.enabled === 1,
      config: JSON.parse(r.config || '{}'),
      sortOrder: r.sort_order ?? 0,
      // The behavior's graph is a separate `logic` document it owns
      // (owner_kind 'behavior'); this says which template output that graph
      // was generated from. See behaviors/graphLifecycle.ts.
      templateFingerprint: r.template_fingerprint ?? null,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      nodeId: string;
      kind: string;
      enabled: boolean;
      config: Record<string, unknown>;
      sortOrder?: number;
      templateFingerprint?: string | null;
    };
    getDb()
      .prepare(
        `INSERT INTO behaviors (id, node_id, kind, enabled, config, sort_order, template_fingerprint)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           node_id    = excluded.node_id,
           kind       = excluded.kind,
           enabled    = excluded.enabled,
           config     = excluded.config,
           sort_order = excluded.sort_order,
           template_fingerprint = excluded.template_fingerprint,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.nodeId,
        d.kind,
        d.enabled ? 1 : 0,
        JSON.stringify(d.config ?? {}),
        d.sortOrder ?? 0,
        d.templateFingerprint ?? null
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM behaviors WHERE id = ?').run(id);
  },
});

defineResource({
  rtype: 'camera_effect',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM camera_effects WHERE id = ?')
      .get(id) as unknown as CameraEffectRow | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      nodeId: r.node_id,
      kind: r.kind,
      enabled: r.enabled === 1,
      config: JSON.parse(r.config || '{}'),
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      nodeId: string;
      kind: string;
      enabled: boolean;
      config: Record<string, unknown>;
    };
    getDb()
      .prepare(
        `INSERT INTO camera_effects (id, node_id, kind, enabled, config)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           node_id    = excluded.node_id,
           kind       = excluded.kind,
           enabled    = excluded.enabled,
           config     = excluded.config,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.nodeId,
        d.kind,
        d.enabled ? 1 : 0,
        JSON.stringify(d.config ?? {})
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM camera_effects WHERE id = ?').run(id);
  },
});

defineResource<ReturnType<typeof rowToLayer>>({
  rtype: 'compose_layer',
  cls: 'document',
  scope: (d) => d.rootComposeSceneId ?? undefined,
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM compose_layers WHERE id = ?')
      .get(id) as unknown as LayerRow | undefined;
    return r ? rowToLayer(r) : undefined;
  },
  save: (dto) => {
    moveRowsBelow(
      'compose_layers',
      'root_compose_scene_id',
      dto.id,
      dto.projectId,
      dto.rootComposeSceneId ?? null
    );
    getDb()
      .prepare(
        `INSERT INTO compose_layers
           (id, project_id, root_compose_scene_id, camera_node_id, parent_id,
            name, kind, asset_id, config, x, y, width, height, rotation,
            anchor_h, anchor_v, order_key, visible)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id            = excluded.project_id,
           root_compose_scene_id = excluded.root_compose_scene_id,
           camera_node_id        = excluded.camera_node_id,
           parent_id             = excluded.parent_id,
           name                  = excluded.name,
           kind                  = excluded.kind,
           asset_id              = excluded.asset_id,
           config                = excluded.config,
           x                     = excluded.x,
           y                     = excluded.y,
           width                 = excluded.width,
           height                = excluded.height,
           rotation              = excluded.rotation,
           anchor_h              = excluded.anchor_h,
           anchor_v              = excluded.anchor_v,
           order_key             = excluded.order_key,
           visible               = excluded.visible,
           updated_at            = datetime('now')`
      )
      .run(
        dto.id,
        dto.projectId,
        dto.rootComposeSceneId ?? null,
        dto.cameraNodeId ?? null,
        dto.parentId ?? null,
        dto.name,
        dto.kind,
        dto.assetId ?? null,
        JSON.stringify(dto.config ?? {}),
        dto.x,
        dto.y,
        dto.width,
        dto.height,
        dto.rotation,
        dto.anchorH,
        dto.anchorV,
        dto.orderKey,
        dto.visible ? 1 : 0
      );
  },
  remove: (id) => {
    // For generic sync removal a plain delete is sufficient —
    // the schema does not cascade on compose_layers.parent_id automatically, but
    // child layers reference the deleted parent via parent_id (nullable FK), so
    // they are left in place (orphaned) until the caller resolves them.
    getDb().prepare('DELETE FROM compose_layers WHERE id = ?').run(id);
  },
});

defineResource({
  rtype: 'track_clip',
  cls: 'document',
  load: (id) => loadClip(id) ?? undefined,
  save: (dto) => {
    // `dto` is the canonical DTO returned by loadClip/mapClip. Its child
    // collections are id-keyed maps, not arrays (see @vspark/shared/idMap), so
    // each element is its own mesh path; a deleted one is present as `null`
    // and `itemsOf` skips it. Only live elements get rows, which is why
    // tombstones never reach SQLite and a reload comes back clean.
    //
    // Persist strategy: delete-then-reinsert children (same as applyClipDto in
    // collabScene.ts) so re-applying an existing clip is idempotent without
    // hitting UNIQUE constraint errors on stale child ids.
    // created_at is preserved when present in the DTO so that load(id) after
    // save(dto) returns the same value.
    const d = dto as {
      id: string;
      ownerNodeId: string | null;
      ownerLayerId: string | null;
      name: string;
      duration: number;
      loop: boolean;
      mode: string;
      autoplay: boolean;
      createdAt?: string;
      lanes: IdMap<{
        id: string;
        clipId?: string;
        targetKind: string;
        targetId: string;
        paramPath: string;
        defaultValue: number;
        keyframes: IdMap<{
          id: string;
          t: number;
          value: number;
          easing: string;
          inHandleTFraction: number | null;
          inHandleVFraction: number | null;
          outHandleTFraction: number | null;
          outHandleVFraction: number | null;
        }>;
      }>;
      events: IdMap<{
        id: string;
        t: number;
        action: string;
        targetKind: string;
        targetId: string;
        payload: Record<string, unknown> | null;
      }>;
    };
    const db = getDb();
    // created_at fallback chain: DTO → the prior row (replica DTOs built by
    // the write-through routes don't carry timestamps, and the reinsert must
    // not reset creation time on every edit) → now (genuinely new clip).
    const prior = db
      .prepare('SELECT created_at FROM track_clips WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    // Clear children explicitly (mirrors applyClipDto; avoids stale-id UNIQUE violations).
    const oldLanes = db
      .prepare('SELECT id FROM track_clip_lanes WHERE clip_id = ?')
      .all(d.id) as { id: string }[];
    for (const l of oldLanes)
      db.prepare('DELETE FROM track_clip_keyframes WHERE lane_id = ?').run(
        l.id
      );
    db.prepare('DELETE FROM track_clip_lanes WHERE clip_id = ?').run(d.id);
    db.prepare('DELETE FROM track_clip_events WHERE clip_id = ?').run(d.id);
    db.prepare('DELETE FROM track_clips WHERE id = ?').run(d.id);
    // Reinsert the clip row, preserving created_at for round-trip.
    db.prepare(
      `INSERT INTO track_clips
         (id, owner_node_id, owner_layer_id, name, duration, loop, mode, autoplay,
          created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`
    ).run(
      d.id,
      d.ownerNodeId ?? null,
      d.ownerLayerId ?? null,
      d.name,
      d.duration,
      d.loop ? 1 : 0,
      d.mode,
      d.autoplay ? 1 : 0,
      d.createdAt ?? prior?.created_at ?? null
    );
    for (const lane of itemsOf(d.lanes)) {
      db.prepare(
        `INSERT INTO track_clip_lanes
           (id, clip_id, target_kind, target_id, param_path, default_value)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        lane.id,
        d.id,
        lane.targetKind,
        lane.targetId,
        lane.paramPath,
        lane.defaultValue
      );
      for (const kf of itemsOf(lane.keyframes))
        db.prepare(
          `INSERT INTO track_clip_keyframes
             (id, lane_id, t, value, easing, in_handle_t_fraction, in_handle_v_fraction,
              out_handle_t_fraction, out_handle_v_fraction)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          kf.id,
          lane.id,
          kf.t,
          kf.value,
          kf.easing,
          kf.inHandleTFraction ?? null,
          kf.inHandleVFraction ?? null,
          kf.outHandleTFraction ?? null,
          kf.outHandleVFraction ?? null
        );
    }
    for (const ev of itemsOf(d.events))
      db.prepare(
        `INSERT INTO track_clip_events (id, clip_id, t, action, target_kind, target_id, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        ev.id,
        d.id,
        ev.t,
        ev.action,
        ev.targetKind,
        ev.targetId,
        ev.payload != null ? JSON.stringify(ev.payload) : null
      );
  },
  remove: (id) => {
    // track_clip_lanes and track_clip_events reference track_clips(id) with
    // ON DELETE CASCADE, so the child rows are removed automatically.
    getDb().prepare('DELETE FROM track_clips WHERE id = ?').run(id);
  },
});

// --- Stream resources (Phase 3) ---------------------------------------------
// Declared so the four-class API surface is complete and these names are
// reserved. Lossy/latest-wins, no load/scope/snapshot. The live broadcasts
// (pose_broadcast / blendshapes_broadcast / ik_broadcast) still emit their
interface LogicRowShape {
  id: string;
  owner_kind: string;
  owner_id: string;
  name: string;
  enabled: number;
  descriptor: string;
  node_state: string;
  created_at: string;
  updated_at: string;
}

/** A signal graph. Owned polymorphically — by a project, a scene node, or a
 *  compose layer — which is why the DTO carries `ownerKind` alongside
 *  `ownerId`. `node_state` is runtime scratch owned by the running graph, not
 *  document content, so it is deliberately absent from the DTO and left alone
 *  by `save`. */
defineResource({
  rtype: 'logic',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM logic WHERE id = ?')
      .get(id) as unknown as LogicRowShape | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      ownerKind: r.owner_kind,
      ownerId: r.owner_id,
      name: r.name,
      enabled: r.enabled === 1,
      // Normalized to the DOCUMENT form (nodes/edges keyed by id) whatever the
      // row holds: descriptors written before the keying are lists, and this is
      // where they are converted — the next save writes them back keyed.
      descriptor: toDescriptorDoc(
        toGraphDescriptor(JSON.parse(r.descriptor) as GraphDescriptorDoc)
      ),
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      ownerKind: string;
      ownerId: string;
      name: string;
      enabled?: boolean;
      descriptor?: unknown;
      createdAt?: string;
    };
    const db = getDb();
    const prior = db
      .prepare('SELECT created_at FROM logic WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    db.prepare(
      `INSERT INTO logic
         (id, owner_kind, owner_id, name, enabled, descriptor, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         owner_kind = excluded.owner_kind,
         owner_id   = excluded.owner_id,
         name       = excluded.name,
         enabled    = excluded.enabled,
         descriptor = excluded.descriptor,
         updated_at = datetime('now')`
    ).run(
      d.id,
      d.ownerKind,
      d.ownerId,
      d.name,
      d.enabled === false ? 0 : 1,
      JSON.stringify(d.descriptor ?? { nodes: [], edges: [] }),
      d.createdAt ?? prior?.created_at ?? null
    );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM logic WHERE id = ?').run(id);
  },
});

interface EmotionProfileRow {
  id: string;
  project_id: string;
  name: string;
  source: string;
  captures: string;
  created_at: string;
}

/** A calibration profile of the Emotion Detection behavior (migration 051).
 *  `captures` is stored as JSON; a row that doesn't parse reads as empty. */
defineResource({
  rtype: 'emotion_profile',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM emotion_profiles WHERE id = ?')
      .get(id) as unknown as EmotionProfileRow | undefined;
    if (!r) return undefined;
    let captures: unknown = [];
    try {
      captures = JSON.parse(r.captures);
    } catch {
      /* corrupt captures → none */
    }
    return {
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      source: r.source,
      captures: Array.isArray(captures) ? captures : [],
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      name?: string;
      source?: string;
      captures?: unknown;
      createdAt?: string;
    };
    const db = getDb();
    const prior = db
      .prepare('SELECT created_at FROM emotion_profiles WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    db.prepare(
      `INSERT INTO emotion_profiles
         (id, project_id, name, source, captures, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')), datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         project_id = excluded.project_id,
         name       = excluded.name,
         source     = excluded.source,
         captures   = excluded.captures,
         updated_at = datetime('now')`
    ).run(
      d.id,
      d.projectId,
      d.name ?? '',
      d.source ?? '',
      JSON.stringify(Array.isArray(d.captures) ? d.captures : []),
      d.createdAt ?? prior?.created_at ?? null
    );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM emotion_profiles WHERE id = ?').run(id);
  },
});

// legacy WS kinds; migrating that 90 Hz hot path onto sync.stream.publish is
// deferred until it can be runtime-verified (see the design doc, Phase 3).
export interface ActionRow {
  id: string;
  project_id: string;
  kind: string;
  name: string;
  enabled: number;
  settings: string;
  template_fingerprint: string | null;
  created_at: string;
  updated_at: string;
}

/** actions row → the DTO the mesh carries and the REST read model builds on. */
export function rowToAction(r: ActionRow) {
  return {
    id: r.id,
    projectId: r.project_id,
    kind: r.kind,
    name: r.name,
    enabled: r.enabled === 1,
    settings: JSON.parse(r.settings || '{}') as Record<string, unknown>,
    templateFingerprint: r.template_fingerprint,
    createdAt: r.created_at,
  };
}

/** An Action: a project-level, form-configured workflow. Its graph is a
 *  separate `logic` document it owns (owner_kind 'action'); see
 *  actions/lifecycle.ts. */
defineResource({
  rtype: 'action',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM actions WHERE id = ?')
      .get(id) as unknown as ActionRow | undefined;
    return r ? rowToAction(r) : undefined;
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      kind: string;
      name: string;
      enabled?: boolean;
      settings?: unknown;
      templateFingerprint?: string | null;
      createdAt?: string;
    };
    const db = getDb();
    const prior = db
      .prepare('SELECT created_at FROM actions WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    db.prepare(
      `INSERT INTO actions
         (id, project_id, kind, name, enabled, settings, template_fingerprint, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         project_id           = excluded.project_id,
         kind                 = excluded.kind,
         name                 = excluded.name,
         enabled              = excluded.enabled,
         settings             = excluded.settings,
         template_fingerprint = excluded.template_fingerprint,
         updated_at           = datetime('now')`
    ).run(
      d.id,
      d.projectId,
      d.kind,
      d.name,
      d.enabled === false ? 0 : 1,
      JSON.stringify(d.settings ?? {}),
      d.templateFingerprint ?? null,
      d.createdAt ?? prior?.created_at ?? null
    );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM actions WHERE id = ?').run(id);
  },
});

interface AnimationClipRow {
  id: string;
  name: string;
  source_node_id: string;
  source_file_path: string;
  clip_index: number;
  label: string;
  start_time: number;
  end_time: number;
  duration: number;
  fps: number;
  created_at: string;
}

defineResource({
  rtype: 'animation_clip',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM animation_clips WHERE id = ?')
      .get(id) as unknown as AnimationClipRow | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      name: r.name,
      sourceNodeId: r.source_node_id,
      sourceFilePath: r.source_file_path,
      clipIndex: r.clip_index,
      label: r.label,
      startTime: r.start_time,
      endTime: r.end_time,
      duration: r.duration,
      fps: r.fps,
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      name: string;
      sourceNodeId: string;
      sourceFilePath: string;
      clipIndex: number;
      label: string;
      startTime: number;
      endTime: number;
      duration: number;
      fps: number;
      createdAt?: string;
    };
    const db = getDb();
    // created_at fallback chain: DTO → prior row → now (replica DTOs built by
    // write-through routes carry no timestamps; an edit must not reset it).
    const prior = db
      .prepare('SELECT created_at FROM animation_clips WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    db.prepare(
      `INSERT INTO animation_clips
         (id, name, source_node_id, source_file_path, clip_index, label,
          start_time, end_time, duration, fps, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
       ON CONFLICT(id) DO UPDATE SET
         name             = excluded.name,
         source_node_id   = excluded.source_node_id,
         source_file_path = excluded.source_file_path,
         clip_index       = excluded.clip_index,
         label            = excluded.label,
         start_time       = excluded.start_time,
         end_time         = excluded.end_time,
         duration         = excluded.duration,
         fps              = excluded.fps`
    ).run(
      d.id,
      d.name,
      d.sourceNodeId,
      d.sourceFilePath,
      d.clipIndex ?? 0,
      d.label ?? d.name,
      d.startTime ?? 0,
      d.endTime ?? d.duration,
      d.duration,
      d.fps ?? 30,
      d.createdAt ?? prior?.created_at ?? null
    );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM animation_clips WHERE id = ?').run(id);
  },
});

interface ScheduledAnimationRow {
  id: string;
  avatar_node_id: string;
  clip_id: string;
  start_epoch: number;
  speed: number;
  loop: number;
  cycle_start: number | null;
  cycle_ms: number | null;
  created_at: string;
}

defineResource({
  rtype: 'scheduled_animation',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM scheduled_animations WHERE id = ?')
      .get(id) as unknown as ScheduledAnimationRow | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      avatarNodeId: r.avatar_node_id,
      clipId: r.clip_id,
      startEpoch: r.start_epoch,
      speed: r.speed,
      loop: r.loop === 1,
      cycleStart: r.cycle_start ?? null,
      cycleMs: r.cycle_ms ?? null,
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      avatarNodeId: string;
      clipId: string;
      startEpoch: number;
      speed?: number;
      loop?: boolean;
      cycleStart?: number | null;
      cycleMs?: number | null;
      createdAt?: string;
    };
    const db = getDb();
    const prior = db
      .prepare('SELECT created_at FROM scheduled_animations WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    db.prepare(
      `INSERT INTO scheduled_animations
         (id, avatar_node_id, clip_id, start_epoch, speed, loop,
          cycle_start, cycle_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
       ON CONFLICT(id) DO UPDATE SET
         avatar_node_id = excluded.avatar_node_id,
         clip_id        = excluded.clip_id,
         start_epoch    = excluded.start_epoch,
         speed          = excluded.speed,
         loop           = excluded.loop,
         cycle_start    = excluded.cycle_start,
         cycle_ms       = excluded.cycle_ms`
    ).run(
      d.id,
      d.avatarNodeId,
      d.clipId,
      d.startEpoch,
      d.speed ?? 1,
      d.loop ? 1 : 0,
      typeof d.cycleStart === 'number' ? d.cycleStart : null,
      typeof d.cycleMs === 'number' ? d.cycleMs : null,
      d.createdAt ?? prior?.created_at ?? null
    );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM scheduled_animations WHERE id = ?').run(id);
  },
});

interface ClipPlaybackRow {
  id: string;
  clip_id: string;
  state: string;
  start_epoch: number | null;
  paused_at_t: number | null;
  speed: number;
  loop: number;
  created_at: string;
}

/** A clip's transport state. Peers derive the playhead from `startEpoch`
 *  against the wall clock rather than receiving evaluated frames — see
 *  migration 037 and principle 1 in dev-notes/modules/mesh.md. */
defineResource({
  rtype: 'clip_playback',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM clip_playback WHERE id = ?')
      .get(id) as unknown as ClipPlaybackRow | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      clipId: r.clip_id,
      state: r.state,
      startEpoch: r.start_epoch,
      pausedAtT: r.paused_at_t,
      speed: r.speed,
      loop: r.loop === 1,
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      clipId: string;
      state?: string;
      startEpoch?: number | null;
      pausedAtT?: number | null;
      speed?: number;
      loop?: boolean;
      createdAt?: string;
    };
    const db = getDb();
    const prior = db
      .prepare('SELECT created_at FROM clip_playback WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    db.prepare(
      `INSERT INTO clip_playback
         (id, clip_id, state, start_epoch, paused_at_t, speed, loop, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
       ON CONFLICT(id) DO UPDATE SET
         clip_id     = excluded.clip_id,
         state       = excluded.state,
         start_epoch = excluded.start_epoch,
         paused_at_t = excluded.paused_at_t,
         speed       = excluded.speed,
         loop        = excluded.loop,
         updated_at  = datetime('now')`
    ).run(
      d.id,
      d.clipId,
      d.state ?? 'stopped',
      d.startEpoch ?? null,
      d.pausedAtT ?? null,
      d.speed ?? 1,
      d.loop ? 1 : 0,
      d.createdAt ?? prior?.created_at ?? null
    );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM clip_playback WHERE id = ?').run(id);
  },
});

interface MediaPlaybackRow {
  id: string;
  target_kind: string;
  target_id: string;
  state: string;
  start_epoch: number | null;
  paused_at_t: number | null;
  source_asset_id: string | null;
  volume: number | null;
  muted: number | null;
  origin: string;
  created_at: string;
}

/** A video/audio entity's shared playback state (migration 054,
 *  @vspark/shared/mediaPlayback). */
defineResource({
  rtype: 'media_playback',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM media_playback WHERE id = ?')
      .get(id) as unknown as MediaPlaybackRow | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      targetKind: r.target_kind,
      targetId: r.target_id,
      state: r.state,
      startEpoch: r.start_epoch,
      pausedAtT: r.paused_at_t,
      sourceAssetId: r.source_asset_id,
      volume: r.volume,
      muted: r.muted === null ? null : r.muted === 1,
      origin: r.origin,
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      targetKind: string;
      targetId: string;
      state?: string;
      startEpoch?: number | null;
      pausedAtT?: number | null;
      sourceAssetId?: string | null;
      volume?: number | null;
      muted?: boolean | null;
      origin?: string;
      createdAt?: string;
    };
    getDb()
      .prepare(
        `INSERT INTO media_playback
           (id, target_kind, target_id, state, start_epoch, paused_at_t,
            source_asset_id, volume, muted, origin, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
         ON CONFLICT(id) DO UPDATE SET
           target_kind     = excluded.target_kind,
           target_id       = excluded.target_id,
           state           = excluded.state,
           start_epoch     = excluded.start_epoch,
           paused_at_t     = excluded.paused_at_t,
           source_asset_id = excluded.source_asset_id,
           volume          = excluded.volume,
           muted           = excluded.muted,
           origin          = excluded.origin,
           updated_at      = datetime('now')`
      )
      .run(
        d.id,
        d.targetKind,
        d.targetId,
        d.state ?? 'stopped',
        d.startEpoch ?? null,
        d.pausedAtT ?? null,
        d.sourceAssetId ?? null,
        d.volume ?? null,
        d.muted == null ? null : d.muted ? 1 : 0,
        d.origin ?? 'command',
        d.createdAt ?? null
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM media_playback WHERE id = ?').run(id);
  },
});

interface AudioSettingsRow {
  id: string;
  project_id: string;
  mode: string;
  scenes: string;
  device: string | null;
}

/** A project's audio output settings (migration 055,
 *  @vspark/shared/audioOutput). `scenes` is stored as JSON. */
defineResource({
  rtype: 'audio_settings',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM audio_settings WHERE id = ?')
      .get(id) as unknown as AudioSettingsRow | undefined;
    if (!r) return undefined;
    let scenes: unknown = [];
    try {
      scenes = JSON.parse(r.scenes);
    } catch {
      /* corrupt list → none */
    }
    return {
      id: r.id,
      projectId: r.project_id,
      mode: r.mode,
      scenes: Array.isArray(scenes) ? scenes : [],
      device: r.device,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      mode?: string;
      scenes?: string[];
      device?: string | null;
    };
    getDb()
      .prepare(
        `INSERT INTO audio_settings (id, project_id, mode, scenes, device)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id = excluded.project_id,
           mode       = excluded.mode,
           scenes     = excluded.scenes,
           device     = excluded.device,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.projectId,
        d.mode ?? 'auto',
        JSON.stringify(d.scenes ?? []),
        d.device ?? null
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM audio_settings WHERE id = ?').run(id);
  },
});

interface VideoSettingsRow {
  id: string;
  project_id: string;
  off_air_throttle: number;
  off_air_fps: number;
}

/** A project's video output settings (Settings → Video;
 *  @vspark/shared/videoOutput). */
defineResource({
  rtype: 'video_settings',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM video_settings WHERE id = ?')
      .get(id) as unknown as VideoSettingsRow | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      projectId: r.project_id,
      offAirThrottle: r.off_air_throttle !== 0,
      offAirFps: r.off_air_fps,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      offAirThrottle?: boolean;
      offAirFps?: number;
    };
    getDb()
      .prepare(
        `INSERT INTO video_settings (id, project_id, off_air_throttle, off_air_fps)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id       = excluded.project_id,
           off_air_throttle = excluded.off_air_throttle,
           off_air_fps      = excluded.off_air_fps,
           updated_at       = datetime('now')`
      )
      .run(d.id, d.projectId, d.offAirThrottle ? 1 : 0, d.offAirFps ?? 2);
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM video_settings WHERE id = ?').run(id);
  },
});

const parseJson = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== 'string' || s === '') return fallback;
  try {
    const v = JSON.parse(s) as unknown;
    return v && typeof v === 'object' ? (v as T) : fallback;
  } catch {
    return fallback;
  }
};

/** A project's theme (migration 059, @vspark/shared/looks). */
defineResource({
  rtype: 'theme',
  cls: 'document',
  load: (id) => {
    const r = getDb().prepare('SELECT * FROM themes WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      sourceId: r.source_id,
      version: r.version,
      order: r.sort_key,
      own: r.own === 1,
      vars: parseJson(r.vars, {}),
      defaults: parseJson(r.defaults, {}),
      presets: parseJson(r.presets, {}),
      assets: parseJson(r.assets, {}),
    };
  },
  save: (dto) => {
    const d = dto as Record<string, unknown>;
    getDb()
      .prepare(
        `INSERT INTO themes (id, project_id, name, source_id, version, sort_key, own, vars, defaults, presets, assets)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id = excluded.project_id,
           name       = excluded.name,
           source_id  = excluded.source_id,
           version    = excluded.version,
           sort_key   = excluded.sort_key,
           own        = excluded.own,
           vars       = excluded.vars,
           defaults   = excluded.defaults,
           presets    = excluded.presets,
           assets     = excluded.assets,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.projectId,
        typeof d.name === 'string' ? d.name : '',
        typeof d.sourceId === 'string' ? d.sourceId : '',
        typeof d.version === 'string' ? d.version : '',
        typeof d.order === 'string' ? d.order : '',
        d.own ? 1 : 0,
        JSON.stringify(d.vars ?? {}),
        JSON.stringify(d.defaults ?? {}),
        JSON.stringify(d.presets ?? {}),
        JSON.stringify(d.assets ?? {})
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM themes WHERE id = ?').run(id);
  },
});

/** A look of a theme (migration 059, @vspark/shared/looks). */
defineResource({
  rtype: 'look',
  cls: 'document',
  load: (id) => {
    const r = getDb().prepare('SELECT * FROM looks WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!r) return undefined;
    return {
      id: r.id,
      projectId: r.project_id,
      themeId: r.theme_id,
      kind: r.kind,
      name: r.name,
      template: r.template,
      css: r.css,
      vars: parseJson(r.vars, {}),
      order: r.sort_key,
      sourceId: r.source_id ?? '',
      frame: parseJson(r.frame, null),
      colours: typeof r.colours === 'string' ? r.colours : '',
    };
  },
  save: (dto) => {
    const d = dto as Record<string, unknown>;
    getDb()
      .prepare(
        `INSERT INTO looks (id, project_id, theme_id, kind, name, template, css, vars, sort_key, source_id, frame, colours)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id = excluded.project_id,
           theme_id   = excluded.theme_id,
           kind       = excluded.kind,
           name       = excluded.name,
           template   = excluded.template,
           css        = excluded.css,
           vars       = excluded.vars,
           sort_key   = excluded.sort_key,
           source_id  = excluded.source_id,
           frame      = excluded.frame,
           colours    = excluded.colours,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.projectId,
        d.themeId,
        typeof d.kind === 'string' ? d.kind : '',
        typeof d.name === 'string' ? d.name : '',
        typeof d.template === 'string' ? d.template : '',
        typeof d.css === 'string' ? d.css : '',
        JSON.stringify(d.vars ?? {}),
        typeof d.order === 'string' ? d.order : '',
        typeof d.sourceId === 'string' ? d.sourceId : '',
        d.frame && typeof d.frame === 'object' ? JSON.stringify(d.frame) : null,
        typeof d.colours === 'string' && d.colours ? d.colours : null
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM looks WHERE id = ?').run(id);
  },
});

interface VariableRow {
  id: string;
  project_id: string;
  scope: string;
  name: string;
  value: string;
  created_at: string;
}

/** A persistent graph variable (migration 046). Short-lived variables are
 *  `runtime_variable` documents, which have no table and no resource. `value`
 *  is stored as JSON; a row that doesn't parse reads as null. */
defineResource({
  rtype: 'variable',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM variables WHERE id = ?')
      .get(id) as unknown as VariableRow | undefined;
    if (!r) return undefined;
    let value: unknown = null;
    try {
      value = JSON.parse(r.value);
    } catch {
      /* corrupt value → null */
    }
    return {
      id: r.id,
      projectId: r.project_id,
      scope: r.scope,
      name: r.name,
      value,
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      scope?: string;
      name: string;
      value?: unknown;
      createdAt?: string;
    };
    const db = getDb();
    const prior = db
      .prepare('SELECT created_at FROM variables WHERE id = ?')
      .get(d.id) as { created_at: string } | undefined;
    db.prepare(
      `INSERT INTO variables
         (id, project_id, scope, name, value, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')), datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         project_id = excluded.project_id,
         scope      = excluded.scope,
         name       = excluded.name,
         value      = excluded.value,
         updated_at = datetime('now')`
    ).run(
      d.id,
      d.projectId,
      d.scope ?? '',
      d.name,
      JSON.stringify(d.value ?? null),
      d.createdAt ?? prior?.created_at ?? null
    );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM variables WHERE id = ?').run(id);
  },
});

// legacy WS kinds; migrating that 90 Hz hot path onto sync.stream.publish is
// deferred until it can be runtime-verified (see the design doc, Phase 3).
defineResource({ rtype: 'vmc_pose', cls: 'stream' });
defineResource({ rtype: 'vmc_blendshapes', cls: 'stream' });
defineResource({ rtype: 'pose_ik_targets', cls: 'stream' });

// ── Plugin accounts (plugin-system phase 3) ─────────────────────────────────

interface PluginAccountRow {
  id: string;
  project_id: string;
  provider: string;
  label: string;
  identity: string;
  is_default: number;
  created_at: string;
}

const parseObj = (s: string | null | undefined): Record<string, unknown> => {
  try {
    const v = JSON.parse(s || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};

/** `plugin_account` — the `credentials` column (tokens) is deliberately not
 *  part of the document: load never reads it, save never writes it. */
defineResource({
  rtype: 'plugin_account',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare(
        'SELECT id, project_id, provider, label, identity, is_default, created_at FROM plugin_accounts WHERE id = ?'
      )
      .get(id) as unknown as PluginAccountRow | undefined;
    return r
      ? {
          id: r.id,
          projectId: r.project_id,
          provider: r.provider,
          label: r.label,
          identity: parseObj(r.identity),
          isDefault: r.is_default === 1,
          createdAt: r.created_at,
        }
      : undefined;
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      provider: string;
      label?: string;
      identity?: unknown;
      isDefault?: boolean;
      createdAt?: string;
    };
    getDb()
      .prepare(
        `INSERT INTO plugin_accounts
           (id, project_id, provider, label, identity, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           project_id = excluded.project_id,
           provider   = excluded.provider,
           label      = excluded.label,
           identity   = excluded.identity,
           is_default = excluded.is_default,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.projectId,
        d.provider,
        d.label ?? '',
        JSON.stringify(d.identity ?? {}),
        d.isDefault ? 1 : 0,
        d.createdAt ?? null
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM plugin_accounts WHERE id = ?').run(id);
  },
});

defineResource({
  rtype: 'plugin_app',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare(
        'SELECT id, project_id, provider, fields, secrets FROM plugin_apps WHERE id = ?'
      )
      .get(id) as unknown as
      | {
          id: string;
          project_id: string;
          provider: string;
          fields: string;
          secrets: string;
        }
      | undefined;
    // Secret values never enter the document; readers learn only which are set.
    const hasSecret = Object.fromEntries(
      Object.entries(parseObj(r?.secrets))
        .filter(([, v]) => typeof v === 'string' && v !== '')
        .map(([k]) => [k, true])
    );
    return r
      ? {
          id: r.id,
          projectId: r.project_id,
          provider: r.provider,
          fields: parseObj(r.fields),
          hasSecret,
        }
      : undefined;
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      provider: string;
      fields?: unknown;
    };
    getDb()
      .prepare(
        `INSERT INTO plugin_apps (id, project_id, provider, fields, created_at, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           fields = excluded.fields,
           updated_at = datetime('now')`
      )
      .run(d.id, d.projectId, d.provider, JSON.stringify(d.fields ?? {}));
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM plugin_apps WHERE id = ?').run(id);
  },
});

interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  active: number;
  created_at: string;
  owner_peer_id: string | null;
}

/** A project of this install (plan: dev-notes/plans/project-activation.md):
 *  name, description and the active switch. A peer-owned row (migration 040,
 *  removed by 076) would not be a document: it is not the user's. */
defineResource({
  rtype: 'project',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(id) as unknown as ProjectRow | undefined;
    if (!r || r.owner_peer_id) return undefined;
    return {
      id: r.id,
      name: r.name,
      description: r.description ?? '',
      active: r.active !== 0,
      createdAt: r.created_at,
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      name: string;
      description?: string;
      active?: boolean;
      createdAt?: string;
    };
    // created_at comes from the document (guardProject stamps it), so the
    // row and the mesh agree; it is never changed after the insert.
    getDb()
      .prepare(
        `INSERT INTO projects (id, name, description, active, created_at)
         VALUES (?, ?, ?, ?, COALESCE(?, datetime('now')))
         ON CONFLICT(id) DO UPDATE SET
           name        = excluded.name,
           description = excluded.description,
           active      = excluded.active,
           updated_at  = datetime('now')`
      )
      .run(
        d.id,
        d.name,
        d.description || null,
        d.active === false ? 0 : 1,
        d.createdAt ?? null
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM projects WHERE id = ?').run(id);
  },
});

interface AssetFileRow {
  id: string;
  project_id: string;
  original_name: string;
  stored_path: string;
  mime_type: string;
  size: number;
  hash: string;
  is_deduplicated: number;
  created_at: string;
  metadata: string | null;
  missing?: number;
}

/** An `asset_files` row as its document (assets/store.ts). `file_mtime` is
 *  the folder scan's freshness gate and stays a server-only column. */
export function assetRowToDoc(r: AssetFileRow): Record<string, unknown> {
  let metadata: unknown = null;
  if (r.metadata) {
    try {
      metadata = JSON.parse(r.metadata);
    } catch {
      /* corrupt metadata → none */
    }
  }
  return {
    id: r.id,
    projectId: r.project_id,
    originalName: r.original_name,
    storedPath: r.stored_path,
    mimeType: r.mime_type,
    size: r.size,
    hash: r.hash,
    isDeduplicated: !!r.is_deduplicated,
    createdAt: r.created_at,
    metadata,
    missing: !!r.missing,
  };
}

/** A project's file (uploads, the folder scan, preset / archive imports). */
defineResource({
  rtype: 'asset_file',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM asset_files WHERE id = ?')
      .get(id) as unknown as AssetFileRow | undefined;
    return r ? assetRowToDoc(r) : undefined;
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      projectId: string;
      originalName: string;
      storedPath: string;
      mimeType?: string;
      size?: number;
      hash?: string;
      isDeduplicated?: boolean;
      createdAt?: string;
      metadata?: unknown;
      missing?: boolean;
    };
    getDb()
      .prepare(
        `INSERT INTO asset_files (id, project_id, original_name, stored_path, mime_type, size, hash, is_deduplicated, created_at, metadata, missing)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id      = excluded.project_id,
           original_name   = excluded.original_name,
           stored_path     = excluded.stored_path,
           mime_type       = excluded.mime_type,
           size            = excluded.size,
           hash            = excluded.hash,
           is_deduplicated = excluded.is_deduplicated,
           metadata        = excluded.metadata,
           missing         = excluded.missing`
      )
      .run(
        d.id,
        d.projectId,
        d.originalName,
        d.storedPath,
        d.mimeType ?? 'application/octet-stream',
        d.size ?? 0,
        d.hash ?? '',
        d.isDeduplicated ? 1 : 0,
        d.createdAt ?? null,
        d.metadata == null ? null : JSON.stringify(d.metadata),
        d.missing ? 1 : 0
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM asset_files WHERE id = ?').run(id);
  },
});

interface MeshShareRow {
  id: string;
  home: string;
  root_rtype: string;
  root_id: string;
  types: string;
  rights: string;
  grants: string;
  offer: string | null;
  link: string;
}

function parseShareJson<T>(s: string | null, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

/** A share another home made with this server (the built-in mesh `share`
 *  document, @fennsorenn/mesh share.ts; migration 076). The mesh writes it from
 *  grant delivery. Its holder is this server, derived rather than stored. */
defineResource({
  rtype: 'share',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM mesh_shares WHERE id = ?')
      .get(id) as unknown as MeshShareRow | undefined;
    if (!r) return undefined;
    const offer = parseShareJson<Record<string, unknown> | null>(r.offer, null);
    return {
      id: r.id,
      holder: getIdentity().peerId,
      home: r.home,
      root: { rtype: r.root_rtype, id: r.root_id },
      types: parseShareJson<string[]>(r.types, []),
      rights: parseShareJson<Record<string, boolean>>(r.rights, {}),
      grants: parseShareJson<unknown[]>(r.grants, []),
      ...(offer ? { offer } : {}),
      link: r.link === 'up' ? 'up' : 'down',
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      home: string;
      root: { rtype: string; id: string };
      types?: string[];
      rights?: Record<string, boolean>;
      grants?: unknown[];
      offer?: Record<string, unknown>;
      link?: string;
    };
    getDb()
      .prepare(
        `INSERT INTO mesh_shares (id, home, root_rtype, root_id, types, rights, grants, offer, link)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           home       = excluded.home,
           root_rtype = excluded.root_rtype,
           root_id    = excluded.root_id,
           types      = excluded.types,
           rights     = excluded.rights,
           grants     = excluded.grants,
           offer      = excluded.offer,
           link       = excluded.link,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.home,
        d.root.rtype,
        d.root.id,
        JSON.stringify(d.types ?? []),
        JSON.stringify(d.rights ?? {}),
        JSON.stringify(d.grants ?? []),
        d.offer ? JSON.stringify(d.offer) : null,
        d.link === 'up' ? 'up' : 'down'
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM mesh_shares WHERE id = ?').run(id);
  },
});

interface GrantRow {
  id: string;
  grantee: string;
  root_rtype: string;
  root_id: string;
  types: string;
  rights: string;
  offer: string | null;
  key: string | null;
}

/** A share of ours with another server (the built-in mesh `grant` document;
 *  mesh/grants.ts, migration 079). Its issuer is this server, derived rather
 *  than stored. */
defineResource({
  rtype: 'grant',
  cls: 'document',
  load: (id) => {
    const r = getDb()
      .prepare('SELECT * FROM grants WHERE id = ?')
      .get(id) as unknown as GrantRow | undefined;
    if (!r) return undefined;
    const offer = parseShareJson<Record<string, unknown> | null>(r.offer, null);
    return {
      id: r.id,
      issuer: getIdentity().peerId,
      grantee: r.grantee,
      root: { rtype: r.root_rtype, id: r.root_id },
      types: parseShareJson<string[]>(r.types, []),
      rights: parseShareJson<Record<string, unknown>>(r.rights, {}),
      ...(offer ? { offer } : {}),
      ...(r.key ? { key: r.key } : {}),
    };
  },
  save: (dto) => {
    const d = dto as {
      id: string;
      grantee: string;
      root: { rtype: string; id: string };
      types: string[];
      rights: Record<string, unknown>;
      offer?: Record<string, unknown>;
      key?: string;
    };
    getDb()
      .prepare(
        `INSERT INTO grants (id, grantee, root_rtype, root_id, types, rights, offer, key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           grantee    = excluded.grantee,
           root_rtype = excluded.root_rtype,
           root_id    = excluded.root_id,
           types      = excluded.types,
           rights     = excluded.rights,
           offer      = excluded.offer,
           key        = excluded.key,
           updated_at = datetime('now')`
      )
      .run(
        d.id,
        d.grantee,
        d.root.rtype,
        d.root.id,
        JSON.stringify(d.types),
        JSON.stringify(d.rights),
        d.offer ? JSON.stringify(d.offer) : null,
        d.key ?? null
      );
  },
  remove: (id) => {
    getDb().prepare('DELETE FROM grants WHERE id = ?').run(id);
  },
});
