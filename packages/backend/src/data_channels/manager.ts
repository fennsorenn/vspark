/**
 * Data-channel bus.
 *
 * A generic sibling of the runtime-override bus (runtime_overrides/manager.ts).
 * Where the override bus carries scalar param writes keyed by
 * (targetKind, targetId, paramPath), this bus carries **arbitrary structured
 * field values** keyed by `(scope, field)`. It is the publish surface used by the
 * generic `set_data` signal node, whose user-defined labeled input ports each
 * become a named FIELD; the frontend renders the field-set through a
 * data-shape-independent template (`feed` compose layer / 3D billboard).
 *
 * Addressing has two parts:
 *  - **scope** — the id of the consumer a field-set is targeted at (a compose
 *    layer or scene node id), or `''` for GLOBAL (visible to every consumer). A
 *    consumer reads `global ∪ its-own-id`. set_data's optional `scope` input
 *    selects the target; unwired → global.
 *  - **field** — the label of one published value (the former "channel name"),
 *    referenced by bare name in templates.
 *
 * `set` MERGES the given fields into a scope (it never replaces the whole scope),
 * so two producers publishing different fields into the same scope don't clobber
 * each other. `seed` is the same but only fills fields not already present (used
 * by set_data on bind to pre-create its declared fields as `null`, so a template
 * referencing a bare field name resolves before the first publish rather than
 * throwing). Whole-value republish per field — no diffing (fine for chat rates).
 *
 * Scopes/fields are retained until cleared. That retention is now the mesh's:
 * each field is a document in the `data_field` collection on the retained
 * `runtime` channel (see mesh/runtime.ts), so a freshly-loaded editor/viewer
 * gets the current values in its subscription snapshot. This class used to hold
 * them in `_scopes`, broadcast each change on `/ws`, forward it to object-share
 * subscribers, AND answer a `data_channel_snapshot` per connect; the replica
 * does all four.
 *
 * A scope may name another home's entity (a node or layer of a scene this
 * server mounts). A field published there is a writer-tree patch
 * (mesh-home-tree.md phase 6): its own document, keyed by
 * `dataFieldPatchKey(us, scope, field)` and hung off this server's home, so
 * this server decides and keeps it and it never shares an id with the
 * author's own field. Readers lay it over the author's field of the same
 * name. This manager removes its patches of an entity when that entity
 * leaves the replica (`init`).
 *
 * See dev-notes/modules/data-channels.md.
 */
import { parentOf } from '@fennsorenn/mesh';
import {
  dataFieldCollection,
  dataFieldKey,
  dataFieldPatchKey,
  isDataFieldPatch,
  RUNTIME_CHANNEL,
  runtimeHome,
  type DataFieldDoc,
} from '../mesh/runtime.js';
import { getMeshCollection, getMeshPeer } from '../mesh/index.js';
import { putDoc } from '../mesh/stored.js';

const OPTS = { channel: RUNTIME_CHANNEL } as const;

export class DataChannelManager {
  private _unsubs: Array<() => void> = [];

  /** scope id → what it names, cached. The kind picks the containment
   *  parent and, through `_crossHome`, which document a field is written to
   *  (the author's id or our patch id) and who decides it. Only hits are
   *  cached: an entity that reaches the replica later (a scene mounted after
   *  the graph bound, a cache not hydrated yet) must not stay "unknown",
   *  or a field on it would be written under the author's id. An entity's
   *  kind cannot change, and a removal forgets it (`init`). */
  private readonly _scopeKinds = new Map<
    string,
    'scene_node' | 'compose_layer' | null
  >();

  private _scopeKey(scope: unknown): string {
    return typeof scope === 'string' ? scope.trim() : '';
  }

  /** What a scope id names, so the document can carry its own containment
   *  parent. Read from the replica rather than SQLite: this runs on the publish
   *  path, which is chat-rate, and the collections are already in memory. */
  private _scopeKind(scope: string): 'scene_node' | 'compose_layer' | null {
    if (scope === '') return null;
    const cached = this._scopeKinds.get(scope);
    if (cached !== undefined) return cached;
    const kind = getMeshCollection('scene_node')?.get(scope)
      ? 'scene_node'
      : getMeshCollection('compose_layer')?.get(scope)
        ? 'compose_layer'
        : null;
    if (kind) this._scopeKinds.set(scope, kind);
    return kind;
  }

  /** Tap removals of scene nodes and compose layers: an entity that leaves
   *  the replica (deleted, or a mounted scene's cache dropped) forgets its
   *  cached kind and ends our patches scoped to it. Idempotent. */
  init(): void {
    this.dispose();
    for (const rtype of ['scene_node', 'compose_layer']) {
      const col = getMeshCollection(rtype);
      if (!col) continue;
      this._unsubs.push(
        col.onCommitted((c) => {
          if (c.op !== 'remove') return;
          this._scopeKinds.delete(c.id);
          this._removePatchesOf(c.id);
        })
      );
    }
  }

  dispose(): void {
    for (const u of this._unsubs) u();
    this._unsubs = [];
  }

