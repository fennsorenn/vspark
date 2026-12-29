/**
 * vspark's mesh document types and channels, declared once.
 *
 * Each type is a `@model` class living with its domain (`./models/*.ts`);
 * `MODELS` is the list of them, generated from the annotations by
 * `scripts/autoload.mjs` (`./models.autoload.generated.ts`). Backend and
 * frontend both open their collections from it
 * (`createMeshPeer({ models: MODELS })`), so a parent function or channel list
 * can no longer differ between the two sides. That mismatch used to make the
 * peers' containment indexes diverge silently. What only one side contributes
 * stays with that side: the backend adds persistence (`@stored`), its own
 * checks and its grants. Who decides a write is the home of the document's
 * tree (mesh `deciderFor`), the same on both sides.
 *
 * Plans: dev-notes/plans/mesh-store-surface.md, step 1;
 * dev-notes/plans/mesh-0.3-class-models.md.
 */

import { type ModelDecl, modelOf } from '@fennsorenn/mesh';
import {
  AUTOLOADED_MODELS,
  type AutoloadedModelName,
} from './models.autoload.generated.js';

export { remoteRefOf } from './models/scene.js';
/** The model classes, by name (for backend subclasses and tests). */
export * from './models.autoload.generated.js';

/** Version of the declarations below, stated by every peer on link setup
 *  (`MeshPeerConfig.modelsVersion`): two peers with different versions don't
 *  talk. **Bump it** whenever a change to a model class — a type added or
 *  removed, a parent, a channel, a document shape another peer relies on —
 *  would be misread by a peer running the previous version. Peers upgrade
 *  together (dev-notes/plans/mesh-home-tree.md, design point 3). */
export const MODELS_VERSION = 6;

/** Every vspark document type, as every peer sees it. */
export const MODELS = AUTOLOADED_MODELS;

export type ModelName = AutoloadedModelName;

const DECLS = new Map<string, ModelDecl<any>>(
  MODELS.map((cls) => {
    const { rtype, decl } = modelOf(cls);
    return [rtype, decl];
  })
);

/** The compiled declaration of one type (its parent, channels, clock
 *  fields, mount), for code that asks it directly. */
export function modelDecl(rtype: ModelName): ModelDecl<any> {
  return DECLS.get(rtype)!;
}

/** The document types a browser tab opens. */
export const TAB_MODELS: readonly ModelName[] = [
  'project',
  'scene_node',
  'behavior',
  'camera_effect',
  'compose_layer',
  'track_clip',
  'animation_clip',
  'scheduled_animation',
  'clip_playback',
  'logic',
  'action',
  'runtime_override',
  'spawn',
  'data_field',
  'media_playback',
  'viewer_presence',
  'audio_settings',
  'audio_route',
  'asset_file',
  'theme',
  'look',
  'video_settings',
  'video_route',
  'sound_cue',
  'server_status',
  // Graph variables: widgets show and control the timers and counts kept in
  // them (Start / Pause, a goal set by hand).
  'variable',
  'runtime_variable',
  'emotion_profile',
  'plugin',
  'plugin_name',
  'plugin_account',
  'plugin_app',
  'plugin_catalog',
  'plugin_command',
  'plugin_status',
  'obs_command',
  'hotkey_command',
  'project_archive',
  'theme_file',
  'library_command',
];

/** The document types that can sit in a scene subtree today: what a grant or
 *  subscription rooted at a scene or a scene object lists. The list is
 *  written out rather than derived; a new type that can sit below a scene
 *  node is added here too, or scene grants won't cover it. */
export const SCENE_TREE_TYPES: readonly ModelName[] = [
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
  'sound_cue',
  'server_status',
  'node_stream',
];
