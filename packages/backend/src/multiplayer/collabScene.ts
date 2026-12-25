/**
 * Collaborative scene sharing (multiplayer): the author's collab links.
 *
 * A collab link (a `collab_scenes` row, role 'author') records that this
 * server shares one of its scenes with a peer for editing: the mesh grant
 * (mesh/collab.ts), whether the project's sounds play for the peer, and the
 * stream-routing index below. The peer's side is not stored here: its mesh
 * keeps a share document for the grant and its project a mount document
 * (phase 5 of dev-notes/plans/mesh-home-tree.md; mesh/mounts.ts). Rows with
 * role 'mounted' were migrated to those by migration 076 and are no longer
 * written.
 */
import { putAsset } from '../assets/store.js';
import { randomUUID } from 'crypto';
import { getDb } from '../db/index.js';

// COLLAB_STREAM_RTYPE ('_collab_stream') is gone: live frames for collab
// nodes ride the @fennsorenn/mesh preview channel now (backend/src/mesh/streams.ts).

// COLLAB_PLAYBACK_RTYPE ('_collab_playback') and COLLAB_RUNTIME_RTYPE
// ('_collab_runtime') are gone too: clip playback + runtime events ride the
// mesh `control` channel (backend/src/mesh/streams.ts).

export type ClipPlaybackAction =
  | 'trigger'
  | 'stop'
  | 'pause'
  | 'resume'
  | 'seek';
export type CollabRole = 'author' | 'mounted';

export interface CollabLink {
  sceneId: string;
  peerId: string;
  role: CollabRole;
  projectId: string;
  /** Author rows: the project's sound cues also play for this peer. */
  shareSounds: boolean;
}

/** Record (or refresh) a collab link: this scene is collaboratively shared with
 *  `peer`. `role` is 'author' (the 'mounted' role is historical, see the
 *  module comment). */
export function registerCollabScene(
  sceneId: string,
  peerId: string,
  role: CollabRole,
  projectId: string
): void {
  getDb()
    .prepare(
      `INSERT INTO collab_scenes (scene_id, peer_id, role, project_id)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(scene_id, peer_id)
       DO UPDATE SET role = excluded.role, project_id = excluded.project_id`
    )
    .run(sceneId, peerId, role, projectId);
}

export function removeCollabScene(sceneId: string, peerId: string): void {
  getDb()
    .prepare('DELETE FROM collab_scenes WHERE scene_id = ? AND peer_id = ?')
    .run(sceneId, peerId);
}

/** Whether a scene id participates in any collaboration (drives whether a local
 *  edit must be mirrored to peers). */
export function isCollabScene(sceneId: string): boolean {
  return !!getDb()
    .prepare('SELECT 1 FROM collab_scenes WHERE scene_id = ? LIMIT 1')
    .get(sceneId);
}

/** Peers we collaborate with on a given scene (the live-edit fan-out targets). */
export function collabPeersForScene(sceneId: string): CollabLink[] {
  return (
    getDb()
      .prepare(
        'SELECT scene_id, peer_id, role, project_id, share_sounds FROM collab_scenes WHERE scene_id = ?'
      )
      .all(sceneId) as {
      scene_id: string;
      peer_id: string;
      role: CollabRole;
      project_id: string;
      share_sounds: number;
    }[]
  ).map((r) => ({
    sceneId: r.scene_id,
    peerId: r.peer_id,
    role: r.role,
    projectId: r.project_id,
    shareSounds: r.share_sounds === 1,
  }));
}

/** Every distinct collab scene id this server holds — the publish targets for
 *  runtime events over the mesh (mesh/streams.ts keys one event per scene;
 *  runtime data like chat feeds and spawned clips is project-global, so it
 *  fans out to every shared scene, deduped per receiver by eventId). */
export function allCollabSceneIds(): string[] {
  return (
    getDb().prepare('SELECT DISTINCT scene_id FROM collab_scenes').all() as {
      scene_id: string;
    }[]
  ).map((r) => r.scene_id);
}

/** Every collab-scene link this server holds (for the scene-graph chain badge). */
export function listAllCollabScenes(): CollabLink[] {
  return (
    getDb()
      .prepare(
        'SELECT scene_id, peer_id, role, project_id, share_sounds FROM collab_scenes'
      )
      .all() as {
      scene_id: string;
      peer_id: string;
      role: CollabRole;
      project_id: string;
      share_sounds: number;
    }[]
  ).map((r) => ({
    sceneId: r.scene_id,
    peerId: r.peer_id,
    role: r.role,
    projectId: r.project_id,
    shareSounds: r.share_sounds === 1,
  }));
}

/** Author: turn sharing the project's sounds with one collab peer on or off.
 *  False when there is no such author link. */
export function setCollabShareSounds(
  sceneId: string,
  peerId: string,
  on: boolean
): boolean {
  const db = getDb();
  const exists = db
    .prepare(
      `SELECT 1 FROM collab_scenes
       WHERE scene_id = ? AND peer_id = ? AND role = 'author'`
    )
    .get(sceneId, peerId);
  if (!exists) return false;
  db.prepare(
    `UPDATE collab_scenes SET share_sounds = ?
     WHERE scene_id = ? AND peer_id = ? AND role = 'author'`
  ).run(on ? 1 : 0, sceneId, peerId);
  return true;
}

/** Author: the links (scene, peer) of this project whose peer hears its
 *  sounds. */
