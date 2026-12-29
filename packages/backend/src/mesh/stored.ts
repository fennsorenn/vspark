/**
 * `@stored`: what this server adds to a document type it keeps in SQLite —
 * the table, its own tabs' rights, its server-side checks and the side
 * effects of a committed document. Put on a backend subclass of the type's
 * shared model class (`@vspark/shared/models`), next to the domain code its
 * hooks call; the persistence plumbing in ./index.ts binds every class in the
 * generated list (./stored.autoload.generated.ts, `pnpm autoload`).
 *
 * ```ts
 * @stored({ table: 'audio_settings', clients: TAB_AUTHORED })
 * export class StoredAudioSettings extends AudioSettingsModel {
 *   static check(data: unknown): Dto { return guardAudioSettings(data as Dto); }
 *   static persists(d: Dto): boolean { return homeHere('audio_settings', d.id); }
 * }
 * ```
 *
 * The decorator only records the options; nothing registers on import.
 * Parent, channels and clock fields stay with the shared model (both peers
 * need them); the backend peer is given the shared classes, and `check`
 * runs as the collection's own `validate`, after the shared one.
 *
 * Plan: dev-notes/plans/mesh-0.3-class-models.md.
 */
import {
  type Collection,
  isModelClass,
  type MeshPeer,
  modelOf,
  type ValidateContext,
} from '@fennsorenn/mesh';
import { getDb } from '../db/index.js';

export type Dto = Record<string, unknown>;

export type TabRights = {
  read?: boolean;
  update?: boolean;
  create?: boolean;
  delete?: boolean;
};
/** Tabs author these documents (mesh write helpers in frontend/src/mesh/). */
export const TAB_AUTHORED: TabRights = {
  read: true,
  update: true,
  create: true,
  delete: true,
};
/** Servers write these; tabs display them and remove them only together with
 *  the node they belong to. */
export const TAB_READ_DELETE: TabRights = { read: true, delete: true };

export interface StoredOptions {
  /** The SQLite table the type's rows live in. */
  table: string;
  /** What this server's own tabs may do on the collection. Grants are a
   *  whitelist: tabs get exactly these rights and nothing else. */
  clients: TabRights;
  /** Hand `onSaved` the document as it was persisted before this write (read
   *  back from SQLite ahead of the save; undefined on a create). For side
   *  effects that depend on what changed rather than on the new state
   *  alone. */
  withPrev?: boolean;
  /** The type, for a mesh built-in type (`share`) that has no model class
   *  of vspark's to extend. Otherwise it comes from the model. */
  rtype?: string;
}

/** The statics a stored class may carry. */
export interface StoredClass {
  new (...args: any[]): unknown;
  /** Checks that need this server's data, run after the shared declaration's
   *  on the composed document of every committed write, whatever its shape (a
   *  tab's field edit, a REST patch, a collab peer's upsert). Throw to refuse:
   *  the write is nacked and rolled back on its author. Return a different
   *  document to correct it. `origin` is the participant the write came from
   *  (our own id for local writes); `decides` says whether this server
   *  decides the write (the document's tree is ours), and `store` is where
   *  lookups of other documents go. Side effects go through `afterCommit`,
   *  so a refused write leaves none behind. */
  check?(data: unknown, ctx: ValidateContext<Dto>): Dto;
  /** Runs in the persistence tap right before the row is saved (a throw
   *  nacks the write, like a failing save). For what the save itself needs
   *  in SQLite (a row a foreign key points at), not for side effects: inside
   *  a set it is rolled back with the set. */
  beforeSave?(dto: Dto): void;
  /** Whether a committed doc of this server's home is persisted in the
   *  table. A cached doc (the subtree of a share another home made with us)
   *  never reaches it: the tap stores it in `mesh_cache` instead, so domain
   *  tables hold only our own documents. Some predicates only check that a
   *  row a foreign key points at exists. Without it every committed doc is
   *  persisted. */
  persists?(dto: Dto): boolean;
  /** Side effects of a committed document, whoever authored it (a REST
   *  route, a tab, an undo, a collab peer) — they come from the persistence
   *  tap, never from a route, or a write that bypasses the route would skip
   *  them. `onRemoving` runs in the tap before the row is deleted; `onSaved`
   *  and `onRemoved` run once the set the write is in has committed
   *  (`MeshPeer.afterCommit`), so a refused set triggers neither. */
  onSaved?(dto: Dto, prev?: Dto): void;
  /** `dropped`: this server only stopped holding a cached copy (the
   *  document lives on at its home), as opposed to a real remove. */
  onRemoving?(id: string, dropped?: boolean): void;
  onRemoved?(id: string): void;
}

