/**
 * Which entity owns the graph open on the logic canvas — the input of the
 * canvas header (LogicGraphHeader). Pure, so the mapping is testable.
 *
 * A stored graph names its owner (`ownerKind` + `ownerId`). A behavior's
 * running graph with no stored copy (read-only, fetched from the managers)
 * has no record; its id has the shape `kind:behaviorId`.
 */
import type { LogicRecord } from '../../../api/client';

export type HeaderOwner =
  | { kind: 'project' }
  | { kind: 'scene_node'; id: string }
  | { kind: 'compose_layer'; id: string }
  | { kind: 'behavior'; behaviorId: string }
  | { kind: 'action'; actionId: string }
  | { kind: 'unknown' };

export function headerOwnerOf(
  graphId: string,
  record: Pick<LogicRecord, 'ownerKind' | 'ownerId'> | undefined
): HeaderOwner {
  if (record) {
    switch (record.ownerKind) {
      case 'project':
        return { kind: 'project' };
      case 'scene_node':
        return { kind: 'scene_node', id: record.ownerId };
      case 'compose_layer':
        return { kind: 'compose_layer', id: record.ownerId };
      case 'behavior':
        return { kind: 'behavior', behaviorId: record.ownerId };
      case 'action':
        return { kind: 'action', actionId: record.ownerId };
      default:
        return { kind: 'unknown' };
    }
  }
  const sep = graphId.indexOf(':');
  if (sep > 0 && sep < graphId.length - 1)
    return { kind: 'behavior', behaviorId: graphId.slice(sep + 1) };
  return { kind: 'unknown' };
}

/** The behavior whose graph this is, or null. */
export function behaviorIdOfGraph(
  graphId: string,
  record: Pick<LogicRecord, 'ownerKind' | 'ownerId'> | undefined
): string | null {
  const owner = headerOwnerOf(graphId, record);
  return owner.kind === 'behavior' ? owner.behaviorId : null;
}

/** Graphs the user owns directly: renamed in place and switched on/off from
 *  the header (the same set the list lets you select, useLogicSelection). */
export const ownGraph = (owner: HeaderOwner): boolean =>
  owner.kind === 'project' ||
  owner.kind === 'scene_node' ||
  owner.kind === 'compose_layer';
