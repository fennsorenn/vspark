/**
 * Which server runs a graph or behavior (mesh 0.4 decision 34).
 *
 * `enabled` on a `logic` or `behavior` document is its home's own state. Another
 * server that mounts the content keeps its choice in a document of its own, at
 * its own home: off without one. So the two are independent, and both may run
 * the same graph. What a server creates in content it mounts is off for the
 * content's home and on for itself.
 */
import { field, type MeshPeer, model, SHARE_RTYPE } from '@fennsorenn/mesh';

/** This server's choice for one graph or behavior of another server's. It stays
 *  when that one is removed: an undo brings it back as it was. */
@model('graph_activation', { parents: ['home'], ordered: false })
export class GraphActivationModel {
  /** {@link activationId} */
  @field('string') id!: string;
  @field('boolean') enabled!: boolean;
  /** What its nodes keep between runs here, by node id: for content of our own
   *  that is with the graph or behavior itself. */
  @field('json') nodeState?: Record<string, unknown>;
}

const PREFIX = 'activation:';

/** The id of the record for graph or behavior `id`. */
export const activationId = (id: string): string => PREFIX + id;

/** What a record is about. */
export const activationTarget = (recordId: string): string =>
  recordId.slice(PREFIX.length);

/** Whether `id` is in content that another server shares with ours. */
export const isMounted = (peer: MeshPeer, id: string): boolean =>
  peer.tree.ancestors(id).some((a) => a.rtype === SHARE_RTYPE);

/** Our server's record for graph or behavior `id`. */
export const activationOf = (
  peer: MeshPeer,
  id: string
): GraphActivationModel | undefined =>
  peer.collection(GraphActivationModel).get(activationId(id));

/** Whether our server runs graph or behavior `doc`. */
export const enabledHere = (
  peer: MeshPeer,
  doc: { id: string; enabled?: unknown }
): boolean =>
  isMounted(peer, doc.id)
    ? activationOf(peer, doc.id)?.enabled === true
    : doc.enabled !== false;

/** Turn graph or behavior `id` of another server's on or off for ours.
 *  `home` is our server's. */
export function setActivation(
  peer: MeshPeer,
  home: string,
  id: string,
  enabled: boolean,
  opts: { undo?: boolean } = {}
): void {
  const col = peer.collection(GraphActivationModel);
  const record = activationId(id);
  if (col.get(record)) col.set(record, 'enabled', enabled, opts);
  else if (enabled)
    col.create(
      { id: record, enabled },
      { ...opts, parent: { rtype: 'home', id: home } }
    );
}

/**
 * A graph or behavior about to be created under `parentId`, as it is written: in
 * another server's content it is off there, and on here if `doc` is enabled.
 * Call it in the batch that creates the document, so one undo takes both back.
 */
export function activatedHere<T extends { id: string; enabled?: unknown }>(
  peer: MeshPeer,
  home: string,
  parentId: string,
  doc: T
): T {
  if (!isMounted(peer, parentId)) return doc;
  setActivation(peer, home, doc.id, doc.enabled !== false);
  return { ...doc, enabled: false };
}
