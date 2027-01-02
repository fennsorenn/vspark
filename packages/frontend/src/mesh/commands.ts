/**
 * Commands to this tab's server: requests to a mailbox in the server's home, one
 * per type of command (@vspark/shared/models, commands.ts; backend
 * mesh/commands.ts). Mesh principle 7 — no REST.
 */
import { commandMailboxId, type CommandType } from '@vspark/shared/models';
import { getMeshHandles } from './peer';

/** What came back: the handler's answer, or why there is none (`offline`,
 *  `unreachable`, `timeout`, or what the server threw). */
export type CommandOutcome<R> = { reply: R } | { error: string };

/** Send one command to our server and wait for its answer. */
export async function requestCommand<R extends object>(
  type: CommandType,
  cmd: object,
  timeoutMs: number
): Promise<CommandOutcome<R>> {
  const handles = getMeshHandles();
  if (!handles) return { error: 'offline' };
  const { peer, serverPeerId } = handles;
  const out = await peer.mailboxes
    .open(type, commandMailboxId(type, serverPeerId), { home: serverPeerId })
    .request({ ...cmd }, { timeoutMs });
  if (out.status === 'replied') return { reply: (out.data ?? {}) as R };
  return { error: out.status === 'error' ? out.reason : out.status };
}

/** For messages that only know "offline" and "failed": a command that got no
 *  answer just failed. */
export const failedOr = (error: string): string =>
  error === 'timeout' || error === 'unreachable' ? 'failed' : error;
