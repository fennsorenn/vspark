/** The media playback document type this server stores (`@stored`,
 *  mesh/stored.ts). */
import { MediaPlaybackModel } from '@vspark/shared/models';
import {
  type Dto,
  rowExists,
  stored,
  TAB_READ_DELETE,
} from '../mesh/stored.js';

/** A video/audio entity's shared playback state, written by the server
 *  (media_control/manager.ts commands, track_clips/mediaEvents.ts clip
 *  event lanes, media_control/autoplay.ts autoplay). Kept only for entities
 *  we store: a spawned instance's playback lives in memory. */
@stored({ table: 'media_playback', clients: TAB_READ_DELETE })
export class StoredMediaPlayback extends MediaPlaybackModel {
  static persists(d: Dto): boolean {
    return d.targetKind === 'compose_layer'
      ? rowExists('compose_layers', d.targetId)
      : rowExists('scene_nodes', d.targetId);
  }
}
