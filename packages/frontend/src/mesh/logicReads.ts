/**
 * Signal graphs (logic), read from the replica (writes: ./logicWrites).
 */
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import { parentOf } from './tree';
import { mapLogic, type LogicRecord, type RawLogic } from '../api/client';

/** Document form → runtime form, once per document version: the replica hands
 *  out the same object until the document changes, so this is cached by it. */
const logicCache = new WeakMap<object, LogicRecord>();
export function logicRecordOf(
  raw: RawLogic | undefined
): LogicRecord | undefined {
  if (!raw) return undefined;
  let rec = logicCache.get(raw);
  if (!rec) logicCache.set(raw, (rec = mapLogic(raw)));
  return rec;
}

/** Every signal graph this tab holds, in runtime form, by id. */
export function useLogicRecords(): Record<string, LogicRecord> {
  return useMeshSelector(useCollection<RawLogic>('logic'), '**', (c) =>
    Object.fromEntries(c.all().map((g) => [g.id, logicRecordOf(g)!]))
  );
}

/** One signal graph, in runtime form. */
export function useLogicRecord(id: string): LogicRecord | undefined {
  return useMeshSelector(useCollection<RawLogic>('logic'), id, (c) =>
    logicRecordOf(c.get(id))
  );
}

/** Who owns a signal graph ('behavior', 'action', 'project', …): just that
 *  string, so a reader isn't re-rendered by every edit to the graph. */
export function useLogicOwnerKind(id: string | null): string | undefined {
  return useMeshSelector(useCollection<RawLogic>('logic'), id ?? '', (c) =>
    id ? parentOf(c.get(id))?.rtype : undefined
  );
}
