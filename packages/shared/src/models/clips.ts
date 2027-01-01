/** Clip document types: track clips, their transport state, and the shared
 *  playback state of video/audio entities. */
import { clockField, field, model } from '@fennsorenn/mesh';

/** A clip belongs to its owning node or compose layer, so a scene-subtree
 *  grant covers it cross-type. */
@model('track_clip', {
  parents: ['scene_node', 'compose_layer'],
  ordered: false,
})
export class TrackClipModel {
  @field('uuid') id!: string;
  @field('uuid') ownerNodeId!: string | null;
  @field('uuid') ownerLayerId!: string | null;
}

/** Transport state belongs to its clip. Its id is not the
 *  clip's: ids are unique across all types. */
@model('clip_playback', { parents: ['track_clip'], ordered: false })
export class ClipPlaybackModel {
  @field('uuid') id!: string;
  @field('uuid') clipId!: string;
  @clockField() @field('timestamp') startEpoch!: number;
}

/** A video/audio entity's shared playback state (@vspark/shared/
 *  mediaPlayback), hanging off the entity; the backend writes it, every
 *  player follows it. startEpoch is on the writer's clock. */
@model('media_playback', {
  parents: ['scene_node', 'compose_layer', 'spawn'],
  ordered: false,
})
export class MediaPlaybackModel {
  @field('string') id!: string;
  @field('string') targetKind!: string;
  @field('uuid') targetId!: string;
  @clockField() @field('timestamp') startEpoch!: number;
}
