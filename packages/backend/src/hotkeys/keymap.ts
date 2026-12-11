/**
 * uiohook key codes → the key names `system_hotkey` nodes store.
 *
 * The names are the ones the editor's shortcut recorder writes
 * (frontend `actions/keymap.ts`) — originally `node-global-key-listener`'s
 * `IGlobalKey` names — so shortcuts saved before the switch to uiohook keep
 * matching. Keys are keyed by `UiohookKey` member name so this table reads
 * without the numeric codes; `buildKeyNames` resolves them once.
 */

/** UiohookKey member → stored key name. Modifiers are absent: they are never
 *  the main key of a combo (the event carries them as flags). */
const NAME_FOR: Record<string, string> = {
  Backspace: 'BACKSPACE',
  Tab: 'TAB',
  Enter: 'RETURN',
  CapsLock: 'CAPS LOCK',
  Escape: 'ESCAPE',
  Space: 'SPACE',
  PageUp: 'PAGE UP',
  PageDown: 'PAGE DOWN',
  End: 'END',
  Home: 'HOME',
  ArrowLeft: 'LEFT ARROW',
  ArrowUp: 'UP ARROW',
  ArrowRight: 'RIGHT ARROW',
  ArrowDown: 'DOWN ARROW',
  Insert: 'INS',
  Delete: 'DELETE',
  NumpadMultiply: 'NUMPAD MULTIPLY',
  NumpadAdd: 'NUMPAD PLUS',
  NumpadSubtract: 'NUMPAD MINUS',
  NumpadDecimal: 'NUMPAD DOT',
  NumpadDivide: 'NUMPAD DIVIDE',
  NumpadEnter: 'NUMPAD RETURN',
  // With Num Lock off the numpad sends navigation codes; the browser still
  // reports them as Numpad<n>, which the recorder stores as "NUMPAD <n>".
  NumpadEnd: 'NUMPAD 1',
  NumpadArrowDown: 'NUMPAD 2',
  NumpadPageDown: 'NUMPAD 3',
  NumpadArrowLeft: 'NUMPAD 4',
  NumpadArrowRight: 'NUMPAD 6',
  NumpadHome: 'NUMPAD 7',
  NumpadArrowUp: 'NUMPAD 8',
  NumpadPageUp: 'NUMPAD 9',
  NumpadInsert: 'NUMPAD 0',
  NumpadDelete: 'NUMPAD DOT',
  Semicolon: 'SEMICOLON',
  Equal: 'EQUALS',
  Comma: 'COMMA',
  Minus: 'MINUS',
  Period: 'DOT',
  Slash: 'FORWARD SLASH',
  Backquote: 'BACKTICK',
  BracketLeft: 'SQUARE BRACKET OPEN',
  Backslash: 'BACKSLASH',
  BracketRight: 'SQUARE BRACKET CLOSE',
  Quote: 'QUOTE',
  NumLock: 'NUM LOCK',
  ScrollLock: 'SCROLL LOCK',
  PrintScreen: 'PRINT SCREEN',
};

/** Resolve a `UiohookKey` table (member → code) into code → stored name:
 *  letters, digits and F-keys by rule, the rest from {@link NAME_FOR}. */
export function buildKeyNames(
  uiohookKey: Readonly<Record<string, number>>
): Map<number, string> {
  const out = new Map<number, string>();
  for (const [member, code] of Object.entries(uiohookKey)) {
    let name: string | undefined;
    if (/^[A-Z0-9]$/.test(member)) name = member;
    else if (/^F\d{1,2}$/.test(member)) name = member;
    else if (/^Numpad\d$/.test(member)) name = `NUMPAD ${member.slice(6)}`;
    else name = NAME_FOR[member];
    if (name !== undefined && !out.has(code)) out.set(code, name);
  }
  return out;
}
