/** A project's video output settings (Settings → Video), stored by this
 *  server (`@stored`, mesh/stored.ts); the video output manager routes from
 *  them (./manager.ts). */
import { VideoSettingsModel } from '@vspark/shared/models';
import { clampOffAirFps, videoSettingsId } from '@vspark/shared/videoOutput';
import {
  type Dto,
  homeHere,
  rowExists,
  stored,
  TAB_AUTHORED,
} from '../mesh/stored.js';

/** Video settings as any writer may put them: of a known project, under its
 *  derived id, with the off-air rate clamped to 0…MAX_OFF_AIR_FPS. */
export function guardVideoSettings(d: Dto): Dto {
  if (typeof d.projectId !== 'string' || !rowExists('projects', d.projectId))
    throw new Error('Unknown project.');
  if (d.id !== videoSettingsId(d.projectId))
    throw new Error('Video settings id does not match its project.');
  const offAirThrottle = d.offAirThrottle === true;
  const offAirFps = clampOffAirFps(d.offAirFps);
  return offAirThrottle === d.offAirThrottle && offAirFps === d.offAirFps
    ? d
    : { ...d, offAirThrottle, offAirFps };
}

/** Edited by tabs. */
@stored({ table: 'video_settings', clients: TAB_AUTHORED })
export class StoredVideoSettings extends VideoSettingsModel {
  static check(data: unknown): Dto {
    return guardVideoSettings(data as Dto);
  }

  static persists(d: Dto): boolean {
    return homeHere('video_settings', d.id);
  }
}
