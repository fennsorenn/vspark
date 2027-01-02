/**
 * Signal graphs (logic), read from the replica (writes: ./logicWrites).
 */
import { useMemo } from 'react';
import {
  useMeshAll,
  useMeshDoc,
  useMeshSelector,
} from '@fennsorenn/mesh-react';
import { useRunHere } from './activation';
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
  const all = useRunHere(useMeshAll(useCollection<RawLogic>('logic')));
  return useMemo(
    () => Object.fromEntries(all.map((g) => [g.id, logicRecordOf(g)!])),
    [all]
  );
}

/** One signal graph, in runtime form. */
export function useLogicRecord(id: string): LogicRecord | undefined {
  const doc = useMeshDoc(useCollection<RawLogic>('logic'), id);
  const list = useMemo(() => (doc ? [doc] : []), [doc]);
  return logicRecordOf(useRunHere(list)[0]);
}

/** Who owns a signal graph ('behavior', 'action', 'project', …): just that
 *  string, so a reader isn't re-rendered by every edit to the graph. */
export function useLogicOwnerKind(id: string | null): string | undefined {
  return useMeshSelector(useCollection<RawLogic>('logic'), id ?? '', (c) =>
    id ? parentOf(c.get(id))?.rtype : undefined
  );
}
