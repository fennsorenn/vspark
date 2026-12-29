/** Plugin provider accounts and app credentials, stored by this server
 *  (`@stored`, mesh/stored.ts). */
import { isClientParticipant, type ValidateContext } from '@fennsorenn/mesh';
import { PluginAccountModel, PluginAppModel } from '@vspark/shared/models';
import { type Dto, homeHere, stored, TAB_AUTHORED } from '../../mesh/stored.js';
import { guardPluginAccount, guardPluginApp } from './guards.js';
import { appFieldsOf, pluginAccountLifecycle } from './store.js';

/** A plugin provider's account (plugin-system phase 3). Created by the
 *  server when an OAuth flow completes; tabs rename it, make it the default
 *  or delete it. Tokens are a server-only column (not in the doc). */
@stored({
  table: 'plugin_accounts',
  clients: { read: true, update: true, delete: true },
})
export class StoredPluginAccount extends PluginAccountModel {
  static check(
    data: unknown,
    { origin, prev, decides }: ValidateContext<Dto>
  ): Dto {
    return guardPluginAccount(
      data as Dto,
      prev as Dto | undefined,
      decides && isClientParticipant(origin)
    );
  }

  static onSaved(d: Dto): void {
    pluginAccountLifecycle.onSaved(d);
  }

  static onRemoving(id: string): void {
    pluginAccountLifecycle.onRemoving(id);
  }

  static persists(d: Dto): boolean {
    return homeHere('plugin_account', d.id);
  }
}

/** A provider's app credentials in a project (e.g. a client id). */
@stored({ table: 'plugin_apps', clients: TAB_AUTHORED })
export class StoredPluginApp extends PluginAppModel {
  static check(
    data: unknown,
    { origin, prev, decides }: ValidateContext<Dto>
  ): Dto {
    const d = data as Dto;
    return guardPluginApp(
      d,
      appFieldsOf(String(d.provider ?? '')),
      prev as Dto | undefined,
      decides && isClientParticipant(origin)
    );
  }

  static persists(d: Dto): boolean {
    return homeHere('plugin_app', d.id);
  }
}
