/**
 * `obs_command` requests (control channel) that our tabs send and this server
 * answers by acting on the project's OBS connection — "Add to OBS" in the
 * compose scene settings (obs/add_compose_scene.ts). Mesh principle 7: no REST.
 * Nothing here is granted to remote peers.
 */
import type { Collection, MeshPeer } from '@fennsorenn/mesh';
import type { ObsCommand, ObsCommandReply } from '@vspark/shared/types';

export const OBS_COMMAND_RTYPE = 'obs_command';

let _commands: Collection<{ id: string } & Record<string, unknown>> | null =
  null;
let _handler: ((cmd: ObsCommand) => Promise<ObsCommandReply>) | null = null;

export function initMeshObsCommands(peer: MeshPeer): void {
  if (_commands) return;
  _commands = peer.collection(OBS_COMMAND_RTYPE);
  // Our tabs may send commands (a request is a write on the control channel).
  peer.grants.grant({
    id: 'tabs:' + OBS_COMMAND_RTYPE,
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types: [OBS_COMMAND_RTYPE],
    rights: { read: true, create: true, update: true },
  });
  const commands = _commands;
  commands.observe('**', (change) => {
    if (!change.request) return;
    const cmd = change.doc as unknown as ObsCommand | undefined;
    const run: Promise<ObsCommandReply> =
      _handler && cmd
        ? _handler(cmd)
        : Promise.resolve({ ok: false, error: 'not_ready' });
    void run
      .catch((e: unknown) => ({
        ok: false,
        error: 'obs_error',
        message: e instanceof Error ? e.message : String(e),
      }))
      .then((reply) => commands.reply(change, { id: change.id, ...reply }));
  });
}

export function resetMeshObsCommands(): void {
  _commands = null;
  _handler = null;
}

/** Who answers commands (set at boot, once the OBS manager exists). */
export function setObsCommandHandler(
  fn: ((cmd: ObsCommand) => Promise<ObsCommandReply>) | null
): void {
  _handler = fn;
}
