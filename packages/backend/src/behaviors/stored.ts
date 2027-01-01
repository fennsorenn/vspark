/** The behavior document type this server stores (`@stored`,
 *  mesh/stored.ts). */
import { isClientParticipant, type ValidateContext } from '@fennsorenn/mesh';
import { BehaviorModel } from '@vspark/shared/models';
import { type Dto, rowExists, stored, TAB_AUTHORED } from '../mesh/stored.js';
import { guardClientNodeChild } from '../mesh/docGuards.js';
import { behaviorGraphLifecycle } from './graphLifecycle.js';
import { refreshAllBehaviorManagers } from './refresh.js';

/** Attaching, reconfiguring or detaching a behavior starts, restarts or
 *  tears down its signal graph. Each manager re-reads the full row set, so
 *  the refresh is idempotent; on remove it runs after the row is gone. First
 *  its STORED graph is kept in step (created when missing, rebuilt on a
 *  shape change of an unmodified graph) — which needs the document as it
 *  was, hence withPrev. The graph is a child document (logic parented to the
 *  behavior), so removing the behavior removes it through removeTree. */
@stored({ table: 'behaviors', clients: TAB_AUTHORED, withPrev: true })
export class StoredBehavior extends BehaviorModel {
  static onSaved(d: Dto, prev?: Dto): void {
    behaviorGraphLifecycle.onCommitted(d, prev);
    refreshAllBehaviorManagers();
  }

  static onRemoved(): void {
    refreshAllBehaviorManagers();
  }

  /** Tabs author behaviors directly now, so the route's owner check runs
   *  here — and it matters more than for effects, because a committed
   *  behavior doc makes the persistence tap instantiate its signal graph. */
  static validate(
    data: unknown,
    { origin, decides, store }: ValidateContext<Dto>
  ): Dto {
    return decides && isClientParticipant(origin)
      ? guardClientNodeChild(data as Dto, 'behavior', store)
      : (data as Dto);
  }

  static persists(d: Dto): boolean {
    return rowExists('scene_nodes', d.nodeId);
  }
}
