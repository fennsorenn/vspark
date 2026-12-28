import { useEffect, useRef, type RefObject } from 'react';

/**
 * Overlays that currently listen for Escape, oldest first. Escape goes to
 * the last entry that takes it, so Escape closes one layer at a time: a
 * confirm opened inside Settings closes the confirm and leaves Settings open.
 *
 * An entry with a `scope` (a floating window that stays open for long, see
 * `FloatingWindow`) takes Escape only while focus is inside that element,
 * and is skipped otherwise.
 */
interface Entry {
  current: () => void;
  scope?: RefObject<HTMLElement | null>;
}
const stack: Entry[] = [];

function inScope(entry: Entry, target: EventTarget | null): boolean {
  const el = entry.scope?.current;
  return !!el && target instanceof Node && el.contains(target);
}

function onKeyDown(e: KeyboardEvent): void {
  // A focused control that handled Escape itself (reverting a draft, closing
  // its own popup) marks the event; the overlay below stays open.
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i]!;
    if (entry.scope && !inScope(entry, e.target)) continue;
    e.preventDefault();
    entry.current();
    return;
  }
}

/**
 * Calls `handler` when Escape is pressed while this overlay is the topmost
 * one using the hook. Used to make modal/overlay surfaces dismissable with
 * Esc, matching the common expectation that Escape closes the top-most dialog.
 *
 * The overlay joins the stack when it mounts (or when `enabled` turns true)
 * and leaves it on unmount. Pass `enabled: false` to detach it (a closed
 * window that stays mounted, or a busy step that must not be cancelled);
 * enabling it again puts it back on top.
 *
 * With `scope`, the overlay takes Escape only while focus is inside the
 * scope element, and it does not count for {@link overlayOpen}: a window
 * that stays open beside the work doesn't switch off the view's own keys.
 *
 * Effects run child-first, so overlays that mount in the same commit stack
 * child below parent; open nested overlays one after the other.
 */
export function useEscapeKey(
  handler: () => void,
  enabled = true,
  scope?: RefObject<HTMLElement | null>
): void {
  const ref = useRef(handler);
  ref.current = handler;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const scoped = !!scope;
  useEffect(() => {
    if (!enabled) return;
    const entry: Entry = { current: () => ref.current() };
    if (scoped)
      entry.scope = {
        get current() {
          return scopeRef.current?.current ?? null;
        },
      };
    if (stack.length === 0) window.addEventListener('keydown', onKeyDown);
    stack.push(entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      if (stack.length === 0) window.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled, scoped]);
}

/** True while any overlay using {@link useEscapeKey} without a scope is
 *  open: view-wide key handlers (the compose view's Escape and arrows) leave
 *  the keys to it. */
export function overlayOpen(): boolean {
  return stack.some((e) => !e.scope);
}

/** True when `target` is inside a scoped overlay (a floating window) that
 *  listens for Escape: its keys belong to that window, not to the view. */
export function inEscapeScope(target: EventTarget | null): boolean {
  return stack.some((e) => e.scope && inScope(e, target));
}
