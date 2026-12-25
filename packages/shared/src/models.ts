/**
 * vspark's mesh document types and channels, declared once.
 *
 * Backend and frontend both open their collections from these declarations
 * (`createMeshPeer({ models: MODELS })`), so a parent function or channel list
 * can no longer differ between the two sides. That mismatch used to make the
 * peers' containment indexes diverge silently. What only one side contributes
 * stays with that side: the backend adds persistence, its own checks and its
 * grants. Who decides a write is the home of the document's tree (mesh
 * `deciderFor`), the same on both sides.
 *
 * The shapes here are structural: the mesh's `ModelDecl` accepts them, and
 * shared code does not depend on the mesh package.
 *
 * Plan: dev-notes/plans/mesh-store-surface.md, step 1.
 */

import { viewerPresenceHome } from './audioOutput.js';

/** Version of the declarations below, stated by every peer on link setup
 *  (`MeshPeerConfig.modelsVersion`): two peers with different versions don't
 *  talk. **Bump it** whenever a change here — a type added or removed, a
 *  parent, a channel, a document shape another peer relies on — would be
 *  misread by a peer running the previous version. Peers upgrade together
 *  (dev-notes/plans/mesh-home-tree.md, design point 3). */
export const MODELS_VERSION = 6;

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
  /** The subtree of another home this document mounts, if it is a mount
   *  document (mesh `ModelDecl.mountOf`): the mesh keeps the matching share
   *  subscribed while a mount of this peer's own home points at it. */
  mountOf?: (
    d: Dto
  ) => { home: string; root: { rtype: string; id: string } } | null;
}

const RUNTIME = 'runtime';
const CONTROL = 'control';

/** The mesh's built-in `HOME_RTYPE` (@fennsorenn/mesh home.ts): each peer's home
 *  document, named by its peer address, is the root of its tree. Written out
 *  here because shared code does not import the mesh. */
const HOME = 'home';

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Hangs off the home whose peer id is in `field`. */
const homeOf =
  (field: string) =>
  (d: Dto): ParentRef =>
    nonEmpty(d[field]) ? { rtype: HOME, id: d[field] } : null;

/** Hangs off the project whose id is in `field`. */
const inProject =
  (field = 'projectId') =>
  (d: Dto): ParentRef =>
    nonEmpty(d[field]) ? { rtype: 'project', id: d[field] } : null;

/** The first parent one of `fs` finds. */
const either =
  (...fs: ((d: Dto) => ParentRef)[]) =>
  (d: Dto): ParentRef => {
    for (const f of fs) {
      const p = f(d);
      if (p) return p;
    }
    return null;
  };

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

/** The remote subtree a scene node points at through
 *  `components.remoteRef { ownerPeerId, remoteObjectId }`, if it has one. */
export function remoteRefOf(
  d: Dto
): { ownerPeerId: string; remoteObjectId: string } | null {
  const comps = d.components;
  const r =
    comps && typeof comps === 'object'
      ? (comps as Record<string, unknown>).remoteRef
      : undefined;
  if (!r || typeof r !== 'object') return null;
  const { ownerPeerId, remoteObjectId } = r as Record<string, unknown>;
  return nonEmpty(ownerPeerId) && nonEmpty(remoteObjectId)
    ? { ownerPeerId, remoteObjectId }
    : null;
}

/** A scene node with a remoteRef mounts the remote scene node it names. */
const remoteRefMount = (d: Dto) => {
  const r = remoteRefOf(d);
  return r
    ? {
        home: r.ownerPeerId,
        root: { rtype: 'scene_node', id: r.remoteObjectId },
      }
    : null;
};

