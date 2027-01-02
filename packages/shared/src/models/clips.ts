/** Clip document types: track clips, their transport state, and the shared
 *  playback state of video/audio entities. */
import { RUNTIME } from './channels.js';
import { SCENE_PARENTS } from './scene.js';
import { clockField, field, model } from '@fennsorenn/mesh';

/** A clip belongs to its owning node or compose layer, so a scene-subtree
 *  grant covers it cross-type. */
@model('track_clip', {
  parents: [...SCENE_PARENTS, 'compose_layer'],
  ordered: false,
})
export class TrackClipModel {
  @field('uuid') id!: string;
}

/** Transport state belongs to its clip. Its id is not the
 *  clip's: ids are unique across all types. */
@model('clip_playback', { parents: ['track_clip'], ordered: false })
export class ClipPlaybackModel {
  @field('uuid') id!: string;
  @clockField() @field('timestamp') startEpoch!: number;
}

/** A video/audio entity's shared playback state (@vspark/shared/
 *  mediaPlayback), hanging off the entity; the backend writes it, every
 *  player follows it. startEpoch is on the writer's clock. That of a spawned
 *  copy is on the runtime channel: it isn't saved, as the copy isn't. */
@model('media_playback', {
  channels: ['committed', RUNTIME],
  parents: [...SCENE_PARENTS, 'compose_layer', 'spawn'],
  ordered: false,
})
export class MediaPlaybackModel {
  @field('string') id!: string;
  @field('string') targetKind!: string;
  @clockField() @field('timestamp') startEpoch!: number;
}
