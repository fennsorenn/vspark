/**
 * Messages: what should happen once. They are sent to a mailbox and never become
 * documents (mesh 0.4, decision 23).
 *
 * Commands are requests from the editor to its own server: OBS, the global
 * keyboard hook, project archives, theme files, the file and preset library,
 * plugins. Each type has one mailbox, in the home of the server that answers
 * ({@link commandMailboxId}); what a command is about (a project) is in its
 * fields. The classes name only the fields every command of a type has; the
 * payloads are typed in ../types.
 */
import { SCENE_PARENTS } from './scene.js';
import { field, model } from '@fennsorenn/mesh';

/** Act on the project's OBS connection (add a compose scene to OBS). */
@model('obs_command', { message: true, parents: ['home'] })
export class ObsCommandModel {
  @field('string') id!: string;
}

/** The editor's Retry for the global keyboard hook. */
@model('hotkey_command', { message: true, parents: ['home'] })
export class HotkeyCommandModel {
  @field('string') id!: string;
}

/** Export, import or duplicate a project (the file travels as a mesh blob). */
@model('project_archive', { message: true, parents: ['home'] })
export class ProjectArchiveModel {
  @field('string') id!: string;
}

/** Export or import a theme file (themes plan phase 6). */
@model('theme_file', { message: true, parents: ['home'] })
export class ThemeFileModel {
  @field('string') id!: string;
}

/** Copy a file, make a preset from a payload (theme assets plan). */
@model('library_command', { message: true, parents: ['home'] })
export class LibraryCommandModel {
  @field('string') id!: string;
}

/** The Plugins window's commands: install, enable, run ... */
@model('plugin_command', { message: true, parents: ['home'] })
export class PluginCommandModel {
  @field('string') id!: string;
}

/** The types above, as the server opens a mailbox for each. */
export const COMMAND_TYPES = [
  'obs_command',
  'hotkey_command',
  'project_archive',
  'theme_file',
  'library_command',
  'plugin_command',
] as const;
export type CommandType = (typeof COMMAND_TYPES)[number];

/** The mailbox for commands of `type` to the server `serverPeerId`. */
export const commandMailboxId = (
  type: CommandType,
  serverPeerId: string
): string => `${type}@${serverPeerId}`;

/** A one-shot sound. A project's cues go to the mailbox under the project
 *  (`soundCueId(projectId)`); copies for the peers that mount a shared scene, to
 *  one under that scene (`soundCueId(sceneId)`). The type is not among those of
 *  a scene's grant (SCENE_TREE_TYPES): a collab link whose sound switch is on
 *  has a grant of its own for it. */
@model('sound_cue', { message: true, parents: ['project', ...SCENE_PARENTS] })
export class SoundCueModel {
  @field('string') id!: string;
}
