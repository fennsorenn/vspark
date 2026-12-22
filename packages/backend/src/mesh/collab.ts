/**
 * Collab scenes over the mesh (§9 step B; one-way since
 * plans/mesh-store-surface.md step 2).
 *
 * A collab link (collab_scenes row) is shared ONE way. The author grants the
 * mounting peer (entityRtype '*' — covers nodes, clips, effects, behaviors via
 * cross-type containment) read + update on the scene root and everything in
 * it, and create + delete on everything INSIDE it but not on the root
 * ({@link collabSceneGrants}); the mounting peer subscribes to the scene.
 * Deleting a mounted scene is a local removal on the mounted side (see
 * `scene_node` beforeTx in ./index.ts), so the author is never asked to
 * delete the root, and refuses it when an older peer asks anyway. The author decides every write to it: the
 * mounting peer's writes travel to the author — whoever granted them — and
 * are acked, corrected or refused there; while the author is offline the
 * mounted scene is read-only. Working on it without the author is what a
 * local copy is for.
 *
 * The subscription names no peer: the mesh serves it from whoever granted the
 * scene, renews it after a reconnect, and waits while no grant covers it yet
 * (the first mount races the author's grant). Snapshot-on-subscribe replaces
 * the legacy `_collab_reconcile`. The legacy snapshot/mount path is kept ONLY
 * for the initial mount (asset transfer + path rewriting ride it).
 */
import type { Grant, MeshPeer } from '@vspark/mesh';
import {
  collabPeersForScene,
  listAllCollabScenes,
  removeCollabScene,
} from '../multiplayer/collabScene.js';
import { removeShare } from '../multiplayer/shares.js';
import { holdPluginNameGrant, releasePluginNameGrant } from './plugins.js';

/** What one collab link lets its peer do on the scene. **Decided** (user,
 *  2026-12-22, audit P#1): full rights inside the scene, only read + update
 *  on the scene root — deleting a mounted scene removes it from the
 *  collaborator's project only. */
export function collabSceneGrants(
  granteePeerId: string,
  sceneId: string
): Grant[] {
  const scope = {
    grantee: granteePeerId,
    entityRtype: '*',
    entityId: sceneId,
    includeDescendants: true,
    pathPrefix: '',
  };
  return [
    { ...scope, rights: { read: true, update: true } },
    { ...scope, descendantsOnly: true, rights: { create: true, delete: true } },
  ];
}

const granted = new Map<string, string[]>(); // `${peerId}:${sceneId}` → grant ids
/** Mounted scenes: what ends each one's subscription — also while it still
 *  waits for the author (offline), so a snapshot that comes later is not
 *  applied to a scene removed here. */
const subs = new Map<string, AbortController>();

/** Author: issue the mesh grant for one collab link (idempotent). */
export function grantCollabScene(
  peer: MeshPeer,
  granteePeerId: string,
  sceneId: string
): void {
  const key = `${granteePeerId}:${sceneId}`;
  if (granted.has(key)) return;
  granted.set(
    key,
    collabSceneGrants(granteePeerId, sceneId).map((g) => peer.grants.grant(g))
  );
  // The peer may lack a plugin this scene uses: let it read our plugins' names.
  holdPluginNameGrant(peer, granteePeerId, `collab:${sceneId}`);
}

/** Mounting peer: subscribe to the scene (idempotent; held by the mesh across
 *  reconnects). */
function subscribeCollabScene(
  peer: MeshPeer,
  remotePeerId: string,
  sceneId: string
): void {
  const key = `${remotePeerId}:${sceneId}`;
  if (subs.has(key)) return;
  const stop = new AbortController();
  void peer.subscribe(
    {
      entityRtype: '*',
      entityId: sceneId,
      includeDescendants: true,
      pathPrefix: '',
    },
    { signal: stop.signal }
  );
  subs.set(key, stop);
}

/** Tear down one collab link's mesh state: revoke our grant to the peer (which
 *  drops THEIR subscription to us, so our subsequent edits/deletes stop fanning
 *  out to them) and drop our subscription to them. Used when a local collab
 *  scene is deleted — disconnecting the collaboration without propagating the
 *  local deletion to the peer (their copy stays intact). */
export function teardownCollabScene(
  peer: MeshPeer,
  remotePeerId: string,
  sceneId: string
): void {
  const key = `${remotePeerId}:${sceneId}`;
  const gids = granted.get(key);
  if (gids) {
    for (const gid of gids) peer.grants.revoke(gid);
    granted.delete(key);
    releasePluginNameGrant(peer, remotePeerId, `collab:${sceneId}`);
  }
  const sub = subs.get(key);
  if (sub) {
    subs.delete(key);
    sub.abort();
  }
}

/** Bring grants and subscriptions in line with the current collab links.
 *  Called at init and after share/mount. */
export function syncCollabLinks(peer: MeshPeer): void {
  for (const link of listAllCollabScenes()) {
    if (link.role === 'author')
      grantCollabScene(peer, link.peerId, link.sceneId);
    else subscribeCollabScene(peer, link.peerId, link.sceneId);
  }
}

/** Forget every grant and subscription this module holds (test harness:
 *  `resetBackendMesh` builds a fresh peer, which holds none of them). */
export function resetMeshCollab(): void {
  granted.clear();
  subs.clear();
}

/** Wire collab links to the mesh peer. */
export function initMeshCollab(peer: MeshPeer): void {
  syncCollabLinks(peer);
}

/** End every collab link of one scene here: revoke our grants and drop our
 *  subscriptions for it (so what we do to it next no longer reaches those
 *  peers), and remove its collab_scenes rows (and with them the mount
 *  stamp). Idempotent. Run when a scene we mounted is deleted here (scene_node
 *  `beforeTx`, mesh/index.ts — the delete becomes a local eviction) and after
 *  its author deleted it (scene_node `onRemoved`). The author's grant and
 *  offer are the author's: they stay, so the scene can be mounted again. */
export function unlinkCollabScene(
  peer: MeshPeer | null,
  sceneId: string
): void {
  for (const link of collabPeersForScene(sceneId)) {
    if (peer) teardownCollabScene(peer, link.peerId, sceneId);
    // The AUTHOR also holds a share grant for the peer (addShare on
    // share-collab) whose mesh mirror independently admits the peer's
    // subscription — revoke it too, or what we do next still fans out to the
    // peer through that grant. A no-op on the mounted side (it never shared).
    // Also clears the scene from "Shared by you".
    removeShare(sceneId, link.peerId);
    removeCollabScene(sceneId, link.peerId);
  }
}

/** Did we mount scene `sceneId` from someone (rather than author it)? */
export function isMountedHere(sceneId: string): boolean {
  return collabPeersForScene(sceneId).some((l) => l.role === 'mounted');
}
