import { getDb } from '../db/index.js';

export function getSceneNodeDescendants(rootId: string): string[] {
  const db = getDb();
  const ids: string[] = [rootId];
  const queue = [rootId];
  while (queue.length > 0) {
    const parentId = queue.shift()!;
    const children = db
      .prepare('SELECT id FROM scene_nodes WHERE parent_id = ?')
      .all(parentId) as { id: string }[];
    for (const c of children) {
      ids.push(c.id);
      queue.push(c.id);
    }
  }
  return ids;
}

export function getComposeLayerDescendants(rootId: string): string[] {
  const db = getDb();
  const ids: string[] = [rootId];
  const queue = [rootId];
  while (queue.length > 0) {
    const parentId = queue.shift()!;
    const children = db
      .prepare('SELECT id FROM compose_layers WHERE parent_id = ?')
      .all(parentId) as { id: string }[];
    for (const c of children) {
      ids.push(c.id);
      queue.push(c.id);
    }
  }
  return ids;
}

/** A compose scene and all its layers, parents before children. Top-level
 *  layers point to the scene by root_compose_scene_id (parent_id null). */
export function getComposeSceneLayers(sceneId: string): string[] {
  const db = getDb();
  const ids: string[] = [sceneId];
  const queue = (
    db
      .prepare(
        'SELECT id FROM compose_layers WHERE root_compose_scene_id = ? AND parent_id IS NULL'
      )
      .all(sceneId) as { id: string }[]
  ).map((r) => r.id);
  while (queue.length > 0) {
    const id = queue.shift()!;
    ids.push(id);
    const children = db
      .prepare('SELECT id FROM compose_layers WHERE parent_id = ?')
      .all(id) as { id: string }[];
    for (const c of children) queue.push(c.id);
  }
  return ids;
}
