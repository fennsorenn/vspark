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
 *   static validate(data: unknown): Dto { return guardAudioSettings(data as Dto); }
 * }
 * ```
 *
 * The decorator only records the options; nothing registers on import.
 * Parents, channels and clock fields stay with the shared model (both peers
 * need them). The backend peer is given these classes in place of the shared
 * ones ({@link serverModels}), so their `validate` is the mesh's check of every
 * write.
 *
 * Plans: dev-notes/plans/mesh-0.3-class-models.md, mesh-0.4-switch.md.
 */
import {
  type Collection,
  HOME_RTYPE,
  isModelClass,
  type MeshPeer,
  type ModelClass,
  modelOf,
  type NodeRef,
  parentOf,
  type ValidateContext,
  type WriteHandle,
  type WriteOpts,
} from '@fennsorenn/mesh';
import { docOfRow, parentOfRow, rowOfDoc } from '@vspark/shared/models';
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
  /** Checks that need this server's data, run on the whole document every
   *  write would leave behind, whatever its shape (a tab's field edit, a REST
   *  patch, a collab peer's upsert) and channel. Throw to refuse: the write is
   *  rolled back on its author. Return a different document to correct it.
   *  `ctx.origin` is the participant the write came from (our own id for local
   *  writes); `ctx.decides` says whether this server decides the write (the
   *  document's tree is ours), and `ctx.store` is where lookups of other
   *  documents go. Side effects go through `ctx.afterCommit`, so a refused
   *  write leaves none behind. */
  validate?(data: any, ctx: ValidateContext<any>): any;
  /** Runs in the persistence tap right before the row is saved (a throw
   *  nacks the write, like a failing save). For what the save itself needs
   *  in SQLite (a row a foreign key points at), not for side effects: inside
   *  a set it is rolled back with the set. */
  beforeSave?(dto: Dto): void;
  /** Whether a committed document of this server's home goes into the table
   *  (default: yes). For a type whose row needs another row, which a foreign
   *  key points at. A document of another home never gets here: the tap keeps
   *  it in `mesh_cache`, so the tables hold only our own. */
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
    if (!isModelClass(cls as never))
      throw new Error(
        `${(cls as Function).name}: @stored needs a model class to extend, or an rtype`
      );
    rtype = modelOf(cls as never).rtype;
  }
  return {
    rtype,
    table: o.table,
    clients: o.clients,
    withPrev: o.withPrev ?? false,
    beforeSave: cls.beforeSave && ((d) => cls.beforeSave!(d)),
    persists: cls.persists && ((d) => cls.persists!(d)),
    onSaved: cls.onSaved && ((d, prev) => cls.onSaved!(d, prev)),
    onRemoving:
      cls.onRemoving && ((id, dropped) => cls.onRemoving!(id, dropped)),
    onRemoved: cls.onRemoved && ((id) => cls.onRemoved!(id)),
  };
}

/** The model classes for this server's peer: its own in place of the shared
 *  ones they extend. */
export function serverModels(
  shared: readonly ModelClass[],
  own: readonly ModelClass[]
): ModelClass[] {
  const mine = new Map(own.map((c) => [modelOf(c).rtype, c]));
  return shared.map((c) => mine.get(modelOf(c).rtype) ?? c);
}

// --- what the hooks share ----------------------------------------------------

/** This server's peer: set by `initBackendMesh` as soon as the peer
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

// --- documents and rows -------------------------------------------------------

/** Whether `id` is a scene, not a node of one (they share a table, and rows
 *  name both as nodes). */
export const isSceneId = (id: string): boolean =>
  !COLLECTIONS.get('scene_node')?.get(id) &&
  (!!COLLECTIONS.get('scene')?.get(id) ||
    !!getDb()
      .prepare("SELECT 1 FROM scene_nodes WHERE id = ? AND kind = 'scene'")
      .get(id));

/** The document `id` names, which may be a scene or a node. */
export const sceneOrNode = (
  id: string
): { rtype: 'scene' | 'scene_node'; id: string } => ({
  rtype: isSceneId(id) ? 'scene' : 'scene_node',
  id,
});

/** TEMP(mesh-0.4, V8): the parent a row names (@vspark/shared/models, rows.ts).
 *  A project has no column for it: it is this server's. What plays on a spawned
 *  copy names the copy with the kind of the entity copied. */
function parentFromRow(rtype: string, row: object): NodeRef | null {
  if (rtype === 'project')
    return _homePeer && { rtype: HOME_RTYPE, id: _homePeer.id };
  const p = parentOfRow(rtype, row, isSceneId);
  return p &&
    rtype === 'media_playback' &&
    _homePeer?.collection('spawn').get(p.id)
    ? { rtype: 'spawn', id: p.id }
    : p;
}

/** TEMP(mesh-0.4, V8): the place of a document that comes from a row. Undefined
 *  when it names none. */
export const placeFromRow = (
  rtype: string,
  row: object
): { parent: NodeRef; order: string } | undefined => {
  const parent = parentFromRow(rtype, row);
  return parent ? { parent, order: '' } : undefined;
};

/** TEMP(mesh-0.4, V8): a document read from the mesh, as its row: what the
 *  tables keep and the REST API answers. */
export function rowOf<T = Dto>(rtype: string, doc: object): T {
  const parent = parentOf(doc);
  const chain = parent
    ? [parent, ...(_homePeer?.tree.ancestors(parent.id) ?? [])]
    : [];
  return rowOfDoc(rtype, doc, chain) as T;
}

/** The project the document `id` is in, or undefined for one in none. */
export const projectIdOf = (id: string): string | undefined =>
  _homePeer?.tree.ancestors(id).find((a) => a.rtype === 'project')?.id;

/** The root of the scene a node or layer is in (itself, for a root). */
export const sceneRootOf = (rtype: string, id: string): string =>
  _homePeer?.tree
    .ancestors(id)
    .findLast(
      (a) =>
        a.rtype === rtype || (rtype === 'scene_node' && a.rtype === 'scene')
    )?.id ?? id;

/** Whether the parent of `doc` has a row (see {@link StoredClass.persists}). */
export function parentHasRow(doc: object): boolean {
  const p = parentOf(doc);
  const table = p && TABLES[p.rtype];
  return !!table && rowExists(table, p.id);
}
const TABLES: Record<string, string> = {
  project: 'projects',
  scene: 'scene_nodes',
  scene_node: 'scene_nodes',
  compose_layer: 'compose_layers',
  behavior: 'behaviors',
  action: 'actions',
  theme: 'themes',
  track_clip: 'track_clips',
};

/** Write a whole document, new or not: under `opts.parent`, else where it is
 *  (or was, for one read from the mesh and since removed), else at this
 *  server's home. */
export function putDoc<T extends object>(
  col: Collection<T>,
  doc: object,
  opts: WriteOpts & { parent?: NodeRef } = {}
): WriteHandle {
  const { parent = parentOf(doc) ?? undefined, ...rest } = opts;
  const id = (doc as { id?: unknown }).id as string;
  // In place: only its fields. (Creating it again would also move it, a write
  // of its own that others compare.)
  if (
    col.get(id) &&
    (!opts.parent || _homePeer?.tree.parentOf(id)?.id === opts.parent.id)
  )
    return col.set(id, '', doc, rest);
  return col.create(doc as T, { ...rest, ...(parent ? { parent } : {}) });
}

/** TEMP(mesh-0.4, V8): write a document given as a row (the REST routes, a
 *  preset), where the row says it sits. */
export function putRow<T extends object>(
  col: Collection<T>,
  row: object,
  opts: WriteOpts = {}
): WriteHandle {
  const parent = parentFromRow(col.rtype, row);
  return putDoc(col, docOfRow(col.rtype, row), {
    ...opts,
    ...(parent ? { parent } : {}),
  });
}
