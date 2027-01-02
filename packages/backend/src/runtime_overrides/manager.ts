/**
 * Runtime override bus.
 *
 * A parallel surface to the track-clip override slots — same shape, separate
 * slice — so the established playback path stays untouched. Lets signal-graph
 * nodes mutate scene-node and compose-layer params at runtime, transient by
 * default with an opt-in persistent mode.
 *
 * The overrides themselves live in the mesh `runtime_override` collection on a
 * retained channel (see mesh/runtime.ts) — this class validates and coerces,
 * then writes there. It used to broadcast on `/ws`, forward to object-share
 * subscribers, tap the collab relay, AND hold every live value in its own map
 * so it could replay a snapshot to each new client. The replica does all four.
 *
 * See dev-notes/modules/runtime-overrides.md.
 */
import { isSpawnId } from '@vspark/shared/spawn';
import { parentOf } from '@fennsorenn/mesh';
import { getDb } from '../db/index.js';
import { putDoc } from '../mesh/stored.js';
import {
  overrideCollection,
  overrideKey,
  RUNTIME_CHANNEL,
} from '../mesh/runtime.js';
import {
  coerceParamValue,
  getParamPathSpec,
  type ParamTargetKind,
} from '@vspark/shared/paramPaths';

export type RuntimeOverrideValue = number | string | boolean;

export interface RuntimeOverrideSetOpts {
  /** Save the value instead: the injected persist hook writes it into the
   *  entity's saved field, and any override on that path is dropped (the
   *  saved value now is the value; an override equal to it would only hide
   *  later edits of the field). When the hook is unset or throws — a spawned
   *  copy has nothing saved — the value is set as an override as usual and
   *  the failure is logged. */
  persist?: boolean;
}

/** Caller-provided persistence hook (runtime_overrides/persist.ts in the
 *  server). Receives a value already coerced to the paramPath's declared
 *  scalar type, writes it into the saved field the path stands for, and
 *  throws when it can't. */
export type RuntimePersistFn = (
  targetKind: ParamTargetKind,
  targetId: string,
  paramPath: string,
  value: RuntimeOverrideValue
) => void;

export class RuntimeOverrideManager {
  private _persist: RuntimePersistFn | null = null;
  /** targetId → sceneId, for targets with no row of their own (spawned
   *  copies). Kept only so `clear` can still find them — see registerTarget. */
  private readonly _sceneByTarget = new Map<string, string>();

  init(persist?: RuntimePersistFn | null): void {
    this._persist = persist ?? null;
  }

  /** Pre-register a (target → scene) mapping for an entity with no database
   *  row. Used by SpawnManager for spawned copies. Safe to call repeatedly.
   *
   *  An override on a copy names the spawn's id as its target; the containment
   *  index keys by id across rtypes, so it hangs off the `spawn` document and,
   *  through it, the source's scene — a collab grant on the scene carries it. */
  registerTarget(targetId: string, sceneId: string): void {
    this._sceneByTarget.set(targetId, sceneId);
  }

