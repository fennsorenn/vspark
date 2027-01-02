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
import { putDoc } from '../mesh/stored.js';
import { getMeshCollection } from '../mesh/index.js';
import {
  overrideCollection,
  overrideKey,
  ownsDocument,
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

  init(persist?: RuntimePersistFn | null): void {
    this._persist = persist ?? null;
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

    // An override hangs off its target, so the target must be there, and ours:
    // a graph addressing something that is gone, or that another server
    // decides (a mounted scene's node), is dropped with a log.
    const parent = isSpawnId(targetId)
      ? { rtype: 'spawn', id: targetId }
      : {
          rtype:
            targetKind === 'scene_node' &&
            getMeshCollection('scene')?.get(targetId)
              ? 'scene'
              : targetKind,
          id: targetId,
        };
    const col = overrideCollection();
    if (!col) return;
    if (!ownsDocument(parent)) {
      console.warn(
        `[runtime-overrides] no ${targetKind} ${targetId} of this server`
      );
      return;
    }

    const id = overrideKey(targetKind, targetId, paramPath);
    if (opts.persist && this._persist) {
      try {
        this._persist(targetKind, targetId, paramPath, coerced);
        if (col.get(id)) col.remove(id, { channel: RUNTIME_CHANNEL });
        return;
      } catch (err) {
        console.error(
          `[runtime-overrides] persist failed for ${targetKind}:${targetId}:${paramPath}; kept as an override:`,
          (err as Error).message
        );
      }
    }
    putDoc(
      col,
      { id, targetKind, paramPath, value: coerced },
      { channel: RUNTIME_CHANNEL, parent }
    );
  }

  /** Clear a single override, or all overrides for a target when paramPath is
   *  omitted. No-op if nothing is set.
   *
   *  A clear is a document REMOVE, which is why the whole-target form has to
   *  enumerate: the replica holds one document per path, and there is no
   *  prefix-delete. (Deleting the target needs no clear: its overrides hang
   *  off it and go with it.) */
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
}

export const runtimeOverrideManager = new RuntimeOverrideManager();
