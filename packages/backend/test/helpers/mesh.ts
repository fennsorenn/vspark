/** Mesh shorthands for tests, on any peer (a tab, another server). */
import type {
  Collection,
  MeshPeer,
  WriteHandle,
  WriteOpts,
} from '@fennsorenn/mesh';
import { commandMailboxId, type CommandType } from '@vspark/shared/models';
import { soundCueId } from '@vspark/shared';
import { fieldsIn, placeIn } from '../../../shared/test/helpers/docs.js';

export { asDoc, fieldsIn, placeIn } from '../../../shared/test/helpers/docs.js';

/** Create or replace a document given as a flat record (shared
 *  test/helpers/docs.ts) under the parent it names; without one, at the
 *  writer's home. */
export function putDoc(
  col: Collection<any>,
  doc: object,
  opts: WriteOpts = {}
): WriteHandle {
  const parent = placeIn(col.rtype, doc);
  return col.create(fieldsIn(col.rtype, doc), {
    ...opts,
    ...(parent ? { parent } : {}),
  });
}

/** A scene the peer holds. */
export const sceneOf = (
  peer: MeshPeer,
  id: string
): (Record<string, any> & { id: string }) | undefined =>
  (peer.collection('scene') as Collection<any>).get(id);

/** What `Collection.put` needs beside the stamp to place a document. */
export const placeOf = (rtype: string, doc: object) => ({
  parent: placeIn(rtype, doc),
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
  const scene = { rtype: 'scene', id: 'seed-scene' };
  (peer.collection('project') as Collection<any>).put(
    { id: project.id, name: 'Seed' },
    at(home)
  );
  (peer.collection('scene') as Collection<any>).put(
    { id: scene.id, name: 'Seed' },
    at(project)
  );
  for (const id of ids)
    (peer.collection('scene_node') as Collection<any>).put(
      { id, kind: 'group' },
      at(scene)
    );
}

/** Scene nodes of this server, saved: for what it saves below them. */
export function makeNodes(peer: MeshPeer, ...ids: string[]): void {
  const make = (rtype: string, doc: object, parent: object) =>
    (peer.collection(rtype) as Collection<any>).create(doc, {
      parent: parent as never,
    });
  const project = { rtype: 'project', id: `p-${ids[0]}` };
  const scene = { rtype: 'scene', id: `s-${ids[0]}` };
  const fields = { components: {}, properties: {} };
  make(
    'project',
    { id: project.id, name: 'P' },
    { rtype: 'home', id: peer.id }
  );
  make('scene', { id: scene.id, name: 'S', ...fields }, project);
  for (const id of ids)
    make('scene_node', { id, name: id, kind: 'group', ...fields }, scene);
}

/** A behavior the peer merely holds, on a seeded node. */
export function seedBehavior(peer: MeshPeer, id: string, nodeId: string): void {
  seedNodes(peer, nodeId);
  (peer.collection('behavior') as Collection<any>).put(
    { id, kind: 'seed' },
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
    { id, name: 'Seed' },
    { v: SEED, place: { parent: { rtype: 'home', id: peer.id }, order: '' } }
  );
}

/** Take the rows a test wrote straight into SQLite into the mesh, as the import of
 *  a project does. */
export async function takeInRows() {
  (await import('../../src/mesh/index.js')).takeInRows();
}

/** Mail reaches a mailbox's subscribers a moment after it is sent. */
export const mailTime = () => new Promise<void>((r) => setTimeout(r, 0));
