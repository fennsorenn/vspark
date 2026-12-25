/**
 * The editor's Retry for the global keyboard hook travels as a
 * `hotkey_command` request on the control channel and is answered by the
 * server's handler. The collection has to be declared in MODELS (and opened
 * by tabs) for the control channel to be allowed.
 */
import { describe, it, expect } from 'vitest';
import { createLoopbackPair, createMeshPeer } from '@fennsorenn/mesh';
import { MODELS, TAB_MODELS } from '@vspark/shared/models';
import {
  initMeshHotkeyCommands,
  resetMeshHotkeyCommands,
  setHotkeyCommandHandler,
} from '../src/mesh/hotkeyCommands.js';

describe('hotkey_command over the mesh', () => {
  it('is a tab model', () => {
    expect(TAB_MODELS).toContain('hotkey_command');
  });

  it("a tab's retry is answered by the server's handler", async () => {
    resetMeshHotkeyCommands();
    const server = createMeshPeer({
      identity: { peerId: 'S' },
      models: MODELS,
      transports: [],
    });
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
    const col = tab.collection<{ id: string }>('hotkey_command');
    const sub = tab.subscribe({ types: ['hotkey_command'] });
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await lb.flush();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    await settle();
    await sub;
    const pending = col.request(
      'h1',
      // `home`: the server the command is for; it hangs off that home, where
      // the server's grant to its tabs is rooted.
      { id: 'h1', home: 'S', action: 'retry' },
      { to: 'S', timeoutMs: 1000 }
    );
    await settle();
    expect(await pending).toEqual({
      status: 'replied',
      data: { id: 'h1', ok: true, state: 'running' },
    });
    expect(seen).toEqual(['retry']);
    resetMeshHotkeyCommands();
    tab.close();
    server.close();
  });
});