export const MODELS = {
  // Top-level nodes have parentId null and hang off the scene root through
  // rootSceneNodeId; the scene root (rootSceneNodeId is its own id) hangs off
  // its project. A scene shared from another home is cached unchanged, so its
  // root still names its author's project; the receiving peer places it under
  // its share document in its own index (mesh share.ts), not under that
  // project. A mount document — a collab scene mount (kind 'scene') or a
  // placed object (kind 'remote_object') — is a node of this peer's own
  // project that points at such a subtree through components.remoteRef.
  scene_node: {
    parent: (d) =>
      typeof d.parentId === 'string'
        ? { rtype: 'scene_node', id: d.parentId }
        : typeof d.rootSceneNodeId === 'string' && d.rootSceneNodeId !== d.id
          ? { rtype: 'scene_node', id: d.rootSceneNodeId }
          : inProject()(d),
    mountOf: remoteRefMount,
  },
  behavior: { parent: childOfNode },
  camera_effect: { parent: childOfNode },
  // Same fallback shape as scene_node, through rootComposeSceneId; a compose
  // scene (the root) hangs off its project.
  compose_layer: {
    parent: (d) =>
      typeof d.parentId === 'string'
        ? { rtype: 'compose_layer', id: d.parentId }
        : typeof d.rootComposeSceneId === 'string' &&
            d.rootComposeSceneId !== d.id
          ? { rtype: 'compose_layer', id: d.rootComposeSceneId }
          : inProject()(d),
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
  // action or a behavior, and hangs off its owner (ownerKind is the owner's
  // rtype), so removing the owner (removeTree) removes its graph in the same
  // undo step.
  logic: {
    parent: (d) =>
      typeof d.ownerId !== 'string'
        ? null
        : d.ownerKind === 'project' ||
            d.ownerKind === 'scene_node' ||
            d.ownerKind === 'compose_layer' ||
            d.ownerKind === 'action' ||
            d.ownerKind === 'behavior'
          ? { rtype: d.ownerKind, id: d.ownerId }
          : null,
  },
  // A project-level workflow (dev-notes/modules/actions.md); hangs off its
  // project, and its graph off it.
  action: { parent: inProject() },
  // Runtime state hangs off the entity it targets or is scoped to.
  runtime_override: {
    channels: [RUNTIME],
    parent: scopedTo('targetKind', 'targetId'),
  },
  // A spawned copy (@vspark/shared/spawn): written by the server whose graph
  // spawned it, gone when it ends and on that server's restart. A spawn of
  // the writer's own content hangs off its source's scene (a scene root node
  // or a compose scene), so a collab grant on the scene carries it. A spawn of
  // another home's content (a mounted scene's clip) carries `home` = its
  // writer and hangs off the writer's home: a writer-tree patch
  // (dev-notes/plans/mesh-home-tree.md, phase 6). A runtime override on the
  // copy hangs off the spawn by its id. startedAt / endsAt are on the
  // writer's clock.
  spawn: {
    channels: [RUNTIME],
    parent: either(homeOf('home'), scopedTo('kind', 'sceneId')),
    clockFields: ['startedAt', 'endsAt'],
  },
  // A data field scoped to an entity of the writer's own home hangs off it;
  // a global one (scope '') hangs off the home of the server that publishes
  // it (`home`). A field scoped to another home's entity (a mounted scene's
  // node or layer) carries both the scope and `home` = its writer, and hangs
  // off the writer's home: a writer-tree patch (mesh-home-tree.md, phase 6).
  data_field: {
    channels: [RUNTIME],
    parent: either(homeOf('home'), scopedTo('scopeKind', 'scope')),
  },
  // A video/audio entity's shared playback state (@vspark/shared/
  // mediaPlayback), hanging off the entity; the backend writes it, every
  // player follows it. startEpoch is on the writer's clock.
  media_playback: {
    parent: scopedTo('targetKind', 'targetId'),
    clockFields: ['startEpoch'],
  },
  // Project audio output (@vspark/shared/audioOutput): each open viewer or
  // audio page says what it is (a presence document), the project's audio
  // settings pick a mode, and the server publishes the route that says which
  // page plays. A presence hangs off the home of the page that wrote it,
  // which its id names (`vp:<page's address>`): the page decides it, and its
  // server holds a cache of the page's home. That cache goes when the link to
  // the page drops (a short-lived home), so the presence goes with the page.
  // Settings and route hang off the project.
  viewer_presence: {
    channels: [RUNTIME],
    parent: (d) => {
      const home = typeof d.id === 'string' ? viewerPresenceHome(d.id) : null;
      return home ? { rtype: HOME, id: home } : null;
    },
  },
  audio_settings: { parent: inProject() },
  // A file of a project (uploads, files found in its uploads folder, preset
  // and archive imports): name, path, type, size, hash, model metadata.
  // Written by the server only; it hangs off its project, so removing the
  // project removes its files' documents.
  asset_file: { parent: inProject() },
  // A project of this install: name, description and the active switch
  // (an inactive project runs nothing on the server). It hangs off the home
  // of the server that holds it (`home`, that server's peer id).
  project: { parent: homeOf('home') },
  audio_route: { channels: [RUNTIME], parent: inProject() },
  // Project video output (@vspark/shared/videoOutput): the project's video
  // settings, and the server's route saying which pages render slowly. Both
  // hang off the project.
  video_settings: { parent: inProject() },
  // Looks and themes (@vspark/shared/looks): a project's themes, each holding
  // its looks; removing a theme removes its looks, removing the project its
  // themes. Edited by tabs.
  theme: { parent: inProject() },
  look: {
    parent: (d) =>
      typeof d.themeId === 'string' && d.themeId !== ''
        ? { rtype: 'theme', id: d.themeId }
        : null,
  },
  video_route: { channels: [RUNTIME], parent: inProject() },
  // A one-shot sound for a whole project, hanging off the project (id
  // `soundCueId(projectId)`, so it does not share the project's id). A copy
  // for the peers that mount one of the project's shared scenes hangs off
  // that scene, so the scene's collab grant carries it.
  sound_cue: {
    channels: [CONTROL],
    parent: either(
      (d) =>
        nonEmpty(d.sceneId) ? { rtype: 'scene_node', id: d.sceneId } : null,
      inProject()
    ),
  },
  // A status about a document hangs off it; a status about the server itself
  // (no `of`) hangs off that server's home (`home`).
  server_status: {
    channels: [RUNTIME],
    parent: either((d) => {
      const of = d.of as { rtype?: unknown; id?: unknown } | null | undefined;
      return of && typeof of.rtype === 'string' && typeof of.id === 'string'
        ? { rtype: of.rtype, id: of.id }
        : null;
    }, homeOf('home')),
  },
  // Graph variables (signal-graph `variable` / `set_variable` /
  // `increment_variable`), one document per (project, scope, name). A variable
  // lives in exactly one of the two collections: `variable` holds the
  // persistent ones (committed, persisted in the `variables` table), and
  // `runtime_variable` the short-lived ones (retained, gone on restart). Two
  // collections because a collection allows only one retained channel. Both
  // hang off the project: variables are project-wide.
  variable: { parent: inProject() },
  runtime_variable: { channels: [RUNTIME], parent: inProject() },
  // Calibration profiles of the Emotion Detection behavior: the user's face as
  // one tracker sees it (@vspark/shared/emotionDetection). Project-wide, like
  // variables, so they hang off the project; the behavior refers to a profile
  // by id.
  emotion_profile: { parent: inProject() },
  // Plugins a server has loaded (one document per server × plugin, id
  // `${serverPeerId}:${pluginId}`), written only by that server. Its own tabs
  // read all of it (status, locales, help, contributions). It hangs off the
  // home of the server that loaded it (`server`).
  plugin: { channels: [RUNTIME], parent: homeOf('server') },
  // A loaded plugin's names only (PluginNameDoc, id `pn:<server>:<pluginId>`),
  // written by the same server next to its `plugin` document. Peers it shares
  // content with read only the names (decided: user, 2026-11-27), so they can
  // say which plugin a node or object they cannot run needs; grants are per
  // document, so the names are their own type. It hangs off the server's home
  // directly, not off the plugin document: a peer that holds the name but
  // not the plugin document can then place it under the home a grant is
  // rooted at.
  plugin_name: { channels: [RUNTIME], parent: homeOf('server') },
  // A plugin provider's account in a project (no tokens — those never leave
  // the server) and the provider's app credentials per project. Both hang off
  // the project.
  plugin_account: { parent: inProject() },
  plugin_app: { parent: inProject() },
  // The Plugins window: what registries offer and what is installed
  // (server-written), and the editor's commands to the server (install,
  // enable, …) as requests on the control channel. Both concern the server,
  // not a project, so they hang off its home (`home`: the server's peer id;
  // a tab sets it on its commands to its own server).
  plugin_catalog: { channels: [RUNTIME], parent: homeOf('home') },
  plugin_command: { channels: [CONTROL], parent: homeOf('home') },
  // Statuses plugins publish for their form fields (a voice's download
  // progress), server-written, shown as circles beside the fields; they hang
  // off the server's home (`home`).
  plugin_status: { channels: [RUNTIME], parent: homeOf('home') },
  // The editor's requests to its server to act on the project's OBS
  // connection (add a compose scene to OBS), on the control channel; under
  // the project.
  obs_command: { channels: [CONTROL], parent: inProject() },
  // The editor's Retry for the global keyboard hook, on the control channel;
  // the hook is the server's, so the request hangs off the server's home.
  hotkey_command: { channels: [CONTROL], parent: homeOf('home') },
  // Project export / import requests (the file travels as a mesh blob). An
  // export or an asset pack import hangs off its project; importing a project
  // file names no project yet, so it hangs off the server's home (`home`).
  project_archive: {
    channels: [CONTROL],
    parent: either(
      inProject('projectId'),
      inProject('targetProjectId'),
      homeOf('home')
    ),
  },
  // Theme file export / import requests (themes plan phase 6), under the
  // project.
  theme_file: { channels: [CONTROL], parent: inProject() },
  // File and preset library requests: copy a file, a preset from a payload
  // (theme assets plan), under the project.
  library_command: { channels: [CONTROL], parent: inProject() },
  // Server-to-server only: pose/blendshape/drag frames on collab nodes. A
  // frame is about a node rather than a document in the tree: it is keyed by
  // its subject scene node's id and routed through that node's index entry
  // (backend mesh/streams.ts), so it has no parent of its own; one would
  // collide with the node's entry.
  node_stream: { channels: ['preview'] },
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
