/** The clip document types this server stores: track clips and their
 *  transport state (`@stored`, mesh/stored.ts). */
import { ClipPlaybackModel, TrackClipModel } from '@vspark/shared/models';
import { type Dto, rowExists, stored, TAB_AUTHORED } from '../mesh/stored.js';

@stored({ table: 'track_clips', clients: TAB_AUTHORED })
export class StoredTrackClip extends TrackClipModel {
  static persists(d: Dto): boolean {
    return typeof d.ownerNodeId === 'string'
      ? rowExists('scene_nodes', d.ownerNodeId)
      : typeof d.ownerLayerId === 'string'
        ? rowExists('compose_layers', d.ownerLayerId)
        : false;
  }
}

/** Parented by clipId (shared model); startEpoch is a declared clock field,
 *  translated onto our clock by the mesh. */
@stored({ table: 'clip_playback', clients: TAB_AUTHORED })
export class StoredClipPlayback extends ClipPlaybackModel {
  static persists(d: Dto): boolean {
    return rowExists('track_clips', d.clipId);
  }
}
