/**
 * Persisted node state of a behavior's graph (calibration captures, recorded
 * emotion samples, a cycle's step): nodes opting in with `static
 * persistState` hand it to their host, which keeps it in the behavior's
 * `config._nodeState.<nodeId>`.
 *
 * Written through the mesh like any other edit of the behavior (user decision
 * 2026-12-22, option B of the audit's bug #2). It used to be written into the
 * row by SQL behind the mesh's back, so the next settings edit from a tab
 * saved the mesh's older copy of the config over it and the capture was gone.
 * Not undoable: it is the graph's record, not an edit the user made. The
 * managers leave `_nodeState` out when deciding whether a config change needs
 * a graph rebuild, so this write does not restart the graph.
 */
import { isGuest, persistGuestNodeState } from '../mesh/activation.js';
import { getMeshCollection } from '../mesh/index.js';
import { getDb } from '../db/index.js';

export function persistBehaviorNodeState(
  behaviorId: string,
  nodeId: string,
  state: unknown
): void {
  try {
    // In a mounted scene: this server's, not the author's.
    if (isGuest(behaviorId)) {
      persistGuestNodeState(behaviorId, nodeId, state);
      return;
    }
    const col = getMeshCollection('behavior');
    const doc = col?.get(behaviorId) as
      | { config?: { _nodeState?: Record<string, unknown> } }
      | undefined;
    if (col && doc) {
      // A node id is one path segment; one with a dot can't be addressed
      // alone, so the whole map is written then.
      if (nodeId.includes('.'))
        col.set(
          behaviorId,
          'config._nodeState',
          { ...(doc.config?._nodeState ?? {}), [nodeId]: state },
          { undo: false }
        );
      else
        col.set(behaviorId, `config._nodeState.${nodeId}`, state, {
          undo: false,
        });
      return;
    }
    // No mesh store (a bare context): the row itself.
    const row = getDb()
      .prepare('SELECT config FROM behaviors WHERE id = ?')
      .get(behaviorId) as { config: string } | undefined;
    if (!row) return;
    const cfg = JSON.parse(row.config || '{}') as Record<string, unknown>;
    cfg._nodeState = {
      ...((cfg._nodeState ?? {}) as Record<string, unknown>),
      [nodeId]: state,
    };
    getDb()
      .prepare('UPDATE behaviors SET config = ? WHERE id = ?')
      .run(JSON.stringify(cfg), behaviorId);
  } catch {
    /* non-fatal: the state stays in memory until the graph restarts */
  }
}
