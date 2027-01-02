/** Media playback commands and project sound cues. Re-exported from `types.ts`. */
import type { BlobRefValue } from './blob.js';

// --- Media playback control (video / audio entities) ---

/** Target kinds a media command may address (scene-node entity or compose layer). */
export type MediaTargetKind = 'scene_node' | 'compose_layer';

/** Fire-and-forget media playback actions. Carried over the media-command bus
 *  (graph → frontend) and fired directly by the track-clip event lane. */
export type MediaAction =
  | 'play'
  | 'pause'
  | 'stop'
  | 'restart'
  | 'seek'
  | 'setVolume'
  | 'mute'
  | 'unmute';

export interface MediaCommand {
  action: MediaAction;
  /** Seconds — only for `action: 'seek'`. */
  t?: number;
  /** 0..1 — only for `action: 'setVolume'`. */
  volume?: number;
  /** Only for `play` / `restart`: play this collection video (asset id)
   *  instead of the entity's own, temporarily — the entity's saved settings
   *  are not changed. */
  assetId?: string;
}

/** A one-shot sound for a whole project (a `sound_cue` message): every tab of
 *  the project that may play audio plays the sound once. No entity.
 *
 *  The sound is a collection asset (`assetId`) or generated audio held on the
 *  mesh as a blob (`audio`, e.g. a plugin's text-to-speech output via
 *  `ctx.media.play`). `action: 'stop'` stops the earlier cue named by `cueId`
 *  in every tab still playing it. */
export interface SoundCue {
  /** The message's id. */
  id?: string;
  projectId: string;
  /** Default `play`. */
  action?: 'play' | 'stop';
  /** A collection asset to play. */
  assetId?: string;
  /** Generated audio, fetched over the mesh, used when there is no
   *  `assetId`. */
  audio?: BlobRefValue;
  /** 0..1, default 1. */
  volume?: number;
  /** Fresh per cue. For `stop`: the cue to stop. */
  cueId: string;
}

/** The id of the mailbox for the sound cues of a project (its tabs play them),
 *  or of a shared scene (the servers that mount it pass them on to their
 *  tabs). */
export const soundCueId = (rootId: string): string => `sc:${rootId}`;

/** Payload of the `media_control` WS message (graph → frontend). */
export interface MediaControlMessage {
  targetKind: MediaTargetKind;
  targetId: string;
  command: MediaCommand;
}
