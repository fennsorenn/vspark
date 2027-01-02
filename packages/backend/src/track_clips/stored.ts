/** The clip document types this server stores: track clips and their
 *  transport state (`@stored`, mesh/stored.ts). */
import { ClipPlaybackModel, TrackClipModel } from '@vspark/shared/models';
import {
  type Dto,
  parentHasRow,
  stored,
  TAB_AUTHORED,
} from '../mesh/stored.js';

@stored({ table: 'track_clips', clients: TAB_AUTHORED })
export class StoredTrackClip extends TrackClipModel {
  static persists(d: Dto): boolean {
    return parentHasRow(d);
  }
}

/** startEpoch is a declared clock field,
 *  translated onto our clock by the mesh. */
@stored({ table: 'clip_playback', clients: TAB_AUTHORED })
export class StoredClipPlayback extends ClipPlaybackModel {
  static persists(d: Dto): boolean {
    return parentHasRow(d);
  }
}
