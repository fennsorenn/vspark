/**
 * What other homes share with this server: the built-in mesh `share` document
 * (@fennsorenn/mesh share.ts). The mesh writes one per offer from grant
 * delivery; tabs read them ("Shared with you"). Every one is kept
 * (`mesh_shares`).
 *
 * A mount document (a `scene`, or a placed `remote_object` node, with
 * components.remoteRef) keeps its share subscribed while it exists
 * (./mounts.ts). The documents are a cache of the owner's home, passed on to
 * this server's tabs and kept in `mesh_cache` (./index.ts) while a mount points
 * at the share. What we share ourselves: ./grants.ts.
 *
 * Streams (pose/preview), asset transfer, Phase-6 writes, and the legacy
 * unshared message of object shares stay on the `_share_*` protocol.
 */
import { SHARE_RTYPE } from '@fennsorenn/mesh';
import { stored } from './stored.js';

@stored({ rtype: SHARE_RTYPE, table: 'mesh_shares' })
export class StoredShare {}
