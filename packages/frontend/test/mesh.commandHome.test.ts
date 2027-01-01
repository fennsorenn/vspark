/**
 * Commands go to the mailbox of their type in the server's home, and come back
 * as the handler's answer, or as why there is none.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerCommands, testPeer } from './helpers/mesh';
import { requestCommand } from '../src/mesh/commands';
import { runPluginCommand, sendPluginCommand } from '../src/mesh/pluginCommands';
import { retryHotkeyHook } from '../src/mesh/hotkeyCommands';
import { importProjectFile } from '../src/mesh/projectArchive';

const ok = () => ({ ok: true });

afterEach(() => vi.restoreAllMocks());

describe("commands go to the server's mailboxes", () => {
  it('plugin_command (manage and run)', async () => {
    const sent = answerCommands('plugin_command', ok);
    await sendPluginCommand({ action: 'uninstall', pluginId: 'p' });
    await runPluginCommand({
      pluginId: 'p',
      command: 'c',
      projectId: 'proj',
      values: {},
    });
    expect(sent).toMatchObject([
      { cmd: { action: 'uninstall' } },
      { cmd: { action: 'run', command: 'c' } },
    ]);
    for (const s of sent)
      expect(s).toMatchObject({
        mailbox: 'plugin_command@test-server',
        home: 'test-server',
      });
  });

  it('hotkey_command', async () => {
    const sent = answerCommands('hotkey_command', () => ({ state: 'ready' }));
    expect(await retryHotkeyHook()).toBe('ready');
    expect(sent).toEqual([
      {
        cmd: { action: 'retry' },
        mailbox: 'hotkey_command@test-server',
        home: 'test-server',
      },
    ]);
  });

  it('project_archive import', async () => {
    const sent = answerCommands('project_archive', ok);
    const file = { $blob: 'abc', mime: 'x', size: 1 };
    await importProjectFile(file);
    expect(sent).toMatchObject([
      { cmd: { action: 'import', file }, home: 'test-server' },
    ]);
  });
});

describe('a command that gets no answer', () => {
  const outcome = (out: object) => {
    vi.spyOn(testPeer().mailboxes, 'open').mockReturnValue({
      request: async () => out,
    } as never);
    return requestCommand('obs_command', { action: 'x' }, 10);
  };

  it('says why', async () => {
    expect(await outcome({ status: 'timeout' })).toEqual({ error: 'timeout' });
    expect(await outcome({ status: 'unreachable' })).toEqual({
      error: 'unreachable',
    });
    expect(await outcome({ status: 'error', reason: 'boom' })).toEqual({
      error: 'boom',
    });
  });

  it('just failed, where the user is told', async () => {
    await outcome({ status: 'timeout' });
    expect(
      await importProjectFile({ $blob: 'a', mime: 'x', size: 1 })
    ).toEqual({ ok: false, error: 'failed' });
  });
});
