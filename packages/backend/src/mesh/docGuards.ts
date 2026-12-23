/**
 * Server-authoritative checks for client-authored document writes.
 *
 * These used to live inside `POST /scenes/:sceneId/nodes`, which was fine while
 * every create arrived over REST. Clients now author creates directly onto the
 * mesh (so the create lands on the authoring tab's undo stack), and a client
 * must not be able to write a node the route would have refused. The mesh
 * `validate` hook runs on the authority for whole-doc upserts and a throw is
 * returned to the writer as a nack — which rolls their optimistic write back —
 * so the same function guards both paths.
 *
 * Throws {@link SceneNodeInvalid} so the REST route can map it to a 400 while
 * the mesh path turns it into a rejected ack.
 */
import type { TxView } from '@vspark/mesh';
import { getDb } from '../db/index.js';

export class SceneNodeInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SceneNodeInvalid';
  }
}

/** The project a scene belongs to, or undefined when it isn't a scene. */
/** A project of OURS (not one we hold for a collab peer, migration 040). */
function ownProject(projectId: unknown): boolean {
  return (
    typeof projectId === 'string' &&
    !!getDb()
      .prepare('SELECT 1 FROM projects WHERE id = ? AND owner_peer_id IS NULL')
      .get(projectId)
  );
}

/** A scene or compose root a tab writes whole must belong to a project of ours
 *  — or be a collab scene we already hold (its root carries the author's
 *  project). Without this a tab could plant a root in any project id. */
function assertClientRoot(d: Record<string, unknown>, what: string): void {
  if (ownProject(d.projectId)) return;
  const held = getDb()
    .prepare('SELECT 1 FROM collab_scenes WHERE scene_id = ?')
    .get(d.id as string);
  if (!held) throw new Error(`${what} must belong to a project on this server`);
}

/** A document as an earlier op of the tx being checked leaves it: `{ doc }`
 *  (undefined doc: removed), or undefined when the set doesn't touch it. Guards
 *  ask here before SQLite: nothing of a tx is stored while it is checked. */
function inTx(
  tx: TxView | undefined,
  rtype: string,
  id: string
): { doc: Record<string, unknown> | undefined } | undefined {
  return tx?.get(rtype, id) as
    | { doc: Record<string, unknown> | undefined }
    | undefined;
}

export function sceneProjectId(
  sceneId: string,
  tx?: TxView
): string | undefined {
  const staged = inTx(tx, 'scene_node', sceneId);
  if (staged)
    return staged.doc?.kind === 'scene' &&
      typeof staged.doc.projectId === 'string'
      ? staged.doc.projectId
      : undefined;
  const row = getDb()
    .prepare(
      "SELECT project_id FROM scene_nodes WHERE id = ? AND kind = 'scene'"
    )
    .get(sceneId) as { project_id: string } | undefined;
  return row?.project_id;
}

/**
 * A `scene_instance` must reference a real scene in the same project, must not
 * instance itself, and must not close a cycle — otherwise scene expansion
 * recurses forever.
 *
 * `projectId` is the project of the scene the instance is being placed IN
 * (derived from the target scene, never taken from the writer).
 */
export function assertSceneInstanceValid(
  rootSceneNodeId: string,
  projectId: string,
  properties: unknown,
  tx?: TxView
): void {
  const sourceSceneId = (properties as Record<string, unknown> | undefined)
    ?.sourceSceneId as string | undefined;
  if (!sourceSceneId)
    throw new SceneNodeInvalid(
      'scene_instance requires properties.sourceSceneId'
    );

  const db = getDb();
  const sourceProject = sceneProjectId(sourceSceneId, tx);
  if (!sourceProject || sourceProject !== projectId)
    throw new SceneNodeInvalid(
      'sourceSceneId must reference a scene in the same project'
    );
  if (sourceSceneId === rootSceneNodeId)
    throw new SceneNodeInvalid('a scene cannot instance itself');

  // Walk the instances reachable from the source; reaching the target scene
  // again means placing this instance would close a loop.
  const visited = new Set<string>([rootSceneNodeId]);
  const queue = [sourceSceneId];
  while (queue.length > 0) {
    const sid = queue.shift()!;
    if (visited.has(sid))
      throw new SceneNodeInvalid('circular scene instance detected');
    visited.add(sid);
    const instances = db
      .prepare(
        "SELECT properties FROM scene_nodes WHERE root_scene_node_id = ? AND kind = 'scene_instance'"
      )
      .all(sid) as { properties: string }[];
    for (const inst of instances) {
      const props = JSON.parse(inst.properties || '{}') as {
        sourceSceneId?: string;
      };
      if (props.sourceSceneId) queue.push(props.sourceSceneId);
    }
  }
}

