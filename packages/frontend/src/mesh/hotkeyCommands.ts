/**
 * Hotkey commands: `hotkey_command` requests on the control channel, addressed
 * to this tab's server, which acts on its global keyboard hook (backend
 * mesh/hotkeyCommands.ts). Mesh principle 7 — no REST.
 */
import { collectionOf } from './docs';
import { getMeshHandles } from './peer';

let seq = 0;

/** Ask our server to install the keyboard hook again after it failed.
 *  Resolves to the hook's state afterwards, or null when it got no answer. */
export async function retryHotkeyHook(): Promise<string | null> {
  const handles = getMeshHandles();
  if (!handles) return null;
  const id = `hotkey-${Date.now().toString(36)}-${(seq++).toString(36)}`;
  const out = await collectionOf<{ id: string }>('hotkey_command').request(
    id,
    { id, home: handles.serverPeerId, action: 'retry' },
    { to: handles.serverPeerId, timeoutMs: 15_000 }
  );
  if (out.status !== 'replied') return null;
  const reply = (out.data ?? {}) as { state?: unknown };
  return typeof reply.state === 'string' ? reply.state : null;
}
