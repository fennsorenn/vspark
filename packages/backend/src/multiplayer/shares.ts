/**
 * Owner-side share grants (documents, mesh/grants.ts) + the snapshot gatherer for a shared
 * object's scene-node subtree. A grant says "peer X (or its server) may subscribe to my
 * object O". See dev-notes/plans/multiplayer-phase5.md.
 */
import { getDb } from '../db/index.js';
import { extOf } from './blobs.js';
import { containmentIndex } from '../sync/containmentIndex.js';
import { sceneOrNode, storedPeer } from '../mesh/stored.js';
import { collabLinks } from '../mesh/collab.js';
import {
  canAccess,
  shareGrants,
  shareKindOf,
  shareGrant,
  shareName,
  unshareObject,
} from '../mesh/grants.js';

export type ShareKind = 'object' | 'scene';

// A share is a grant document (mesh/grants.ts); these wrappers add the
// `ShareKind` the REST API speaks of.

/** What a share of `objectId` can be rooted at. A share outlives its object (an
 *  undo brings the object back), so which of the two it is can't always be
 *  looked up. */
export const sharedRoots = (objectId: string) => [
  { rtype: 'scene', id: objectId },
  { rtype: 'scene_node', id: objectId },
];

/** A scene/object share = a read grant rooted at it (it covers the subtree).
 *  `canWrite` adds update/create/delete (the Phase 6 write tier) — a single
 *  "can edit" toggle covers all three structural rights; delete never covers
 *  the root itself (rights rule), so it applies inside the object. On a scene it
 *  adds update only: working in a scene together is a collab link
 *  (mesh/collab.ts). */
export function addShare(
  _shareKind: ShareKind,
  objectId: string,
  granteePeerId: string,
  canWrite = false
): void {
  const peer = storedPeer();
  if (!peer) return;
  const root = sceneOrNode(objectId);
  const structural = canWrite && root.rtype !== 'scene';
  peer.grants.grant(
    shareGrant(
      'share',
      granteePeerId,
      root,
      {
        read: true,
        update: canWrite,
        create: structural,
        delete: structural,
      },
      shareName(peer, root)
    )
  );
}

/** Ends whatever this server shares of `objectId` with that peer, a collab link
 *  included. */
export function removeShare(objectId: string, granteePeerId: string): void {
  const peer = storedPeer();
  if (peer) unshareObject(peer, granteePeerId, objectId);
}

/** What shares an object or scene, without the switch for its sounds. */
const objectShares = () =>
  shareGrants().filter((g) => shareKindOf(g.id) !== 'collab-sounds');

/** Grantees for an object (for the "Share with" UI checkmarks). */
export function listObjectGrantees(objectId: string): string[] {
  return [
    ...new Set(
      objectShares()
        .filter((g) => g.root.id === objectId)
        .map((g) => g.grantee)
    ),
  ];
}

export interface SharedByMe {
  objectId: string;
  name: string;
  shareKind: ShareKind;
  grantees: string[];
  /** Scene shares: the grantees that hear the project's sounds. */
  soundsFor?: string[];
}

/** Every object/scene this server shares with others, grouped by object (for the
 *  Connections window "Shared by you" list). Skips grants whose object is gone. */
export function listSharedByMe(): SharedByMe[] {
  const byObject = new Map<string, Set<string>>();
  for (const g of objectShares()) {
    const set = byObject.get(g.root.id) ?? new Set<string>();
    set.add(g.grantee);
    byObject.set(g.root.id, set);
  }
  const db = getDb();
  const soundsFor = new Map<string, string[]>();
  for (const l of collabLinks())
    if (l.shareSounds)
      soundsFor.set(l.sceneId, [...(soundsFor.get(l.sceneId) ?? []), l.peerId]);
  const out: SharedByMe[] = [];
  for (const [objectId, grantees] of byObject) {
    const row = db
      .prepare('SELECT name, kind FROM scene_nodes WHERE id = ?')
      .get(objectId) as { name: string; kind: string } | undefined;
    if (!row) continue;
    out.push({
      objectId,
      name: row.name,
      shareKind: row.kind === 'scene' ? 'scene' : 'object',
      grantees: [...grantees],
      ...(row.kind === 'scene'
        ? { soundsFor: soundsFor.get(objectId) ?? [] }
        : {}),
    });
  }
  return out;
}

export function isSharedWith(objectId: string, peerId: string): boolean {
  // A read grant at or above the object (peer-specific, its server's, or
  // everyone's: '*').
  return canAccess(
    peerId,
    sceneOrNode(objectId),
    'read',
    containmentIndex.isDescendant
  );
}

// --- subtree snapshot -------------------------------------------------------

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

/** A shared object snapshot: the node subtree + attached behaviours/effects,
 *  as the canonical camelCase DTOs the frontend renders. Parent ids are kept so
 *  the receiver can rebuild the tree under its wrapper (the root's parent is
 *  rewritten to the wrapper locally). */