  /** Whether a scope names an entity of another home (a mounted scene's node
   *  or layer). The global scope and project scopes never do. */
  private _crossHome(scope: string): boolean {
    if (scope === '') return false;
    const kind = this._scopeKind(scope);
    if (!kind) return false;
    const peer = getMeshPeer();
    return !!peer && !peer.decider.isSelf(kind, scope);
  }

  /** The id of our document for one field of a scope: a patch id when the
   *  scope is another home's entity. */
  private _key(scope: string, field: string): string {
    const home = runtimeHome();
    return home && this._crossHome(scope)
      ? dataFieldPatchKey(home, scope, field)
      : dataFieldKey(scope, field);
  }

  /** Write one field document. `seeded` marks a patch written by `seed`
   *  as a placeholder: readers rank it below the author's field, so a value
   *  the author publishes later is not hidden behind our `null`. */
  private _put(
    scope: string,
    field: string,
    value: unknown,
    seeded = false
  ): void {
    const id = this._key(scope, field);
    const patch = id !== dataFieldKey(scope, field);
    // A field of no entity (global, a project's) and a patch hang off this
    // server's home, any other off its entity.
    const scopeKind = this._scopeKind(scope);
    const col = dataFieldCollection();
    if (!col) return;
    putDoc(
      col,
      {
        id,
        scope,
        scopeKind,
        ...(seeded && patch ? { seeded: true } : {}),
        field,
        value,
      },
      // No parent named: this server's home.
      scopeKind && !patch
        ? { ...OPTS, parent: { rtype: scopeKind, id: scope } }
        : OPTS
    );
  }

  /** The live fields of a scope this server may remove: our patches when
   *  the scope is another home's entity, otherwise its non-patch fields. */
  private _fieldsOf(scope: string): DataFieldDoc[] {
    const all = (dataFieldCollection()?.all() ?? []).filter(
      (d) => d.scope === scope
    );
    if (!this._crossHome(scope)) return all.filter((d) => !isDataFieldPatch(d));
    const home = runtimeHome();
    return all.filter((d) => isDataFieldPatch(d) && parentOf(d)?.id === home);
  }

  /** Remove every patch of ours scoped to `scope`. Not routed through
   *  `_fieldsOf`: the entity is gone, so its kind (and with it whether the
   *  scope is cross-home) can no longer be read. */
  private _removePatchesOf(scope: string): void {
    const col = dataFieldCollection();
    const home = runtimeHome();
    if (!col || !home) return;
    for (const d of col.all())
      if (
        d.scope === scope &&
        parentOf(d)?.id === home &&
        d.id.startsWith('~') &&
        col.get(d.id)
      )
        col.remove(d.id, OPTS);
  }

  /** Merge `fields` into a scope, overwriting same-named fields.
   *
   *  One document per field, so the merge is structural rather than something
   *  this method has to preserve: two producers publishing different fields of
   *  one scope write different documents and cannot clobber each other, even
   *  under LWW. */
  set(scope: string, fields: Record<string, unknown>): void {
    const key = this._scopeKey(scope);
    const names = Object.keys(fields ?? {});
    if (names.length === 0) return;
    for (const name of names) this._put(key, name, fields[name]);
  }

  /** Like `set`, but only fills fields not already present. Broadcasts only the
   *  newly-added fields (no-op broadcast if none). Used to pre-seed declared
   *  fields so bare-name template references resolve before first publish. */
  seed(scope: string, fields: Record<string, unknown>): void {
    const key = this._scopeKey(scope);
    const col = dataFieldCollection();
    if (!col) return;
    for (const name of Object.keys(fields ?? {})) {
      // Our patch, or the author's own field, already there: keep it. A patch
      // seeded while the author has no field is marked `seeded`, so readers
      // still show a value the author publishes later.
      const id = this._key(key, name);
      if (col.get(id)) continue;
      if (id !== dataFieldKey(key, name) && col.get(dataFieldKey(key, name)))
        continue;
      this._put(key, name, fields[name], true);
    }
  }

  /** Clear one field in a scope, or the whole scope when `field` is omitted.
   *
   *  A clear is a document remove, so the whole-scope form enumerates: the
   *  replica has no prefix-delete, and a receiver sees one remove per field
   *  rather than a single message with an optional `field`. */
  clear(scope: string, field?: string): void {
    const key = this._scopeKey(scope);
    const col = dataFieldCollection();
    if (!col) return;
    const ids =
      field === undefined
        ? this._fieldsOf(key).map((d) => d.id)
        : [this._key(key, field)];
    for (const id of ids) if (col.get(id)) col.remove(id, OPTS);
  }

  /** Drop every scope this server owns (not fields cached from another
   *  home). Mainly for tests / full reset. */
  clearAll(): void {
    const col = dataFieldCollection();
    if (!col) return;
    const peer = getMeshPeer();
    for (const d of col.all())
      if (peer?.decider.isSelf('data_field', d.id) !== false)
        col.remove(d.id, OPTS);
    this._scopeKinds.clear();
  }
}

// Singleton wired in src/index.ts.
export const dataChannelManager = new DataChannelManager();

/** The scope of a whole project (plugin data): seen by that project's feed
 *  layers / nodes between the global fields and their own. */
export const projectDataScope = (projectId: string): string =>
  `project:${projectId}`;