  /** Set or replace an override. Validates the path against the registry and
   *  coerces the value (a Float is clamped into the path's `min`/`max`, for
   *  the override and a persisted value alike); rejects silently (with a log) for unknown paths or
   *  uncoercible values. */
  set(
    targetKind: ParamTargetKind,
    targetId: string,
    paramPath: string,
    value: unknown,
    opts: RuntimeOverrideSetOpts = {}
  ): void {
    const spec = getParamPathSpec(targetKind, paramPath);
    if (!spec) {
      console.warn(
        `[runtime-overrides] unknown paramPath ${targetKind}:${paramPath}`
      );
      return;
    }
    const coerced = coerceParamValue(spec, value);
    if (coerced == null) {
      console.warn(
        `[runtime-overrides] uncoercible value for ${targetKind}:${paramPath}:`,
        value
      );
      return;
    }

    // Still resolved, still refused when it doesn't land: an override on an
    // entity that is in no scene is a graph addressing something that isn't
    // there, and dropping it with a log is the behaviour the bus has always
    // had. The scene id no longer keys anything — containment does that now —
    // so this is purely the existence check.
    if (!this._resolveSceneId(targetKind, targetId)) {
      console.warn(
        `[runtime-overrides] ${targetKind} ${targetId} not found in any scene`
      );
      return;
    }

    const id = overrideKey(targetKind, targetId, paramPath);
    if (opts.persist && this._persist) {
      try {
        this._persist(targetKind, targetId, paramPath, coerced);
        const col = overrideCollection();
        if (col?.get(id)) col.remove(id, { channel: RUNTIME_CHANNEL });
        return;
      } catch (err) {
        console.error(
          `[runtime-overrides] persist failed for ${targetKind}:${targetId}:${paramPath}; kept as an override:`,
          (err as Error).message
        );
      }
    }
    const col = overrideCollection();
    if (!col) return;
    putDoc(
      col,
      { id, targetKind, paramPath, value: coerced },
      {
        channel: RUNTIME_CHANNEL,
        // (A spawned copy's hang off the spawn document.)
        parent: {
          rtype: isSpawnId(targetId) ? 'spawn' : targetKind,
          id: targetId,
        },
      }
    );
  }

  /** Clear a single override, or all overrides for a target when paramPath is
   *  omitted. No-op if nothing is set.
   *
   *  A clear is a document REMOVE, which is why the whole-target form has to
   *  enumerate: the replica holds one document per path, and there is no
   *  prefix-delete. `all()` is a small list (live overrides only), and this
   *  runs on entity deletion, not per frame. */
  clear(
    targetKind: ParamTargetKind,
    targetId: string,
    paramPath?: string
  ): void {
    const col = overrideCollection();
    if (!col) return;
    const ids = paramPath
      ? [overrideKey(targetKind, targetId, paramPath)]
      : col
          .all()
          .filter(
            (d) => d.targetKind === targetKind && parentOf(d)?.id === targetId
          )
          .map((d) => d.id);
    for (const id of ids)
      if (col.get(id)) col.remove(id, { channel: RUNTIME_CHANNEL });
  }

  /** Drop every override owned by a target. Called on entity delete so the
   *  bus doesn't leak stale entries. */
  clearAllForTarget(targetKind: ParamTargetKind, targetId: string): void {
    this.clear(targetKind, targetId);
    this._sceneByTarget.delete(targetId);
  }

  /** Resolve a target id back to its containing scene id. Cached after the
   *  first lookup. Scene nodes are looked up via the root_scene_node_id column
   *  (same column the broadcast bus uses); compose layers via their scene_id. */
  private _resolveSceneId(
    targetKind: ParamTargetKind,
    targetId: string
  ): string | null {
    const cached = this._sceneByTarget.get(targetId);
    if (cached) return cached;
    const db = getDb();
    let sceneId: string | undefined;
    if (targetKind === 'scene_node') {
      const row = db
        .prepare('SELECT root_scene_node_id FROM scene_nodes WHERE id = ?')
        .get(targetId) as { root_scene_node_id?: string } | undefined;
      sceneId = row?.root_scene_node_id;
    } else {
      // A layer belongs to its compose scene (root_compose_scene_id); a
      // compose scene row is its own root.
      const row = db
        .prepare(
          `SELECT CASE WHEN kind = 'compose_scene' THEN id
                       ELSE root_compose_scene_id END AS scene_id
             FROM compose_layers WHERE id = ?`
        )
        .get(targetId) as { scene_id?: string | null } | undefined;
      sceneId = row?.scene_id ?? undefined;
    }
    if (!sceneId) return null;
    this._sceneByTarget.set(targetId, sceneId);
    return sceneId;
  }
}

export const runtimeOverrideManager = new RuntimeOverrideManager();
