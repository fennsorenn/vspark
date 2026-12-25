/**
 * Shares and mounts as this server sees them (receiving side; phase 5 of
 * dev-notes/plans/mesh-home-tree.md).
 *
 * A share document (@fennsorenn/mesh share.ts) is what another home shared with
 * this server: the mesh writes one per (remote home, shared root) from grant
 * delivery and places the cached subtree under it in its containment index.
 * A mount document is a scene node of one of our projects that points at
 * such a subtree through `components.remoteRef`: a collab scene mount (kind
 * 'scene') or a placed object (kind 'remote_object'). The mesh keeps a share
 * subscribed while at least one mount points at it.
 *
 * These lookups read the replica; nothing here is stored in SQLite.
 */
import { randomUUID } from 'crypto';
import {
  SHARE_RTYPE,
  shareIdFor,
  type MeshPeer,
  type ShareDoc,
} from '@fennsorenn/mesh';
import { remoteRefOf } from '@vspark/shared/models';

type Dto = Record<string, unknown>;

/** The share whose cached subtree holds the document `id`: the first share
 *  document on its way up the containment index (the mesh places a shared
 *  root under its share once the share is held). Undefined for our own
 *  documents, for a share document itself, and for a cached document whose
 *  share is not here (yet). */
export function shareOfDoc(
  peer: MeshPeer,
  rtype: string,
  id: string
): ShareDoc | undefined {
  if (rtype === SHARE_RTYPE) return undefined;
  const shares = peer.collection<ShareDoc>(SHARE_RTYPE);
  const seen = new Set<string>();
  let cur: string | null = peer.parentIdOf(id);
  while (cur !== null && !seen.has(cur)) {
    seen.add(cur);
    const share = shares.get(cur);
    if (share) return share;
    cur = peer.parentIdOf(cur);
  }
  return undefined;
}

/** The share whose root is `rootId`, if one is held. */
export function sharedRoot(
  peer: MeshPeer,
  rootId: string
): ShareDoc | undefined {
  return peer
    .collection<ShareDoc>(SHARE_RTYPE)
    .all()
    .find((s) => s.holder === peer.id && s.root.id === rootId);
}

/** The share id a mount document points at, or undefined for a node that
 *  mounts nothing. */
export function shareIdOfMount(doc: Dto | undefined): string | undefined {
  const ref = doc ? remoteRefOf(doc) : null;
  return ref ? shareIdFor(ref.ownerPeerId, ref.remoteObjectId) : undefined;
}

/** Our scene nodes that mount share `shareId`. */
export function mountsOfShare(peer: MeshPeer, shareId: string): Dto[] {
  return peer
    .collection<Dto & { id: string }>('scene_node')
    .all()
    .filter(
      (d) => shareIdOfMount(d) === shareId && peer.isOwnHome('scene_node', d.id)
    );
}

/** The projects that mount share `shareId` (distinct, in mount order). */
export function mountProjectsOfShare(
  peer: MeshPeer,
  shareId: string
): string[] {
  const out: string[] = [];
  for (const m of mountsOfShare(peer, shareId))
    if (typeof m.projectId === 'string' && !out.includes(m.projectId))
      out.push(m.projectId);
  return out;
}

/** What a scene id shows: for a mount, the remote root it points at; for
 *  anything else, the id itself. */
export function contentRootOf(peer: MeshPeer, sceneId: string): string {
  const doc = peer.collection<Dto>('scene_node').get(sceneId);
  const ref = doc ? remoteRefOf(doc) : null;
  return ref?.remoteObjectId ?? sceneId;
}

/** Whether a share is a collab scene (its root is a scene) rather than a
 *  placed object: by its offer, else by the cached root. */
export function isSceneShare(peer: MeshPeer, share: ShareDoc): boolean {
  if (share.offer?.kind !== undefined) return share.offer.kind === 'scene';
  return (
    peer.collection<Dto>('scene_node').get(share.root.id)?.kind === 'scene'
  );
}

/** The collab scene share (not a placed object's) whose cached subtree holds
 *  scene node `nodeId`, if any. */
export function sceneShareOfNode(
  peer: MeshPeer,
  nodeId: string
): ShareDoc | undefined {
  const share = shareOfDoc(peer, 'scene_node', nodeId);
  return share && isSceneShare(peer, share) ? share : undefined;
}

/** Mount the scene `sceneId` that `ownerPeerId` shares with us into our
 *  project `projectId`: write a mount document (a kind 'scene' scene node
 *  with components.remoteRef). The share need not be here yet: the mesh
 *  subscribes once it is. Named after the share's offer when it is held,
 *  else after the scene id. Resolves the mount's id, or throws when the
 *  write is refused. */
export async function createSceneMount(
  peer: MeshPeer,
  ownerPeerId: string,
  sceneId: string,
  projectId: string
): Promise<string> {
  const share = peer
    .collection<ShareDoc>(SHARE_RTYPE)
    .get(shareIdFor(ownerPeerId, sceneId));
  const name = share?.offer?.name ?? sceneId;
  const id = randomUUID();
  const outcome = await peer
    .collection<Dto & { id: string }>('scene_node')
    .create({
      id,
      rootSceneNodeId: id,
      projectId,
      parentId: null,
      boneAttachment: null,
      name,
      kind: 'scene',
      filePath: null,
      components: {
        remoteRef: { ownerPeerId, remoteObjectId: sceneId, name },
      },
      properties: {},
      hidden: false,
    }).ack;
  if (outcome.status === 'rejected') throw new Error(outcome.reason);
  return id;
}