/** A stored type as the persistence plumbing uses it. */
export interface StoredBinding {
  rtype: string;
  table: string;
  clients: TabRights;
  withPrev: boolean;
  check?: (data: unknown, ctx: ValidateContext<Dto>) => Dto;
  beforeSave?: (dto: Dto) => void;
  persists?: (dto: Dto) => boolean;
  onSaved?: (dto: Dto, prev?: Dto) => void;
  onRemoving?: (id: string, dropped?: boolean) => void;
  onRemoved?: (id: string) => void;
}

const OPTIONS = new WeakMap<Function, StoredOptions>();

/** Declares the class's type stored by this server (see the module doc). */
export function stored(options: StoredOptions) {
  return (cls: StoredClass, _ctx: ClassDecoratorContext): void => {
    OPTIONS.set(cls, options);
  };
}

/** The binding of a `@stored` class. */
export function storedBinding(cls: StoredClass): StoredBinding {
  const o = OPTIONS.get(cls);
  if (!o)
    throw new Error(`${cls.name || 'class'} is not decorated with @stored`);
  let rtype = o.rtype;
  if (rtype === undefined) {
    if (!isModelClass(cls))
      throw new Error(
        `${(cls as Function).name}: @stored needs a model class to extend, or an rtype`
      );
    rtype = modelOf(cls).rtype;
  }
  return {
    rtype,
    table: o.table,
    clients: o.clients,
    withPrev: o.withPrev ?? false,
    check: cls.check && ((data, ctx) => cls.check!(data, ctx)),
    beforeSave: cls.beforeSave && ((d) => cls.beforeSave!(d)),
    persists: cls.persists && ((d) => cls.persists!(d)),
    onSaved: cls.onSaved && ((d, prev) => cls.onSaved!(d, prev)),
    onRemoving:
      cls.onRemoving && ((id, dropped) => cls.onRemoving!(id, dropped)),
    onRemoved: cls.onRemoved && ((id) => cls.onRemoved!(id)),
  };
}

// --- what the hooks share ----------------------------------------------------

/** The peer `homeHere` asks: set by `initBackendMesh` as soon as the peer
 *  exists, before the collections are bound and the init steps write. */
let _homePeer: MeshPeer | null = null;
const COLLECTIONS = new Map<string, Collection<Dto>>();

/** @internal ./index.ts: the peer being set up, or null on reset. */
export function setStoredPeer(peer: MeshPeer | null): void {
  _homePeer = peer;
  if (!peer) COLLECTIONS.clear();
}

/** @internal ./index.ts: a bound collection. */
export function setStoredCollection(rtype: string, col: Collection<Dto>): void {
  COLLECTIONS.set(rtype, col);
}

/** The peer being set up or running, for hooks (null before the mesh is
 *  up). */
export function storedPeer(): MeshPeer | null {
  return _homePeer;
}

/** A bound document collection (for REST routes writing through the store). */
export function getMeshCollection(rtype: string): Collection<Dto> | undefined {
  return COLLECTIONS.get(rtype);
}

export const rowExists = (table: string, id: unknown): boolean =>
  !!getDb()
    .prepare(`SELECT 1 FROM ${table} WHERE id = ?`)
    .get(id as string);

/** Is this server the home of the document: does its tree end at this
 *  server's home? The `persists` predicates keep what is ours; a cached
 *  document (placed under a share document, whose home is the remote one)
 *  is stored in mesh_cache (see cacheShareOf in ./index.ts). A document
 *  whose tree this server cannot place yet (a child applied before its
 *  parent) counts as ours (MeshPeer.isOwnHome). */
export const homeHere = (rtype: string, id: unknown): boolean =>
  typeof id === 'string' && !!_homePeer?.isOwnHome(rtype, id);
