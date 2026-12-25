/**
 * Where a set-param node's `persist` lands: the saved field the param path
 * stands for (`light.color` → `components.light.color`, `visible` →
 * `hidden`, inverted; `ParamPathSpec.docPath` in @vspark/shared/paramPaths),
 * written through the mesh like any other edit of the entity, so every tab
 * and the database see it. Not undoable: the graph wrote it, not the user.
 */
import {
  getParamPathSpec,
  type ParamTargetKind,
} from '@vspark/shared/paramPaths';
import { getMeshCollection } from '../mesh/index.js';
import type { RuntimeOverrideValue } from './manager.js';

/** Write `value` into the saved entity. Throws when there is no document to
 *  write to (a spawned copy has none) — the caller keeps the value as an
 *  override then. */
export function persistToDocument(
  targetKind: ParamTargetKind,
  targetId: string,
  paramPath: string,
  value: RuntimeOverrideValue
): void {
  const spec = getParamPathSpec(targetKind, paramPath);
  if (!spec) throw new Error(`unknown paramPath ${targetKind}:${paramPath}`);
  const col = getMeshCollection(targetKind);
  if (!col?.get(targetId))
    throw new Error(`${targetKind} ${targetId} has no saved document`);
  col.set(targetId, spec.docPath, spec.invert ? !value : value, {
    undo: false,
  });
}
