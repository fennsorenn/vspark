/**
 * Fresh ids for an imported project (user decision 2026-12-13: an import is
 * always a new project, so a file can be imported next to its original).
 *
 * Ids are not all UUIDs, and some are made from others: a behavior is
 * `comp-<n>-<ms>`, its stored graph `breathing:comp-…`, a variable
 * `var:<projectId>::goal`, a plugin app `<projectId>:spotify:spotify`. So the
 * remap does not look at columns: it finds the ATOMIC ids (row ids that
 * contain no other row id) and replaces every occurrence of them anywhere in
 * the dump — in id columns, foreign keys, JSON configs and `/uploads/<id>/…`
 * paths alike. Derived ids then come out derived from the new ids, the way
 * the code that made them would have derived them.
 */
import { randomUUID } from 'node:crypto';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMP_RE = /^comp-\d+-\d+$/;
/** Shorter ids are not distinctive enough to replace inside text. */
const MIN_ID_LENGTH = 8;

export type Rows = Record<string, Record<string, unknown>[]>;

/** Old atomic id → new id. */
export function planRemap(tables: Rows): Map<string, string> {
  const ids = new Set<string>();
  for (const rows of Object.values(tables))
    for (const r of rows)
      if (typeof r.id === 'string' && r.id.length >= MIN_ID_LENGTH)
        ids.add(r.id);
  const sorted = [...ids].sort((a, b) => a.length - b.length);
  const atomic: string[] = [];
  for (const id of sorted)
    if (!atomic.some((a) => id !== a && id.includes(a))) atomic.push(id);
  const map = new Map<string, string>();
  let seq = 0;
  for (const id of atomic)
    map.set(
      id,
      UUID_RE.test(id)
        ? randomUUID()
        : COMP_RE.test(id)
          ? `comp-${++seq}${Math.floor(Math.random() * 1e6)}-${Date.now()}`
          : randomUUID()
    );
  return map;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace every occurrence of the old ids in a string. */
export function remapper(map: Map<string, string>): (s: string) => string {
  if (!map.size) return (s) => s;
  // Longest first, so an id that happens to prefix another loses.
  const re = new RegExp(
    [...map.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRe)
      .join('|'),
    'g'
  );
  return (s) => s.replace(re, (m) => map.get(m) ?? m);
}

/** Every string value of every row, remapped (numbers and nulls stay). */
export function remapRows(tables: Rows, map: Map<string, string>): Rows {
  const f = remapper(map);
  const out: Rows = {};
  for (const [t, rows] of Object.entries(tables))
    out[t] = rows.map((r) => {
      const o: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r))
        o[k] = typeof v === 'string' ? f(v) : v;
      return o;
    });
  return out;
}
