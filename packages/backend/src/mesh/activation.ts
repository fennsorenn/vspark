/**
 * Graphs and behaviors of other servers that this one runs (mesh 0.4 decision
 * 34; @vspark/shared/models, activation.ts).
 *
 * Content we mount has no rows here, so LogicManager and the behavior managers,
 * which read our own from SQLite, get these from the mesh, in the same shape.
 * Ours to run is what has a `graph_activation` record that is on, in content an
 * active project mounts. What a node keeps between runs is in that record, not
 * in the author's document: two servers may run the same graph.
 */
import { type Collection, type MeshPeer, parentOf } from '@fennsorenn/mesh';
import {
  activatedHere,
  activationId,
  activationOf,
  activationTarget,
  enabledHere,
  GraphActivationModel,
  isMounted,
  setActivation,
  typedCollection,
} from '@vspark/shared/models';
import type { GraphDescriptorDoc } from '@vspark/shared/signal';
import { isProjectActive } from '../projects/active.js';
import { mountProjectsOfShare, shareOfDoc } from './mounts.js';
import { type Dto, getMeshCollection, storedPeer } from './stored.js';

/** Whether this server runs `doc`, by its own switch or the document's. */
export const isEnabledHere = (doc: {
  id: string;
  enabled?: unknown;
}): boolean => {
  const peer = storedPeer();
  return peer ? enabledHere(peer, doc) : doc.enabled !== false;
};

/** Is `id` a document of content we mount? */
export const isGuest = (id: string): boolean => {
  const peer = storedPeer();
  return !!peer && isMounted(peer, id);
};

/** Turn a graph or behavior on or off for this server. */
export function setEnabledHere(
  col: Collection<Dto>,
  id: string,
  on: boolean
): void {
  const peer = storedPeer();
  if (peer && isMounted(peer, id))
    setActivation(peer, peer.id, id, on, { undo: false });
  else col.set(id, 'enabled', on, { undo: false });
}

/** A new graph or behavior as it is written: on here, whoever's content it goes
 *  into. */
export function startedHere<T extends { id: string; enabled?: unknown }>(
  parentId: unknown,
  doc: T
): T {
  const peer = storedPeer();
  return peer && typeof parentId === 'string'
    ? activatedHere(peer, peer.id, parentId, doc)
    : doc;
}

/** The project a mounted document runs in: an active one that mounts it, else
 *  any. */
export function guestProjectOf(id: string): string | null {
  const peer = storedPeer();
  const share = peer && shareOfDoc(peer, '', id);
  if (!share) return null;
  const projects = mountProjectsOfShare(peer, share.id);
  return projects.find(isProjectActive) ?? projects[0] ?? null;
}

/** The mounted documents of `rtype` that are on here. */
function guests(rtype: string): Dto[] {
  const peer = storedPeer();
  if (!peer) return [];
  const col = getMeshCollection(rtype);
  const out: Dto[] = [];
  for (const r of peer.collection(GraphActivationModel).all()) {
    const id = activationTarget(r.id);
    const doc = r.enabled ? col?.get(id) : undefined;
    if (!doc || !isMounted(peer, id)) continue;
    const project = guestProjectOf(id);
    if (project && isProjectActive(project)) out.push(doc);
  }
  return out;
}

const nodeStateOf = (id: string): Record<string, unknown> =>
  activationOf(storedPeer()!, id)?.nodeState ?? {};

/** A mounted graph as LogicManager reads one of ours; undefined when `id` is
 *  none. */
export function guestLogicRow(id: string) {
  const doc = isGuest(id) ? getMeshCollection('logic')?.get(id) : undefined;
  const owner = parentOf(doc);
  if (!doc || !owner) return undefined;
  return {
    id,
    // A scene's own graph is a node's, as in our rows.
    owner_kind: owner.rtype === 'scene' ? 'scene_node' : owner.rtype,
    owner_id: owner.id,
    name: String(doc.name ?? ''),
    enabled: (isEnabledHere(doc as Dto & { id: string }) ? 1 : 0) as 0 | 1,
    descriptor: JSON.stringify((doc.descriptor ?? {}) as GraphDescriptorDoc),
    node_state: JSON.stringify(nodeStateOf(id)),
    created_at: '',
    updated_at: '',
  };
}

/** Scene, node or behavior `id` of a mounted scene, for a manager that runs a
 *  behavior there and would read its row. */
export const guestDoc = (
  rtype: 'scene' | 'scene_node' | 'behavior',
  id: string
): Dto | undefined =>
  isGuest(id) ? getMeshCollection(rtype)?.get(id) : undefined;

/** The mounted graphs this server runs. */
export const guestLogicIds = (): string[] =>
  guests('logic').map((d) => d.id as string);

/** The mounted behaviors of `kinds` this server runs, as the managers take
 *  them. */
export const guestBehaviors = (kinds: readonly string[]) =>
  guests('behavior')
    .filter((d) => kinds.includes(d.kind as string))
    .map((d) => ({
      id: d.id as string,
      nodeId: parentOf(d)!.id,
      kind: d.kind as string,
      enabled: true,
      config: {
        ...((d.config ?? {}) as Record<string, unknown>),
        _nodeState: nodeStateOf(d.id as string),
      },
    }));

/** Keep what a node of mounted graph or behavior `id` wants kept. */
export function persistGuestNodeState(
  id: string,
  nodeId: string,
  state: unknown
): void {
  const peer = storedPeer();
  if (!peer || !activationOf(peer, id)) return;
  peer
    .collection(GraphActivationModel)
    .set(
      activationId(id),
      'nodeState',
      { ...nodeStateOf(id), [nodeId]: state },
      { undo: false }
    );
}

/**
 * Call `changed` when what this server has to run of others' content may have
 * changed: a switch, one of the switched-on documents (its id), or a mount.
 */
export function watchGuests(
  peer: MeshPeer,
  changed: (documentId?: string) => void
): void {
  const records = peer.collection(GraphActivationModel);
  // What a node kept is no change of what runs.
  const on = new Map<string, boolean>();
  records.onCommitted(({ id, doc }) => {
    const now = doc?.enabled === true;
    if (on.get(id) === now) return;
    on.set(id, now);
    peer.afterCommit(() => changed());
  });
  for (const rtype of ['logic', 'behavior'])
    typedCollection<Dto>(peer, rtype).onCommitted((c) => {
      if (c.cached && records.get(activationId(c.id)))
        peer.afterCommit(() => changed(c.id));
    });
  // A behavior's graph changes what the behavior does.
  typedCollection<Dto>(peer, 'logic').onCommitted((c) => {
    const owner = parentOf(c.doc);
    if (
      c.cached &&
      owner?.rtype === 'behavior' &&
      records.get(activationId(owner.id))
    )
      peer.afterCommit(() => changed(owner.id));
  });
  // A mount may go while another, in a project that is off, keeps the content.
  for (const rtype of ['scene', 'scene_node'])
    typedCollection<Dto>(peer, rtype).onCommitted((c) => {
      const mounts = (c.doc?.components as Dto | undefined)?.remoteRef;
      if (!c.cached && (mounts || c.op === 'remove') && records.all().length)
        peer.afterCommit(() => changed());
    });
}
