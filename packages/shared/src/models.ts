/**
 * vspark's mesh document types and channels, declared once.
 *
 * Backend and frontend both open their collections from these declarations
 * (`createMeshPeer({ models: MODELS })`), so a parent function or channel list
 * can no longer differ between the two sides. That mismatch used to make the
 * peers' containment indexes diverge silently. What only one side contributes
 * stays with that side: the backend adds persistence, its own checks and its
 * grants; a tab adds its server as the ack authority.
 *
 * The shapes here are structural: the mesh's `ModelDecl` accepts them, and
 * shared code does not depend on the mesh package.
 *
 * Plan: dev-notes/plans/mesh-store-surface.md, step 1.
 */

type Dto = Record<string, unknown>;
type ParentRef = { rtype: string; id: string } | null;

/** One document type, as every peer sees it. */
export interface DocModel {
  /** The containing document, for subtree reads, grants and subscriptions. */
  parent?: (d: Dto) => ParentRef;
  /** Allowed channels; default `['committed', 'preview']`. */
  channels?: string[];
  /** Top-level wall-clock fields (ms) on the writer's clock; each peer
   *  translates them onto its own clock as they arrive. */
  clockFields?: string[];
  /** Checks every peer can run on the composed document (no database). */
  validate?: (doc: unknown, ctx: { origin: string; prev: unknown }) => Dto;
  /** Presence: each document lasts while the page that wrote it is
   *  connected (the mesh removes it when the page's link drops). */
  presence?: boolean;
}

const RUNTIME = 'runtime';
const CONTROL = 'control';

const childOfNode = (d: Dto): ParentRef =>
  typeof d.nodeId === 'string' ? { rtype: 'scene_node', id: d.nodeId } : null;

/** A document scoped to a scene node or compose layer by a (kind, id) pair. */
const scopedTo =
  (kindField: string, idField: string) =>
  (d: Dto): ParentRef =>
    (d[kindField] === 'scene_node' || d[kindField] === 'compose_layer') &&
    typeof d[idField] === 'string' &&
    d[idField] !== ''
      ? { rtype: d[kindField] as string, id: d[idField] as string }
      : null;

