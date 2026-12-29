/** A project's audio output settings (Settings → Audio), stored by this
 *  server (`@stored`, mesh/stored.ts); the audio output manager routes from
 *  them (./manager.ts). */
import { AudioSettingsModel } from '@vspark/shared/models';
import {
  AUDIO_MODES,
  audioSettingsId,
  type AudioMode,
} from '@vspark/shared/audioOutput';
import {
  type Dto,
  homeHere,
  rowExists,
  stored,
  TAB_AUTHORED,
} from '../mesh/stored.js';

/** Audio settings as any writer may put them: of an existing project, under
 *  its derived id, with a known mode and a list of scene ids. */
export function guardAudioSettings(d: Dto): Dto {
  if (typeof d.projectId !== 'string' || !rowExists('projects', d.projectId))
    throw new Error('Unknown project.');
  if (d.id !== audioSettingsId(d.projectId))
    throw new Error('Audio settings id does not match its project.');
  if (!AUDIO_MODES.includes(d.mode as AudioMode))
    throw new Error('Unknown audio mode.');
  const scenes = Array.isArray(d.scenes)
    ? d.scenes.filter((x): x is string => typeof x === 'string')
    : [];
  const device =
    typeof d.device === 'string' && d.device !== '' ? d.device : null;
  return scenes.length === (d.scenes as unknown[] | undefined)?.length &&
    device === d.device
    ? d
    : { ...d, scenes, device };
}

/** Edited by tabs. */
@stored({ table: 'audio_settings', clients: TAB_AUTHORED })
export class StoredAudioSettings extends AudioSettingsModel {
  static check(data: unknown): Dto {
    return guardAudioSettings(data as Dto);
  }

  static persists(d: Dto): boolean {
    return homeHere('audio_settings', d.id);
  }
}
