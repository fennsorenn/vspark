/**
 * TEMP(mesh-0.4, V1b): the copies of a document's parent in its own fields.
 *
 * The mesh manages where a document sits (mesh 0.4, decision 1). vspark's
 * documents still name their parent in fields of their own (`parentId`, `nodeId`,
 * `projectId`, `ownerId` ...), which most of the code reads. Until V1b removes
 * them, a write that places a document sets both, and both must agree: the
 * backend refuses a write that leaves them apart (mesh/stored.ts). This function
 * says which parent the fields name.
 *
 * TEMP(mesh-0.4, V8): rows in SQLite name the parent in the same columns, so
 * loading them uses it too.
 */
import { HOME_RTYPE, type NodeRef } from '@fennsorenn/mesh';
import { viewerPresenceHome } from '../audioOutput.js';

export type Dto = Record<string, unknown>;

export const nonEmpty = (v: unknown): v is string =>
  typeof v === 'string' && v !== '';

const ref = (rtype: string, id: unknown): NodeRef | null =>
  nonEmpty(id) ? { rtype, id } : null;

/** An entity named by a (kind, id) pair: a scene node or compose layer. */
const entity = (kind: unknown, id: unknown): NodeRef | null =>
  kind === 'scene_node' || kind === 'compose_layer' ? ref(kind, id) : null;

/** A node or layer: its parent; at the top level its root; the root itself its
 *  project. */
const inTree = (rtype: string, rootField: string) => (d: Dto) =>
  ref(rtype, d.parentId) ??
  (d[rootField] !== d.id ? ref(rtype, d[rootField]) : null) ??
  ref('project', d.projectId);

const inProject = (d: Dto) => ref('project', d.projectId);
const atHome = (d: Dto) => ref(HOME_RTYPE, d.home);

const LOGIC_OWNERS = new Set([
  'project',
  'scene_node',
  'compose_layer',
  'action',
  'behavior',
]);

const PARENT: Record<string, (d: Dto) => NodeRef | null> = {
  project: atHome,
  asset_file: inProject,
  scene_node: inTree('scene_node', 'rootSceneNodeId'),
  behavior: (d) => ref('scene_node', d.nodeId),
  camera_effect: (d) => ref('scene_node', d.nodeId),
  animation_clip: (d) => ref('scene_node', d.sourceNodeId),
  scheduled_animation: (d) => ref('scene_node', d.avatarNodeId),
  compose_layer: inTree('compose_layer', 'rootComposeSceneId'),
  track_clip: (d) =>
    ref('scene_node', d.ownerNodeId) ?? ref('compose_layer', d.ownerLayerId),
  clip_playback: (d) => ref('track_clip', d.clipId),
  media_playback: (d) => entity(d.targetKind, d.targetId),
  logic: (d) =>
    LOGIC_OWNERS.has(d.ownerKind as string)
      ? ref(d.ownerKind as string, d.ownerId)
      : null,
  action: inProject,
  theme: inProject,
  look: (d) => ref('theme', d.themeId),
  variable: inProject,
  runtime_variable: inProject,
  emotion_profile: inProject,
  audio_settings: inProject,
  audio_route: inProject,
  video_settings: inProject,
  video_route: inProject,
  viewer_presence: (d) =>
    nonEmpty(d.id) ? ref(HOME_RTYPE, viewerPresenceHome(d.id)) : null,
  plugin: (d) => ref(HOME_RTYPE, d.server),
  plugin_name: (d) => ref(HOME_RTYPE, d.server),
  plugin_account: inProject,
  plugin_app: inProject,
  plugin_catalog: atHome,
  plugin_status: atHome,
  runtime_override: (d) => entity(d.targetKind, d.targetId),
  spawn: (d) => atHome(d) ?? entity(d.kind, d.sceneId),
  data_field: (d) => atHome(d) ?? entity(d.scopeKind, d.scope),
  server_status: (d) => {
    const of = d.of as { rtype?: unknown; id?: unknown } | null | undefined;
    return (nonEmpty(of?.rtype) ? ref(of.rtype, of.id) : null) ?? atHome(d);
  },
  node_stream: (d) => ref('scene_node', d.nodeId),
};

/** The parent the fields of document `d` name; null when they name none (a type
 *  without such fields, or a document that lacks them).
 *
 *  An override or a data field of a spawned copy names the copy's id with the
 *  kind of the entity that was copied; `rtypeOf` tells which type an id really
 *  has. */
export function parentFromFields(
  rtype: string,
  d: Dto,
  rtypeOf?: (id: string) => string | undefined
): NodeRef | null {
  const p = PARENT[rtype]?.(d) ?? null;
  if (!p || !rtypeOf) return p;
  return rtypeOf(p.id) === 'spawn' ? { rtype: 'spawn', id: p.id } : p;
}

/** The types whose fields name a parent. */
export const TYPES_WITH_PARENT_FIELDS: readonly string[] = Object.keys(PARENT);
