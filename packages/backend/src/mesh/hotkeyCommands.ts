/**
 * `hotkey_command` requests (control channel) that our tabs send and this
 * server answers — `{ action: 'retry' }` tries to install the global keyboard
 * hook again after it failed (hotkeys/manager.ts). Mesh principle 7: no REST.
 * Nothing here is granted to remote peers.
 */
import type { Collection, MeshPeer } from '@fennsorenn/mesh';

export const HOTKEY_COMMAND_RTYPE = 'hotkey_command';

export interface HotkeyCommandReply {
  ok: boolean;
  /** The hook's state after the command. */
  state?: string;
  error?: string;
}

let _commands: Collection<{ id: string } & Record<string, unknown>> | null =
  null;
let _handler: ((action: string) => Promise<HotkeyCommandReply>) | null = null;

export function initMeshHotkeyCommands(peer: MeshPeer): void {
  if (_commands) return;
  _commands = peer.collection(HOTKEY_COMMAND_RTYPE);
  // Our tabs may send commands (a request is a write on the control channel).
  peer.grants.grant({
    id: 'tabs:' + HOTKEY_COMMAND_RTYPE,
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types: [HOTKEY_COMMAND_RTYPE],
    rights: { read: true, create: true, update: true },
  });
  const commands = _commands;
  commands.observe('**', (change) => {
    if (!change.request) return;
    const action = (change.doc as { action?: unknown } | undefined)?.action;
    const run: Promise<HotkeyCommandReply> =
      _handler && typeof action === 'string'
        ? _handler(action)
        : Promise.resolve({ ok: false, error: 'not_ready' });
    void run
      .catch((e: unknown) => ({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      }))
      .then((reply) => commands.reply(change, { id: change.id, ...reply }));
  });
}

export function resetMeshHotkeyCommands(): void {
  _commands = null;
  _handler = null;
}

/** Who answers commands (set at boot, once the hotkey manager exists). */
export function setHotkeyCommandHandler(
  fn: ((action: string) => Promise<HotkeyCommandReply>) | null
): void {
  _handler = fn;
}
