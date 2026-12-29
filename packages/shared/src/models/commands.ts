/** Requests from the editor to its server, on the control channel: OBS,
 *  the global keyboard hook, project archives, theme files, the file and
 *  preset library. */
import { field, model, parent } from '@fennsorenn/mesh';
import { CONTROL, either, homeOf, inProject } from './parents.js';

/** Act on the project's OBS connection (add a compose scene to OBS); under
 *  the project. */
@model('obs_command', { channels: [CONTROL] })
export class ObsCommandModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

/** The editor's Retry for the global keyboard hook; the hook is the
 *  server's, so the request hangs off the server's home. */
@model('hotkey_command', { channels: [CONTROL] })
export class HotkeyCommandModel {
  @field('string') id!: string;
  @parent('home') @field('string') home!: string;
}

/** Project export / import / duplicate requests (the file travels as a mesh
 *  blob). An export, a duplicate or an asset pack import hangs off its
 *  project; importing a project file names no project yet, so it hangs off
 *  the server's home (`home`). */
@model('project_archive', { channels: [CONTROL] })
export class ProjectArchiveModel {
  @field('string') id!: string;
  @field('uuid') projectId!: string;
  @field('uuid') targetProjectId!: string;
  @field('string') home!: string;

  static parent = either(
    inProject('projectId'),
    inProject('targetProjectId'),
    homeOf('home')
  );
}

/** Theme file export / import requests (themes plan phase 6), under the
 *  project. */
@model('theme_file', { channels: [CONTROL] })
export class ThemeFileModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

/** File and preset library requests: copy a file, a preset from a payload
 *  (theme assets plan), under the project. */
@model('library_command', { channels: [CONTROL] })
export class LibraryCommandModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}
