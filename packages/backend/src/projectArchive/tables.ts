/**
 * What a project export contains: the project-owned tables, how to select a
 * project's rows from each, which columns are secrets, and which mesh
 * document type mirrors the table (dev-notes/plans/project-export-import.md).
 *
 * Left out on purpose: runtime state (clip / media playback, scheduled
 * animations, presence), sharing and collaboration rows (collab_scenes,
 * shares — they name peers of this install), audit logs, and everything
 * install-wide (players, grants, peers, client credentials).
 */

/** Rows of the project's scene nodes, compose layers, … as sub-selects; each
 *  `?` is bound to the project id. */
const NODES = 'SELECT id FROM scene_nodes WHERE project_id = ?';
const LAYERS = 'SELECT id FROM compose_layers WHERE project_id = ?';
const ACTIONS = 'SELECT id FROM actions WHERE project_id = ?';
const BEHAVIORS = `SELECT b.id FROM behaviors b JOIN scene_nodes n ON n.id = b.node_id WHERE n.project_id = ?`;
const CLIPS = `SELECT id FROM track_clips WHERE owner_node_id IN (${NODES}) OR owner_layer_id IN (${LAYERS})`;

export interface TableSpec {
  table: string;
  /** WHERE clause selecting the project's rows (`?` = project id). */
  where: string;
  /** Column → value written in place of the secret when secrets are left
   *  out. */
  secrets?: Record<string, unknown>;
  /** Columns reset on import (connection state that belongs to the install
   *  that wrote it); with and without secrets. */
  reset?: Record<string, unknown>;
  /** …and further resets when the secrets were left out. */
  resetWithoutSecrets?: Record<string, unknown>;
  /** Mesh document type bound to the table (mirrored after an import). */
  rtype?: string;
}

/** In insert order (foreign keys are deferred during an import anyway). */
export const TABLES: TableSpec[] = [
  // An imported project arrives switched off (decided by the user,
  // 2026-12-14): a copy next to its original must not start the same
  // receivers.
  {
    table: 'projects',
    where: 'id = ?',
    reset: { owner_peer_id: null, active: 0 },
    rtype: 'project',
  },
  { table: 'asset_files', where: 'project_id = ?', rtype: 'asset_file' },
  { table: 'themes', where: 'project_id = ?', rtype: 'theme' },
  { table: 'looks', where: 'project_id = ?', rtype: 'look' },
  { table: 'look_settings', where: 'project_id = ?', rtype: 'look_settings' },
  { table: 'scene_nodes', where: 'project_id = ?', rtype: 'scene_node' },
  {
    table: 'behaviors',
    where: `node_id IN (${NODES})`,
    rtype: 'behavior',
  },
  {
    table: 'camera_effects',
    where: `node_id IN (${NODES})`,
    rtype: 'camera_effect',
  },
  { table: 'triggers', where: `node_id IN (${NODES})` },
  {
    table: 'animation_clips',
    where: `source_node_id IN (${NODES})`,
    rtype: 'animation_clip',
  },
  {
    table: 'compose_layers',
    where: 'project_id = ?',
    rtype: 'compose_layer',
  },
  { table: 'track_clips', where: `id IN (${CLIPS})`, rtype: 'track_clip' },
  { table: 'track_clip_lanes', where: `clip_id IN (${CLIPS})` },
  {
    table: 'track_clip_keyframes',
    where: `lane_id IN (SELECT id FROM track_clip_lanes WHERE clip_id IN (${CLIPS}))`,
  },
  { table: 'track_clip_events', where: `clip_id IN (${CLIPS})` },
  { table: 'actions', where: 'project_id = ?', rtype: 'action' },
  {
    table: 'logic',
    where: `(owner_kind = 'project' AND owner_id = ?)
      OR (owner_kind = 'scene_node' AND owner_id IN (${NODES}))
      OR (owner_kind = 'compose_layer' AND owner_id IN (${LAYERS}))
      OR (owner_kind = 'action' AND owner_id IN (${ACTIONS}))
      OR (owner_kind = 'behavior' AND owner_id IN (${BEHAVIORS}))`,
    rtype: 'logic',
  },
  { table: 'presets', where: 'project_id = ?' },
  {
    table: 'emotion_profiles',
    where: 'project_id = ?',
    rtype: 'emotion_profile',
  },
  { table: 'variables', where: 'project_id = ?', rtype: 'variable' },
  { table: 'audio_settings', where: 'project_id = ?', rtype: 'audio_settings' },
  { table: 'video_settings', where: 'project_id = ?', rtype: 'video_settings' },
  {
    table: 'obs_connections',
    where: 'project_id = ?',
    secrets: { password: '' },
    reset: {
      status: 'disconnected',
      status_reason: null,
      status_message: null,
    },
  },
  {
    table: 'overlive_app_credentials',
    where: 'project_id = ?',
    secrets: { client_secret: '' },
  },
  {
    table: 'overlive_accounts',
    where: 'project_id = ?',
    secrets: { credentials: '{}' },
    reset: {
      status: 'disconnected',
      status_reason: null,
      status_message: null,
    },
    resetWithoutSecrets: { status: 'needs_reauth' },
  },
  {
    table: 'plugin_accounts',
    where: 'project_id = ?',
    secrets: { credentials: '{}' },
    rtype: 'plugin_account',
  },
  {
    table: 'plugin_apps',
    where: 'project_id = ?',
    secrets: { secrets: '{}' },
    rtype: 'plugin_app',
  },
];

/** How many `?` a WHERE clause binds. */
export function paramCount(where: string): number {
  return where.split('?').length - 1;
}
