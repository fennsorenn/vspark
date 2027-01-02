/**
 * Signal-graph (logic) writes on the mesh.
 *
 * Logic was the only document type with no sync at all: the panels re-polled
 * REST every three seconds and the graph canvas PUT the whole descriptor on a
 * debounce. Two people editing one graph overwrote each other, and neither had
 * any way to notice. Reads come from the replica now (mesh/logicReads); writes come from here.
 *
 * The descriptor IS the program, so a committed write restarts the running
 * instance — handled in the backend's onCommitted tap (logic/lifecycle.ts), the
 * same way a behavior's signal graph is.
 *
 * Ownership is polymorphic (project / scene_node / compose_layer), which the
 * document has as its parent; a create just has to say which.
 */
import { collectionOf, createDoc, removeDoc, setField } from './docs';
import { asRunHere, createSwitchable, patchSwitchable } from './activation';
import { meshBatch } from './peer';
import { commitBehaviorPath } from './behaviorWrites';
import { logicRecordOf } from './logicReads';
import {
  edgeKey,
  toDescriptorDoc,
  type GraphEdgeDescriptor,
  type GraphNodeDescriptor,
} from '@vspark/shared/signal';
import type { LogicRecord, RawLogic } from '../api/client';

import { randomUUID, withParent } from '@fennsorenn/mesh';
import { isUnder, parentOf } from './tree';
export type LogicOwner =
  | { kind: 'project'; id: string }
  | { kind: 'scene_node'; id: string }
  | { kind: 'compose_layer'; id: string };

const RTYPE = 'logic';

/** Graphs owned by one entity, in creation order. */
export const logicFor = (owner: LogicOwner): LogicRecord[] =>
  collectionOf<RawLogic>(RTYPE)
    .all()
    .filter((g) => isUnder(g, owner.kind, owner.id))
    .map((g) => logicRecordOf(asRunHere(g))!)
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));

export const commitLogicPath = (
  id: string,
  path: string,
  value: unknown
): void =>
  path === 'enabled'
    ? patchSwitchable(RTYPE, id, { enabled: value })
    : void setField(RTYPE, id, path, value);

export const commitLogicPatch = (
  id: string,
  patch: Partial<LogicRecord>
): void => patchSwitchable(RTYPE, id, patch);

export const commitLogicDelete = (id: string): Promise<boolean> =>
  removeDoc(RTYPE, id);

// --- the descriptor, element by element --------------------------------------
//
// The descriptor is the program, and it is one document field — but its nodes
// and edges are keyed by id, so an edit addresses `descriptor.nodes.<nodeId>`
// rather than replacing the whole graph. That is what lets two people work on
// one graph at once: moving a node and wiring an edge elsewhere no longer
// collide. Deleting is a null at the element's path (idMap.ts).

/** One node's whole record — position, kind, defaultConfig. */
export const commitGraphNode = (
  logicId: string,
  node: GraphNodeDescriptor
): void => commitLogicPath(logicId, `descriptor.nodes.${node.id}`, node);

/** A node moved (a drag released): only its position, so an inline literal
 *  edited elsewhere during the drag is not written back. */
export const commitGraphNodePosition = (
  logicId: string,
  nodeId: string,
  position: { x: number; y: number }
): void =>
  commitLogicPath(logicId, `descriptor.nodes.${nodeId}.position`, position);

/** In-flight node drag: an overlay on that node's position, so other tabs
 *  watch it move without it becoming model state or an undo entry. */
export function previewGraphNodePosition(
  logicId: string,
  nodeId: string,
  position: { x: number; y: number }
): void {
  const col = collectionOf(RTYPE);
  if (!col.get(logicId)) return;
  col.set(logicId, `descriptor.nodes.${nodeId}.position`, position, {
    channel: 'preview',
  });
}

/** One inline literal on a node, without re-sending its siblings. */
export const commitGraphNodeConfig = (
  logicId: string,
  nodeId: string,
  port: string,
  value: unknown
): void =>
  commitLogicPath(
    logicId,
    `descriptor.nodes.${nodeId}.defaultConfig.${port}`,
    value
  );

/** The behavior whose graph `logicId` is, or null. A stored graph names its
 *  owner; a behavior's running graph with no stored copy has the id shape
 *  `kind:behaviorId`. */
