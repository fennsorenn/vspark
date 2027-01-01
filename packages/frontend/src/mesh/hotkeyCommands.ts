/**
 * Hotkey commands: `hotkey_command` requests to this tab's server, which acts on its global keyboard hook (backend
 * mesh/hotkeyCommands.ts). Mesh principle 7 — no REST.
 */
import { requestCommand } from './commands';

/** Ask our server to install the keyboard hook again after it failed.
 *  Resolves to the hook's state afterwards, or null when it got no answer. */
export async function retryHotkeyHook(): Promise<string | null> {
  const out = await requestCommand<{ state?: unknown }>(
    'hotkey_command',
    { action: 'retry' },
    15_000
  );
  if ('error' in out) return null;
  return typeof out.reply.state === 'string' ? out.reply.state : null;
}
