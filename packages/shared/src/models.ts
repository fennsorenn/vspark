/**
 * vspark's mesh document types, messages and channels, declared once.
 *
 * Each type is a `@model` class living with its domain (`./models/*.ts`);
 * `MODELS` is the list of them, generated from the annotations by
 * `scripts/autoload.mjs` (`./models.autoload.generated.ts`). Backend and
 * frontend give it to their peer (`createMeshPeer({ models })`), which opens all
 * of them. A link between two peers compares a hash of these declarations, so a
 * peer with other ones is told apart without a version to raise. What only one
 * side adds stays with that side: the backend lists its own subclasses with
 * checks and persistence (`@stored`) in place of the shared ones. Who decides a
 * write is the home of the document's tree (mesh `peer.decider`), the same on
 * both sides.
 *
 * Plans: dev-notes/plans/mesh-store-surface.md, step 1;
 * dev-notes/plans/mesh-0.3-class-models.md; dev-notes/plans/mesh-0.4-switch.md.
 */

import { type Collection, type MeshPeer, modelOf } from '@fennsorenn/mesh';
import {
  AUTOLOADED_MODELS,
  type AutoloadedModelName,
} from './models.autoload.generated.js';

export {
  activatedHere,
  activationId,
  activationOf,
  activationTarget,
  enabledHere,
  isMounted,
  setActivation,
} from './models/activation.js';
export { RUNTIME, STATUS, STREAM } from './models/channels.js';
export {
  COMMAND_TYPES,
  commandMailboxId,
  type CommandType,
} from './models/commands.js';
export {
  docOfRow,
  type IsScene,
  orderOfRow,
  parentOfRow,
  rowOfDoc,
  TYPES_WITH_PARENT_COLUMNS,
} from './models/rows.js';
export { nodeStreamId } from './models/runtime.js';
export { remoteRefOf, SCENE_PARENTS } from './models/scene.js';
/** The model classes, by name (for backend subclasses and tests). */
export * from './models.autoload.generated.js';

/** Every vspark document and message type, as every peer sees it. */
export const MODELS = AUTOLOADED_MODELS;

export type ModelName = AutoloadedModelName;

/** The document types a browser tab subscribes to: all but the streams that
 *  only go between servers (a tab gets those frames over /ws). */
export const TAB_TYPES: readonly ModelName[] = MODELS.map(modelOf)
  .filter(({ rtype, decl }) => !decl.message && rtype !== 'node_stream')
  .map(({ rtype }) => rtype as ModelName);

/** What of {@link TAB_TYPES} can sit right at a home: a tab subscribes to these
 *  for its whole server. */
export const HOME_TYPES: readonly ModelName[] = TAB_TYPES.filter((t) =>
  MODELS.some((m) => {
    const { rtype, decl } = modelOf(m);
    return rtype === t && decl.parents?.includes('home');
  })
);

/** The rest sits in a project: a tab subscribes to these for the project it has
 *  open, and for what that one mounts of other servers. */
export const PROJECT_TYPES: readonly ModelName[] = TAB_TYPES.filter(
  (t) => !HOME_TYPES.includes(t)
);

/** The collection of `rtype`, its documents typed `T`.
 *
 *  TEMP(mesh-0.4, V8): the model classes don't declare all fields of
 *  their documents yet; the full shapes are the types in ./types. Once they do,
 *  `peer.collection(Class)` is typed by itself and this goes. */
export function typedCollection<T extends object>(
  peer: MeshPeer,
  rtype: string
): Collection<T> {
  return peer.collection(rtype) as unknown as Collection<T>;
}

/** The document types that can sit in a scene subtree today: what a grant or
 *  subscription rooted at a scene or a scene object lists. The list is
 *  written out rather than derived; a new type that can sit below a scene
 *  node is added here too, or scene grants won't cover it. Sound cues are left
 *  out on purpose: they have a grant of their own (backend mesh/collab.ts). */
export const SCENE_TREE_TYPES: readonly ModelName[] = [
  'scene',
  'scene_node',
  'behavior',
  'camera_effect',
  'compose_layer',
  'track_clip',
  'animation_clip',
  'scheduled_animation',
  'clip_playback',
  'logic',
  'runtime_override',
  'spawn',
  'data_field',
  'media_playback',
  'server_status',
  'node_stream',
];