/**
 * Guard a whole-doc scene_node write authored by a browser client.
 *
 * Returns the doc with `projectId` re-derived from the scene it lives in: the
 * client supplies one when creating, and the server owning the row decides what
 * it actually is rather than trusting the writer. Docs whose scene we don't
 * hold are left alone — those are collab projections, handled by the caller.
 */
export function guardClientSceneNode(
  d: Record<string, unknown>,
  tx?: TxView
): Record<string, unknown> {
  const rootId =
    typeof d.rootSceneNodeId === 'string' ? d.rootSceneNodeId : undefined;
  // A scene row itself (kind 'scene') is its own root.
  if (!rootId || rootId === d.id) {
    if (d.kind !== 'scene') throw new Error('only a scene can be its own root');
    assertClientRoot(d, 'a scene');
    return d;
  }
  const projectId = sceneProjectId(rootId, tx);
  if (!projectId) return d; // not ours — a collab projection

  if (d.kind === 'scene_instance')
    assertSceneInstanceValid(rootId, projectId, d.properties, tx);

  return d.projectId === projectId ? d : { ...d, projectId };
}

/**
 * Guard a whole-doc compose_layer write authored by a browser client.
 *
 * Compose layers have no cross-document invariant to check the way
 * `scene_instance` does — ordering is a per-sibling fractional key, which can't
 * be made inconsistent by a single write. What the server does own is
 * `projectId`: it is re-derived from the compose scene the layer belongs to
 * rather than taken from the writer. Docs whose compose scene we don't hold are
 * left alone — those are collab projections.
 */
export function guardClientComposeLayer(
  d: Record<string, unknown>,
  tx?: TxView
): Record<string, unknown> {
  const rootId =
    typeof d.rootComposeSceneId === 'string' ? d.rootComposeSceneId : undefined;
  // A compose_scene row is its own root and carries no parent scene.
  if (!rootId || rootId === d.id) {
    if (d.kind !== 'compose_scene')
      throw new Error('only a compose scene can be its own root');
    assertClientRoot(d, 'a compose scene');
    return d;
  }
  const staged = inTx(tx, 'compose_layer', rootId);
  const rootProject = staged
    ? (staged.doc?.projectId as string | undefined)
    : (
        getDb()
          .prepare('SELECT project_id FROM compose_layers WHERE id = ?')
          .get(rootId) as { project_id: string } | undefined
      )?.project_id;
  if (!rootProject) return d; // not ours — a collab projection
  return d.projectId === rootProject ? d : { ...d, projectId: rootProject };
}

/**
 * Client-authored camera effects and behaviors.
 *
 * Both hang off a scene node and carry no project scope of their own, so the
 * only thing a client can get wrong here is the owner: a tab must not attach an
 * effect or a behavior to a node this server does not have.
 *
 * Throwing NACKs the write, which rolls the tab's optimistic copy back. That
 * matters because `persists` would not: it gates SQLite only, so a doc that
 * fails it still fans out to every replica and shows up in every other tab as
 * an effect on a node that does not exist.
 */
export function guardClientNodeChild(
  d: Record<string, unknown>,
  what: string,
  tx?: TxView
): Record<string, unknown> {
  const nodeId = typeof d.nodeId === 'string' ? d.nodeId : undefined;
  if (!nodeId) throw new Error(`${what}: nodeId is required`);
  const staged = inTx(tx, 'scene_node', nodeId);
  if (staged) {
    if (!staged.doc) throw new Error(`${what}: node ${nodeId} not found`);
    return d;
  }
  const row = getDb()
    .prepare('SELECT 1 FROM scene_nodes WHERE id = ?')
    .get(nodeId);
  if (!row) throw new Error(`${what}: node ${nodeId} not found`);
  return d;
}
