/**
 * Project audio and video output (@vspark/shared/audioOutput,
 * @vspark/shared/videoOutput). Audio: each open viewer or audio page says
 * what it is (a presence document), the project's audio settings pick a
 * mode, and the server publishes the route that says which page plays. A
 * presence hangs off the home of the page that wrote it, which its id names
 * (`vp:<page's address>`): the page decides it, and its server holds a cache
 * of the page's home. That cache goes when the link to the page drops (a
 * short-lived home), so the presence goes with the page. Video: the
 * project's video settings, and the server's route saying which pages render
 * slowly. Settings and routes hang off the project.
 */
import { field, model, parent } from '@fennsorenn/mesh';
import { viewerPresenceHome } from '../audioOutput.js';
import { type Dto, HOME, type ParentRef, RUNTIME } from './parents.js';

@model('viewer_presence', { channels: [RUNTIME] })
export class ViewerPresenceModel {
  @field('string') id!: string;

  static parent(d: Dto): ParentRef {
    const home = typeof d.id === 'string' ? viewerPresenceHome(d.id) : null;
    return home ? { rtype: HOME, id: home } : null;
  }
}

@model('audio_settings')
export class AudioSettingsModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

@model('audio_route', { channels: [RUNTIME] })
export class AudioRouteModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

@model('video_settings')
export class VideoSettingsModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

@model('video_route', { channels: [RUNTIME] })
export class VideoRouteModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}
