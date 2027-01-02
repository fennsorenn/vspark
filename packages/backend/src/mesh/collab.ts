/**
 * Collab scenes over the mesh: the author's side.
 *
 * A collab link (an 'author' collab_scenes row) shares a scene ONE way. The
 * author grants the peer one grant rooted at the scene, over
 * `SCENE_TREE_TYPES` (nodes, clips, effects, behaviors ... below the scene),
 * with read, update, create and delete ({@link collabSceneGrant}). The rights
 * rule keeps the root out of delete, so the peer may edit the scene root and
 * do anything inside the scene, but not delete the scene. The author decides
 * every write to it: the peer's writes travel to the author and are acked,
 * corrected or refused here.
 *
 * The project's one-shot sounds are not part of it: a link has a switch for them
 * (`share_sounds`), and while it is on, a second grant lets that peer read the
 * sound cues in the scene's mailbox ({@link grantCollabSounds}). A peer with the
 * switch off never gets one.
 *
 * The receiving side has no code here. The grant is an offer: the peer's
 * mesh keeps a share document for it (@fennsorenn/mesh share.ts), its tabs list
 * it, and a mount document (a kind 'scene' scene node of one of its projects
 * with components.remoteRef) makes its mesh subscribe to the scene; deleting
 * the mount removes it from that project and, with no mount left, drops the
 * cached scene (phase 5 of dev-notes/plans/mesh-home-tree.md; see
 * mesh/mounts.ts). The grant carries an `offer` (the scene's name, kind
 * 'scene') so the peer can list it.
 */
import type { GrantInput, MeshPeer } from '@fennsorenn/mesh';
import { SCENE_TREE_TYPES } from '@vspark/shared/models';
import { listAllCollabScenes } from '../multiplayer/collabScene.js';
import { getDb } from '../db/index.js';
import { holdPluginNameGrant, releasePluginNameGrant } from './plugins.js';
import { emptySoundCueBox, SOUND_CUE_RTYPE } from './runtime.js';

/** What one collab link lets its peer do on the scene. **Decided** (user,
 *  2026-12-22, audit P#1): full rights inside the scene, only read + update
 *  on the scene root — deleting a mounted scene removes it from the
 *  collaborator's project only. One grant expresses both: delete never
 *  covers a grant's root. `name` is the scene's name, offered with it. */
export function collabSceneGrant(
  granteePeerId: string,
  sceneId: string,
  name?: string
): GrantInput {
  return {
    id: `collab:${granteePeerId}:${sceneId}`,
    grantee: granteePeerId,
    root: { rtype: 'scene_node', id: sceneId },
    types: SCENE_TREE_TYPES,
    rights: { read: true, update: true, create: true, delete: true },
    offer: { ...(name !== undefined ? { name } : {}), kind: 'scene' },
  };
}

const granted = new Map<string, string>(); // `${peerId}:${sceneId}` → grant id

function sceneName(sceneId: string): string | undefined {
  const row = getDb()
    .prepare('SELECT name FROM scene_nodes WHERE id = ?')
    .get(sceneId) as { name: string } | undefined;
  return row?.name;
}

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
    peer.grants.grant(
      collabSceneGrant(granteePeerId, sceneId, sceneName(sceneId))
    )
  );
  // The peer may lack a plugin this scene uses: let it read our plugins' names.
  holdPluginNameGrant(peer, granteePeerId, `collab:${sceneId}`);
}

const soundGrantId = (peerId: string, sceneId: string): string =>
  `collab-sounds:${peerId}:${sceneId}`;

/** Author: let one collab peer hear this project's sounds, or not (the link's
 *  switch). */
export function grantCollabSounds(
  peer: MeshPeer,
  granteePeerId: string,
  sceneId: string,
  on: boolean
): void {
  const id = soundGrantId(granteePeerId, sceneId);
  if (!on) {
    peer.grants.revoke(id);
    return;
  }
  if (peer.collection('grant').get(id)) return; // on already
  const root = { rtype: 'scene_node' as const, id: sceneId };
  // The mailbox still holds the last seconds' cues, sent while this peer had
  // its sounds off: it starts empty.
  emptySoundCueBox(root);
  peer.grants.grant({
    id,
    grantee: granteePeerId,
    root,
    types: [SOUND_CUE_RTYPE],
    rights: { read: true },
  });
}

/** Author: revoke the mesh grant of one collab link. The peer's mesh then
 *  removes its share document and drops its cached copy of the scene. */
export function teardownCollabScene(
  peer: MeshPeer,
  remotePeerId: string,
  sceneId: string
): void {
  const key = `${remotePeerId}:${sceneId}`;
  const gid = granted.get(key);
  if (!gid) return;
  peer.grants.revoke(gid);
  grantCollabSounds(peer, remotePeerId, sceneId, false);
  granted.delete(key);
  releasePluginNameGrant(peer, remotePeerId, `collab:${sceneId}`);
}

/** Issue the grants of the current collab links (author rows). Called at
 *  init and after a share. */
export function syncCollabLinks(peer: MeshPeer): void {
  for (const link of listAllCollabScenes())
    if (link.role === 'author') {
      grantCollabScene(peer, link.peerId, link.sceneId);
      if (link.shareSounds)
        grantCollabSounds(peer, link.peerId, link.sceneId, true);
    }
}

/** Forget every grant this module holds (test harness: `resetBackendMesh`
 *  builds a fresh peer, which holds none of them). */
export function resetMeshCollab(): void {
  granted.clear();
}

/** Wire collab links to the mesh peer. */
export function initMeshCollab(peer: MeshPeer): void {
  syncCollabLinks(peer);
}