export interface SnapshotAsset {
  /** the owner's file path as it appears on the subtree's nodes */
  filePath: string;
  hash: string;
  ext: string;
  mime: string;
  size: number;
}

export interface ObjectSnapshot {
  objectId: string;
  rootName: string;
  nodes: Record<string, unknown>[];
  behaviors: Record<string, unknown>[];
  cameraEffects: Record<string, unknown>[];
  /** Timeline clips owned by the scene's nodes (collab scenes only) — synced as
   *  data so each peer evaluates them locally. */
  clips?: Record<string, unknown>[];
  /** Assets referenced by the subtree, content-addressed for transfer; the
   *  receiver fetches each by hash and rewrites node file paths to its cache. */
  assets: SnapshotAsset[];
}

function rowToNode(r: StageObjectRow): Record<string, unknown> {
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

/** Gather the node + all descendants (by parent_id) plus their behaviors and
 *  camera effects. Returns null if the object node no longer exists. */
export function gatherObjectSnapshot(objectId: string): ObjectSnapshot | null {
  const db = getDb();
  const root = db
    .prepare('SELECT * FROM scene_nodes WHERE id = ?')
    .get(objectId) as unknown as StageObjectRow | undefined;
  if (!root) return null;

  // BFS over parent_id within the same root scene.
  const all = db
    .prepare('SELECT * FROM scene_nodes WHERE root_scene_node_id = ?')
    .all(root.root_scene_node_id) as unknown as StageObjectRow[];
  const byParent = new Map<string | null, StageObjectRow[]>();
  for (const n of all) {
    const arr = byParent.get(n.parent_id) ?? [];
    arr.push(n);
    byParent.set(n.parent_id, arr);
  }
  const subtree: StageObjectRow[] = [];
  const queue: StageObjectRow[] = [root];
  while (queue.length) {
    const n = queue.shift()!;
    subtree.push(n);
    for (const c of byParent.get(n.id) ?? []) queue.push(c);
  }

  const ids = subtree.map((n) => n.id);
  const placeholders = ids.map(() => '?').join(',');
  const behaviors =
    ids.length > 0
      ? (db
          .prepare(`SELECT * FROM behaviors WHERE node_id IN (${placeholders})`)
          .all(...ids) as Record<string, unknown>[])
      : [];
  const cameraEffects =
    ids.length > 0
      ? (db
          .prepare(
            `SELECT * FROM camera_effects WHERE node_id IN (${placeholders})`
          )
          .all(...ids) as Record<string, unknown>[])
      : [];
  const paths = subtree.map((n) => n.file_path ?? '').filter(Boolean);
  const assets = (
    paths.length > 0
      ? (db
          .prepare(
            `SELECT stored_path, hash, mime_type, size FROM asset_files
             WHERE stored_path IN (${paths.map(() => '?').join(',')})`
          )
          .all(...paths) as {
          stored_path: string;
          hash: string;
          mime_type: string;
          size: number;
        }[])
      : []
  )
    .filter((r) => r.hash)
    .map((r) => ({
      filePath: r.stored_path,
      hash: r.hash,
      ext: extOf(r.stored_path),
      mime: r.mime_type,
      size: r.size,
    }));

  return {
    objectId,
    rootName: root.name,
    nodes: subtree.map(rowToNode),
    behaviors: behaviors.map((b) => ({
      id: b.id,
      nodeId: b.node_id,
      kind: b.kind,
      enabled: (b.enabled as number) === 1,
      config: JSON.parse((b.config as string) || '{}'),
    })),
    cameraEffects: cameraEffects.map((e) => ({
      id: e.id,
      nodeId: e.node_id,
      kind: e.kind,
      enabled: (e.enabled as number) === 1,
      config: JSON.parse((e.config as string) || '{}'),
    })),
    assets,
  };
}

/** Which subtree-root objectId (if any) a given node belongs to, given the set
 *  of candidate roots. Walks up parent_id. Used to route live updates to the
 *  right subscribed object. */
export function findOwningRoot(
  nodeId: string,
  candidateRoots: Set<string>
): string | null {
  if (candidateRoots.has(nodeId)) return nodeId;
  // Prefer the in-memory containment index (parent walk, no per-step DB query).
  // Returns the nearest ancestor that is a candidate root — same semantics as
  // the DB walk below.
  if (containmentIndex.has(nodeId)) {
    let cur = containmentIndex.parentOf(nodeId) ?? null;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (candidateRoots.has(cur)) return cur;
      cur = containmentIndex.parentOf(cur) ?? null;
    }
    return null;
  }
  // Fallback for ids the index hasn't seen (e.g. tmp/spawn nodes that don't flow
  // through sync.document): walk parent_id in SQLite.
  const db = getDb();
  let cur: string | null = nodeId;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const r = db
      .prepare('SELECT parent_id FROM scene_nodes WHERE id = ?')
      .get(cur) as { parent_id: string | null } | undefined;
    if (!r) return null;
    if (r.parent_id && candidateRoots.has(r.parent_id)) return r.parent_id;
    cur = r.parent_id;
  }
  return null;
}
