/**
 * What other servers share with ours, read from the replica.
 *
 * The mesh keeps one built-in `share` document per (remote home, shared root)
 * on our server, created from the grant the author delivered and removed when
 * it is withdrawn (`@fennsorenn/mesh` share.ts). Our server's tab grant lets this
 * tab read them; nothing here writes one. "Shared with you" in Connections
 * lists them, and a mount — a scene of ours (`kind: 'scene'`) or a placed
 * object (`remote_object`), both with `components.remoteRef` — names one by
 * (owner, root): `shareOf(ownerPeerId, remoteObjectId)`.
 *
 * What a share offers (its name and whether it is a scene or an object) is the
 * author's `offer` on the grant; shares without one (e.g. plugin names) are
 * not offers and are left out of `useOffers`.
 */
import { useMemo } from 'react';
import { useCollection, useMeshSelector } from '@fennsorenn/mesh-react';
import { SHARE_RTYPE, type ShareDoc } from '@fennsorenn/mesh';
import { shareIdFor } from '@vspark/shared/sync';
import { collectionOf } from './docs';

export type { ShareDoc };

/** Offer kinds the app shows under "Shared with you". */
export type OfferKind = 'scene' | 'object';

const isOffer = (s: ShareDoc): boolean =>
  s.offer?.kind === 'scene' || s.offer?.kind === 'object';

/** Every share document our server holds. */
export function useShares(): ShareDoc[] {
  return useMeshSelector(useCollection<ShareDoc>(SHARE_RTYPE), '**', (c) =>
    c.all()
  );
}

/** The shares that offer a scene or an object, optionally only those from
 *  `peerId` (their home). */
export function useOffers(peerId?: string): ShareDoc[] {
  const all = useShares();
  return useMemo(
    () =>
      all.filter(
        (s) => isOffer(s) && (peerId === undefined || s.home === peerId)
      ),
    [all, peerId]
  );
}

/** One share document, by id. */
export function useShare(id: string | null | undefined): ShareDoc | undefined {
  return useMeshSelector(
    useCollection<ShareDoc>(SHARE_RTYPE),
    id ?? '',
    (c) => (id ? c.get(id) : undefined),
    { deps: [id] }
  );
}

/** The share of `rootId` that `home` issued to our server, if we hold it
 *  (imperative read). */
export function shareOf(home: string, rootId: string): ShareDoc | undefined {
  return collectionOf<ShareDoc>(SHARE_RTYPE).get(shareIdFor(home, rootId));
}

/** The kind an offer names, if it is one. */
export function offerKind(s: ShareDoc): OfferKind | undefined {
  return isOffer(s) ? (s.offer!.kind as OfferKind) : undefined;
}
