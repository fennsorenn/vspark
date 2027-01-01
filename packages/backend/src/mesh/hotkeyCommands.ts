/**
 * `hotkey_command` requests (./commands.ts) that our tabs send and this
 * server answers — `{ action: 'retry' }` tries to install the global keyboard
 * hook again after it failed (hotkeys/manager.ts). Mesh principle 7: no REST.
 * Nothing here is granted to remote peers.
 */
import type { MeshPeer } from '@fennsorenn/mesh';
import { errorText, serveCommands } from './commands.js';

export interface HotkeyCommandReply {
  ok: boolean;
  /** The hook's state after the command. */
  state?: string;
  error?: string;
}

let _handler: ((action: string) => Promise<HotkeyCommandReply>) | null = null;

export function initMeshHotkeyCommands(peer: MeshPeer): void {
  serveCommands<{ action?: unknown }, HotkeyCommandReply>(
    peer,
    'hotkey_command',
    (cmd) =>
      _handler && typeof cmd?.action === 'string'
        ? _handler(cmd.action)
        : { ok: false, error: 'not_ready' },
    (e) => ({ ok: false, error: errorText(e) })
  );
}

export function resetMeshHotkeyCommands(): void {
  _handler = null;
}

/** Who answers commands (set at boot, once the hotkey manager exists). */
export function setHotkeyCommandHandler(
  fn: ((action: string) => Promise<HotkeyCommandReply>) | null
): void {
  _handler = fn;
}
