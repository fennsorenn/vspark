/**
 * Spawned copies as documents (dev-notes/modules/spawn.md).
 *
 * A `spawn_clip` fire puts ONE `spawn` document on the runtime channel: which
 * entity it copies (`source`), which of that entity's clips runs on the copy
 * (`clip`), what the copy shows differently from its source (`overrides`), and
 * when it started and ends. Nothing else is written: the copy is the source
 * document with the overrides laid over it, under the spawn's id, so it follows
 * every edit to the source while it lives. The clip's transport is the spawn
 * itself — it plays from `startedAt` at speed 1, and loops when the clip does
 * (`loop`; a looping clip with a timeout still has an `endsAt`).
 *
 * These pure helpers are what the backend (lifecycle sweep, clip event lanes)
 * and every tab (renderers, clip evaluator) derive from the document, so all of
 * them agree without anything else crossing the wire.
 */
import { withParent } from '@fennsorenn/mesh';
import type { ClipPlaybackDoc } from './clipPlayback.js';

export const SPAWN_RTYPE = 'spawn';

/** Spawn ids carry this prefix, so any reader can tell a spawned copy's id
 *  from a document's without looking it up. */
export const SPAWN_ID_PREFIX = '__spawn:';

export const isSpawnId = (id: unknown): boolean =>
  typeof id === 'string' && id.startsWith(SPAWN_ID_PREFIX);

export type SpawnKind = 'scene_node' | 'compose_layer';

/** One spawn: a copy of `source` playing `clip`. */
export interface SpawnDoc {
  /** `__spawn:<uuid>` — also the copy's id: runtime overrides, media playback
   *  and the clip's retargeted lanes address the copy by it. */
  id: string;
  kind: SpawnKind;
  /** The scene node or compose layer the copy is made from. */
  source: string;
  /** The track clip (owned by `source`) that runs on the copy. */
  clip: string;
  /** The source's scene (a scene root node, or a compose scene layer): the
   *  spawn's parent, so a collab grant on the scene carries it. A copy of
   *  another home's content (a mounted scene's) hangs off its writer's home
   *  instead (a writer-tree patch, mesh-home-tree.md phase 6), and this field
   *  alone names the source's scene. */
  sceneId: string;
  /** Fields laid over the source document: plain objects merge key by key,
   *  everything else replaces. */
  overrides: Record<string, unknown>;
  /** Wall-clock ms the clip started at (a clock field). */
  startedAt: number;
  /** Wall-clock ms the spawn ends at (a clock field): the earlier of the
   *  clip's end and the spawn's timeout. Null for a looping clip without a
   *  timeout, which runs until the spawn is stopped (see spawn.md). */
  endsAt: number | null;
  /** Whether the clip loops on the copy. Absent in documents from writers
   *  that predate the timeout: there a spawn loops when it has no `endsAt`. */
  loop?: boolean;
  [k: string]: unknown;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `base` with `over` laid on top: plain objects merge recursively, every
 *  other value (arrays included) replaces. */
export function overlay<T>(base: T, over: Record<string, unknown>): T {
  if (!isPlainObject(base)) return over as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over))
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? overlay(out[k], v) : v;
  return out as T;
}

/** The copy a spawn shows: its source with the overrides, under its own id. A
 *  copied node stands at the top of the scene (its overrides hold the source's
 *  world pose); a copied layer stays where its source is. */
export function spawnedCopy<T extends { id: string }>(
  source: T,
  spawn: SpawnDoc
): T {
  const copy = { ...overlay(source, spawn.overrides), id: spawn.id };
  return spawn.kind === 'scene_node'
    ? withParent(copy, { rtype: 'scene', id: spawn.sceneId })
    : copy;
}

/** Whether a spawn has run past its end at `now`. */
export const spawnEnded = (spawn: SpawnDoc, now = Date.now()): boolean =>
  spawn.endsAt != null && now >= spawn.endsAt;

/** Whether the clip loops on the copy: `loop`, or, for a document without
 *  it, whether the spawn has no end. */
export const spawnLoops = (spawn: SpawnDoc): boolean =>
  typeof spawn.loop === 'boolean' ? spawn.loop : spawn.endsAt == null;

/** When a spawn ends: the earlier of the clip's end (none when it loops) and
 *  the timeout (seconds; missing, zero or negative means none). Null when
 *  neither applies. */
export function spawnEndsAt(
  startedAt: number,
  clip: { duration: number; loop: boolean },
  timeoutS?: number | null
): number | null {
  const clipEnd = clip.loop ? null : startedAt + clip.duration * 1000;
  const timeoutEnd =
    typeof timeoutS === 'number' && Number.isFinite(timeoutS) && timeoutS > 0
      ? startedAt + timeoutS * 1000
      : null;
  if (clipEnd === null) return timeoutEnd;
  return timeoutEnd === null ? clipEnd : Math.min(clipEnd, timeoutEnd);
}

/** The spawn's clip transport, in the shape the clip arithmetic reads
 *  (`playheadAt`, the evaluator, the event lanes): playing from `startedAt`,
 *  at speed 1, looping when the clip loops (`spawnLoops`). */
export function spawnPlayback(spawn: SpawnDoc): ClipPlaybackDoc {
  return {
    id: spawn.id,
    state: 'playing',
    startEpoch: spawn.startedAt,
    pausedAtT: null,
    speed: 1,
    loop: spawnLoops(spawn),
  };
}

/** A clip lane or event marker as it runs on the copy: one aimed at the
 *  source is aimed at the spawn instead. Others are left as they are. */
export function retargetToSpawn<
  T extends { targetKind: string; targetId: string },
>(entry: T, spawn: SpawnDoc): T {
  return entry.targetId === spawn.source
    ? { ...entry, targetKind: spawn.kind, targetId: spawn.id }
    : entry;
}

/** `docs` plus the copies of the spawns of `kind` whose source is among
 *  them (and that have not ended at `now`). Each is listed right
 *  after its source, so it is drawn just in front of it; a spawn whose source
 *  is not in `docs` adds nothing. */
export function withSpawnedCopies<T extends { id: string }>(
  docs: T[],
  spawns: readonly SpawnDoc[],
  kind: SpawnKind,
  now = Date.now()
): T[] {
  let byId: Map<string, T> | null = null;
  const copies = new Map<string, T[]>();
  for (const sp of spawns) {
    if (sp.kind !== kind || spawnEnded(sp, now)) continue;
    byId ??= new Map(docs.map((d) => [d.id, d]));
    const src = byId.get(sp.source);
    if (!src) continue;
    const mine = copies.get(src.id);
    if (mine) mine.push(spawnedCopy(src, sp));
    else copies.set(src.id, [spawnedCopy(src, sp)]);
  }
  if (!copies.size) return docs;
  return docs.flatMap((d) => [d, ...(copies.get(d.id) ?? [])]);
}
