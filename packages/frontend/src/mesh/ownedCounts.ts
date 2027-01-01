/**
 * How many track clips and logic graphs each scene node or compose layer
 * owns, for the trees' row badges. Reads both the `track_clip` and the `logic`
 * collections, so it sits beside ./clipReads and ./logicReads rather than in
 * either.
 */
import { useMemo } from 'react';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import type { RawLogic } from '../api/client';
import { trackClipRecordOf } from './clipReads';

/** How many track clips and logic graphs an element has. */
export interface OwnedCounts {
  clips: number;
  logic: number;
}

/** "id:n,id:n" — a string snapshot, so readers only re-render when a count
 *  changes, not on every edit to a clip or graph. */
const countsKey = (ids: Iterable<string | null | undefined>): string => {
  const n = new Map<string, number>();
  for (const id of ids) if (id) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, c]) => `${id}:${c}`)
    .join(',');
};
const parseCounts = (key: string): Map<string, number> =>
  new Map(
    key
      ? key.split(',').map((e) => {
          const i = e.lastIndexOf(':');
          return [e.slice(0, i), Number(e.slice(i + 1))] as const;
        })
      : []
  );

/** Per scene node or compose layer, how many track clips and logic graphs
 *  it owns (only owners with any are listed). One subscription for a whole
 *  tree, instead of one per row. */
export function useOwnedCounts(
  owner: 'scene_node' | 'compose_layer'
): ReadonlyMap<string, OwnedCounts> {
  const clipsKey = useMeshSelector(
    useCollection<Record<string, unknown>>('track_clip'),
    '**',
    (c) =>
      countsKey(
        c.all().map((d) => {
          const r = trackClipRecordOf(d)!;
          return owner === 'scene_node' ? r.ownerNodeId : r.ownerLayerId;
        })
      ),
    { deps: [owner] }
  );
  const logicKey = useMeshSelector(
    useCollection<RawLogic>('logic'),
    '**',
    (c) =>
      countsKey(
        c
          .all()
          .filter((g) => g.ownerKind === owner)
          .map((g) => g.ownerId)
      ),
    { deps: [owner] }
  );
  return useMemo(() => {
    const out = new Map<string, OwnedCounts>();
    for (const [id, n] of parseCounts(clipsKey))
      out.set(id, { clips: n, logic: 0 });
    for (const [id, n] of parseCounts(logicKey))
      out.set(id, { clips: out.get(id)?.clips ?? 0, logic: n });
    return out;
  }, [clipsKey, logicKey]);
}
