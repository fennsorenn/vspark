/**
 * Collab scenes over the mesh (§9 step B; one-way since
 * plans/mesh-store-surface.md step 2).
 *
 * A collab link (collab_scenes row) is shared ONE way. The author grants the
 * mounting peer one grant rooted at the scene, over `SCENE_TREE_TYPES` (nodes,
 * clips, effects, behaviors ... below the scene), with read, update, create
 * and delete ({@link collabSceneGrant}). The rights rule keeps the root out of
 * delete, so the peer may edit the scene root and do anything inside the
 * scene, but not delete the scene; the mounting peer subscribes to the scene.
 * Deleting a mounted scene removes it on the mounted side only (see
 * `scene_node` beforeTx in ./index.ts): the link ends and the cached scene
 * is dropped. The author is never asked to delete the root, and refuses it
 * when an older peer asks anyway. The author decides every write to it: the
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
import type { GrantInput, MeshPeer } from '@vspark/mesh';
import { SCENE_TREE_TYPES } from '@vspark/shared/models';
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
 *  collaborator's project only. One grant expresses both: delete never
 *  covers a grant's root. */
export function collabSceneGrant(
  granteePeerId: string,
  sceneId: string
): GrantInput {
  return {
    id: `collab:${granteePeerId}:${sceneId}`,
    grantee: granteePeerId,
    root: { rtype: 'scene_node', id: sceneId },
    types: SCENE_TREE_TYPES,
    rights: { read: true, update: true, create: true, delete: true },
  };
}

const granted = new Map<string, string>(); // `${peerId}:${sceneId}` → grant id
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
  granted.set(key, peer.grants.grant(collabSceneGrant(granteePeerId, sceneId)));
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
    { root: { rtype: 'scene_node', id: sceneId }, types: SCENE_TREE_TYPES },
    { signal: stop.signal }
  );
  letTabsRemoveMountedScene(peer, remotePeerId, sceneId, stop.signal);
  subs.set(key, stop);
}

/** Mounting peer: let our tabs delete the root of a scene we mounted. The
 *  delete is swallowed by `beforeTx` (./index.ts), which ends the link, and
 *  the cached scene is dropped with the subscription. The author's grant
 *  reaches our tabs through the mesh's `via:` grant, which (like the
 *  author's) never covers the scene root, and our tab grants are rooted at
 *  our home, which the mounted scene does not hang under: its documents name
 *  the author's project. So a delete-only grant on scene nodes is rooted at
 *  the scene's parent (that project) while the replica holds the scene, and
 *  follows the scene's parent when it changes. It goes with the
 *  subscription (`signal`). */
function letTabsRemoveMountedScene(
  peer: MeshPeer,
  remotePeerId: string,
  sceneId: string,
  signal: AbortSignal
): void {
  const id = `mounted:${remotePeerId}:${sceneId}`;
  let root: string | undefined;
  const follow = (doc: { projectId?: unknown } | undefined): void => {
    const parent =
      typeof doc?.projectId === 'string' && doc.projectId
        ? doc.projectId
        : undefined;
    if (parent === root) return;
    root = parent;
    if (!parent) peer.grants.revoke(id);
    else
      peer.grants.grant({
        id,
        grantee: peer.id,
        root: { rtype: 'project', id: parent },
        types: ['scene_node'],
        rights: { delete: true },
      });
  };
  const nodes = peer.collection<{ id: string; projectId?: unknown }>(
    'scene_node'
  );
  follow(nodes.get(sceneId));
  const off = nodes.observe(sceneId, (c) => follow(c.doc));
  signal.addEventListener('abort', () => {
    off();
    if (root) peer.grants.revoke(id);
    root = undefined;
  });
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
  const gid = granted.get(key);
  if (gid) {
    peer.grants.revoke(gid);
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
 *  peers), and remove its collab_scenes rows. Idempotent: a scene with no
 *  links left has nothing to end. Run when a scene we mounted is deleted
 *  here (scene_node `beforeTx`, mesh/index.ts: the delete is swallowed, and
 *  dropping our subscription drops the cached scene here and at our tabs),
 *  and once this server no longer holds the root of a scene it mounted (its
 *  author deleted it, or it was dropped; scene_node `onRemoved`). The rows
 *  go before the subscription, so the drop that follows sees a scene that is
 *  no longer mounted. The author's grant and offer are the author's: they
 *  stay, so the scene can be mounted again. */
export function unlinkCollabScene(
  peer: MeshPeer | null,
  sceneId: string
): void {
  for (const link of collabPeersForScene(sceneId)) {
    // The AUTHOR also holds a share grant for the peer (addShare on
    // share-collab) whose mesh mirror independently admits the peer's
    // subscription — revoke it too, or what we do next still fans out to the
    // peer through that grant. A no-op on the mounted side (it never shared).
    // Also clears the scene from "Shared by you".
    removeShare(sceneId, link.peerId);
    removeCollabScene(sceneId, link.peerId);
    if (peer) teardownCollabScene(peer, link.peerId, sceneId);
  }
}

/** Did we mount scene `sceneId` from someone (rather than author it)? */
export function isMountedHere(sceneId: string): boolean {
  return collabPeersForScene(sceneId).some((l) => l.role === 'mounted');
}
