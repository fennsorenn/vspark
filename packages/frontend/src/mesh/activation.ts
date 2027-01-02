/**
 * Which graphs and behaviors our server runs, for the switches in the editor
 * (@vspark/shared/models, activation.ts).
 *
 * In a scene mounted from another server, a graph's `enabled` is that server's
 * switch; ours is a document of its own. The reads here give a document with
 * `enabled` as our server has it, and the writes change ours, so no list or
 * panel has to know whose scene it shows.
 */
import { useMemo } from 'react';
import { type MeshPeer, parentOf, withParent } from '@fennsorenn/mesh';
import { useMesh, useMeshAll } from '@fennsorenn/mesh-react';
import {
  activatedHere,
  enabledHere,
  GraphActivationModel,
  isMounted,
  setActivation,
} from '@vspark/shared/models';
import { patchDoc } from './docs';
import { getMeshHandles, meshBatch } from './peer';

type Switchable = { id: string; enabled?: unknown };

/** One object per document version and switch, for memoised readers. */
const shown = new WeakMap<object, object>();

/** `doc` with `enabled` as our server has it. */
export function asRunHere<T extends Switchable>(
  doc: T,
  peer: MeshPeer | undefined = getMeshHandles()?.peer
): T {
  if (!peer) return doc;
  const enabled = enabledHere(peer, doc);
  if ((doc.enabled !== false) === enabled) return doc;
  let out = shown.get(doc) as T | undefined;
  if (!out) {
    const parent = parentOf(doc);
    out = { ...doc, enabled };
    if (parent) out = withParent(out, parent);
    shown.set(doc, out);
  }
  return out;
}

/** {@link asRunHere} for a list read with a hook; follows the switches too. */
export function useRunHere<T extends Switchable>(docs: readonly T[]): T[] {
  const peer = useMesh();
  const switches = useMeshAll(peer.collection(GraphActivationModel));
  return useMemo(
    () => docs.map((d) => asRunHere(d, peer)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [docs, peer, switches]
  );
}

/** Edit a graph or behavior; its `enabled` is our server's switch. */
export function patchSwitchable(
  rtype: 'logic' | 'behavior',
  id: string,
  patch: object
): void {
  const { enabled, ...rest } = patch as { enabled?: boolean };
  const handles = getMeshHandles();
  if (enabled === undefined || !handles || !isMounted(handles.peer, id)) {
    patchDoc(rtype, id, patch);
    return;
  }
  meshBatch(() => {
    setActivation(handles.peer, handles.serverPeerId, id, enabled);
    if (Object.keys(rest).length) patchDoc(rtype, id, rest);
  });
}

/** Create a graph or behavior under `parentId` with `write`, running on our
 *  server if it is enabled — one undo step. */
export const createSwitchable = <T extends Switchable, R>(
  parentId: string,
  doc: T,
  write: (doc: T) => R
): R =>
  meshBatch(() => {
    const handles = getMeshHandles()!;
    return write(
      activatedHere(handles.peer, handles.serverPeerId, parentId, doc)
    );
  });