export const MODELS = {
  // Top-level nodes have parentId null and hang off the scene root through
  // rootSceneNodeId; the scene root itself is its own root, so it has none.
  scene_node: {
    parent: (d) =>
      typeof d.parentId === 'string'
        ? { rtype: 'scene_node', id: d.parentId }
        : typeof d.rootSceneNodeId === 'string' && d.rootSceneNodeId !== d.id
          ? { rtype: 'scene_node', id: d.rootSceneNodeId }
          : null,
  },
  behavior: { parent: childOfNode },
  camera_effect: { parent: childOfNode },
  // Same fallback shape as scene_node, through rootComposeSceneId.
  compose_layer: {
    parent: (d) =>
      typeof d.parentId === 'string'
        ? { rtype: 'compose_layer', id: d.parentId }
        : typeof d.rootComposeSceneId === 'string' &&
            d.rootComposeSceneId !== d.id
          ? { rtype: 'compose_layer', id: d.rootComposeSceneId }
          : null,
  },
  // A clip belongs to its owning node or compose layer, so a scene-subtree
  // grant covers it cross-type.
  track_clip: {
    parent: (d) =>
      typeof d.ownerNodeId === 'string'
        ? { rtype: 'scene_node', id: d.ownerNodeId }
        : typeof d.ownerLayerId === 'string'
          ? { rtype: 'compose_layer', id: d.ownerLayerId }
          : null,
  },
  // FBX/BVH imports belong to their source node.
  animation_clip: {
    parent: (d) =>
      typeof d.sourceNodeId === 'string'
        ? { rtype: 'scene_node', id: d.sourceNodeId }
        : null,
  },
  // A timeline entry belongs to its avatar node; startEpoch and cycleStart
  // (the start of a repeating queue's first pass) are wall-clock anchors on
  // the writer's clock. cycleMs is a length, not a time, so it isn't one.
  scheduled_animation: {
    parent: (d) =>
      typeof d.avatarNodeId === 'string'
        ? { rtype: 'scene_node', id: d.avatarNodeId }
        : null,
    clockFields: ['startEpoch', 'cycleStart'],
  },
  // Transport state belongs to its clip. Keyed on clipId, not id: the
  // containment index keys by id across every rtype, so a playback doc sharing
  // its clip's id would collide with the clip's own entry.
  clip_playback: {
    parent: (d) =>
      typeof d.clipId === 'string'
        ? { rtype: 'track_clip', id: d.clipId }
        : null,
    clockFields: ['startEpoch'],
  },
  // Owned polymorphically by a project, a scene node, a compose layer, an
  // action or a behavior. A project-owned graph has no parent: there is no
  // `project` rtype. An action's or a behavior's graph hangs off its owner, so
  // removing the owner (removeTree) removes its graph in the same undo step.
  logic: {
    parent: (d) =>
      typeof d.ownerId !== 'string'
        ? null
        : d.ownerKind === 'scene_node' ||
            d.ownerKind === 'compose_layer' ||
            d.ownerKind === 'action' ||
            d.ownerKind === 'behavior'
          ? { rtype: d.ownerKind, id: d.ownerId }
          : null,
  },
  // A project-level workflow (dev-notes/modules/actions.md). Like project
  // logic it has no parent document.
  action: {},
  // Runtime state hangs off the entity it targets or is scoped to; a global
  // data field (scope '') belongs to no entity.
  runtime_override: {
    channels: [RUNTIME],
    parent: scopedTo('targetKind', 'targetId'),
  },
  // A spawned copy (@vspark/shared/spawn): written by the server whose graph
  // spawned it, gone when it ends and on that server's restart. It hangs off
  // its source's scene (a scene root node or a compose scene), so a collab
  // grant on the scene carries it; a runtime override on the copy hangs off
  // the spawn by its id. startedAt / endsAt are on the writer's clock.
  spawn: {
    channels: [RUNTIME],
    parent: scopedTo('kind', 'sceneId'),
    clockFields: ['startedAt', 'endsAt'],
  },
  data_field: { channels: [RUNTIME], parent: scopedTo('scopeKind', 'scope') },
  // Unused since media playback became shared state (`media_playback`
  // below); kept declared so an older collab peer's commands are still
  // accepted (and ignored) rather than refused as an unknown type.
  media_control: {
    channels: [CONTROL],
    parent: scopedTo('targetKind', 'targetId'),
  },
  // A video/audio entity's shared playback state (@vspark/shared/
  // mediaPlayback), hanging off the entity; the backend writes it, every
  // player follows it. startEpoch is on the writer's clock.
  media_playback: {
    parent: scopedTo('targetKind', 'targetId'),
    clockFields: ['startEpoch'],
  },
  // Project audio output (@vspark/shared/audioOutput): each open viewer or
  // audio page says what it is (a presence document, gone with the page), the
  // project's audio settings pick a mode, and the server publishes the route
  // that says which page plays.
  viewer_presence: { channels: [RUNTIME], presence: true },
  audio_settings: {},
  // A file of a project (uploads, files found in its uploads folder, preset
  // and archive imports): name, path, type, size, hash, model metadata.
  // Written by the server only; it hangs off its project, so removing the
  // project removes its files' documents.
  asset_file: {
    parent: (d) =>
      typeof d.projectId === 'string' && d.projectId !== ''
        ? { rtype: 'project', id: d.projectId }
        : null,
  },
  // A project of this install: name, description and the active switch
  // (an inactive project runs nothing on the server).
  project: {},
  audio_route: { channels: [RUNTIME] },
  // Project video output (@vspark/shared/videoOutput): the project's video
  // settings, and the server's route saying which pages render slowly.
  video_settings: {},
  // Looks and themes (@vspark/shared/looks): a project's themes, each holding
  // its looks; removing a theme removes its looks, removing the project its
  // themes. Edited by tabs.
  theme: {
    parent: (d) =>
      typeof d.projectId === 'string' && d.projectId !== ''
        ? { rtype: 'project', id: d.projectId }
        : null,
  },
  look: {
    parent: (d) =>
      typeof d.themeId === 'string' && d.themeId !== ''
        ? { rtype: 'theme', id: d.themeId }
        : null,
  },
  video_route: { channels: [RUNTIME] },
  // A one-shot sound for a whole project (not hung off the `project`
  // document). A copy for the peers that mount one of the project's
  // shared scenes hangs off that scene, so the scene's collab grant carries it.
  sound_cue: {
    channels: [CONTROL],
    parent: (d) =>
      typeof d.sceneId === 'string' && d.sceneId !== ''
        ? { rtype: 'scene_node', id: d.sceneId }
        : null,
  },
  // A status about a document hangs off it.
  server_status: {
    channels: [RUNTIME],
    parent: (d) => {
      const of = d.of as { rtype?: unknown; id?: unknown } | null | undefined;
      return of && typeof of.rtype === 'string' && typeof of.id === 'string'
        ? { rtype: of.rtype, id: of.id }
        : null;
    },
  },
  // Graph variables (signal-graph `variable` / `set_variable` /
  // `increment_variable`), one document per (project, scope, name). A variable
  // lives in exactly one of the two collections: `variable` holds the
  // persistent ones (committed, persisted in the `variables` table), and
  // `runtime_variable` the short-lived ones (retained, gone on restart). Two
  // collections because a collection allows only one retained channel. Neither
  // has a parent: variables are project-wide.
  variable: {},
  runtime_variable: { channels: [RUNTIME] },
  // Calibration profiles of the Emotion Detection behavior: the user's face as
  // one tracker sees it (@vspark/shared/emotionDetection). Project-wide, like
  // variables, so no parent; the behavior refers to a profile by id.
  emotion_profile: {},
  // Plugins a server has loaded (one document per server × plugin, id
  // `${serverPeerId}:${pluginId}`), written only by that server. Its own tabs
  // read all of it (status, locales, help, contributions); peers it shares
  // content with read only `name` (decided: user, 2026-11-27), so they can say
  // which plugin a node or object they cannot run needs.
  plugin: { channels: [RUNTIME] },
  // A plugin provider's account in a project (no tokens — those never leave
  // the server) and the provider's app credentials per project. Project-wide,
  // no parent.
  plugin_account: {},
  plugin_app: {},
  // The Plugins window: what registries offer and what is installed
  // (server-written), and the editor's commands to the server (install,
  // enable, …) as requests on the control channel.
  plugin_catalog: { channels: [RUNTIME] },
  plugin_command: { channels: [CONTROL] },
  // Statuses plugins publish for their form fields (a voice's download
  // progress), server-written, shown as circles beside the fields.
  plugin_status: { channels: [RUNTIME] },
  // The editor's requests to its server to act on the project's OBS
  // connection (add a compose scene to OBS), on the control channel.
  obs_command: { channels: [CONTROL] },
  // The editor's Retry for the global keyboard hook, on the control channel.
  hotkey_command: { channels: [CONTROL] },
  // Project export / import requests (the file travels as a mesh blob).
  project_archive: { channels: [CONTROL] },
  // Theme file export / import requests (themes plan phase 6).
  theme_file: { channels: [CONTROL] },
  // File and preset library requests: copy a file, a preset from a payload
  // (theme assets plan).
  library_command: { channels: [CONTROL] },
  // Server-to-server only: pose/blendshape/drag frames on collab nodes.
  node_stream: { channels: ['preview'] },
  // Runtime events per collab scene. Unused since spawned copies became
  // `spawn` documents (it carried only them); kept declared so an older collab peer's relays are still accepted
  // (and ignored) rather than refused as an unknown type.
  runtime_control: { channels: [CONTROL] },
} satisfies Record<string, DocModel>;

export type ModelName = keyof typeof MODELS;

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
