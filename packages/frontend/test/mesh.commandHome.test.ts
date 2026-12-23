/**
 * Command requests name the server's home: plugin_command, hotkey_command and
 * project_archive requests carry `home` (the server peer id), which places
 * them under that home in the mesh tree (models.ts parents).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testPeer } from './helpers/mesh';
import { runPluginCommand, sendPluginCommand } from '../src/mesh/pluginCommands';
import { retryHotkeyHook } from '../src/mesh/hotkeyCommands';
import { importProjectFile } from '../src/mesh/projectArchive';

/** Spy on one collection's `request`, answering every call at once. */
function observe(rtype: string) {
  const col = testPeer().collection(rtype);
  return vi
    .spyOn(col, 'request')
    .mockResolvedValue({ status: 'replied', data: { ok: true } } as never);
}

afterEach(() => vi.restoreAllMocks());

describe('command requests carry the server home', () => {
  it('plugin_command (manage and run)', async () => {
    const spy = observe('plugin_command');
    await sendPluginCommand({ action: 'uninstall', pluginId: 'p' });
    await runPluginCommand({
      pluginId: 'p',
      command: 'c',
      projectId: 'proj',
      values: {},
    });
    expect(spy).toHaveBeenCalledTimes(2);
    for (const [, body, opts] of spy.mock.calls) {
      expect(body).toMatchObject({ home: 'test-server' });
      expect(opts).toMatchObject({ to: 'test-server' });
    }
    expect(spy.mock.calls[1][1]).toMatchObject({ action: 'run' });
  });

  it('hotkey_command', async () => {
    const spy = observe('hotkey_command');
    await retryHotkeyHook();
    expect(spy.mock.calls[0][1]).toMatchObject({
      action: 'retry',
      home: 'test-server',
    });
  });

  it('project_archive import', async () => {
    const spy = observe('project_archive');
    const file = { $blob: 'abc', mime: 'x', size: 1 };
    await importProjectFile(file);
    expect(spy.mock.calls[0][1]).toMatchObject({
      action: 'import',
      file,
      home: 'test-server',
    });
  });
});
