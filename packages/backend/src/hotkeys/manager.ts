/**
 * HotkeyManager — installs a single system-wide keyboard hook and routes
 * matching key presses into `system_hotkey` nodes across every running logic
 * graph.
 *
 * Responsibilities:
 *  - Lazily start an OS-level global keyboard hook (`uiohook-napi`, a native
 *    addon running in this process) the first time a `system_hotkey` node
 *    appears in any running graph, and stop it once none remain.
 *  - On each key-DOWN, walk every running graph and fire the `event` port of
 *    any `system_hotkey` node whose key + modifiers match the keystroke. The
 *    combo is resolved like any value input (wired port, else inline config),
 *    so an Action's hotkey reads its shortcut from a `settings` node. Mirrors
 *    OverliveManager.routeEvent — per-node config filters are evaluated here,
 *    the node body just reacts.
 *  - Publish the hook's state as the `hotkeys:main` status document, so the
 *    editor can say why hotkeys don't fire and offer a Retry
 *    (`hotkey_command`, mesh/hotkeyCommands.ts).
 *
 * Decided (user, 2026-12-10): the hook runs in-process. The previous
 * `node-global-key-listener` spawned a separate `WinKeyServer.exe`, which
 * Windows Defender quarantined, so hotkeys silently never fired.
 *
 * The addon is loaded with a guarded dynamic import: if it is unavailable,
 * the platform is unsupported, or the hook can't be installed (e.g. a
 * headless server), the manager reports `failed` and the rest of vspark is
 * unaffected. On Linux it hooks X11; under Wayland it only sees keys typed
 * into X11 (XWayland) windows.
 *
 * Like overlive routing, this assumes a single trusted local user: a global
 * keyboard hook observes every keystroke on the machine while active.
 */
import { mkEvent } from '@vspark/shared/signal';
import { logicManager } from '../logic/manager.js';
import { publishStatus } from '../mesh/status.js';
import type { HotkeyEventPayload } from '../signal/nodes/system_hotkey.js';
import { buildKeyNames } from './keymap.js';

const HOTKEY_KIND = 'system_hotkey';

/** The parts of `uiohook-napi` we use. */
export interface UiohookKeyEvent {
  keycode: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}
export interface UiohookLike {
  on(event: 'keydown' | 'keyup', cb: (e: UiohookKeyEvent) => void): unknown;
  removeAllListeners(event?: string): unknown;
  start(): void;
  stop(): void;
}
export interface UiohookModule {
  uIOhook: UiohookLike;
  UiohookKey: Readonly<Record<string, number>>;
}

/** The hook's state, as published in the `hotkeys:main` status document.
 *  `idle`: no hotkey is set up, so nothing is hooked. */
export type HotkeyHookState = 'idle' | 'starting' | 'running' | 'failed';

export interface HotkeyStatus {
  state: HotkeyHookState;
  /** Why it failed (the error text). */
  message?: string;
  /** Running, but limited: `wayland` — only X11 windows are seen. */
  warning?: 'wayland';
}

const loadUiohook = async (): Promise<UiohookModule> =>
  (await import('uiohook-napi')) as unknown as UiohookModule;

export class HotkeyManager {
  private hook: UiohookLike | null = null;
  private keyNames = new Map<number, string>();
  /** Promise guard so concurrent ensureRunning calls share one startup. */
  private starting: Promise<void> | null = null;
  /** Once we've failed to load/start, don't keep retrying every sync() —
   *  `retry()` clears it. */
  private failed = false;
  /** Key codes currently held — debounces OS auto-repeat to one fire/press. */
  private readonly heldKeys = new Set<number>();
  private _status: HotkeyStatus = { state: 'idle' };

  constructor(
    private readonly load: () => Promise<UiohookModule> = loadUiohook,
    private readonly env: { platform: string; sessionType?: string } = {
      platform: process.platform,
      sessionType: process.env.XDG_SESSION_TYPE,
    }
  ) {}

  get status(): HotkeyStatus {
    return this._status;
  }

  private setStatus(s: HotkeyStatus): void {
    this._status = s;
    publishStatus('hotkeys', 'main', {
      state: s.state,
      message: s.message ?? null,
      warning: s.warning ?? null,
    });
  }

  /**
   * Re-evaluate whether the global hook should be running. Started lazily the
   * first time a `system_hotkey` node exists; stopped once none remain.
   * Wired to LogicManager reconciles so runtime graph edits are picked up.
   */
  sync(): Promise<void> {
    const wanted = this.hasHotkeyNode();
    if (wanted && !this.hook && !this.starting && !this.failed) {
      return this.start();
    }
    if (!wanted && this.hook) this.stop();
    else if (!wanted && !this.hook && this._status.state !== 'idle')
      this.setStatus({ state: 'idle' });
    return this.starting ?? Promise.resolve();
  }

  /** Try again after a failure (the editor's Retry). */
  retry(): Promise<void> {
    this.failed = false;
    return this.sync();
  }

