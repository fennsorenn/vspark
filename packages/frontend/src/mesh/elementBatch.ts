/**
 * Several scene nodes or compose layers at once (multi-select,
 * dev-notes/plans/multi-select.md): what a delete covers, and the delete
 * itself as ONE undo action. Both kinds are trees of documents with a
 * `parentId`; a composite's part goes only with its composite
 * (mesh/composites.ts), so parts are left out rather than refused one by one.
 */
import { collectionOf, patchDoc } from './docs';
import { getMeshHandles, meshBatch } from './peer';
import { actionLabel, reportRejected } from './writeFeedback';
import { isCompositeRoot, markerPath, owningCompositeId } from './composites';
import type { CompositeRootRtype } from '@vspark/shared/composites';
import type { StageObject } from '../store/editorStore';
import { topmostIds } from '../store/listSelection';

type Tree = { id: string; parentId?: string | null };

const docsOf = (rtype: CompositeRootRtype) =>
  collectionOf<Tree>(rtype).all() as Tree[];

export function parentIn(rtype: CompositeRootRtype) {
  const byId = new Map(docsOf(rtype).map((d) => [d.id, d]));
  return (id: string) => byId.get(id)?.parentId ?? null;
}

export interface DeletePlan {
  /** What goes: the ids that exist and aren't a composite's part. */
  ids: string[];
  /** Composite parts left out. */
  skippedParts: number;
  /** How many of `ids` have children that aren't deleted themselves. */
  withChildren: number;
}

export function elementsDeletePlan(
  rtype: CompositeRootRtype,
  ids: readonly string[]
): DeletePlan {
  const docs = docsOf(rtype);
  const ok = ids.filter(
    (id) => docs.some((d) => d.id === id) && !owningCompositeId(rtype, id)
  );
  const set = new Set(ok);
  const withChildren = ok.filter((id) =>
    docs.some((d) => d.parentId === id && !set.has(d.id))
  ).length;
  return { ids: ok, skippedParts: ids.length - ok.length, withChildren };
}

/** Delete several elements as ONE undo action (`ids` from
 *  {@link elementsDeletePlan}). With `keepChildren`, the children of a
 *  deleted element that aren't deleted themselves move up to its nearest
 *  ancestor that stays (a composite among the deleted is dissolved first, as
 *  for one element); without, an element's subtree — and what hangs off it,
 *  behaviors, graphs, clips — goes with it. */
export async function commitElementsDelete(
  rtype: CompositeRootRtype,
  ids: readonly string[],
  keepChildren: boolean
): Promise<boolean> {
  const col = collectionOf(rtype);
  const dead = new Set(ids.filter((id) => col.get(id)));
  if (dead.size === 0) return false;
  const parentOf = parentIn(rtype);
  const handles = getMeshHandles();
  const acks = meshBatch(() => {
    const out: Promise<{ status: string; reason?: unknown }>[] = [];
    if (!keepChildren) {
      for (const id of topmostIds([...dead], parentOf))
        for (const h of handles?.peer.removeTree(id) ?? []) out.push(h.ack);
      return out;
    }
    const docs = docsOf(rtype);
    const keeper = (id: string): string | null => {
      let p = parentOf(id);
      while (p && dead.has(p)) p = parentOf(p);
      return p;
    };
    for (const id of dead) {
      if (isCompositeRoot(rtype, id))
        out.push(col.set(id, markerPath(rtype), null).ack);
      const to = keeper(id);
      for (const c of docs)
        if (c.parentId === id && !dead.has(c.id))
          out.push(col.set(c.id, 'parentId', to).ack);
    }
    for (const id of dead) out.push(col.remove(id).ack);
    return out;
  });
  const outcomes = await Promise.all(acks);
  const refused = outcomes.find((o) => o.status === 'rejected');
  if (refused)
    reportRejected(actionLabel(rtype), refused.reason as string | undefined);
  return !refused;
}

/** Move several scene nodes under `parentId` (on `bone` of it, or none) as
 *  ONE undo action. A node inside another of them goes along with it;
 *  composite parts and moves into a node's own subtree are left out. Scene
 *  nodes have no stored sibling order, so the slot among siblings isn't kept.
 *  Returns the moved ids. */
export function commitNodesMove(
  ids: readonly string[],
  parentId: string | null,
  bone: string | null
): string[] {
  const col = collectionOf<StageObject>('scene_node');
  const parentOf = parentIn('scene_node');
  const inside = (id: string, cand: string | null) => {
    for (let p = cand, n = 0; p && n < 1000; p = parentOf(p), n++)
      if (p === id) return true;
    return false;
  };
  const moving = topmostIds(ids, parentOf).filter((id) => {
    const node = col.get(id);
    if (!node || inside(id, parentId)) return false;
    if (
      (node.parentId ?? null) !== parentId &&
      owningCompositeId('scene_node', id)
    )
      return false;
    return true;
  });
  meshBatch(() => {
    for (const id of moving)
      patchDoc('scene_node', id, { parentId, boneAttachment: bone });
  });
  return moving;
}
