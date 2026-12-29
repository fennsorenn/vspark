/** OBS events, connection status and the `obs_command` request.
 *  Re-exported from `types.ts`. */

// ── OBS event payloads ───────────────────────────────────────────────────────
// The shapes `ObsWsManager` delivers into the `obs_scene_changed` and
// `obs_output_state` nodes. They predate obs-websocket — the browser-source
// bridge normalised `window.obsstudio` events into exactly this union — and are
// kept verbatim so graphs built against the bridge still match.
// See dev-notes/modules/obs.md.

/** The OBS output whose run-state changed (folded into one event family). */
export type ObsOutputKind = 'streaming' | 'recording' | 'replay' | 'virtualcam';

/** Run-state transition for an OBS output. `saved` only occurs for `replay`. */
export type ObsOutputState =
  | 'starting'
  | 'started'
  | 'stopping'
  | 'stopped'
  | 'paused'
  | 'unpaused'
  | 'saved';

/** A normalised OBS event, as routed into a project's graph nodes. */
export type ObsEvent =
  | {
      type: 'scene_changed';
      /** Active program scene name. */
      name: string;
      width?: number;
      height?: number;
    }
  | {
      type: 'output_state';
      output: ObsOutputKind;
      state: ObsOutputState;
      /** Whether the output is active after this transition. */
      active: boolean;
    };

// ── OBS power tier (obs-websocket connection) ────────────────────────────────
// A per-project, backend-held obs-websocket connection unlocks OBS control the
// browser-source API can't reach (audio volume/mute, replay path, source
// control). Credentials live in the Accounts UI. See
// dev-notes/plans/obs-websocket-tier.md.

/** Connection state, mirroring the overlive account status vocabulary. */
export type ObsConnectionStatus =
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

/**
 * A request on the `obs_command` collection (control channel), from a tab to
 * its own server, which acts on the project's OBS connection.
 *
 * `add_compose_scene` puts a compose scene into OBS: a Browser Source showing
 * its viewer, or — when the scene has `config.obsWindowCapture` — a Window
 * Capture source on its output window. `target` is OBS's current program
 * scene or a new scene called `sceneName`.
 */
export type ObsCommand = {
  action: 'add_compose_scene';
  projectId: string;
  composeSceneId: string;
  target: 'current' | 'new';
  sceneName?: string;
};

/** Why an `obs_command` failed (`obs:addToObs.error.*` in the editor). */
export type ObsCommandError =
  | 'offline'
  | 'not_connected'
  | 'not_found'
  | 'no_scene_name'
  | 'scene_exists'
  | 'source_name_taken'
  | 'window_capture_unsupported'
  | 'obs_error';

/** The reply to an `obs_command` request. */
export interface ObsCommandReply {
  ok: boolean;
  error?: ObsCommandError | string;
  /** OBS's own message, for `obs_error`. */
  message?: string;
  /** The OBS scene the source went into. */
  sceneName?: string;
  /** The OBS source's name. */
  sourceName?: string;
  mode?: 'browser' | 'window';
  /** An existing source of that name was reused (its settings refreshed). */
  reused?: boolean;
  /** The source was already in that scene; nothing was added. */
  alreadyInScene?: boolean;
}