  /** Tear the hook down (server shutdown). */
  close(): void {
    this.stop();
  }

  private hasHotkeyNode(): boolean {
    for (const { node } of logicManager.iterateNodes()) {
      if (node.kind === HOTKEY_KIND) return true;
    }
    return false;
  }

  private start(): Promise<void> {
    if (this.hook) return Promise.resolve();
    if (this.starting) return this.starting;
    this.setStatus({ state: 'starting' });
    this.starting = (async () => {
      try {
        // Optional native addon — kept out of the bundle (see bundle.mjs) and
        // loaded lazily so an absent package / unsupported platform degrades
        // gracefully instead of crashing the server.
        const mod = await this.load();
        const hook = mod.uIOhook;
        this.keyNames = buildKeyNames(mod.UiohookKey);
        hook.on('keydown', (e) => this.onKey(e, true));
        hook.on('keyup', (e) => this.onKey(e, false));
        hook.start();
        this.hook = hook;
        const wayland =
          this.env.platform === 'linux' && this.env.sessionType === 'wayland';
        this.setStatus(
          wayland
            ? { state: 'running', warning: 'wayland' }
            : { state: 'running' }
        );
        console.log('[Hotkeys] Global keyboard hook installed.');
      } catch (err) {
        this.failed = true;
        const message = err instanceof Error ? err.message : String(err);
        this.setStatus({ state: 'failed', message });
        console.warn(
          '[Hotkeys] System-wide hotkeys unavailable — global keyboard hook could not be installed. ' +
            'system_hotkey nodes will not fire. Reason:',
          message
        );
      } finally {
        this.starting = null;
      }
    })();
    return this.starting;
  }

  private stop(): void {
    this.heldKeys.clear();
    if (!this.hook) return;
    try {
      this.hook.stop();
      this.hook.removeAllListeners('keydown');
      this.hook.removeAllListeners('keyup');
    } catch {
      /* best-effort */
    }
    this.hook = null;
    this.setStatus({ state: 'idle' });
    console.log('[Hotkeys] Global keyboard hook removed.');
  }

  private onKey(e: UiohookKeyEvent, down: boolean): void {
    if (!down) {
      this.heldKeys.delete(e.keycode);
      return;
    }
    // OS hooks repeat key-down while a key is held — fire only on the press.
    if (this.heldKeys.has(e.keycode)) return;
    this.heldKeys.add(e.keycode);
    const key = this.keyNames.get(e.keycode);
    if (!key) return; // a modifier alone, or a key no shortcut can name
    this.dispatch({
      key,
      ctrl: e.ctrlKey,
      shift: e.shiftKey,
      alt: e.altKey,
      meta: e.metaKey,
    });
  }

  /** Fire the keystroke into every matching system_hotkey node. Exposed for
   *  tests (the OS hook is not available there). */
  dispatch(payload: HotkeyEventPayload): void {
    for (const { graphId, node } of logicManager.iterateNodes()) {
      if (node.kind !== HOTKEY_KIND) continue;
      if (!nodeMatches(resolveCombo(graphId, node), payload)) continue;
      logicManager.fire(graphId, node.id, 'event', mkEvent(payload));
    }
  }
}

const COMBO_PORTS = ['key', 'ctrl', 'shift', 'alt', 'meta'] as const;

/** A hotkey node's combo as the node would pull it: a wired combo port (e.g.
 *  from a `settings` node reading an Action's shortcut) wins, an unwired one
 *  falls back to the inline config — the engine's ordinary value-input
 *  resolution. Falls back to the descriptor config when the graph is not
 *  running. */
function resolveCombo(
  graphId: string,
  node: { id: string; defaultConfig?: Record<string, unknown> }
): Record<string, unknown> {
  const cfg = { ...((node.defaultConfig ?? {}) as Record<string, unknown>) };
  for (const port of COMBO_PORTS) {
    const v = logicManager.pullInput(graphId, node.id, port);
    if (v !== undefined) cfg[port] = v;
  }
  return cfg;
}

/**
 * Does a hotkey node's config match the keystroke? Exact match on the key name
 * and on each of the four modifiers (so Ctrl+S doesn't fire on Ctrl+Shift+S).
 * An empty `key` config never matches. Exported for unit testing.
 */
export function nodeMatches(
  cfg: Record<string, unknown>,
  payload: HotkeyEventPayload
): boolean {
  const wantKey =
    typeof cfg['key'] === 'string' ? cfg['key'].trim().toUpperCase() : '';
  if (!wantKey || wantKey !== payload.key) return false;
  return (
    Boolean(cfg['ctrl']) === payload.ctrl &&
    Boolean(cfg['shift']) === payload.shift &&
    Boolean(cfg['alt']) === payload.alt &&
    Boolean(cfg['meta']) === payload.meta
  );
}

export const hotkeyManager = new HotkeyManager();
