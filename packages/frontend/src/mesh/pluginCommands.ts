/**
 * Plugin management commands: `plugin_command` requests on the control
 * channel, addressed to this tab's server, answered with `{ ok, error? }`
 * (backend plugins/manager.ts). Mesh principle 7 — no REST.
 */
import type { PluginCommand, PluginCommandReply } from '@vspark/shared/types';
import { collectionOf } from './docs';
import { getMeshHandles } from './peer';

export interface CommandReply {
  ok: boolean;
  /** An error code (see `plugins:error.*`) or a message. */
  error?: string;
}

let seq = 0;

/** Send one command to our server and wait for its answer. Installing can
 *  take a while (download), hence the long timeout. */
export async function sendPluginCommand(cmd: PluginCommand, timeoutMs = 180_000): Promise<CommandReply> {
  const handles = getMeshHandles();
  if (!handles) return { ok: false, error: 'offline' };
  const id = `cmd-${Date.now().toString(36)}-${(seq++).toString(36)}`;
  const out = await collectionOf<{ id: string }>('plugin_command').request(
    id,
    { id, home: handles.serverPeerId, ...cmd },
    { to: handles.serverPeerId, timeoutMs }
  );
  if (out.status === 'replied') {
    const data = out.data as { ok?: boolean; error?: string } | undefined;
    return { ok: data?.ok === true, ...(data?.error ? { error: data.error } : {}) };
  }
  return { ok: false, error: out.status === 'error' ? (out.reason ?? 'error') : out.status };
}

/** Run a plugin's command (a field button, a status circle's action) with
 *  the form's values. Audio it returns plays in this tab only (not the
 *  project's other tabs, and whatever the editor's sound switch says).
 *  Long timeout: a first run may download what the plugin needs. */
export async function runPluginCommand(
  cmd: Omit<Extract<PluginCommand, { action: 'run' }>, 'action'>,
  timeoutMs = 600_000
): Promise<PluginCommandReply> {
  const handles = getMeshHandles();
  if (!handles) return { ok: false, error: 'offline' };
  const id = `run-${Date.now().toString(36)}-${(seq++).toString(36)}`;
  const out = await collectionOf<{ id: string }>('plugin_command').request(
    id,
    { id, home: handles.serverPeerId, action: 'run', ...cmd },
    { to: handles.serverPeerId, timeoutMs }
  );
  if (out.status !== 'replied')
    return { ok: false, error: out.status === 'error' ? (out.reason ?? 'error') : out.status };
  const data = (out.data ?? {}) as PluginCommandReply;
  return {
    ok: data.ok === true,
    ...(data.error ? { error: data.error } : {}),
    ...(data.audio ? { audio: data.audio } : {}),
    ...(typeof data.volume === 'number' ? { volume: data.volume } : {}),
  };
}
