/**
 * Transient notices, for outcomes the user has to be told about but must not be
 * interrupted by.
 *
 * This exists because mesh writes could fail silently. A committed write is
 * optimistic — the value is in the store before the authority has agreed to it —
 * and a rejection makes the peer restore the pre-write state. Without a notice
 * that reads as "the field snapped back on its own", which is indistinguishable
 * from a bug. See {@link ../mesh/writeFeedback}.
 *
 * Deliberately NOT a dialog (see {@link ../components/DialogProvider}): a
 * refused write is not a question, and blocking on one would interrupt a gesture
 * the user has already moved on from. Toasts stack, auto-dismiss, and can be
 * dismissed by hand.
 */
import { create } from 'zustand';

import { randomUUID } from '@fennsorenn/mesh';
export type ToastKind = 'error' | 'info';

export interface Toast {
  id: string;
  kind: ToastKind;
  /** Already-translated text. The store holds no i18n keys: a toast can be
   *  raised from a non-component module (the write helpers), where the `t`
   *  binding is not in scope, so callers translate at the raise site. */
  message: string;
  /** Technical text behind a "Details" toggle — the raw reason a server or
   *  loader gave. Kept out of `message` so the headline stays readable. */
  detail?: string;
  /** Stays until dismissed by hand (no timer). */
  sticky?: boolean;
  /** An optional button on the toast (already-translated label); clicking it
   *  runs `run` and dismisses the toast. */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastOptions {
  detail?: string;
  sticky?: boolean;
  action?: ToastAction;
}

/** How long a toast lives. Errors linger: they carry a reason the user may need
 *  to read, and unlike an info notice there is no other trace of them. */
const TTL_MS: Record<ToastKind, number> = { error: 8000, info: 4000 };

/** Cap the stack. A write path that fails in a loop (a subtree delete against a
 *  revoked grant) would otherwise paper the screen with the same message. */
const MAX = 4;

interface ToastState {
  toasts: Toast[];
  /** Raise a notice. Returns its id so a caller can dismiss it early. */
  push: (kind: ToastKind, message: string, opts?: ToastOptions) => string;
  /** Stop a toast's timer, so it stays until dismissed — used once the user
   *  opens its details: a notice must not vanish while it is being read. */
  pin: (id: string) => void;
  dismiss: (id: string) => void;
  clear: () => void;
}

/** Auto-dismiss timers by toast id, so `pin` can cancel one. */
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(id: string): void {
  const h = timers.get(id);
  if (h !== undefined) clearTimeout(h);
  timers.delete(id);
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (kind, message, opts) => {
    // Collapse an identical message already on screen rather than stacking
    // duplicates: one failing gesture often produces several writes, and the
    // user learns nothing from the third copy.
    const dup = get().toasts.find(
      (t) => t.message === message && t.kind === kind
    );
    if (dup) return dup.id;
    const id = randomUUID();
    const toast: Toast = { id, kind, message };
    if (opts?.detail) toast.detail = opts.detail;
    if (opts?.sticky) toast.sticky = true;
    if (opts?.action) toast.action = opts.action;
    set((s) => {
      const next = [...s.toasts, toast];
      for (const old of next.slice(0, -MAX)) clearTimer(old.id);
      return { toasts: next.slice(-MAX) };
    });
    if (!opts?.sticky) {
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
        }, TTL_MS[kind])
      );
    }
    return id;
  },
  pin: (id) => {
    clearTimer(id);
    set((s) => ({
      toasts: s.toasts.map((t) => (t.id === id ? { ...t, sticky: true } : t)),
    }));
  },
  dismiss: (id) => {
    clearTimer(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  clear: () => {
    for (const id of [...timers.keys()]) clearTimer(id);
    set({ toasts: [] });
  },
}));

/** Raise a toast from outside React (the mesh write helpers). */
export const pushToast = (
  kind: ToastKind,
  message: string,
  opts?: ToastOptions
): string => useToastStore.getState().push(kind, message, opts);
