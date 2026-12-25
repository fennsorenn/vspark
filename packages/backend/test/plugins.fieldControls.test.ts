/**
 * Plugin field controls: `ctx.status` (plugin_status documents) and
 * `ctx.commands` (run through `plugin_command` `run` requests), cleared when
 * the plugin is disposed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { MODELS } from '@vspark/shared/models';
import { createMeshPeer } from '@fennsorenn/mesh';
import type { PluginStatusDoc } from '@vspark/shared/types';
import {
  initMeshRuntime,
  meshBlobs,
  resetMeshRuntime,
} from '../src/mesh/runtime.js';
import {
  initMeshPluginCatalog,
  pluginStatusCollection,
  resetMeshPluginCatalog,
} from '../src/mesh/pluginCatalog.js';
import { createContext, type Contributions } from '../src/plugins/context.js';
import { runPluginCommand } from '../src/plugins/fieldControls.js';

const wav = Buffer.from('RIFF....WAVEfmt fake audio');

function setup() {
  resetMeshRuntime();
  resetMeshPluginCatalog();
  const peer = createMeshPeer({
    identity: { peerId: 'test-peer' },
    models: MODELS,
    transports: [],
  });
  initMeshRuntime(peer);
  initMeshPluginCatalog(peer);
  const contributions: Contributions = { disposers: [] };
  const ctx = createContext({
    pluginId: 'demo',
    version: '1.0.0',
    config: {},
    shared: {},
    accounts: {} as never,
    contributions,
  });
  const dispose = async () => {
    for (const d of contributions.disposers) await d();
  };
  return { ctx, dispose };
}

const run = (command: string, values: Record<string, unknown> = {}) =>
  runPluginCommand({
    action: 'run',
    pluginId: 'demo',
    command,
    projectId: 'p1',
    values,
    locale: 'de',
  });

describe('plugin field controls', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });
  afterEach(() => s.dispose());

  it('publishes a status as a plugin_status document, clamped, and removes it', () => {
    s.ctx.status.set('voice:a', { state: 'busy', progress: 1.7, action: 'dl' });
    const col = pluginStatusCollection()!;
    expect(col.get('demo:voice:a')).toEqual<PluginStatusDoc>({
      id: 'demo:voice:a',
      home: 'test-peer',
      pluginId: 'demo',
      statusId: 'voice:a',
      state: 'busy',
      progress: 1,
      action: 'dl',
    });
    s.ctx.status.set('voice:a', undefined);
    expect(col.get('demo:voice:a')).toBeUndefined();
  });

  it('refuses an unknown state or a bad id', () => {
    expect(() => s.ctx.status.set('x', { state: 'done' as never })).toThrow();
    expect(() => s.ctx.status.set('has space', { state: 'ready' })).toThrow();
  });

  it('runs a command with the values and context, and holds returned audio as a blob', async () => {
    const seen: unknown[] = [];
    s.ctx.commands.handle('test', (values, c) => {
      seen.push(values, c);
      return {
        audio: { data: new Uint8Array(wav), mime: 'audio/wav', volume: 2 },
      };
    });
    const reply = await run('test', { voice: 'anna' });
    const hash = createHash('sha256').update(wav).digest('hex');
    expect(seen).toEqual([
      { voice: 'anna' },
      { projectId: 'p1', locale: 'de' },
    ]);
    expect(reply).toEqual({
      ok: true,
      audio: { $blob: hash, mime: 'audio/wav', size: wav.length },
      volume: 1,
    });
    expect(
      Buffer.from((await meshBlobs()!.fetch(hash)).bytes).equals(wav)
    ).toBe(true);
  });

  it('replies with the command error, a thrown message, or unknown_command', async () => {
    s.ctx.commands.handle('nope', () => ({ error: 'error.noVoice' }));
    s.ctx.commands.handle('boom', () => {
      throw new Error('kaputt');
    });
    s.ctx.commands.handle('quiet', () => undefined);
    expect(await run('nope')).toEqual({ ok: false, error: 'error.noVoice' });
    expect(await run('boom')).toEqual({ ok: false, error: 'kaputt' });
    expect(await run('quiet')).toEqual({ ok: true });
    expect(await run('missing')).toEqual({
      ok: false,
      error: 'unknown_command',
    });
  });

  it('refuses a second handler for the same command', () => {
    s.ctx.commands.handle('test', () => undefined);
    expect(() => s.ctx.commands.handle('test', () => undefined)).toThrow();
  });

  it('forgets commands and statuses when the plugin is disposed', async () => {
    s.ctx.commands.handle('test', () => undefined);
    s.ctx.status.set('voice:a', { state: 'ready' });
    await s.dispose();
    expect(pluginStatusCollection()!.get('demo:voice:a')).toBeUndefined();
    expect(await run('test')).toEqual({ ok: false, error: 'unknown_command' });
  });
});
