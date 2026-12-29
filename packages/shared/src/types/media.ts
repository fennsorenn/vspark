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

/** A one-shot sound for a whole project (the `sound_cue` mesh document): every
 *  tab of the project that may play audio plays the sound once. No entity.
 *
 *  The sound is a collection asset (`assetId`) or generated audio held on the
 *  mesh as a blob (`audio`, e.g. a plugin's text-to-speech output via
 *  `ctx.media.play`). `action: 'stop'` stops the earlier cue named by `cueId`
 *  in every tab still playing it. */
export interface SoundCue {
  /** `soundCueId(projectId)`: one live slot per project. A collaborator's
   *  copy is `<sceneId>:sound` (see `sceneId`). */
  id: string;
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
  /** Fresh per cue, so the same sound twice is still a change. For `stop`:
   *  the cue to stop. */
  cueId: string;
  /** Set on the copy an author addresses to one peer that mounts this shared
   *  scene (id `<sceneId>:sound`); that peer's server turns it into a cue of
   *  the project it mounted the scene into. Tabs never see it. */
  sceneId?: string;
}

/** The id of a project's sound cue slot. Not the project's own id: the cue
 *  hangs off the project, and the mesh's containment index keys documents by
 *  id across every type. */
export const soundCueId = (projectId: string): string => `sc:${projectId}`;

/** Payload of the `media_control` WS message (graph → frontend). */
export interface MediaControlMessage {
  targetKind: MediaTargetKind;
  targetId: string;
  command: MediaCommand;
}
