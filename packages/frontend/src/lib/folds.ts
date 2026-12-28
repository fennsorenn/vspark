/**
 * Remembered open / closed states of collapsible UI ("folds"), in this
 * browser's localStorage.
 *
 * **Decided** (user, 2026-12-26): everything collapsible in the editor
 * remembers whether it is open, per browser (localStorage), not synced.
 *
 * As built (implementation choices): a fold is a key → open flag; a fold
 * keeps only what differs from its default, so a fold put back to its
 * default is forgotten. Sections that appear for every object of a kind are
 * keyed by the section (one memory for all); folds of one item (a tree
 * node, a material slot, a bone) are keyed by its id. Sets of folded ids
 * (`useFoldSet`) are kept per name. Both stores hold at most `MAX_KEYS`
 * entries, oldest dropped first, so ids of deleted items don't pile up.
 */
import { useCallback, useSyncExternalStore } from 'react';

const FOLDS_KEY = 'vspark.folds';
const SETS_KEY = 'vspark.foldSets';
const MAX_KEYS = 2000;

function load<T>(
  key: string,
  check: (v: unknown) => v is T
): Record<string, T> {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, T> = {};
    for (const [k, x] of Object.entries(v)) if (check(x)) out[k] = x;
    return out;
  } catch {
    return {};
  }
}
function save(key: string, value: Record<string, unknown>): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable or full: the fold just isn't remembered */
  }
}
/** Put `k` last (newest) and drop the oldest past the limit. */
function touch<T>(map: Record<string, T>, k: string, v: T): Record<string, T> {
  const next = { ...map };
  delete next[k];
  next[k] = v;
  const keys = Object.keys(next);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_KEYS)))
    delete next[old];
  return next;
}

let folds: Record<string, boolean> | null = null;
let sets: Record<string, string[]> | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const notify = () => listeners.forEach((l) => l());
const foldsNow = () =>
  (folds ??= load(FOLDS_KEY, (v): v is boolean => typeof v === 'boolean'));
const setsNow = () =>
  (sets ??= load(
    SETS_KEY,
    (v): v is string[] =>
      Array.isArray(v) && v.every((x) => typeof x === 'string')
  ));

/** Whether the fold `key` is open (its remembered state, else `dflt`). */
export function foldOpen(key: string, dflt: boolean): boolean {
  return foldsNow()[key] ?? dflt;
}

/** Remember the fold `key` as `open` (forgotten when that is the default). */
export function setFoldOpen(key: string, open: boolean, dflt: boolean): void {
  const cur = foldsNow();
  if (open === dflt) {
    if (!(key in cur)) return;
    const next = { ...cur };
    delete next[key];
    folds = next;
  } else {
    if (cur[key] === open) return;
    folds = touch(cur, key, open);
  }
  save(FOLDS_KEY, folds);
  notify();
}

/** Every remembered fold whose key starts with `prefix`, by the rest of its
 *  key (for state kept elsewhere, e.g. the store, that loads it once). */
export function foldsWithPrefix(prefix: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(foldsNow()))
    if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v;
  return out;
}

type Next = boolean | ((open: boolean) => boolean);

/** `useState` for an open flag, remembered under `key`. `dflt` may depend on
 *  the content (e.g. open when it has values): it applies until the user
 *  toggles the fold away from it. */
export function useFold(
  key: string,
  dflt: boolean
): [boolean, (n: Next) => void] {
  const open = useSyncExternalStore(subscribe, () => foldOpen(key, dflt));
  const set = useCallback(
    (n: Next) => {
      const cur = foldOpen(key, dflt);
      setFoldOpen(key, typeof n === 'function' ? n(cur) : n, dflt);
    },
    [key, dflt]
  );
  return [open, set];
}

/** Many folds under one prefix (e.g. a list of groups): `isOpen(key, dflt)`
 *  reads one, `toggle(key, dflt)` flips it; re-renders on any change. */
export function useFoldMap(prefix: string): {
  isOpen: (key: string, dflt: boolean) => boolean;
  toggle: (key: string, dflt: boolean) => void;
} {
  const all = useSyncExternalStore(subscribe, foldsNow);
  return {
    isOpen: (key, dflt) => all[prefix + key] ?? dflt,
    toggle: (key, dflt) =>
      setFoldOpen(prefix + key, !(foldsNow()[prefix + key] ?? dflt), dflt),
  };
}

const EMPTY: ReadonlySet<string> = new Set();
const setCache = new Map<string, { arr: string[]; set: ReadonlySet<string> }>();
function foldSetNow(name: string): ReadonlySet<string> {
  const arr = setsNow()[name];
  if (!arr) return EMPTY;
  const hit = setCache.get(name);
  if (hit && hit.arr === arr) return hit.set;
  const set = new Set(arr);
  setCache.set(name, { arr, set });
  return set;
}

/** Change the remembered set `name` from outside a component (e.g. unfold
 *  a row's ancestors before renaming it in place). */
export function updateFoldSet(
  name: string,
  f: (s: Set<string>) => Set<string>
): void {
  const next = f(new Set(foldSetNow(name)));
  const cur = setsNow();
  if (next.size === 0) {
    if (!(name in cur)) return;
    const copy = { ...cur };
    delete copy[name];
    sets = copy;
  } else {
    // Newest ids last; a long list keeps its newest MAX_KEYS.
    sets = touch(cur, name, [...next].slice(-MAX_KEYS));
  }
  save(SETS_KEY, sets);
  notify();
}

/** A remembered set of ids (e.g. collapsed tree nodes), named per list and
 *  project. The setter takes an updater like `useState`'s. */
export function useFoldSet(
  name: string
): [ReadonlySet<string>, (f: (s: Set<string>) => Set<string>) => void] {
  const value = useSyncExternalStore(subscribe, () => foldSetNow(name));
  const set = useCallback(
    (f: (s: Set<string>) => Set<string>) => updateFoldSet(name, f),
    [name]
  );
  return [value, set];
}

/** Tests: forget the cached state (after clearing localStorage). */
export function resetFoldsForTests(): void {
  folds = null;
  sets = null;
  setCache.clear();
  notify();
}