export function soundSharedLinks(
  projectId: string
): { sceneId: string; peerId: string }[] {
  return (
    getDb()
      .prepare(
        `SELECT scene_id, peer_id FROM collab_scenes
         WHERE role = 'author' AND share_sounds = 1 AND project_id = ?`
      )
      .all(projectId) as { scene_id: string; peer_id: string }[]
  ).map((r) => ({ sceneId: r.scene_id, peerId: r.peer_id }));
}

/** Record a fetched collab asset as a managed `asset_files` row in `projectId`
 *  (idempotent by project + hash). `url` is the local `/uploads/_shared/…` URL —
 *  kept with its leading slash so it matches normal asset stored_paths and the
 *  node's rewritten file_path (== the served URL). */
export function recordCollabAsset(
  projectId: string,
  url: string,
  hash: string,
  mime: string,
  size: number,
  originalName: string
): void {
  const db = getDb();
  if (
    db
      .prepare(
        'SELECT 1 FROM asset_files WHERE project_id = ? AND hash = ? LIMIT 1'
      )
      .get(projectId, hash)
  )
    return;
  putAsset({
    id: randomUUID(),
    projectId,
    originalName,
    storedPath: url,
    mimeType: mime,
    size,
    hash,
    isDeduplicated: true,
  });
}

/** nodeId → sceneId for the scenes we author and share: the stream sender
 *  gate (mesh/streams.ts publishes a node's frames when it is here). Seeded
 *  by indexCollabScene and kept current by indexCollabNode. A node of a
 *  scene shared WITH us is found through its share instead
 *  (mesh/mounts.ts shareOfDoc). */
const nodeScene = new Map<string, string>();

/** Keep the stream-routing map current for a single node (called from the
 *  manager's sync.onDocument hook — the deleted legacy forwardCollabOp used
 *  to do this as a side effect). No-op unless the root is a collab scene. */
export function indexCollabNode(nodeId: string, rootSceneNodeId: string): void {
  if (isCollabScene(rootSceneNodeId)) nodeScene.set(nodeId, rootSceneNodeId);
}

export function indexCollabScene(sceneId: string): void {
  const rows = getDb()
    .prepare('SELECT id FROM scene_nodes WHERE root_scene_node_id = ?')
    .all(sceneId) as { id: string }[];
  for (const r of rows) nodeScene.set(r.id, sceneId);
  indexCollabSceneClips(sceneId);
}

/** Re-seed the node→scene map for every persisted collab scene. Called on boot so
 *  the in-memory index survives a restart (the links persist, the map doesn't). */
export function indexAllCollabScenes(): void {
  const scenes = getDb()
    .prepare('SELECT DISTINCT scene_id FROM collab_scenes')
    .all() as { scene_id: string }[];
  for (const s of scenes) indexCollabScene(s.scene_id);
}

/** The collab scene we author that a node belongs to, if any — the sender
 *  gate for live streams over the mesh (mesh/streams.ts). HOT PATH
 *  (per pose frame, per avatar): in-memory index only — a node not in the
 *  index isn't collaborative, so this returns in O(1) without touching the
 *  DB for the common (non-shared) avatar. */
export function collabSceneForNode(nodeId: string): string | undefined {
  return nodeScene.get(nodeId);
}

// --- timeline clips ---------------------------------------------------------
//
// Clips (and their keyframes/lanes/events) sync as DATA like behaviours/logic,
// not as the resulting transform params — each peer evaluates the synced clip
// locally. A clip is owned by a scene_node (owner_node_id); its scene is that
// node's root_scene_node_id. clipScene caches that so a `remove` resolves after
// the row is gone. Layer-owned clips (compose scenes) aren't collab-synced yet.

/** clipId → sceneId for the clips of scenes we author and share. Seeded by
 *  indexCollabSceneClips (indexCollabScene / boot); resolveClipScene falls
 *  back to a DB query on a cache miss. */
const clipScene = new Map<string, string>();

/** Resolve a clip's collab scene (its owner node's root scene), cache-first. */
function resolveClipScene(clipId: string): string | undefined {
  const cached = clipScene.get(clipId);
  if (cached) return cached;
  const clip = getDb()
    .prepare('SELECT owner_node_id FROM track_clips WHERE id = ?')
    .get(clipId) as { owner_node_id: string | null } | undefined;
  if (!clip?.owner_node_id) return undefined; // layer-owned clips: not synced yet
  const node = getDb()
    .prepare('SELECT root_scene_node_id FROM scene_nodes WHERE id = ?')
    .get(clip.owner_node_id) as { root_scene_node_id: string } | undefined;
  return node?.root_scene_node_id;
}

/** Seed clipScene for every clip owned by a scene's nodes (index/boot). */
function indexCollabSceneClips(sceneId: string): void {
  const rows = getDb()
    .prepare(
      `SELECT c.id FROM track_clips c
       JOIN scene_nodes n ON n.id = c.owner_node_id
       WHERE n.root_scene_node_id = ?`
    )
    .all(sceneId) as { id: string }[];
  for (const r of rows) clipScene.set(r.id, sceneId);
}

/** The collab scene a clip belongs to (undefined if its scene isn't shared) —
 *  the sender gate + receiver filter for playback control over the mesh
 *  (mesh/streams.ts). Cache-first; falls back to a DB walk. */
export function clipCollabScene(clipId: string): string | undefined {
  const sceneId = resolveClipScene(clipId);
  return sceneId && isCollabScene(sceneId) ? sceneId : undefined;
}
