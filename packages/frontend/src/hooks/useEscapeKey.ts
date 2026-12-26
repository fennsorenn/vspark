import { useEffect, useRef } from 'react';

/**
 * Overlays that currently listen for Escape, oldest first. Only the last
 * entry (the most recently opened overlay) is called, so Escape closes one
 * layer at a time: a confirm opened inside Settings closes the confirm and
 * leaves Settings open.
 */
const stack: { current: () => void }[] = [];

function onKeyDown(e: KeyboardEvent): void {
  // A focused control that handled Escape itself (reverting a draft, closing
  // its own popup) marks the event; the overlay below stays open.
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const top = stack[stack.length - 1];
  if (!top) return;
  e.preventDefault();
  top.current();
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
 * Effects run child-first, so overlays that mount in the same commit stack
 * child below parent; open nested overlays one after the other.
 */
export function useEscapeKey(handler: () => void, enabled = true): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const entry = { current: () => ref.current() };
    if (stack.length === 0) window.addEventListener('keydown', onKeyDown);
    stack.push(entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      if (stack.length === 0) window.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled]);
}

/** True while any overlay using {@link useEscapeKey} is open: view-wide key
 *  handlers (the compose view's Escape and arrows) leave the keys to it. */
export function overlayOpen(): boolean {
  return stack.length > 0;
}
