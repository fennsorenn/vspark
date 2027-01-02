/**
 * Collab scenes over the mesh: the author's side.
 *
 * A collab link shares a scene ONE way: one grant to the peer, rooted at the
 * scene, over `SCENE_TREE_TYPES` (nodes, clips, effects, behaviors ... below
 * the scene), with read, update, create and delete ({@link shareCollabScene}).
 * The link is that grant document (./grants.ts); nothing else records it. The
 * rights rule keeps the root out of delete, so the peer may edit the scene root
 * and do anything inside the scene, but not delete the scene. The author
 * decides every write to it: the peer's writes travel to the author and are
 * acked, corrected or refused here.
 *
 * The project's one-shot sounds are not part of it: a link has a switch for
 * them, and while it is on, a second grant lets that peer read the sound cues in
 * the scene's mailbox ({@link setCollabSounds}). A peer with the switch off
 * never gets one.
 *
 * The receiving side has no code here. The grant is an offer: the peer's
 * mesh keeps a share document for it (@fennsorenn/mesh share.ts), its tabs list
 * it, and a mount document (a scene of one of its projects
 * with components.remoteRef) makes its mesh subscribe to the scene; deleting
 * the mount removes it from that project and, with no mount left, drops the
 * cached scene (phase 5 of dev-notes/plans/mesh-home-tree.md; see
 * mesh/mounts.ts).
 */
import type { GrantInput, MeshPeer } from '@fennsorenn/mesh';
import { shareGrant, shareGrantId, shareGrants, shareName } from './grants.js';
import { emptySoundCueBox, SOUND_CUE_RTYPE } from './runtime.js';
import { projectIdOf, storedPeer } from './stored.js';

/** What one collab link lets its peer do on the scene. **Decided** (user,
 *  2026-12-22, audit P#1): full rights inside the scene, only read + update
 *  on the scene root — deleting a mounted scene removes it from the
 *  collaborator's project only. One grant expresses both: delete never
 *  covers a grant's root. `name` is the scene's name, offered with it. */
export const collabSceneGrant = (
  grantee: string,
  sceneId: string,
  name?: string
): GrantInput =>
  shareGrant(
    'collab',
    grantee,
    { rtype: 'scene', id: sceneId },
    { read: true, update: true, create: true, delete: true },
    name
  );

export interface CollabLink {
  sceneId: string;
  peerId: string;
  role: 'author';
  projectId: string;
  /** The project's sound cues also play for this peer. */
  shareSounds: boolean;
}

/** Author: share a scene of ours for collaborative editing (idempotent). */
export function shareCollabScene(
  peer: MeshPeer,
  grantee: string,
  sceneId: string
): void {
  const name = shareName(peer, { rtype: 'scene', id: sceneId });
  peer.grants.grant(collabSceneGrant(grantee, sceneId, name));
}

/** Author: let one collab peer hear this project's sounds, or not (the link's
 *  switch). False when there is no such link. */
export function setCollabSounds(
  peer: MeshPeer,
  grantee: string,
  sceneId: string,
  on: boolean
): boolean {
  const grants = peer.collection('grant');
  if (!grants.get(shareGrantId('collab', grantee, sceneId))) return false;
  const id = shareGrantId('collab-sounds', grantee, sceneId);
  if (!on) {
    peer.grants.revoke(id);
    return true;
  }
  if (grants.get(id)) return true; // on already
  const root = { rtype: 'scene' as const, id: sceneId };
  // The mailbox still holds the last seconds' cues, sent while this peer had
  // its sounds off: it starts empty.
  emptySoundCueBox(root);
  peer.grants.grant({
    id,
    grantee,
    root,
    types: [SOUND_CUE_RTYPE],
    rights: { read: true },
  });
  return true;
}

/** Author: every collab link (for the scene-graph "sharing" badge). */
export function collabLinks(): CollabLink[] {
  const peer = storedPeer();
  const sounds = new Set(
    shareGrants(peer, 'collab-sounds').map((g) => `${g.grantee}:${g.root.id}`)
  );
  return shareGrants(peer, 'collab').map((g) => ({
    sceneId: g.root.id,
    peerId: g.grantee,
    role: 'author',
    projectId: projectIdOf(g.root.id) ?? '',
    shareSounds: sounds.has(`${g.grantee}:${g.root.id}`),
  }));
}

/** Author: this project's shared scenes that some peer hears its sounds
 *  through. */
export const soundSharedScenes = (projectId: string): string[] => [
  ...new Set(
    shareGrants(storedPeer(), 'collab-sounds')
      .map((g) => g.root.id)
      .filter((id) => projectIdOf(id) === projectId)
  ),
];

/** The scenes some collab link shares, per peer, kept current: asked for every
 *  frame of every avatar. */
const shared = new WeakMap<MeshPeer, Set<string>>();
function sharedScenes(peer: MeshPeer): Set<string> {
  let ids = shared.get(peer);
  if (!ids) {
    const now = new Set<string>();
    const read = () => {
      now.clear();
      for (const g of shareGrants(peer, 'collab')) now.add(g.root.id);
    };
    read();
    peer.grants.observe(read);
    shared.set(peer, (ids = now));
  }
  return ids;
}

/** Author: the shared scene a node is in, if any — the sender's gate for live
 *  streams (./streams.ts). */
export function collabSceneForNode(nodeId: string): string | undefined {
  const peer = storedPeer();
  const scenes = peer && sharedScenes(peer);
  if (!scenes?.size) return undefined;
  return peer!.tree.ancestors(nodeId).find((a) => scenes.has(a.id))?.id;
}
