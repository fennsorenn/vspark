/** Keyboard helpers shared by the list and canvas key handlers. */

/** True when the key event comes from a field the user types into (input,
 *  textarea, select, contenteditable): list shortcuts leave those alone. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.isContentEditable) return true;
  return !!el.closest('input, textarea, select');
}

/** Delete or Backspace (the Mac delete key), outside text fields. Every list
 *  that deletes its selection from the keyboard accepts both. */
export function isDeleteKey(e: {
  key: string;
  target: EventTarget | null;
}): boolean {
  return (
    (e.key === 'Delete' || e.key === 'Backspace') && !isTypingTarget(e.target)
  );
}
