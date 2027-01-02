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
import { parentOf, type StoreView } from '@fennsorenn/mesh';

type Dto = Record<string, unknown>;

export class SceneNodeInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SceneNodeInvalid';
  }
}

/** The root of the scene the node or layer `at` is in, as the store has the tree
 *  (`at` itself for a root). A document under check says its own place. */
export function rootIn(
  store: StoreView,
  rtype: 'scene_node' | 'compose_layer',
  at: object
): string {
  let id = (at as { id: string }).id;
  const seen = new Set<string>();
  let up = parentOf(at) ?? store.parentOf(rtype, id);
  while (
    (up?.rtype === rtype ||
      (rtype === 'scene_node' && up?.rtype === 'scene')) &&
    !seen.has(up.id)
  ) {
    seen.add((id = up.id));
    up = store.parentOf(up.rtype, id);
  }
  return id;
}

/** The project a scene belongs to, or undefined when it isn't a scene. */
export function sceneProjectId(
  sceneId: string,
  store: StoreView
): string | undefined {
  const up = store.get('scene', sceneId) && store.parentOf('scene', sceneId);
  return up?.rtype === 'project' ? up.id : undefined;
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

/** A scene or compose root a tab writes must belong to a project of this
 *  server's. The mesh holds only those (projects are never shared), so "the
 *  project is in the store" is "its home is us". */
function assertClientRoot(d: Dto, what: string, store: StoreView): void {
  const project = parentOf(d);
  if (project?.rtype !== 'project' || !store.get('project', project.id))
    throw new Error(`${what} must belong to a project on this server`);
}

/** Guard a scene write authored by a browser client. */
export function guardClientScene(d: Dto, store: StoreView): void {
  assertClientRoot(d, 'a scene', store);
}

/**
 * Guard a scene_node write authored by a browser client. A node whose scene isn't
 * in the store is refused: this runs where the server decides the write, and a
 * scene it doesn't hold is in no tree of its (nor one it holds from a peer).
 */
export function guardClientSceneNode(d: Dto, store: StoreView): void {
  const rootId = rootIn(store, 'scene_node', d);
  const projectId = sceneProjectId(rootId, store);
  if (!projectId) throw new SceneNodeInvalid(`scene ${rootId} not found`);
  if (d.kind === 'scene_instance')
    assertSceneInstanceValid(rootId, projectId, d.properties, store);
}

/**
 * Guard a compose_layer write authored by a browser client.
 *
 * Compose layers have no cross-document invariant to check the way
 * `scene_instance` does — ordering is a per-sibling fractional key, which can't
 * be made inconsistent by a single write. A layer whose compose scene isn't in the
 * store is refused, as for a scene node.
 */
export function guardClientComposeLayer(d: Dto, store: StoreView): void {
  const rootId = rootIn(store, 'compose_layer', d);
  if (rootId === d.id) {
    if (d.kind !== 'compose_scene')
      throw new Error('only a compose scene can be its own root');
    return assertClientRoot(d, 'a compose scene', store);
  }
  if (store.parentOf('compose_layer', rootId)?.rtype !== 'project')
    throw new Error(`compose scene ${rootId} not found`);
}

/**
 * Client-authored camera effects and behaviors: a tab must not attach one to a
 * node this server does not have.
 *
 * Throwing NACKs the write, which rolls the tab's optimistic copy back. That
 * matters because `persists` would not: it gates SQLite only, so a doc that
 * fails it still fans out to every replica and shows up in every other tab as
 * an effect on a node that does not exist.
 */
export function guardClientNodeChild(
  d: Dto,
  what: string,
  store: StoreView
): Dto {
  const node = parentOf(d);
  if (!node || !store.get(node.rtype, node.id))
    throw new Error(`${what}: node ${node?.id} not found`);
  return d;
}
