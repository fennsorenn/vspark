/**
 * Files a node failed to load in the viewport — its model (VRM / glTF) or an
 * animation (FBX) — so the panels can say so instead of showing an empty
 * avatar without a word.
 *
 * Written by the viewport's loaders (Viewport.tsx), read by the Properties
 * panel (under the Model field) and the scene tree (a warning on the row).
 * Runtime-only: a load error describes this tab's attempt, not the document.
 */
import { create } from 'zustand';

/** What kind of file failed. */
export type LoadErrorSlot = 'model' | 'animation';

export interface LoadError {
  /** `notFound`: the server has no such file (HTTP 404); `unreadable`: it
   *  arrived but could not be read as a model/animation. */
  code: 'notFound' | 'unreadable';
  /** The file that failed. */
  url: string;
  /** The loader's own message, for a tooltip. */
  detail: string;
}

interface LoadErrorState {
  /** By node id, then by slot. */
  errors: Record<string, Partial<Record<LoadErrorSlot, LoadError>>>;
  set: (nodeId: string, slot: LoadErrorSlot, error: LoadError | null) => void;
}

export const useLoadErrorStore = create<LoadErrorState>((set) => ({
  errors: {},
  set: (nodeId, slot, error) =>
    set((s) => {
      const cur = s.errors[nodeId];
      if (!error && !cur?.[slot]) return s;
      const next = { ...cur };
      if (error) next[slot] = error;
      else delete next[slot];
      const errors = { ...s.errors };
      if (Object.keys(next).length) errors[nodeId] = next;
      else delete errors[nodeId];
      return { errors };
    }),
}));

/** Turn a three.js loader failure into a `LoadError`. The loaders reject with
 *  an `HttpError` ("… responded with 404 …") for a missing file and with a
 *  parse error for anything else. */
export function toLoadError(url: string, err: unknown): LoadError {
  const detail =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String((err as { type?: string } | null)?.type ?? err);
  return {
    code: /\b404\b/.test(detail) ? 'notFound' : 'unreadable',
    url,
    detail,
  };
}

/** Record (or with `err` null, clear) a node's load failure. */
export function reportLoadError(
  nodeId: string,
  slot: LoadErrorSlot,
  url: string | null,
  err: unknown
): void {
  useLoadErrorStore
    .getState()
    .set(nodeId, slot, err == null || !url ? null : toLoadError(url, err));
}
