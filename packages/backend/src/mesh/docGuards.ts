/**
 * Server-authoritative checks for client-authored document writes.
 *
 * These used to live inside `POST /scenes/:sceneId/nodes`, which was fine while
 * every create arrived over REST. Clients now author creates directly onto the
 * mesh (so the create lands on the authoring tab's undo stack), and a client
 * must not be able to write a node the route would have refused. The mesh
 * bindings (mesh/index.ts) call these from `validate` when this server decides
 * the write (`ctx.decides`: the document's tree is ours) and a tab authored it;
 * a throw is returned to the writer as a nack — which rolls their optimistic
 * write back — so the same function guards both paths.
 *
 * Lookups read the mesh store (`ValidateContext.store`, or `MeshPeer.store()`
 * from a route), not SQLite: inside a set they see what its earlier ops leave
 * behind, and nothing of a set is stored while it is checked.
 *
 * Throws {@link SceneNodeInvalid} so the REST route can map it to a 400 while
 * the mesh path turns it into a rejected ack.
 */
import type { StoreView } from '@vspark/mesh';

export class SceneNodeInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SceneNodeInvalid';
  }
}

/** A scene or compose root a tab writes whole must belong to a project of
 *  this server's. The mesh holds only those (a peer-owned project row is not
 *  a document, sync/resources.ts), so "the project is in the store" is "its
 *  home is us". Without this a tab could plant a root in any project id. */
function assertClientRoot(
  d: Record<string, unknown>,
  what: string,
  store: StoreView
): void {
  if (typeof d.projectId === 'string' && store.get('project', d.projectId))
    return;
  throw new Error(`${what} must belong to a project on this server`);
}

/** The project a scene belongs to, or undefined when it isn't a scene. */
export function sceneProjectId(
  sceneId: string,
  store: StoreView
): string | undefined {
  const doc = store.get('scene_node', sceneId);
  return doc?.kind === 'scene' && typeof doc.projectId === 'string'
    ? doc.projectId
    : undefined;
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
  store: StoreView
): void {
  const sourceSceneId = (properties as Record<string, unknown> | undefined)
    ?.sourceSceneId as string | undefined;
  if (!sourceSceneId)
    throw new SceneNodeInvalid(
      'scene_instance requires properties.sourceSceneId'
    );

  const sourceProject = sceneProjectId(sourceSceneId, store);
  if (!sourceProject || sourceProject !== projectId)
    throw new SceneNodeInvalid(
      'sourceSceneId must reference a scene in the same project'
    );
  if (sourceSceneId === rootSceneNodeId)
    throw new SceneNodeInvalid('a scene cannot instance itself');

  // Walk the instances reachable from the source; reaching the target scene
  // again means placing this instance would close a loop. A scene's nodes are
  // its descendants in the containment tree (an instance only references
  // its source, so the walk follows the references).
  const visited = new Set<string>([rootSceneNodeId]);
  const queue = [sourceSceneId];
  while (queue.length > 0) {
    const sid = queue.shift()!;
    if (visited.has(sid))
      throw new SceneNodeInvalid('circular scene instance detected');
    visited.add(sid);
    for (const id of store.descendants(sid, 'scene_node')) {
      const inst = store.get('scene_node', id);
      if (inst?.kind !== 'scene_instance') continue;
      const source = (inst.properties as Record<string, unknown> | undefined)
        ?.sourceSceneId;
      if (typeof source === 'string' && source) queue.push(source);
    }
  }
}

/**
 * Guard a whole-doc scene_node write authored by a browser client.
 *
 * Returns the doc with `projectId` re-derived from the scene it lives in: the
 * client supplies one when creating, and the server owning the row decides what
 * it actually is rather than trusting the writer. A doc whose scene isn't in
 * the store is refused: this runs where the server decides the write, and a
 * scene it doesn't hold is in no tree of its (nor one it holds from a peer).
 */
export function guardClientSceneNode(
  d: Record<string, unknown>,
  store: StoreView
): Record<string, unknown> {
  const rootId =
    typeof d.rootSceneNodeId === 'string' ? d.rootSceneNodeId : undefined;
  // A scene row itself (kind 'scene') is its own root.
  if (!rootId || rootId === d.id) {
    if (d.kind !== 'scene') throw new Error('only a scene can be its own root');
    assertClientRoot(d, 'a scene', store);
    return d;
  }
  const projectId = sceneProjectId(rootId, store);
  if (!projectId) throw new SceneNodeInvalid(`scene ${rootId} not found`);

  if (d.kind === 'scene_instance')
    assertSceneInstanceValid(rootId, projectId, d.properties, store);

  return d.projectId === projectId ? d : { ...d, projectId };
}

/**
 * Guard a whole-doc compose_layer write authored by a browser client.
 *
 * Compose layers have no cross-document invariant to check the way
 * `scene_instance` does — ordering is a per-sibling fractional key, which can't
 * be made inconsistent by a single write. What the server does own is
 * `projectId`: it is re-derived from the compose scene the layer belongs to
 * rather than taken from the writer. A doc whose compose scene isn't in the
 * store is refused, as for a scene node.
 */
export function guardClientComposeLayer(
  d: Record<string, unknown>,
  store: StoreView
): Record<string, unknown> {
  const rootId =
    typeof d.rootComposeSceneId === 'string' ? d.rootComposeSceneId : undefined;
  // A compose_scene row is its own root and carries no parent scene.
  if (!rootId || rootId === d.id) {
    if (d.kind !== 'compose_scene')
      throw new Error('only a compose scene can be its own root');
    assertClientRoot(d, 'a compose scene', store);
    return d;
  }
  const root = store.get('compose_layer', rootId);
  const rootProject =
    typeof root?.projectId === 'string' ? root.projectId : undefined;
  if (!rootProject) throw new Error(`compose scene ${rootId} not found`);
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
  store: StoreView
): Record<string, unknown> {
  const nodeId = typeof d.nodeId === 'string' ? d.nodeId : undefined;
  if (!nodeId) throw new Error(`${what}: nodeId is required`);
  if (!store.get('scene_node', nodeId))
    throw new Error(`${what}: node ${nodeId} not found`);
  return d;
}
