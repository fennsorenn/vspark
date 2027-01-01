/**
 * Commands are requests to a mailbox in this server's home (mesh/commands.ts):
 * its tabs may send them, no one else may, and a handler that throws answers.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMeshPeer, makeClientParticipantId } from '@fennsorenn/mesh';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS } from '@vspark/shared/models';
import { makeTestApp } from './helpers/testApp.js';
import { serveCommands } from '../src/mesh/commands.js';
import { getMeshPeer, resetBackendMesh } from '../src/mesh/index.js';
import { command } from './helpers/mesh.js';

/** Another peer on this server, its link up. */
const attach = async (peerId: string) => {
  const server = getMeshPeer()!;
  const lb = createLoopbackPair(server.id, peerId);
  server.addTransport(lb.a);
  const peer = createMeshPeer({
    identity: { peerId },
    models: MODELS,
    transports: [lb.b],
    ackTimeoutMs: 500,
  });
  for (let i = 0; i < 5; i++) {
    await lb.flush();
    await new Promise((r) => setTimeout(r, 0));
  }
  return peer;
};

beforeEach(async () => {
  await makeTestApp({ mesh: true });
});
afterEach(() => resetBackendMesh());

describe('command mailboxes', () => {
  it("answer this server's tabs", async () => {
    const server = getMeshPeer()!;
    const tab = await attach(makeClientParticipantId(server.id, 'tab'));
    // No plugin of that name: the handler's own answer, not the mesh's.
    const out = await command(tab, 'plugin_command', server.id, {
      action: 'uninstall',
      pluginId: 'nope',
    });
    expect(out).toMatchObject({ status: 'replied', data: { ok: false } });
    tab.close();
  });

  it('are closed to other servers and their tabs', async () => {
    const server = getMeshPeer()!;
    for (const id of ['other', makeClientParticipantId('other', 'tab')]) {
      const peer = await attach(id);
      const out = await command(
        peer,
        'plugin_command',
        server.id,
        { action: 'uninstall', pluginId: 'nope' },
        300
      );
      expect(out.status).not.toBe('replied');
      peer.close();
    }
  });

  it('answer with what the handler threw', async () => {
    const peer = createMeshPeer({
      identity: { peerId: 'srv' },
      models: MODELS,
      transports: [],
    });
    serveCommands(
      peer,
      'obs_command',
      () => {
        throw new Error('boom');
      },
      (e) => ({ ok: false, error: (e as Error).message })
    );
    expect(await command(peer, 'obs_command', 'srv', {})).toMatchObject({
      status: 'replied',
      data: { ok: false, error: 'boom' },
    });
    peer.close();
  });
});
