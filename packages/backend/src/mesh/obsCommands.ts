/**
 * `obs_command` requests (./commands.ts) that our tabs send and this server
 * answers by acting on the project's OBS connection — "Add to OBS" in the
 * compose scene settings (obs/add_compose_scene.ts). Mesh principle 7: no REST.
 * Nothing here is granted to remote peers.
 */
import type { MeshPeer } from '@fennsorenn/mesh';
import type { ObsCommand, ObsCommandReply } from '@vspark/shared/types';
import { errorText, serveCommands } from './commands.js';

let _handler: ((cmd: ObsCommand) => Promise<ObsCommandReply>) | null = null;

export function initMeshObsCommands(peer: MeshPeer): void {
  serveCommands<ObsCommand, ObsCommandReply>(
    peer,
    'obs_command',
    (cmd) =>
      _handler && cmd ? _handler(cmd) : { ok: false, error: 'not_ready' },
    (e) => ({ ok: false, error: 'obs_error', message: errorText(e) })
  );
}

export function resetMeshObsCommands(): void {
  _handler = null;
}

/** Who answers commands (set at boot, once the OBS manager exists). */
export function setObsCommandHandler(
  fn: ((cmd: ObsCommand) => Promise<ObsCommandReply>) | null
): void {
  _handler = fn;
}
