# System Hotkeys

System-wide keyboard shortcuts as a Logic **input** node. Lets a user trigger
graph reactions (play an animation, swap an expression, show an overlay) by
pressing a key combination anywhere on the machine running the backend — even
when vspark is not the focused window.

## Pieces

| Piece | Location |
|-------|----------|
| `system_hotkey` signal node | `packages/backend/src/signal/nodes/system_hotkey.ts` |
| `HotkeyManager` | `packages/backend/src/hotkeys/manager.ts` (singleton `hotkeyManager`) |
| Init + LogicManager hook | `packages/backend/src/index.ts` |
| Key code → name table | `packages/backend/src/hotkeys/keymap.ts` |
| Global keyboard hook dep | `uiohook-napi` (in-process native addon; a regular `dependencies` entry, loaded through a guarded dynamic import and externalized in `bundle.mjs`) |
| Retry command | backend `src/mesh/hotkeyCommands.ts`, frontend `src/mesh/hotkeyCommands.ts`; `hotkey_command` is a mailbox request, see [mesh.md](mesh.md#commands-and-messages-mailboxes) |
| Editor status note | `packages/frontend/src/components/editor/actions/HotkeyStatusNote.tsx` (under the Action Hotkey trigger, `TriggerForms.tsx`) |

**Decided** (user, 2026-12-10): an in-process hook (`uiohook-napi`) instead of
`node-global-key-listener`'s separate `WinKeyServer.exe`, with an in-app error and
Retry. Implemented 2026-12-11 (setup-session workstream F); not yet verified on
Windows with Defender.

## How it works

This is the **overlive event-node pattern** applied to OS keystrokes:

1. The `system_hotkey` node is a source with no upstream edges. Its combo lives
   in config: `key` (String) plus `ctrl` / `shift` / `alt` / `meta` (Bool),
   all editable inline on the node card (value-in ports with config fallback).
   It exposes an `event` (Trigger) output and a `key` (String) value-out.
2. `HotkeyManager` installs a single global OS keyboard hook and, on each
   key-**DOWN**, walks `logicManager.iterateNodes()` for `system_hotkey` nodes,
   reads each node's combo straight off `node.defaultConfig`, and fires the
   `event` port of every node whose combo matches the keystroke + held
   modifiers (via `logicManager.fire`). Per-node matching lives in the manager
   (`nodeMatches`); the node body just records what fired and re-emits.
3. Key names: uiohook reports numeric key codes; `keymap.ts` maps them to the
   names the editor's shortcut recorder stores (originally
   `node-global-key-listener`'s `IGlobalKey` names), so shortcuts saved before
   the switch keep matching.
4. Matching is **exact** on the key name (case-insensitive) and on all four
   modifiers, so `Ctrl+S` does not fire on `Ctrl+Shift+S`. An empty `key`
   config never matches.

### Lifecycle / laziness

The global hook is **not** installed at boot. `LogicManager.onGraphsChanged`
(fired from `start`/`stop`) calls `hotkeyManager.sync()`, which starts the hook
the first time a `system_hotkey` node appears in any running graph and stops it
once none remain. So the keyboard is only observed while the feature is actually
in use. Runtime-added nodes are picked up automatically because dispatch walks
the running graphs live on every keystroke (same as overlive).

OS auto-repeat (repeated DOWN while a key is held) is debounced to **one fire
per physical press** via a held-key set in the manager.

### Status and Retry

The manager publishes its state as the `server_status` doc `hotkeys:main`:
`{ state: 'idle' | 'starting' | 'running' | 'failed', message?, warning?: 'wayland' }`.
`HotkeyStatusNote` reads it and shows why hotkeys don't fire, with a Retry button
that sends a `hotkey_command` mesh request; the backend calls
`hotkeyManager.retry()`, which clears the failed flag and re-runs `sync()`.

### Graceful degradation

The manager loads `uiohook-napi` with a **guarded dynamic `import()`**: if the
package or its prebuild is missing, or the hook can't start (headless/remote
server), the status goes to `failed` with the error message — `system_hotkey`
nodes never fire and nothing else is affected. After a failure `sync()` does not
retry on its own; only `retry()` does.

### Bundling

`uiohook-napi` loads its `.node` prebuild via `node-gyp-build` relative to its
own package dir, so it **cannot** be inlined into the single-file esbuild
bundle. It's marked `external` in `bundle.mjs` and resolved from `node_modules`
at runtime.

**Release zips ship it beside the bundle.** Node resolves the bundle's
`import()` from `bundle.cjs`'s directory, so the release step in
`.github/workflows/release.yml` runs
[`scripts/stageKeyHook.mjs`](../../packages/backend/scripts/stageKeyHook.mjs)
`<releaseDir> <platform>`, which copies `uiohook-napi` (its `dist/`, license and
only that platform's N-API prebuild) plus its one dependency `node-gyp-build`
into `<releaseDir>/node_modules/`, and removes a leftover
`node-global-key-listener` / `sudo-prompt` from earlier releases. (History:
before 2026-11-06 the zip carried no `node_modules`, so hotkeys silently never
fired in packaged releases; until 2026-12-11 the staged package was
`node-global-key-listener` with its per-platform key-server binaries.)

`sharp` (backend picture decoding for colour sets) is staged the same way by
`scripts/stageSharp.mjs`, run right after `stageKeyHook.mjs`; see
[looks.md § Colour sets on the backend](looks.md#colour-sets-on-the-backend-wip).

### Platform support

Windows, macOS, and Linux under **X11 only**. Under Wayland the hook only sees
keys typed into XWayland windows; the manager then reports `running` with
`warning: 'wayland'` (detected from the session type), and the editor note says so.

**Decided (user, 2026-11-06):** X11 only for now; Wayland support is a
**low-priority todo**, see below.

## Security note

Like overlive routing, this assumes a **single trusted local user**: a global
keyboard hook observes every keystroke on the machine while active. This is
acceptable under the same single-user assumption documented in
[ARCHITECTURE.md](../ARCHITECTURE.md) (Future Features → Multi-user usage).

## Extending

- More combo expressivity (key sequences/chords, "any modifier") would extend
  `nodeMatches` + the node config.
- The node currently exposes the fired `key`; richer outputs (modifier flags as
  value-outs) would mirror the payload already delivered in `HotkeyEventPayload`.

## Open work

- **Verify on Windows with Defender** — the `uiohook-napi` switch (workstream F in
  [setup-session-fixes.md](../plans/setup-session-fixes.md)) has not been tested there yet.

- **Wayland support (low priority).** Researched 2026-11-06, not started. Two
  routes, neither a drop-in replacement for the current hook:
  - *Reading `/dev/input/event*` directly (evdev)* — works under Wayland, X11
    and without a desktop, and keeps vspark's model (the backend sees keys and
    matches combos itself), so it would slot into `HotkeyManager` as a second
    backend picked at runtime. Cost: the backend user needs read access to the
    input devices (`input` group or a udev rule) — a one-time setup step for
    users. Candidates: `linux-evdev-wayland-helper` (small, new, maturity
    unknown), the unmaintained `evdev` npm package, or an own reader (evdev
    events are a fixed binary struct).
  - *The XDG GlobalShortcuts portal* — the sanctioned Wayland way (KDE Plasma
    5.27+, GNOME 48+). The app registers *named* shortcuts and the user confirms
    the key binding in a system dialog, which doesn't match vspark's "record any
    combo in our UI" flow; no maintained Node wrapper (would be D-Bus directly);
    reported reliability issues (GNOME 50 app-id registration, KDE portal
    startup race).
  - Inferred, not decided: evdev is the better fit for the existing design.
