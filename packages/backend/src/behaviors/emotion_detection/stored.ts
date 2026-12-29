/** Calibration profiles of the Emotion Detection behavior, stored by this
 *  server (`@stored`, mesh/stored.ts). */
import { EmotionProfileModel } from '@vspark/shared/models';
import { normalizeEmotionProfileDoc } from '@vspark/shared/emotionDetection';
import { type Dto, homeHere, stored, TAB_AUTHORED } from '../../mesh/stored.js';

/** An emotion profile as any writer may put it: of a project, with captures in
 *  their stored form (well-formed frames only, thinned and rounded, one capture
 *  per state). A document already in that form is returned as it is. */
export function guardEmotionProfile(d: Dto): Dto {
  const n = normalizeEmotionProfileDoc(d);
  const same =
    d.name === n.name &&
    d.source === n.source &&
    JSON.stringify(d.captures) === JSON.stringify(n.captures);
  return same
    ? d
    : { ...d, name: n.name, source: n.source, captures: n.captures };
}

/** Tabs create, rename and delete them; the captures are written by the
 *  server (the behavior manager records them from the tracker's raw ARKit
 *  shapes), and a tab's write is brought into the stored form like the
 *  server's. */
@stored({ table: 'emotion_profiles', clients: TAB_AUTHORED })
export class StoredEmotionProfile extends EmotionProfileModel {
  static check(data: unknown): Dto {
    return guardEmotionProfile(data as Dto);
  }

  static persists(d: Dto): boolean {
    return homeHere('emotion_profile', d.id);
  }
}
