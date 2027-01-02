/**
 * Documents and the SQLite rows their fields are kept in.
 *
 * The mesh manages where a document sits (mesh 0.4, decision 1); no document
 * names its parent in a field of its own: `parentOf(doc)` says it. vspark's
 * tables do, in the columns they always had (`parent_id`, `node_id`,
 * `project_id`, `owner_id` ...), for the SQL that joins over them and their foreign
 * keys, and so do the records the REST API answers with and project archives. A
 * record in that form is called a row here. These functions turn one into the
 * other. (The mesh itself reads the parent from `mesh_docs`, backend
 * mesh/storage.ts.)
 *
 * Scenes and nodes share a table: there a scene is a node of kind 'scene' that is
 * its own root. Rows that name a node by id may mean a scene, so whoever reads them
 * says which ids are scenes ({@link IsScene}).
 */
import type { NodeRef } from '@fennsorenn/mesh';

export type Dto = Record<string, unknown>;

export const nonEmpty = (v: unknown): v is string =>
  typeof v === 'string' && v !== '';

const ref = (rtype: string, id: unknown): NodeRef | null =>
  nonEmpty(id) ? { rtype, id } : null;

/** Is this the id of a scene, not of a node? */
export type IsScene = (id: string) => boolean;

const nodeRef = (id: unknown, isScene: IsScene): NodeRef | null =>
  nonEmpty(id) ? { rtype: isScene(id) ? 'scene' : 'scene_node', id } : null;
const isNode = (r: NodeRef | undefined): boolean =>
  r?.rtype === 'scene' || r?.rtype === 'scene_node';

/** The types with a sibling order: their rows keep the mesh's order key in
 *  `orderKey`. Rows under one parent sort by it, then by id. */
const ORDERED = new Set(['compose_layer', 'theme', 'look', 'behavior']);

interface RowForm {
  /** The fields of a row that say where the document sits, but for its place
   *  among its siblings. */
  fields: readonly string[];
  /** The parent they name. */
  parent(row: Dto, isScene: IsScene): NodeRef | null;
  /** Their values for a document below `chain` (its ancestors, nearest
   *  first). */
  from(chain: readonly NodeRef[], id: string): Dto;
}

const projectOf = (chain: readonly NodeRef[]): string | undefined =>
  chain.find((a) => a.rtype === 'project')?.id;

/** One field holding the parent's id. */
const one = (rtype: string, field: string): RowForm => ({
  fields: [field],
  parent: (d) => ref(rtype, d[field]),
  from: (chain) => ({ [field]: chain[0]?.id }),
});
const inProject = one('project', 'projectId');
const onNode = (field = 'nodeId'): RowForm => ({
  ...one('scene_node', field),
  parent: (d, isScene) => nodeRef(d[field], isScene),
});

/** A scene: a row of its own root, of kind 'scene'. */
const scene: RowForm = {
  fields: ['kind', 'parentId', 'rootSceneNodeId', 'projectId'],
  parent: (d) => ref('project', d.projectId),
  from: (chain, id) => ({
    kind: 'scene',
    parentId: null,
    rootSceneNodeId: id,
    projectId: projectOf(chain),
  }),
};

/** A node. A row names its parent (null at the top level of its scene), its
 *  scene and the project. */
const sceneNode: RowForm = {
  fields: ['parentId', 'rootSceneNodeId', 'projectId'],
  parent: (d, isScene) =>
    d.parentId !== d.rootSceneNodeId && nonEmpty(d.parentId)
      ? nodeRef(d.parentId, isScene)
      : d.rootSceneNodeId !== d.id
        ? ref('scene', d.rootSceneNodeId)
        : null,
  from: (chain, id) => {
    const above = chain.filter(isNode);
    return {
      parentId: above.length > 1 ? above[0]!.id : null,
      rootSceneNodeId: above[above.length - 1]?.id ?? id,
      projectId: projectOf(chain),
    };
  },
};

