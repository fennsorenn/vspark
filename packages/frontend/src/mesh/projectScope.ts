/**
 * What this tab reads of its server's projects: the open one, and the content
 * that one mounts of other servers (mesh 0.4, V3).
 *
 * Documents that sit at a server's home are read for the whole server
 * (`HOME_TYPES`, ./peer). The rest sits in a project (`PROJECT_TYPES`): one
 * subscription rooted at the open project, and one at each scene or object
 * shared with us that it mounts. Those are their author's: they hang off a
 * project this server doesn't hold, so the open project's subtree doesn't
 * reach them. Opening another project ends the subscriptions of the one
 * before, and what only they covered leaves the replica.
 *
 * A copy spawned from a mounted scene's clip hangs off our server's home, so
 * its overrides and its playback are in neither: one subscription at each.
 */
import { HOME_RTYPE, parentOf, type MeshPeer } from '@fennsorenn/mesh';
import {
  PROJECT_TYPES,
  remoteRefOf,
  typedCollection,
} from '@vspark/shared/models';
import { useProjectStore } from '../store/projectStore';

type Dto = Record<string, unknown> & { id: string };
interface Root {
  rtype: string;
  id: string;
}

/** What is mounted into `projectId`: the shared roots its mounts name. */
function mountedRoots(peer: MeshPeer, projectId: string): Root[] {
  const out: Root[] = [];
  const inProject = (id: string) =>
    peer.tree.ancestors(id).some((a) => a.id === projectId);
  for (const rtype of ['scene', 'scene_node'])
    for (const d of typedCollection<Dto>(peer, rtype).all()) {
      const id = remoteRefOf(d)?.remoteObjectId;
      if (id && inProject(d.id)) out.push({ rtype, id });
    }
  return out;
}

/** The spawned copies that hang off a home instead of the source's scene. */
function homeSpawns(peer: MeshPeer): Root[] {
  return typedCollection<Dto>(peer, 'spawn')
    .all()
    .filter((d) => parentOf(d)?.rtype === HOME_RTYPE)
    .map((d) => ({ rtype: 'spawn', id: d.id }));
}

/** Keep the subscriptions of the open project, whichever it is. Returns what
 *  ends it. */
export function startProjectScope(peer: MeshPeer): () => void {
  let projectId: string | null = null;
  const held = new Map<string, AbortController>();

  const sync = (): void => {
    const want = new Map<string, Root>();
    if (projectId) {
      want.set(projectId, { rtype: 'project', id: projectId });
      for (const r of [...mountedRoots(peer, projectId), ...homeSpawns(peer)])
        want.set(r.id, r);
    }
    // The new ones first: what both cover stays.
    for (const [id, root] of want) {
      if (held.has(id)) continue;
      const ends = new AbortController();
      held.set(id, ends);
      void peer.subscribe(
        { root, types: [...PROJECT_TYPES] },
        { signal: ends.signal }
      );
    }
    for (const [id, ends] of held)
      if (!want.has(id)) {
        held.delete(id);
        ends.abort();
      }
  };

  const open = (id: string | null): void => {
    if (id === projectId) return;
    const switched = projectId !== null;
    projectId = id;
    sync();
    // Its steps are edits in the project before, whose documents are gone.
    if (switched) peer.clearUndoHistory();
  };

  // A mount made, changed or removed. A deleted group takes the objects
  // placed in it along, and each is a change of its own: look once.
  let queued = false;
  const later = (): void => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      sync();
    });
  };
  const offs = ['scene', 'scene_node', 'spawn'].map((rtype) =>
    typedCollection<Dto>(peer, rtype).observe('**', (c) => {
      if (c.op === 'layer') return;
      if (
        c.op === 'remove'
          ? held.size > 1
          : rtype === 'spawn' || (c.doc && remoteRefOf(c.doc))
      )
        later();
    })
  );

  open(useProjectStore.getState().projectId);
  const offStore = useProjectStore.subscribe((s) => open(s.projectId));
  return () => {
    offStore();
    for (const off of offs) off();
    projectId = null;
    sync();
  };
}
