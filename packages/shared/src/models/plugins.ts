/** Plugin document types: what a server has loaded, its catalog and
 *  commands, plugin statuses, and provider accounts and apps. */
import { field, model, parent } from '@fennsorenn/mesh';
import { CONTROL, RUNTIME } from './parents.js';

/** Plugins a server has loaded (one document per server × plugin, id
 *  `${serverPeerId}:${pluginId}`), written only by that server. Its own tabs
 *  read all of it (status, locales, help, contributions). It hangs off the
 *  home of the server that loaded it (`server`). */
@model('plugin', { channels: [RUNTIME] })
export class PluginModel {
  @field('string') id!: string;
  @parent('home') @field('string') server!: string;
}

/** A loaded plugin's names only (PluginNameDoc, id `pn:<server>:<pluginId>`),
 *  written by the same server next to its `plugin` document. Peers it shares
 *  content with read only the names (decided: user, 2026-11-27), so they can
 *  say which plugin a node or object they cannot run needs; grants are per
 *  document, so the names are their own type. It hangs off the server's home
 *  directly, not off the plugin document: a peer that holds the name but not
 *  the plugin document can then place it under the home a grant is rooted
 *  at. */
@model('plugin_name', { channels: [RUNTIME] })
export class PluginNameModel {
  @field('string') id!: string;
  @parent('home') @field('string') server!: string;
}

/** A plugin provider's account in a project (no tokens — those never leave
 *  the server). Hangs off the project. */
@model('plugin_account')
export class PluginAccountModel {
  @field('uuid') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

/** A provider's app credentials per project. Hangs off the project. */
@model('plugin_app')
export class PluginAppModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

/** The Plugins window: what registries offer and what is installed
 *  (server-written), and the editor's commands to the server (install,
 *  enable, …) as requests on the control channel. Both concern the server,
 *  not a project, so they hang off its home (`home`: the server's peer id;
 *  a tab sets it on its commands to its own server). */
@model('plugin_catalog', { channels: [RUNTIME] })
export class PluginCatalogModel {
  @field('string') id!: string;
  @parent('home') @field('string') home!: string;
}

@model('plugin_command', { channels: [CONTROL] })
export class PluginCommandModel {
  @field('string') id!: string;
  @parent('home') @field('string') home!: string;
}

/** Statuses plugins publish for their form fields (a voice's download
 *  progress), server-written, shown as circles beside the fields; they hang
 *  off the server's home (`home`). */
@model('plugin_status', { channels: [RUNTIME] })
export class PluginStatusModel {
  @field('string') id!: string;
  @parent('home') @field('string') home!: string;
}