/** A layer, likewise. */
const layer: RowForm = {
  fields: ['parentId', 'rootComposeSceneId', 'projectId'],
  parent: (d) =>
    ref('compose_layer', d.parentId) ??
    (d.rootComposeSceneId !== d.id
      ? ref('compose_layer', d.rootComposeSceneId)
      : null) ??
    ref('project', d.projectId),
  from: (chain) => {
    const above = chain.filter((a) => a.rtype === 'compose_layer');
    return {
      parentId: above.length > 1 ? above[0]!.id : null,
      rootComposeSceneId: above[above.length - 1]?.id ?? null,
      projectId: projectOf(chain),
    };
  },
};

const LOGIC_OWNERS = new Set([
  'project',
  'compose_layer',
  'action',
  'behavior',
]);

const ROWS: Record<string, RowForm> = {
  scene,
  scene_node: sceneNode,
  compose_layer: layer,
  behavior: onNode(),
  camera_effect: onNode(),
  animation_clip: onNode('sourceNodeId'),
  scheduled_animation: onNode('avatarNodeId'),
  track_clip: {
    fields: ['ownerNodeId', 'ownerLayerId'],
    parent: (d, isScene) =>
      nodeRef(d.ownerNodeId, isScene) ?? ref('compose_layer', d.ownerLayerId),
    from: ([p]) => ({
      ownerNodeId: isNode(p) ? p!.id : null,
      ownerLayerId: p?.rtype === 'compose_layer' ? p.id : null,
    }),
  },
  clip_playback: one('track_clip', 'clipId'),
  // `targetKind` stays in the document: on a spawned copy it is the kind of the
  // entity that was copied, which the parent (the spawn) doesn't say.
  media_playback: {
    fields: ['targetId'],
    parent: (d, isScene) =>
      d.targetKind === 'scene_node'
        ? nodeRef(d.targetId, isScene)
        : d.targetKind === 'compose_layer'
          ? ref('compose_layer', d.targetId)
          : null,
    from: ([p]) => ({ targetId: p?.id }),
  },
  logic: {
    fields: ['ownerKind', 'ownerId'],
    parent: (d, isScene) =>
      d.ownerKind === 'scene_node'
        ? nodeRef(d.ownerId, isScene)
        : LOGIC_OWNERS.has(d.ownerKind as string)
          ? ref(d.ownerKind as string, d.ownerId)
          : null,
    from: ([p]) => ({
      ownerKind: isNode(p) ? 'scene_node' : p?.rtype,
      ownerId: p?.id,
    }),
  },
  look: {
    fields: ['themeId', 'projectId'],
    parent: (d) => ref('theme', d.themeId),
    from: (chain) => ({ themeId: chain[0]?.id, projectId: projectOf(chain) }),
  },
  asset_file: inProject,
  action: inProject,
  theme: inProject,
  variable: inProject,
  emotion_profile: inProject,
  audio_settings: inProject,
  video_settings: inProject,
  plugin_account: inProject,
  plugin_app: inProject,
};

/** The types whose rows name the parent. */
export const TYPES_WITH_PARENT_COLUMNS: readonly string[] = Object.keys(ROWS);

/** The parent a row names; null when it names none. */
export const parentOfRow = (
  rtype: string,
  row: object,
  isScene: IsScene = () => false
): NodeRef | null => ROWS[rtype]?.parent(row as Dto, isScene) ?? null;

/** The order key a row names; '' for none. */
export const orderOfRow = (rtype: string, row: object): string => {
  const key = ORDERED.has(rtype) && (row as Dto).orderKey;
  return typeof key === 'string' ? key : '';
};

/** The document a row holds: the row without the fields that say where it
 *  sits. */
export function docOfRow<T extends object = Dto>(
  rtype: string,
  row: object
): T {
  const out = { ...row } as Dto;
  for (const f of ROWS[rtype]?.fields ?? []) delete out[f];
  if (ORDERED.has(rtype)) delete out.orderKey;
  return out as T;
}

/** The row of a document below `chain` (its ancestors, nearest first), with its
 *  order key if the caller knows it. */
export const rowOfDoc = (
  rtype: string,
  doc: object,
  chain: readonly NodeRef[],
  orderKey?: string
): Dto => ({
  ...(doc as Dto),
  ...ROWS[rtype]?.from(chain, (doc as Dto).id as string),
  ...(orderKey !== undefined && ORDERED.has(rtype) ? { orderKey } : {}),
});