function behaviorOwnerOf(logicId: string): string | null {
  const owner = parentOf(collectionOf<RawLogic>(RTYPE).get(logicId));
  if (owner) return owner.rtype === 'behavior' ? owner.id : null;
  const sep = logicId.indexOf(':');
  return sep > 0 && sep < logicId.length - 1 ? logicId.slice(sep + 1) : null;
}

/**
 * One setting of one node — an inline field on the card, a field in the node
 * inspector — written as that one field. The card and the inspector both
 * write through here.
 *
 * - A behavior's graph: the behavior's `config.nodeConfig.<node>.<port>`
 *   (the managers lay it over the node's `defaultConfig`). Only that path —
 *   the rest of the behavior's config is not re-sent, so an edit made
 *   elsewhere at the same time is not overwritten.
 * - Any other graph: the node's `defaultConfig.<port>` in the descriptor.
 */
export function commitNodeSetting(
  logicId: string,
  nodeId: string,
  port: string,
  value: unknown
): void {
  const behaviorId = behaviorOwnerOf(logicId);
  if (behaviorId)
    commitBehaviorPath(
      behaviorId,
      `config.nodeConfig.${nodeId}.${port}`,
      value
    );
  else commitGraphNodeConfig(logicId, nodeId, port, value);
}

/** Delete a node AND the edges touching it, as one undo action — an edge to a
 *  node that no longer exists is a dangling program, and the engine would
 *  refuse to build it. */
export function commitGraphNodeDelete(
  logicId: string,
  nodeIds: string[],
  edges: GraphEdgeDescriptor[]
): void {
  const gone = new Set(nodeIds);
  const orphaned = edges.filter(
    (e) => gone.has(e.fromNodeId) || gone.has(e.toNodeId)
  );
  meshBatch(() => {
    for (const e of orphaned)
      commitLogicPath(logicId, `descriptor.edges.${edgeKey(e)}`, null);
    for (const id of gone)
      commitLogicPath(logicId, `descriptor.nodes.${id}`, null);
  });
}

/** Add an edge. Its key is derived from the endpoints, so two peers drawing the
 *  same connection converge instead of duplicating it. */
export const commitGraphEdge = (
  logicId: string,
  edge: GraphEdgeDescriptor
): void => commitLogicPath(logicId, `descriptor.edges.${edgeKey(edge)}`, edge);

export const commitGraphEdgeDelete = (
  logicId: string,
  edge: GraphEdgeDescriptor
): void => commitLogicPath(logicId, `descriptor.edges.${edgeKey(edge)}`, null);

/** Paste: several nodes and edges as ONE undo action. */
export function commitGraphPaste(
  logicId: string,
  nodes: GraphNodeDescriptor[],
  edges: GraphEdgeDescriptor[]
): void {
  meshBatch(() => {
    for (const n of nodes) commitGraphNode(logicId, n);
    for (const e of edges) commitGraphEdge(logicId, e);
  });
}

/** Create graphs (pasted ones) on one owner — one undo step. */
export function commitLogicPaste(
  owner: LogicOwner,
  items: readonly {
    name: string;
    descriptor: LogicRecord['descriptor'];
  }[]
): Promise<LogicRecord[]> {
  return Promise.all(
    meshBatch(() =>
      items.map((i) => commitLogicCreate(owner, i.name, i.descriptor))
    )
  );
}

/** Create a graph on any owner. */
export function commitLogicCreate(
  owner: LogicOwner,
  name: string,
  descriptor?: LogicRecord['descriptor']
): Promise<LogicRecord> {
  const id = randomUUID();
  const doc: LogicRecord = {
    id,
    name,
    enabled: true,
    descriptor: descriptor ?? {
      id,
      label: name,
      readonly: false,
      nodes: [],
      edges: [],
    },
  };
  // The doc goes over in DOCUMENT form (descriptor children keyed by id); the
  // record returned to the caller keeps the runtime form the UI works in.
  const parent = { rtype: owner.kind, id: owner.id };
  return createSwitchable(
    owner.id,
    { ...doc, descriptor: toDescriptorDoc(doc.descriptor) },
    (d) => createDoc(RTYPE, d, parent)
  ).then(() => withParent(doc, parent));
}
