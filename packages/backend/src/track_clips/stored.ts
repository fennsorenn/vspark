/** The clip document types this server stores: track clips and their
 *  transport state (`@stored`, mesh/stored.ts). */
import { ClipPlaybackModel, TrackClipModel } from '@vspark/shared/models';
import { type Dto, parentHasRow, stored } from '../mesh/stored.js';

@stored({ table: 'track_clips' })
export class StoredTrackClip extends TrackClipModel {
  static persists(d: Dto): boolean {
    return parentHasRow(d);
  }
}

/** startEpoch is a declared clock field,
 *  translated onto our clock by the mesh. */
@stored({ table: 'clip_playback' })
export class StoredClipPlayback extends ClipPlaybackModel {
  static persists(d: Dto): boolean {
    return parentHasRow(d);
  }
}
