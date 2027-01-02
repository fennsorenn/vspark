/**
 * The editor's Retry for the global keyboard hook travels as a
 * `hotkey_command` request to that type's mailbox in the server's home and is
 * answered by the server's handler.
 */
import { describe, it, expect } from 'vitest';
import { createMeshPeer } from '@fennsorenn/mesh';
import { grantTabs } from '../src/mesh/tabRights.js';
import { createLoopbackPair } from '@fennsorenn/mesh/integration';
import { MODELS } from '@vspark/shared/models';
import {
  initMeshHotkeyCommands,
  resetMeshHotkeyCommands,
  setHotkeyCommandHandler,
} from '../src/mesh/hotkeyCommands.js';
import { command } from './helpers/mesh.js';

describe('hotkey_command over the mesh', () => {
  it("a tab's retry is answered by the server's handler", async () => {
    resetMeshHotkeyCommands();
    const server = createMeshPeer({
      identity: { peerId: 'S' },
      models: MODELS,
      transports: [],
    });
    grantTabs(server);
    initMeshHotkeyCommands(server);
    const seen: string[] = [];
    setHotkeyCommandHandler(async (action) => {
      seen.push(action);
      return { ok: true, state: 'running' };
    });
    const lb = createLoopbackPair('S', 'S#t1');
    server.addTransport(lb.a);
    const tab = createMeshPeer({
      identity: { peerId: 'S#t1' },
      models: MODELS,
      transports: [lb.b],
    });
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await lb.flush();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    await settle();
    const pending = command(tab, 'hotkey_command', 'S', { action: 'retry' });
    await settle();
    expect(await pending).toEqual({
      status: 'replied',
      data: { ok: true, state: 'running' },
    });
    expect(seen).toEqual(['retry']);
    resetMeshHotkeyCommands();
    tab.close();
    server.close();
  });
});
