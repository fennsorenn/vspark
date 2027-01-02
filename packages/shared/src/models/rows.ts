/**
 * TEMP(mesh-0.4, V8): documents and the SQLite rows they are kept in.
 *
 * The mesh manages where a document sits (mesh 0.4, decision 1); no document
 * names its parent in a field of its own: `parentOf(doc)` says it. vspark's
 * tables still do, in the columns they always had (`parent_id`, `node_id`,
 * `project_id`, `owner_id` ...), and so do the records the REST API answers with.
 * A record in that form is called a row here. These functions turn one into the
 * other, until the storage adapter of V8 keeps the parent itself.
 */
import type { NodeRef } from '@fennsorenn/mesh';

export type Dto = Record<string, unknown>;

export const nonEmpty = (v: unknown): v is string =>
  typeof v === 'string' && v !== '';

const ref = (rtype: string, id: unknown): NodeRef | null =>
  nonEmpty(id) ? { rtype, id } : null;

interface RowForm {
  /** The fields of a row that say where the document sits. */
  fields: readonly string[];
  /** The parent they name. */
  parent(row: Dto): NodeRef | null;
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
const onNode = (field = 'nodeId') => one('scene_node', field);

/** A node or layer. A row names its parent (null at the top level of its
 *  scene), the root of its scene and the project. `selfRoot`: whether a root
 *  names itself as its root. */
const inTree = (
  rtype: string,
  rootField: string,
  selfRoot: boolean
): RowForm => ({
  fields: ['parentId', rootField, 'projectId'],
  parent: (d) =>
    ref(rtype, d.parentId) ??
    (d[rootField] !== d.id ? ref(rtype, d[rootField]) : null) ??
    ref('project', d.projectId),
  from: (chain, id) => {
    const above = chain.filter((a) => a.rtype === rtype);
    const root = above[above.length - 1]?.id;
    return {
      parentId: above.length > 1 ? above[0]!.id : null,
      [rootField]: root ?? (selfRoot ? id : null),
      projectId: projectOf(chain),
    };
  },
});

const LOGIC_OWNERS = new Set([
  'project',
  'scene_node',
  'compose_layer',
  'action',
  'behavior',
]);

const ROWS: Record<string, RowForm> = {
  scene_node: inTree('scene_node', 'rootSceneNodeId', true),
  compose_layer: inTree('compose_layer', 'rootComposeSceneId', false),
  behavior: onNode(),
  camera_effect: onNode(),
  animation_clip: onNode('sourceNodeId'),
  scheduled_animation: onNode('avatarNodeId'),
  track_clip: {
    fields: ['ownerNodeId', 'ownerLayerId'],
    parent: (d) =>
      ref('scene_node', d.ownerNodeId) ?? ref('compose_layer', d.ownerLayerId),
    from: ([p]) => ({
      ownerNodeId: p?.rtype === 'scene_node' ? p.id : null,
      ownerLayerId: p?.rtype === 'compose_layer' ? p.id : null,
    }),
  },
  clip_playback: one('track_clip', 'clipId'),
  // `targetKind` stays in the document: on a spawned copy it is the kind of the
  // entity that was copied, which the parent (the spawn) doesn't say.
  media_playback: {
    fields: ['targetId'],
    parent: (d) =>
      d.targetKind === 'scene_node' || d.targetKind === 'compose_layer'
        ? ref(d.targetKind, d.targetId)
        : null,
    from: ([p]) => ({ targetId: p?.id }),
  },
  logic: {
    fields: ['ownerKind', 'ownerId'],
    parent: (d) =>
      LOGIC_OWNERS.has(d.ownerKind as string)
        ? ref(d.ownerKind as string, d.ownerId)
        : null,
    from: ([p]) => ({ ownerKind: p?.rtype, ownerId: p?.id }),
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
export const parentOfRow = (rtype: string, row: object): NodeRef | null =>
  ROWS[rtype]?.parent(row as Dto) ?? null;

/** The document a row holds: the row without the fields that say where it
 *  sits. */
export function docOfRow<T extends object = Dto>(
  rtype: string,
  row: object
): T {
  const out = { ...row } as Dto;
  for (const f of ROWS[rtype]?.fields ?? []) delete out[f];
  return out as T;
}

/** The row of a document below `chain` (its ancestors, nearest first). */
export const rowOfDoc = (
  rtype: string,
  doc: object,
  chain: readonly NodeRef[]
): Dto => ({
  ...(doc as Dto),
  ...ROWS[rtype]?.from(chain, (doc as Dto).id as string),
});
