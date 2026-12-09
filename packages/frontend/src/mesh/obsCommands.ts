/**
 * OBS commands: `obs_command` requests on the control channel, addressed to
 * this tab's server, which acts on the project's OBS connection (backend
 * mesh/obsCommands.ts). Mesh principle 7 — no REST.
 */
import type { ObsCommand, ObsCommandReply } from '@vspark/shared/types';
import { collectionOf } from './docs';
import { getMeshHandles } from './peer';

let seq = 0;

/** Send one command to our server and wait for its answer. */
export async function sendObsCommand(
  cmd: ObsCommand,
  timeoutMs = 20_000
): Promise<ObsCommandReply> {
  const handles = getMeshHandles();
  if (!handles) return { ok: false, error: 'offline' };
  const id = `obs-${Date.now().toString(36)}-${(seq++).toString(36)}`;
  const out = await collectionOf<{ id: string }>('obs_command').request(
    id,
    { id, ...cmd },
    { to: handles.serverPeerId, timeoutMs }
  );
  if (out.status !== 'replied')
    return {
      ok: false,
      error: out.status === 'error' ? (out.reason ?? 'error') : out.status,
    };
  const { id: _id, ...reply } = (out.data ?? {}) as ObsCommandReply & {
    id?: string;
  };
  return { ...reply, ok: reply.ok === true };
}
