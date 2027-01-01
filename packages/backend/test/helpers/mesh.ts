/** Mesh shorthands for tests, on any peer (a tab, another server). */
import type {
  Collection,
  MeshPeer,
  WriteHandle,
  WriteOpts,
} from '@fennsorenn/mesh';
import {
  commandMailboxId,
  type CommandType,
  parentFromFields,
} from '@vspark/shared/models';
import { soundCueId } from '@vspark/shared';

/** Create or replace a document where its fields say it sits.
 *  TEMP(mesh-0.4, V1b): then a create names its parent. */
export function putDoc(
  col: Collection<any>,
  doc: object,
  opts: WriteOpts = {}
): WriteHandle {
  const d = doc as Record<string, unknown>;
  return col.create(d, { ...opts, parent: parentFromFields(col.rtype, d)! });
}

/** What `Collection.put` needs beside the stamp to place a document. */
export const placeOf = (rtype: string, doc: object) => ({
  parent: parentFromFields(rtype, doc as Record<string, unknown>),
  order: '',
});

/** Remove a document, whatever its type, with everything below it. */
export function removeTree(peer: MeshPeer, id: string): WriteHandle {
  const rtype = peer.tree.subtree(id)[0]?.rtype;
  if (!rtype) throw new Error(`removeTree: no document '${id}'`);
  return peer.collection(rtype).remove(id);
}

/** Send a command to `server` and wait for its answer, as a tab does. */
export const command = (
  tab: MeshPeer,
  type: CommandType,
  server: string,
  data: object,
  timeoutMs = 1000
) =>
  tab.mailboxes
    .open(type, commandMailboxId(type, server), { home: server })
    .request(data as Record<string, unknown>, { timeoutMs });

const SEED = { t: 1, c: 0, n: 'seed' };

/** Scene nodes (or behaviors on one) the peer merely holds: loaded, not
 *  written, so nothing is checked or saved. For what has to hang off them. */
export function seedNodes(peer: MeshPeer, ...ids: string[]): void {
  const home = { rtype: 'home', id: peer.id };
  const at = (parent: { rtype: string; id: string }) => ({
    v: SEED,
    place: { parent, order: '' },
  });
  const project = { rtype: 'project', id: 'seed-project' };
  (peer.collection('project') as Collection<any>).put(
    { id: project.id, name: 'Seed', home: peer.id },
    at(home)
  );
  for (const id of ids)
    (peer.collection('scene_node') as Collection<any>).put(
      { id, kind: 'group', projectId: project.id, rootSceneNodeId: id },
      at(project)
    );
}

/** A behavior the peer merely holds, on a seeded node. */
export function seedBehavior(peer: MeshPeer, id: string, nodeId: string): void {
  seedNodes(peer, nodeId);
  (peer.collection('behavior') as Collection<any>).put(
    { id, nodeId, kind: 'seed' },
    {
      v: SEED,
      place: { parent: { rtype: 'scene_node', id: nodeId }, order: '' },
    }
  );
}

/** What is sent to a project's (or scene's) sound mailbox from now on. */
export function hearCues(peer: MeshPeer, rootId: string) {
  const cues: Record<string, unknown>[] = [];
  peer.mailboxes
    .open('sound_cue', soundCueId(rootId), { home: peer.id })
    .subscribe((m) => void cues.push(m.data as Record<string, unknown>));
  return cues;
}

/** A project the peer merely holds. */
export function seedProject(peer: MeshPeer, id: string): void {
  (peer.collection('project') as Collection<any>).put(
    { id, name: 'Seed', home: peer.id },
    { v: SEED, place: { parent: { rtype: 'home', id: peer.id }, order: '' } }
  );
}

/** Take a row a test wrote straight into SQLite into the mesh, as the routes
 *  that write rows themselves do. */
export async function mirrorRow(rtype: string, ...ids: string[]) {
  const { sync } = await import('../../src/sync/index.js');
  for (const id of ids) sync.document.upsert(rtype, id);
}

/** Mail reaches a mailbox's subscribers a moment after it is sent. */
export const mailTime = () => new Promise<void>((r) => setTimeout(r, 0));
