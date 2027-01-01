/**
 * OBS commands: `obs_command` requests to this tab's server, which acts on the project's OBS connection (backend
 * mesh/obsCommands.ts). Mesh principle 7 — no REST.
 */
import type { ObsCommand, ObsCommandReply } from '@vspark/shared/types';
import { requestCommand } from './commands';

/** Send one command to our server and wait for its answer. */
export async function sendObsCommand(
  cmd: ObsCommand,
  timeoutMs = 20_000
): Promise<ObsCommandReply> {
  const out = await requestCommand<ObsCommandReply>(
    'obs_command',
    cmd,
    timeoutMs
  );
  if ('error' in out) return { ok: false, error: out.error };
  return { ...out.reply, ok: out.reply.ok === true };
}
