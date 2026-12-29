/** Clip document types: track clips, their transport state, and the shared
 *  playback state of video/audio entities. */
import { clockField, field, model } from '@fennsorenn/mesh';
import { type Dto, type ParentRef, scopedTo, stringRef } from './parents.js';

/** A clip belongs to its owning node or compose layer, so a scene-subtree
 *  grant covers it cross-type. */
@model('track_clip')
export class TrackClipModel {
  @field('uuid') id!: string;
  @field('uuid') ownerNodeId!: string | null;
  @field('uuid') ownerLayerId!: string | null;

  static parent(d: Dto): ParentRef {
    return typeof d.ownerNodeId === 'string'
      ? { rtype: 'scene_node', id: d.ownerNodeId }
      : typeof d.ownerLayerId === 'string'
        ? { rtype: 'compose_layer', id: d.ownerLayerId }
        : null;
  }
}

/** Transport state belongs to its clip. Keyed on clipId, not id: the
 *  containment index keys by id across every rtype, so a playback doc sharing
 *  its clip's id would collide with the clip's own entry. */
@model('clip_playback')
export class ClipPlaybackModel {
  @field('uuid') id!: string;
  @field('uuid') clipId!: string;
  @clockField() @field('timestamp') startEpoch!: number;

  static parent = stringRef('track_clip', 'clipId');
}

/** A video/audio entity's shared playback state (@vspark/shared/
 *  mediaPlayback), hanging off the entity; the backend writes it, every
 *  player follows it. startEpoch is on the writer's clock. */
@model('media_playback')
export class MediaPlaybackModel {
  @field('string') id!: string;
  @field('string') targetKind!: string;
  @field('uuid') targetId!: string;
  @clockField() @field('timestamp') startEpoch!: number;

  static parent = scopedTo('targetKind', 'targetId');
}
