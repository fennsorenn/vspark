/**
 * What this server's own tabs may do, in one place (mesh 0.4, decision 12): a
 * tab is a peer its server grants rights on its home, nothing more. A type
 * without rights here is unreachable from tabs; a new type does not compile
 * until it has an entry.
 */
import { HOME_RTYPE, type MeshPeer, SHARE_RTYPE } from '@fennsorenn/mesh';
import { COMMAND_TYPES, type ModelName } from '@vspark/shared/models';

export type TabRights = {
  read?: boolean;
  update?: boolean;
  create?: boolean;
  delete?: boolean;
};

/** Tabs author these (mesh write helpers in frontend/src/mesh/). */
const AUTHORED: TabRights = {
  read: true,
  update: true,
  create: true,
  delete: true,
};
/** Servers write these; tabs display them. */
const READ: TabRights = { read: true };
/** As {@link READ}, and tabs remove them, with the node they belong to. */
const READ_DELETE: TabRights = { read: true, delete: true };
/** Requests to this server's mailbox: sent, never read. */
const SEND: TabRights = { create: true };

type Command = (typeof COMMAND_TYPES)[number];

export const TAB_RIGHTS: Readonly<
  Record<ModelName | typeof SHARE_RTYPE, TabRights | null>
> = {
  ...(Object.fromEntries(COMMAND_TYPES.map((t) => [t, SEND])) as Record<
    Command,
    TabRights
  >),
  project: AUTHORED,
  scene: AUTHORED,
  scene_node: AUTHORED,
  behavior: AUTHORED,
  camera_effect: AUTHORED,
  compose_layer: AUTHORED,
  track_clip: AUTHORED,
  clip_playback: AUTHORED,
  action: AUTHORED,
  logic: AUTHORED,
  graph_activation: AUTHORED,
  variable: AUTHORED,
  emotion_profile: AUTHORED,
  theme: AUTHORED,
  look: AUTHORED,
  audio_settings: AUTHORED,
  video_settings: AUTHORED,
  plugin_app: AUTHORED,
  animation_clip: READ_DELETE,
  scheduled_animation: READ_DELETE,
  media_playback: READ_DELETE,
  asset_file: READ,
  runtime_override: READ,
  data_field: READ,
  sound_cue: READ,
  spawn: READ,
  server_status: READ,
  plugin: READ,
  plugin_name: READ,
  plugin_catalog: READ,
  plugin_status: READ,
  audio_route: READ,
  video_route: READ,
  // What other homes share with this server ("Shared with you").
  share: READ,
  // Made by its plugin's login flow, never by a tab.
  plugin_account: { read: true, update: true, delete: true },
  // A widget's Start / Pause buttons put the timer state, and the nodes
  // holding it react.
  runtime_variable: AUTHORED,
  // Pages decide their own presence, under their own home, and grant this
  // server read on it; the editor lists every page's through this.
  viewer_presence: READ,
  // Only goes between servers; a tab gets those frames over /ws.
  node_stream: null,
};

/** `rucd`-style letters for a set of rights, in that order. */
const letters = (r: TabRights): string =>
  (r.read ? 'r' : '') +
  (r.update ? 'u' : '') +
  (r.create ? 'c' : '') +
  (r.delete ? 'd' : '');

/** Issue them: one grant per distinct set of rights, to this server's own id,
 *  which covers its tabs and no one else. */
export function grantTabs(peer: MeshPeer): void {
  const groups = new Map<string, { rights: TabRights; types: string[] }>();
  for (const [rtype, rights] of Object.entries(TAB_RIGHTS)) {
    if (!rights) continue;
    const key = letters(rights);
    const g = groups.get(key) ?? { rights, types: [] };
    g.types.push(rtype);
    groups.set(key, g);
  }
  for (const [key, { rights, types }] of groups)
    peer.grants.grant({
      id: 'tabs:' + key,
      grantee: peer.id,
      root: { rtype: HOME_RTYPE, id: peer.id },
      types,
      rights,
    });
}
