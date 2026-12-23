/**
 * The built-in `home` document type: every peer holds one home document, the
 * root of its tree. Its id is the peer's address (`MeshPeer.id`), so the
 * "peer id" of a home is its document id.
 *
 * An application hangs its own root-level types off a home by declaring
 * `parent: (d) => ({ rtype: HOME_RTYPE, id: … })`, and may add child types of
 * its own the same way.
 *
 * In this version a home exists only in its own peer's replica: nothing
 * subscribes to or grants the `home` type yet
 * (dev-notes/plans/mesh-home-tree.md, phase 1).
 */
import type { ModelDecl } from './collection.js';

/** The built-in document type every peer has one of: the root of its tree. */
export const HOME_RTYPE = 'home';

export interface HomeDoc {
  /** The peer's address (MeshPeer.id). This is the "peer id" standard field. */
  id: string;
  /** 'server': a lasting peer (no upstream). 'client': a participant of a
   *  server (id `<server>#<tab>`), whose home lives as long as it does. */
  kind: 'server' | 'client';
  /** From MeshPeerConfig.identity.displayName, when given. */
  displayName?: string;
  [field: string]: unknown;
}

/** The built-in model; MeshPeer opens it itself. Runtime channel: retained
 *  and stamped, not acked, never persisted. */
export const HOME_MODEL: ModelDecl<HomeDoc> = {
  channels: ['runtime'],
  // A home is a tree root.
  parent: () => null,
  // Only a peer writes its own home.
  validate: (doc, { origin }) => {
    const d = doc as HomeDoc;
    if (typeof d?.id !== 'string' || d.id !== origin)
      throw new Error('A peer writes only its own home.');
    if (d.kind !== 'server' && d.kind !== 'client')
      throw new Error('Unknown home kind.');
    return d;
  },
};
