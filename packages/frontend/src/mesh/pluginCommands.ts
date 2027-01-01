/**
 * Plugin management commands: `plugin_command` requests to this
 * tab's server, answered with `{ ok, error? }`
 * (backend plugins/manager.ts). Mesh principle 7 — no REST.
 */
import type { PluginCommand, PluginCommandReply } from '@vspark/shared/types';
import { requestCommand } from './commands';

export interface CommandReply {
  ok: boolean;
  /** An error code (see `plugins:error.*`) or a message. */
  error?: string;
}

/** Send one command to our server and wait for its answer. Installing can
 *  take a while (download), hence the long timeout. */
export async function sendPluginCommand(cmd: PluginCommand, timeoutMs = 180_000): Promise<CommandReply> {
  const out = await requestCommand<CommandReply>('plugin_command', cmd, timeoutMs);
  if ('error' in out) return { ok: false, error: out.error };
  const { ok, error } = out.reply;
  return { ok: ok === true, ...(error ? { error } : {}) };
}

/** Run a plugin's command (a field button, a status circle's action) with
 *  the form's values. Audio it returns plays in this tab only (not the
 *  project's other tabs, and whatever the editor's sound switch says).
 *  Long timeout: a first run may download what the plugin needs. */
export async function runPluginCommand(
  cmd: Omit<Extract<PluginCommand, { action: 'run' }>, 'action'>,
  timeoutMs = 600_000
): Promise<PluginCommandReply> {
  const out = await requestCommand<PluginCommandReply>('plugin_command', { action: 'run', ...cmd }, timeoutMs);
  if ('error' in out) return { ok: false, error: out.error };
  const data = out.reply;
  return {
    ok: data.ok === true,
    ...(data.error ? { error: data.error } : {}),
    ...(data.audio ? { audio: data.audio } : {}),
    ...(typeof data.volume === 'number' ? { volume: data.volume } : {}),
  };
}
