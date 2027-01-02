/**
 * What this server shares with other servers: `grant` documents under its home
 * (mesh 0.4, decision 13). Writing one issues it,
 * removing it revokes it; the receiving server's mesh keeps a `share` document
 * for it, which its tabs list and its projects mount (./mounts.ts).
 *
 * A grant's id says what it is for and to whom: `<kind>:<grantee>:<root id>`.
 *
 * - `share`: an object ("place") or a scene to look at, or with the peer's edits
 *   (multiplayer/shares.ts);
 * - `collab`: a scene to work on together (./collab.ts);
 * - `collab-sounds`: that the peer hears the project's sounds there
 *   (./collab.ts).
 *
 * The other grants a server issues follow from something else, and are issued
 * anew when it starts: its tabs' (./tabRights.ts) and the plugin names for
 * whoever it shares with (./plugins.ts).
 *
 * A share outlives its object: undoing the delete brings the object back, still
 * shared.
 */
import {
  GRANT_RTYPE,
  type Grant,
  type GrantDoc,
  type GrantInput,
  type GrantTarget,
  type MeshPeer,
  type Right,
  type Rights,
} from '@fennsorenn/mesh';
import { SCENE_TREE_TYPES, typedCollection } from '@vspark/shared/models';
import {
  evaluateAccess,
  granteeCandidates,
  type IsDescendant,
} from '@vspark/shared/legacyMesh';
import { type Dto, storedPeer } from './stored.js';

const KINDS = ['share', 'collab', 'collab-sounds'] as const;
export type ShareGrantKind = (typeof KINDS)[number];

export const shareGrantId = (
  kind: ShareGrantKind,
  grantee: string,
  rootId: string
): string => `${kind}:${grantee}:${rootId}`;

/** What a share grant is for; undefined for every other grant. */
export const shareKindOf = (id: string): ShareGrantKind | undefined =>
  KINDS.find((k) => id.startsWith(k + ':'));

/** Every share grant we issued, of `kind` if given. */
export function shareGrants(
  peer: MeshPeer | null = storedPeer(),
  kind?: ShareGrantKind
): GrantDoc[] {
  if (!peer) return [];
  return typedCollection<GrantDoc>(peer, GRANT_RTYPE)
    .all()
    .filter((g) => {
      const k = shareKindOf(g.id);
      return k !== undefined && (kind === undefined || k === kind);
    });
}

/** The grant that shares `root` with `grantee` ('*': everyone connected). The
 *  offer names it for the peer's list. */
export const shareGrant = (
  kind: 'share' | 'collab',
  grantee: string,
  root: Grant['root'],
  rights: Rights,
  name?: string
): GrantInput => ({
  id: shareGrantId(kind, grantee, root.id),
  grantee,
  root,
  types: SCENE_TREE_TYPES,
  rights,
  offer: {
    ...(name !== undefined ? { name } : {}),
    kind: root.rtype === 'scene' ? 'scene' : 'object',
  },
});

/** What a shared scene or object is called. */
export function shareName(
  peer: MeshPeer,
  root: Grant['root']
): string | undefined {
  const d = peer.collection(root.rtype).get(root.id) as Dto | undefined;
  return d?.name as string | undefined;
}

/** End every share of `rootId` with `grantee`. Their mesh removes its share
 *  document and drops its cached copy. */
export function unshareObject(
  peer: MeshPeer,
  grantee: string,
  rootId: string
): void {
  peer.grants.batch(() => {
    for (const kind of KINDS)
      peer.grants.revoke(shareGrantId(kind, grantee, rootId));
  });
}

/** At start: the stored grants that follow from something else go, before they are
 *  issued anew, so none of an older version's stays in force. */
export function dropOldGrants(peer: MeshPeer): void {
  peer.grants.batch(() => {
    for (const g of peer.grants.list())
      if (!shareKindOf(g.id)) peer.grants.revoke(g.id);
  });
}

/** At start: what this version shares in a scene's subtree, and today's name.
 *  A kept grant states both as they were when it was issued. */
export function refreshShareGrants(peer: MeshPeer): void {
  peer.grants.batch(() => {
    for (const g of shareGrants(peer)) {
      if (shareKindOf(g.id) === 'collab-sounds') continue;
      const name = shareName(peer, g.root);
      peer.grants.grant({
        ...g,
        types: SCENE_TREE_TYPES,
        offer: { ...g.offer, ...(name !== undefined ? { name } : {}) },
      });
    }
  });
}

/** The shares that cover `requester`: its own, its server's and everyone's.
 *  For the legacy object-share relay (multiplayer/sharing.ts). */
export function grantsForRequester(requester: string): Grant[] {
  const who = granteeCandidates(requester);
  return shareGrants().filter((g) => who.includes(g.grantee));
}

/** May `requester` do `need` on the target? `isDescendant` says what is below a
 *  share's root. */
export function canAccess(
  requester: string,
  t: GrantTarget,
  need: Right,
  isDescendant: IsDescendant
): boolean {
  return evaluateAccess(grantsForRequester(requester), t, need, isDescendant);
}
