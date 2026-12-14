/**
 * The global keyboard hook (uiohook-napi, in-process): started while a
 * system_hotkey node exists, its state published for the editor, key codes
 * mapped to the names shortcuts are stored under, and a failed start retried
 * on request.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';
import {
  HotkeyManager,
  type UiohookModule,
  type UiohookKeyEvent,
} from '../src/hotkeys/manager.js';
import { buildKeyNames } from '../src/hotkeys/keymap.js';
import { logicManager } from '../src/logic/manager.js';

const KEYS = {
  A: 30,
  F8: 66,
  Numpad1: 79,
  NumpadEnd: 61007,
  ArrowUp: 57416,
  Enter: 28,
  Ctrl: 29,
};

class FakeHook extends EventEmitter {
  started = 0;
  stopped = 0;
  failWith: Error | null = null;
  start() {
    if (this.failWith) throw this.failWith;
    this.started++;
  }
  stop() {
    this.stopped++;
  }
  press(keycode: number, mods: Partial<UiohookKeyEvent> = {}) {
    const e = {
      keycode,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      ...mods,
    };
    this.emit('keydown', e);
  }
  release(keycode: number) {
    this.emit('keyup', {
      keycode,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    });
  }
}

let hook: FakeHook;
let hotkeyNodes: boolean;
const mod = (): UiohookModule => ({ uIOhook: hook, UiohookKey: KEYS });

beforeEach(() => {
  hook = new FakeHook();
  hotkeyNodes = true;
  vi.spyOn(logicManager, 'iterateNodes').mockImplementation(function* () {
    if (hotkeyNodes)
      yield { graphId: 'g', node: { id: 'n', kind: 'system_hotkey' } } as never;
  });
});

describe('HotkeyManager', () => {
  it('stays idle without a hotkey node', async () => {
    hotkeyNodes = false;
    const m = new HotkeyManager(async () => mod());
    await m.sync();
    expect(hook.started).toBe(0);
    expect(m.status.state).toBe('idle');
  });

  it('starts the hook for a hotkey node and stops it when none remain', async () => {
    const m = new HotkeyManager(async () => mod(), { platform: 'win32' });
    await m.sync();
    expect(hook.started).toBe(1);
    expect(m.status).toEqual({ state: 'running' });
    hotkeyNodes = false;
    await m.sync();
    expect(hook.stopped).toBe(1);
    expect(m.status.state).toBe('idle');
  });

  it('dispatches a press once, under the stored key name, with modifiers', async () => {
    const m = new HotkeyManager(async () => mod());
    const dispatch = vi.spyOn(m, 'dispatch').mockImplementation(() => {});
    await m.sync();
    hook.press(KEYS.F8, { ctrlKey: true });
    hook.press(KEYS.F8, { ctrlKey: true }); // auto-repeat
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({
      key: 'F8',
      ctrl: true,
      shift: false,
      alt: false,
      meta: false,
    });
    hook.release(KEYS.F8);
    hook.press(KEYS.F8);
    expect(dispatch).toHaveBeenCalledTimes(2);
    hook.press(KEYS.Ctrl); // a modifier alone is no shortcut
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('reports a failed start with its reason, and retries on request', async () => {
    hook.failWith = new Error('hook blocked');
    const m = new HotkeyManager(async () => mod());
    await m.sync();
    expect(m.status).toEqual({ state: 'failed', message: 'hook blocked' });
    await m.sync(); // no retry loop on its own
    expect(m.status.state).toBe('failed');
    hook.failWith = null;
    await m.retry();
    expect(m.status.state).toBe('running');
  });

  it('reports a missing addon as failed', async () => {
    const m = new HotkeyManager(async () => {
      throw new Error("Cannot find module 'uiohook-napi'");
    });
    await m.sync();
    expect(m.status.state).toBe('failed');
    expect(m.status.message).toContain('uiohook-napi');
  });

  it('warns that Wayland only sees X11 windows', async () => {
    const m = new HotkeyManager(async () => mod(), {
      platform: 'linux',
      sessionType: 'wayland',
    });
    await m.sync();
    expect(m.status).toEqual({ state: 'running', warning: 'wayland' });
  });
});

describe('buildKeyNames', () => {
  it('maps codes to the names the shortcut recorder stores', () => {
    const names = buildKeyNames(KEYS);
    expect(names.get(KEYS.A)).toBe('A');
    expect(names.get(KEYS.F8)).toBe('F8');
    expect(names.get(KEYS.Numpad1)).toBe('NUMPAD 1');
    expect(names.get(KEYS.NumpadEnd)).toBe('NUMPAD 1');
    expect(names.get(KEYS.ArrowUp)).toBe('UP ARROW');
    expect(names.get(KEYS.Enter)).toBe('RETURN');
    expect(names.has(KEYS.Ctrl)).toBe(false);
  });

  it('names every key the recorder can produce from the real table', async () => {
    const { UiohookKey } =
      (await import('uiohook-napi')) as unknown as UiohookModule;
    const names = new Set(buildKeyNames(UiohookKey).values());
    for (const n of [
      'SPACE',
      'RETURN',
      'NUMPAD RETURN',
      'ESCAPE',
      'BACKSPACE',
      'TAB',
      'DELETE',
      'INS',
      'PRINT SCREEN',
      'UP ARROW',
      'DOWN ARROW',
      'LEFT ARROW',
      'RIGHT ARROW',
      'HOME',
      'END',
      'PAGE UP',
      'PAGE DOWN',
      'MINUS',
      'EQUALS',
      'SQUARE BRACKET OPEN',
      'SQUARE BRACKET CLOSE',
      'SEMICOLON',
      'QUOTE',
      'BACKSLASH',
      'COMMA',
      'DOT',
      'FORWARD SLASH',
      'BACKTICK',
      'NUMPAD DIVIDE',
      'NUMPAD MULTIPLY',
      'NUMPAD MINUS',
      'NUMPAD PLUS',
      'NUMPAD DOT',
      'F1',
      'F24',
      'Z',
      '0',
      'NUMPAD 9',
    ])
      expect(names.has(n), n).toBe(true);
  });
});
