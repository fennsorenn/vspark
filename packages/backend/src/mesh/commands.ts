/**
 * Commands from our tabs: requests to a mailbox in this server's home, one per
 * type of command (@vspark/shared/models, commands.ts). The mesh carries what
 * REST routes would elsewhere. Only our own tabs may send them; only this server
 * reads them.
 */
import type { MeshPeer } from '@fennsorenn/mesh';
import { type CommandType, commandMailboxId } from '@vspark/shared/models';

/** Open the mailbox for commands of `type` and answer each with what `run`
 *  returns, or `failed(error)` when it throws. */
export function serveCommands<C, R extends object>(
  peer: MeshPeer,
  type: CommandType,
  run: (cmd: C | undefined) => R | Promise<R>,
  failed: (e: unknown) => R
): void {
  peer.grants.grant({
    id: 'tabs:' + type,
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types: [type],
    rights: { create: true },
  });
  const box = peer.mailboxes.create(type, {
    id: commandMailboxId(type, peer.id),
  });
  box.subscribe(async (mail) => {
    let reply: R;
    try {
      reply = await run(mail.data as C);
    } catch (e) {
      reply = failed(e);
    }
    mail.reply?.(reply);
  });
}

export const errorText = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);
